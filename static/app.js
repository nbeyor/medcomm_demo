/* ClearView MLR — Frontend Logic */

let contentItems = []; // Store content list for client matching

document.addEventListener("DOMContentLoaded", () => {
    loadClients();
    loadContent();

    document.getElementById("client-select").addEventListener("change", onClientSelect);
    document.getElementById("content-select").addEventListener("change", onContentSelect);
    document.getElementById("content-editor").addEventListener("input", onEditorInput);
    document.getElementById("review-btn").addEventListener("click", runReview);
    document.getElementById("close-results").addEventListener("click", closeResults);

    const header = document.getElementById("standards-header");
    if (header) {
        header.addEventListener("click", toggleStandards);
    }
});


async function loadClients() {
    try {
        const resp = await fetch("/api/clients");
        const clients = await resp.json();
        const select = document.getElementById("client-select");
        clients.forEach(c => {
            const opt = document.createElement("option");
            opt.value = c.id;
            opt.textContent = c.name;
            select.appendChild(opt);
        });
    } catch (e) {
        showError("Failed to load client profiles");
    }
}


async function loadContent() {
    try {
        const resp = await fetch("/api/content");
        contentItems = await resp.json();
        const select = document.getElementById("content-select");
        contentItems.forEach(item => {
            const opt = document.createElement("option");
            opt.value = item.filename;
            opt.textContent = item.name;
            opt.dataset.clientId = item.client_id || "";
            select.appendChild(opt);
        });
    } catch (e) {
        showError("Failed to load sample content");
    }
}


async function onClientSelect() {
    const clientId = document.getElementById("client-select").value;
    updateReviewButton();

    if (!clientId) {
        document.getElementById("standards-placeholder").style.display = "flex";
        document.getElementById("standards-content").style.display = "none";
        return;
    }

    try {
        const resp = await fetch(`/api/clients/${clientId}`);
        const data = await resp.json();
        renderStandardsPanel(data.content);
    } catch (e) {
        showError("Failed to load client standards");
    }
}


function renderStandardsPanel(markdown) {
    document.getElementById("standards-placeholder").style.display = "none";
    document.getElementById("standards-content").style.display = "block";

    // Parse markdown to extract key info
    const lines = markdown.split("\n");
    const info = parseClientMarkdown(lines);

    // Title
    document.getElementById("standards-title").textContent = info.title || "Client Standards";

    // Summary chips
    let chipsHtml = "";
    if (info.brand) {
        chipsHtml += `<span class="standards-chip chip-brand">${escapeHtml(info.brand)}</span>`;
    }
    if (info.indication) {
        chipsHtml += `<span class="standards-chip chip-indication">${escapeHtml(info.indication)}</span>`;
    }
    info.prohibitedTerms.forEach(term => {
        chipsHtml += `<span class="standards-chip chip-warning">${escapeHtml(term)}</span>`;
    });
    document.getElementById("standards-summary").innerHTML = chipsHtml;

    // Details sections
    let detailsHtml = "";
    info.sections.forEach(section => {
        detailsHtml += `<div class="standards-section">`;
        detailsHtml += `<h4>${escapeHtml(section.title)}</h4>`;
        detailsHtml += `<ul>`;
        section.items.forEach(item => {
            detailsHtml += `<li>${escapeHtml(item)}</li>`;
        });
        detailsHtml += `</ul></div>`;
    });
    document.getElementById("standards-details").innerHTML = detailsHtml;
    document.getElementById("standards-details").classList.remove("collapsed");
    document.getElementById("standards-toggle").classList.remove("collapsed");
}


