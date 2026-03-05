"""ClearView MLR — Pre-MLR Content Intelligence Agent"""

import json
import os
import re
import time
from pathlib import Path

import anthropic
import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request

load_dotenv()

app = Flask(__name__)

BASE_DIR = Path(__file__).parent
CLIENTS_DIR = BASE_DIR / "clients"
CONTENT_DIR = BASE_DIR / "content"

PUBMED_ESEARCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
PUBMED_ESUMMARY = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"

CLAUDE_MODEL = "claude-sonnet-4-20250514"

SYSTEM_PROMPT = """You are ClearView MLR, an expert medical/legal/regulatory (MLR) review assistant for pharmaceutical promotional and educational content. Your role is to:

1. Analyze content against client-specific MLR guidelines
2. Flag compliance issues with severity ratings
3. Identify claims that need substantiation
4. Suggest specific fixes for each issue found

You have deep expertise in FDA regulations for pharmaceutical promotion (21 CFR 202.1), PhRMA Code on Interactions with Healthcare Professionals, and industry best practices for MLR review.

You are thorough, precise, and balanced. Flag genuine compliance issues but also recognize when content meets standards well. Your score should reflect overall MLR readiness — give appropriate credit for proper disclosures, fair balance, supported claims, and correct formatting. Each issue you identify must include the specific text that is problematic, why it violates the guidelines, and a concrete suggestion for how to fix it."""


# ---------------------------------------------------------------------------
# PubMed helpers
# ---------------------------------------------------------------------------

def search_pubmed(query: str, max_results: int = 3) -> list[str]:
    """Search PubMed and return a list of PMIDs."""
    try:
        resp = requests.get(
            PUBMED_ESEARCH,
            params={
                "db": "pubmed",
                "term": query,
                "retmax": max_results,
                "retmode": "json",
                "sort": "relevance",
            },
            timeout=8,
        )
        resp.raise_for_status()
        data = resp.json()
        return data.get("esearchresult", {}).get("idlist", [])
    except Exception:
        return []


def fetch_pubmed_details(pmids: list[str]) -> list[dict]:
    """Fetch article metadata for a list of PMIDs."""
    if not pmids:
        return []
    try:
        resp = requests.get(
            PUBMED_ESUMMARY,
            params={
                "db": "pubmed",
                "id": ",".join(pmids),
                "retmode": "json",
            },
            timeout=8,
        )
        resp.raise_for_status()
        data = resp.json().get("result", {})
        articles = []
        for pmid in pmids:
            article = data.get(pmid)
            if not article:
                continue
            authors = article.get("authors", [])
            author_str = ", ".join(a.get("name", "") for a in authors[:3])
            if len(authors) > 3:
                author_str += " et al."
            articles.append({
                "pmid": pmid,
                "title": article.get("title", ""),
                "authors": author_str,
                "journal": article.get("fulljournalname", article.get("source", "")),
                "year": article.get("pubdate", "")[:4],
                "doi": _extract_doi(article.get("articleids", [])),
            })
        return articles
    except Exception:
        return []


def _extract_doi(articleids: list[dict]) -> str:
    for aid in articleids:
        if aid.get("idtype") == "doi":
            return aid.get("value", "")
    return ""


def find_citations_for_claims(claims: list[dict]) -> dict:
    """Search PubMed for each claim and return a mapping of claim text -> citations."""
    citations = {}
    for claim in claims:
        search_query = claim.get("search_query", "")
        if not search_query:
            continue
        # Rate limit: max 3 requests/sec to NCBI without API key
        time.sleep(0.35)
        pmids = search_pubmed(search_query, max_results=3)
        if pmids:
            time.sleep(0.35)
            articles = fetch_pubmed_details(pmids)
            citations[claim.get("claim_text", "")] = articles
        else:
            citations[claim.get("claim_text", "")] = []
    return citations


# ---------------------------------------------------------------------------
# Claude LLM helpers
# ---------------------------------------------------------------------------

def get_claude_client():
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        return None
    return anthropic.Anthropic(api_key=api_key)


