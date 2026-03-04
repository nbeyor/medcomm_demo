# ClearView MLR

**Pre-MLR Content Intelligence for Medical Communications**

ClearView MLR is a demo application that helps medical communications teams pre-screen pharmaceutical content before formal MLR (Medical, Legal, Regulatory) review. It uses AI to flag compliance issues, verify claims against published literature, and check content against client-specific standards.

## Quick Start

```bash
# 1. Install dependencies
pip install -r requirements.txt

# 2. Set your Anthropic API key
export ANTHROPIC_API_KEY=your_key_here

# 3. Run the app
python app.py
```

Open **http://localhost:5000** in your browser.

## How It Works

1. **Select a client profile** — Each client has specific MLR standards (tone, claim rules, formatting requirements) defined in markdown files under `clients/`
2. **Select or paste content** — Choose from 5 sample content pieces or paste your own
3. **Run MLR Review** — The agent:
   - Extracts medical/scientific claims from the content
   - Searches PubMed for supporting evidence
   - Analyzes the content against client-specific MLR rules
   - Returns a readiness score, flagged issues with severity ratings, and annotated citations

## Sample Content

| # | Content Type | Therapeutic Area | Client | Planted Issues |
|---|-------------|-----------------|--------|----------------|
| 1 | HCP Email | NSCLC (Oncology) | Apex Therapeutics | Superlative claims, missing ISI, urgency language |
| 2 | Patient Brochure | Hypercholesterolemia | Cardium Health | Technical jargon, patient testimonials, "revolutionary" claim |
| 3 | Sales Aid | NSCLC (Oncology) | Apex Therapeutics | Cross-trial comparison, outdated reference, missing fair balance |
| 4 | Journal Ad | ASCVD (Cardiology) | Cardium Health | Off-label implication, minimized safety, missing limitations |
| 5 | Conference Deck | NSCLC (Oncology) | Apex Therapeutics | Cherry-picked subgroups, promotional tone, missing disclosures |

## Project Structure

```
├── app.py              # Flask application
├── clients/            # Client-specific MLR standards (.md)
├── content/            # Sample content pieces (.md)
├── static/             # CSS and JavaScript
├── templates/          # HTML template
└── requirements.txt    # Python dependencies
```

## Tech Stack

- **Backend:** Python / Flask
- **LLM:** Anthropic Claude API
- **Citations:** NCBI PubMed E-utilities (real publication search)
- **Frontend:** Vanilla HTML/CSS/JS

## Note

This is a demonstration tool. It is not a substitute for formal MLR review by qualified medical, legal, and regulatory professionals.