function parseClientMarkdown(lines) {
    const info = {
        title: "",
        brand: "",
        indication: "",
        prohibitedTerms: [],
        sections: [],
    };

    let currentSection = null;
    let inProhibited = false;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();

        // Title (first H1)
        if (line.startsWith("# ") && !info.title) {
            info.title = line.replace(/^#\s+/, "");
            continue;
        }

        // Brand name
        if (line.match(/\*\*Brand.*?:\*\*/i) || line.match(/^- \*\*Brand/i)) {
            const match = line.match(/:\*\*\s*(.+)/);
            if (match) info.brand = match[1].trim();
            continue;
        }

        // Drug class
        if (line.match(/\*\*Drug Class.*?:\*\*/i) || line.match(/^- \*\*Drug Class/i)) {
            const match = line.match(/:\*\*\s*(.+)/);
            if (match) {
                const cls = match[1].trim();
                if (cls.length < 80) info.indication = cls;
            }
            continue;
        }

        // Approved indication
        if (line.match(/\*\*Approved Indication.*?:\*\*/i)) {
            const match = line.match(/:\*\*\s*(.+)/);
            if (match) info.indication = match[1].trim().substring(0, 100);
            continue;
        }

        // Prohibited terms
        if (line.match(/prohibited|avoid.*terms|never use/i) && line.match(/:/)) {
            inProhibited = true;
            // Check for inline list
            const afterColon = line.split(":").slice(1).join(":").trim();
            if (afterColon) {
                const terms = afterColon.replace(/["""]/g, "").split(/,|;/).map(t => t.trim()).filter(t => t.length > 0 && t.length < 30);
                info.prohibitedTerms.push(...terms.slice(0, 6));
                inProhibited = false;
            }
            continue;
        }

        if (inProhibited && line.startsWith("-")) {
            const terms = line.replace(/^-\s*/, "").replace(/["""]/g, "").split(/,/).map(t => t.trim()).filter(t => t.length > 0 && t.length < 30);
            info.prohibitedTerms.push(...terms.slice(0, 3));
            if (info.prohibitedTerms.length >= 6) inProhibited = false;
            continue;
        }

        if (inProhibited && line === "") {
            inProhibited = false;
        }

        // H2 sections
        if (line.startsWith("## ")) {
            currentSection = {
                title: line.replace(/^##\s+/, ""),
                items: [],
            };
            info.sections.push(currentSection);
            continue;
        }

        // Bullet items under sections
        if (currentSection && line.startsWith("- ") && line.length > 5) {
            const item = line.replace(/^-\s+/, "").replace(/\*\*/g, "");
            if (item.length < 200) {
                currentSection.items.push(item);
            }
        }
    }

    // Limit to most important sections (first 4 with content)
    info.sections = info.sections.filter(s => s.items.length > 0).slice(0, 4);
    // Limit items per section
    info.sections.forEach(s => { s.items = s.items.slice(0, 5); });
    // Limit prohibited terms
    info.prohibitedTerms = info.prohibitedTerms.slice(0, 6);

    return info;
}


function toggleStandards() {
    const details = document.getElementById("standards-details");
    const toggle = document.getElementById("standards-toggle");
    details.classList.toggle("collapsed");
    toggle.classList.toggle("collapsed");
}


async function onContentSelect() {
    const select = document.getElementById("content-select");
    const filename = select.value;
    if (!filename) return;

    // Auto-select the matching client
    const selectedOption = select.options[select.selectedIndex];
    const clientId = selectedOption.dataset.clientId;
    if (clientId) {
        const clientSelect = document.getElementById("client-select");
        if (clientSelect.value !== clientId) {
            clientSelect.value = clientId;
            // Trigger the client select handler to load standards
            onClientSelect();
        }
    }

    try {
        const resp = await fetch(`/api/content/${filename}`);
        const data = await resp.json();
        document.getElementById("content-editor").value = data.content;
        updateCharCount();
        updateReviewButton();
    } catch (e) {
        showError("Failed to load content file");
    }
}


function onEditorInput() {
    updateCharCount();
    updateReviewButton();
}


function updateCharCount() {
    const text = document.getElementById("content-editor").value;
    const count = text.length;
    document.getElementById("char-count").textContent = count > 0 ? `${count.toLocaleString()} chars` : "";
}


function updateReviewButton() {
    const client = document.getElementById("client-select").value;
    const content = document.getElementById("content-editor").value.trim();
    document.getElementById("review-btn").disabled = !client || !content;
}


async function runReview() {
    const client = document.getElementById("client-select").value;
    const content = document.getElementById("content-editor").value.trim();

    if (!client || !content) return;

    const btn = document.getElementById("review-btn");
    const btnText = btn.querySelector(".btn-text");
    const btnLoading = btn.querySelector(".btn-loading");

    // Show loading state
    btn.disabled = true;
    btnText.style.display = "none";
    btnLoading.style.display = "flex";

    try {
        const resp = await fetch("/api/review", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ client, content }),
        });

        const data = await resp.json();

        if (data.error) {
            showError(data.error);
            return;
        }

        renderResults(data);
    } catch (e) {
        showError("Review request failed. Check that the server is running.");
    } finally {
        btn.disabled = false;
        btnText.style.display = "inline";
        btnLoading.style.display = "none";
        updateReviewButton();
    }
}