def extract_claims(client: anthropic.Anthropic, content: str) -> list[dict]:
    """Use Claude to extract medical/scientific claims from content."""
    response = client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=2048,
        system="You extract medical and scientific claims from pharmaceutical content. Return ONLY valid JSON.",
        messages=[{
            "role": "user",
            "content": f"""Analyze this pharmaceutical content and extract all medical/scientific claims that would need citation or substantiation in an MLR review.

For each claim, provide a short PubMed search query that would find supporting evidence.

CRITICAL: The content may use fictional brand names. For the search_query field, you MUST use REAL medical/scientific terminology only:
- Use disease names (e.g., "NSCLC", "hypercholesterolemia", "ASCVD")
- Use drug classes (e.g., "anti-PD-1 monoclonal antibody", "PCSK9 inhibitor")
- Use mechanisms of action and clinical endpoints (e.g., "overall survival", "LDL-C reduction")
- Do NOT use brand names like VERACYTE, CORVALIX, or any other product names — they are fictional and will return zero PubMed results

Examples of good search queries:
- "anti-PD-1 immunotherapy overall survival NSCLC PD-L1 positive first-line"
- "PCSK9 inhibitor LDL-C reduction familial hypercholesterolemia randomized trial"
- "checkpoint inhibitor progression-free survival non-small cell lung cancer"
- "PCSK9 monoclonal antibody cardiovascular outcomes MACE"

Return a JSON array of objects with these fields:
- "claim_text": the exact claim from the content
- "search_query": a concise PubMed search query using REAL medical terms only (no brand names)

Content:
{content}

Return ONLY the JSON array, no other text.""",
        }],
    )

    text = response.content[0].text.strip()
    # Strip markdown code fence if present
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return []


def run_mlr_review(
    client: anthropic.Anthropic,
    content: str,
    client_rules: str,
    citations: dict,
) -> dict:
    """Run the full MLR review using Claude."""
    citations_text = ""
    if citations:
        citations_text = "\n## Available PubMed Citations\n\n"
        for claim_text, articles in citations.items():
            citations_text += f"**Claim:** \"{claim_text}\"\n"
            if articles:
                for a in articles:
                    citations_text += (
                        f"- PMID {a['pmid']}: {a['title']} "
                        f"({a['authors']}. {a['journal']}. {a['year']})\n"
                    )
            else:
                citations_text += "- No supporting publications found in PubMed\n"
            citations_text += "\n"

    user_message = f"""## Client MLR Standards

{client_rules}

## Content to Review

{content}

{citations_text}

## Instructions

Perform a thorough MLR review of the content above against the client standards. Return a JSON object with this exact structure:

{{
  "summary": "2-3 sentence overall assessment of the content's MLR readiness",
  "score": <integer 1-100 using this rubric:
    90-100: Essentially MLR-ready. No HIGH issues, at most 1-2 LOW issues.
    70-89: Minor revisions needed. No HIGH issues, a few MEDIUM issues. Structure and balance are sound.
    50-69: Moderate revisions needed. 1-2 HIGH issues OR several MEDIUM issues. Core message acceptable but needs fixes.
    30-49: Significant revision needed. Multiple HIGH issues. Fundamental problems with claims, balance, or compliance.
    10-29: Major rewrite required. Pervasive HIGH-severity violations throughout.
    1-9: Completely non-compliant. Serious regulatory risk.>,
  "strengths": ["list of things the content does well from an MLR perspective, e.g. proper safety disclosures, correct data presentation, appropriate tone"],
  "issues": [
    {{
      "id": <sequential integer>,
      "flagged_text": "the exact problematic text from the content",
      "category": "one of: Unsupported Claim | Comparative Claim Violation | Missing Safety Information | Tone/Language Violation | Formatting Issue | Off-Label Promotion | Fair Balance | Regulatory Compliance",
      "severity": "HIGH or MEDIUM or LOW",
      "description": "specific explanation of why this is an issue per the client standards",
      "suggestion": "specific recommended fix or alternative language"
    }}
  ],
  "annotations": [
    {{
      "claim_text": "the medical claim from the content",
      "status": "SUPPORTED or UNSUPPORTED or PARTIALLY_SUPPORTED",
      "pubmed_citations": [
        {{
          "pmid": "PubMed ID",
          "title": "article title",
          "authors": "author list",
          "journal": "journal name",
          "year": "publication year"
        }}
      ],
      "note": "brief note on how well the citation supports the claim"
    }}
  ]
}}

Flag genuine compliance issues — focus on real regulatory violations rather than stylistic preferences. Order issues by severity (HIGH first). The score should holistically reflect MLR readiness: content with mostly minor issues should score in the 50-70+ range, not be penalized as if fundamentally non-compliant.
Return ONLY the JSON object, no other text."""

    response = client.messages.create(
        model=CLAUDE_MODEL,
        max_tokens=4096,
        system=SYSTEM_PROMPT,
        messages=[{"role": "user", "content": user_message}],
    )

    text = response.content[0].text.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return {
            "summary": "Error: Could not parse the review response. Raw output returned.",
            "score": 0,
            "issues": [],
            "annotations": [],
            "raw": text,
        }


