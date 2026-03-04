/* ClearView MLR — Frontend Logic */

document.addEventListener("DOMContentLoaded", () => {
    loadClients();
    loadContent();

    document.getElementById("client-select").addEventListener("change", updateReviewButton);
    document.getElementById("content-select").addEventListener("change", onContentSelect);
    document.getElementById("content-editor").addEventListener("input", onEditorInput);
    document.getElementById("review-btn").addEventListener("click", runReview);
    document.getElementById("close-results").addEventListener("click", closeResults);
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
        const items = await resp.json();
        const select = document.getElementById("content-select");
        items.forEach(item => {
            const opt = document.createElement("option");
            opt.value = item.filename;
            opt.textContent = item.name;
            select.appendChild(opt);
        });
    } catch (e) {
        showError("Failed to load sample content");
    }
}


async function onContentSelect() {
    const filename = document.getElementById("content-select").value;
    if (!filename) return;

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
    document.getElementById("summary-section").innerHTML = `<p>${escapeHtml(data.summary || "")}</p>`;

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
    const circumference = 2 * Math.PI * 34;
    const offset = circumference - (score / 100) * circumference;

    section.innerHTML = `
        <div class="score-ring">
            <svg width="80" height="80" viewBox="0 0 80 80">
                <circle cx="40" cy="40" r="34" fill="none" stroke="var(--gray-200)" stroke-width="6"/>
                <circle cx="40" cy="40" r="34" fill="none" stroke="${color}" stroke-width="6"
                    stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"
                    stroke-linecap="round"/>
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

    issues.forEach((issue, idx) => {
        html += `
            <div class="issue-card" onclick="toggleIssue(this)">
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
        html += `<p style="color: var(--green); font-size: 14px;">No issues found — content appears MLR-ready.</p>`;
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