function renderResults(data) {
    const panels = document.querySelector(".panels");
    panels.classList.add("has-results");

    const resultsPanel = document.getElementById("results-panel");
    resultsPanel.style.display = "flex";

    // Score
    renderScore(data.score || 0);

    // Summary
    let summaryHtml = `<p>${escapeHtml(data.summary || "")}</p>`;
    if (data.strengths && data.strengths.length > 0) {
        summaryHtml += `<div class="strengths-list"><strong>Strengths:</strong><ul>`;
        data.strengths.forEach(s => { summaryHtml += `<li>${escapeHtml(s)}</li>`; });
        summaryHtml += `</ul></div>`;
    }
    document.getElementById("summary-section").innerHTML = summaryHtml;

    // Issues
    renderIssues(data.issues || []);

    // Annotations
    renderAnnotations(data.annotations || []);

    // Scroll results into view
    resultsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}


function renderScore(score) {
    const section = document.getElementById("score-section");
    const color = score >= 70 ? "var(--green)" : score >= 40 ? "var(--amber)" : "var(--red)";
    const label = score >= 70 ? "Good" : score >= 40 ? "Needs Work" : "Major Issues";
    const circumference = 2 * Math.PI * 40;
    const offset = circumference - (score / 100) * circumference;
    const glowColor = score >= 70 ? "rgba(22,163,74,0.2)" : score >= 40 ? "rgba(217,119,6,0.2)" : "rgba(220,38,38,0.2)";

    section.innerHTML = `
        <div class="score-ring" style="--score-glow: ${glowColor}">
            <svg width="96" height="96" viewBox="0 0 96 96">
                <circle cx="48" cy="48" r="40" fill="none" stroke="var(--gray-100)" stroke-width="7"/>
                <circle cx="48" cy="48" r="40" fill="none" stroke="${color}" stroke-width="7"
                    stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"
                    stroke-linecap="round" style="transition: stroke-dashoffset 0.8s ease;"/>
            </svg>
            <div class="score-value" style="color:${color}">${score}</div>
        </div>
        <div class="score-label">
            <strong>${label}</strong>
            MLR Readiness Score (out of 100)
        </div>
    `;
}


