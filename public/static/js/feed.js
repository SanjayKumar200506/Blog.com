function formatLocalTimes(root = document) {
    root.querySelectorAll("time.local-time").forEach((el) => {
        const iso = el.getAttribute("datetime");
        if (!iso) return;
        const dt = new Date(iso);
        if (!Number.isNaN(dt.getTime())) {
            el.textContent = dt.toLocaleString();
        }
    });
}

function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}

function renderJournals(journals, query) {
    const container = document.getElementById("journalsList");
    if (!journals.length) {
        const msg = query
            ? `No journals matched "${escapeHtml(query)}".`
            : "No journals posted yet. Click <strong>Write as Admin</strong> to share the first entry!";
        container.innerHTML = `<div class="card"><p class="muted" style="margin:0;">${msg}</p></div>`;
        return;
    }

    container.innerHTML = journals.map((j) => {
        const badge = j.written_as_admin ? `<span class="badge">Admin</span>` : "";
        const weight = j.is_bold_default ? "bold" : "normal";
        return `
            <article class="card journal-card">
                <div class="journal-card-header">
                    <div>
                        <h2 class="journal-title">
                            <a href="/journal/${j.id}">${escapeHtml(j.journal_name)}</a>
                        </h2>
                        <div class="journal-meta">
                            By <strong>${escapeHtml(j.author_name)}</strong> (${escapeHtml(j.author_email)}) &middot;
                            <time class="local-time" datetime="${escapeHtml(j.created_at)}">${escapeHtml(j.created_at)}</time>
                        </div>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center;">
                        ${badge}
                        <a class="btn" href="/journal/${j.id}#comments">Comments (${Number(j.comment_count || 0)})</a>
                        <a class="btn" href="/write/${j.id}">Edit</a>
                    </div>
                </div>
                <div class="journal-paper" style="
                    font-family: ${escapeHtml(j.font_family)};
                    font-size: ${Number(j.font_size)}px;
                    text-align: ${escapeHtml(j.text_align || "left")};
                    line-height: ${Number(j.line_spacing)};
                    letter-spacing: ${Number(j.letter_spacing)}px;
                    color: ${escapeHtml(j.text_color)};
                    background-color: ${escapeHtml(j.bg_color)};
                    font-weight: ${weight};
                ">${j.content_html}</div>
            </article>
        `;
    }).join("");

    formatLocalTimes(container);
}

document.addEventListener("DOMContentLoaded", () => {
    formatLocalTimes();

    const searchInput = document.getElementById("journalSearchInput");
    const searchForm = document.getElementById("searchForm");
    const clearBtn = document.getElementById("clearSearchBtn");
    let debounceTimer = null;

    async function runSearch(q) {
        clearBtn.classList.toggle("hidden", !q);
        const res = await fetch(`/api/journals?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.ok) {
            renderJournals(data.journals, q);
        }
    }

    searchInput.addEventListener("input", () => {
        const q = searchInput.value.trim();
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => runSearch(q), 180);
    });

    searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        runSearch(searchInput.value.trim());
    });

    clearBtn.addEventListener("click", () => {
        searchInput.value = "";
        runSearch("");
        searchInput.focus();
    });
});