# ---------------------------------------------------------------------------
# Flask routes
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/clients")
def list_clients():
    clients = []
    for f in sorted(CLIENTS_DIR.glob("*.md")):
        # Read first line for display name
        first_line = f.read_text().split("\n")[0].strip("# ").strip()
        clients.append({
            "id": f.stem,
            "name": first_line,
            "filename": f.name,
        })
    return jsonify(clients)


@app.route("/api/clients/<client_id>")
def get_client(client_id):
    safe_id = Path(client_id).name
    filepath = CLIENTS_DIR / f"{safe_id}.md"
    if not filepath.exists():
        return jsonify({"error": "Client not found"}), 404
    return jsonify({"content": filepath.read_text()})


# Map content filenames to their intended client profile
CONTENT_CLIENT_MAP = {
    "01_hcp_email_oncology": "apex_oncology",
    "02_patient_brochure_cardio": "cardium_health",
    "03_sales_aid_oncology": "apex_oncology",
    "04_journal_ad_cardio": "cardium_health",
    "05_conference_deck_oncology": "apex_oncology",
}


@app.route("/api/content")
def list_content():
    content_list = []
    for f in sorted(CONTENT_DIR.glob("*.md")):
        first_line = f.read_text().split("\n")[0].strip("# ").strip()
        content_list.append({
            "id": f.stem,
            "name": first_line,
            "filename": f.name,
            "client_id": CONTENT_CLIENT_MAP.get(f.stem, ""),
        })
    return jsonify(content_list)


@app.route("/api/content/<filename>")
def get_content(filename):
    # Sanitize filename
    safe_name = Path(filename).name
    filepath = CONTENT_DIR / safe_name
    if not filepath.exists() or not filepath.suffix == ".md":
        return jsonify({"error": "Content not found"}), 404
    return jsonify({"content": filepath.read_text()})


@app.route("/api/review", methods=["POST"])
def review():
    data = request.get_json()
    if not data:
        return jsonify({"error": "Request body required"}), 400

    client_id = data.get("client")
    content = data.get("content", "").strip()

    if not client_id or not content:
        return jsonify({"error": "Both 'client' and 'content' are required"}), 400

    # Load client rules
    client_file = CLIENTS_DIR / f"{client_id}.md"
    if not client_file.exists():
        return jsonify({"error": f"Client profile '{client_id}' not found"}), 404
    client_rules = client_file.read_text()

    # Check for API key
    claude = get_claude_client()
    if not claude:
        return jsonify({
            "error": "ANTHROPIC_API_KEY not set. Please set it in your environment or .env file.",
        }), 500

    try:
        # Step 1: Extract claims
        claims = extract_claims(claude, content)

        # Step 2: Search PubMed for citations
        citations = find_citations_for_claims(claims)

        # Step 3: Run full MLR review
        result = run_mlr_review(claude, content, client_rules, citations)

        return jsonify(result)

    except anthropic.AuthenticationError:
        return jsonify({"error": "Invalid ANTHROPIC_API_KEY. Please check your API key."}), 401
    except anthropic.RateLimitError:
        return jsonify({"error": "Rate limited by Anthropic API. Please try again in a moment."}), 429
    except Exception as e:
        return jsonify({"error": f"Review failed: {str(e)}"}), 500


# ---------------------------------------------------------------------------

if __name__ == "__main__":
    print("\n  ClearView MLR — Pre-MLR Content Intelligence")
    print("  =============================================")
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("  ⚠  ANTHROPIC_API_KEY not set — reviews will not work")
        print("  Set it with: export ANTHROPIC_API_KEY=your_key_here\n")
    else:
        print("  ✓  API key detected\n")
    print("  Starting server at http://localhost:5000\n")
    app.run(debug=True, host="0.0.0.0", port=5000)