function renderIssues(issues) {
    const section = document.getElementById("issues-section");

    const highCount = issues.filter(i => i.severity === "HIGH").length;
    const medCount = issues.filter(i => i.severity === "MEDIUM").length;
    const lowCount = issues.filter(i => i.severity === "LOW").length;

    let html = `<h3>Issues Found (${issues.length})</h3>`;

    if (issues.length > 0) {
        html += `<div class="issue-summary">`;
        if (highCount > 0) html += `<span class="issue-count-badge"><span class="severity-badge severity-HIGH">HIGH</span> ${highCount}</span>`;
        if (medCount > 0) html += `<span class="issue-count-badge"><span class="severity-badge severity-MEDIUM">MEDIUM</span> ${medCount}</span>`;
        if (lowCount > 0) html += `<span class="issue-count-badge"><span class="severity-badge severity-LOW">LOW</span> ${lowCount}</span>`;
        html += `</div>`;
    }

    issues.forEach((issue) => {
        const severityClass = `severity-border-${issue.severity}`;
        html += `
            <div class="issue-card ${severityClass}" onclick="toggleIssue(this)">
                <div class="issue-header">
                    <span class="severity-badge severity-${issue.severity}">${issue.severity}</span>
                    <span class="category-tag">${escapeHtml(issue.category || "")}</span>
                    <span class="issue-title">${escapeHtml(truncate(issue.flagged_text || issue.description || "", 80))}</span>
                    <span class="issue-chevron">&#9654;</span>
                </div>
                <div class="issue-body">
                    ${issue.flagged_text ? `
                        <div class="issue-field">
                            <div class="issue-field-label">Flagged Text</div>
                            <div class="flagged-text">${escapeHtml(issue.flagged_text)}</div>
                        </div>
                    ` : ""}
                    <div class="issue-field">
                        <div class="issue-field-label">Issue</div>
                        <p>${escapeHtml(issue.description || "")}</p>
                    </div>
                    ${issue.suggestion ? `
                        <div class="issue-field">
                            <div class="issue-field-label">Suggested Fix</div>
                            <div class="suggestion-text">${escapeHtml(issue.suggestion)}</div>
                        </div>
                    ` : ""}
                </div>
            </div>
        `;
    });

    if (issues.length === 0) {
        html += `<p style="color: var(--green); font-size: 14px; padding: 12px 0;">No issues found — content appears MLR-ready.</p>`;
    }

    section.innerHTML = html;
}


function renderAnnotations(annotations) {
    const section = document.getElementById("annotations-section");

    if (!annotations || annotations.length === 0) {
        section.innerHTML = "";
        return;
    }

    let html = `<h3>Claim Annotations (${annotations.length})</h3>`;

    annotations.forEach(ann => {
        const statusClass = `status-${(ann.status || "").replace(/ /g, "_")}`;
        html += `
            <div class="annotation-card">
                <div class="annotation-claim">"${escapeHtml(ann.claim_text || "")}"</div>
                <span class="annotation-status ${statusClass}">${escapeHtml(ann.status || "UNKNOWN")}</span>
        `;

        if (ann.pubmed_citations && ann.pubmed_citations.length > 0) {
            ann.pubmed_citations.forEach(cite => {
                const url = `https://pubmed.ncbi.nlm.nih.gov/${cite.pmid}/`;
                html += `
                    <div class="citation-item">
                        <a href="${url}" target="_blank" rel="noopener">PMID ${escapeHtml(cite.pmid)}</a>:
                        ${escapeHtml(cite.title || "")}
                        <br>${escapeHtml(cite.authors || "")}. <em>${escapeHtml(cite.journal || "")}</em>. ${escapeHtml(cite.year || "")}
                    </div>
                `;
            });
        }

        if (ann.note) {
            html += `<div class="annotation-note">${escapeHtml(ann.note)}</div>`;
        }

        html += `</div>`;
    });

    section.innerHTML = html;
}


function toggleIssue(card) {
    card.classList.toggle("open");
}


function closeResults() {
    document.getElementById("results-panel").style.display = "none";
    document.querySelector(".panels").classList.remove("has-results");
}


function showError(msg) {
    const banner = document.getElementById("error-banner");
    document.getElementById("error-text").textContent = msg;
    banner.style.display = "flex";
    setTimeout(() => { banner.style.display = "none"; }, 8000);
}


function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}


function truncate(text, maxLen) {
    if (text.length <= maxLen) return text;
    return text.substring(0, maxLen) + "...";
}
