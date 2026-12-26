function formatIndianTime(iso) {
    if (!iso) return "";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
    });
}

function formatLocalTimes(root = document) {
    root.querySelectorAll("time.local-time").forEach((el) => {
        const iso = el.getAttribute("datetime");
        if (!iso) return;
        el.textContent = formatIndianTime(iso);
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
        const flairText = escapeHtml(j.flair || "General");
        return `
            <article class="card journal-card journal-card-compact">
                <div class="journal-card-header" style="margin-bottom: 0;">
                    <div>
                        <h2 class="journal-title" style="font-size: 1.28rem;">
                            <a href="/journal/${j.id}">${escapeHtml(j.journal_name)}</a>
                        </h2>
                        <div class="journal-meta">
                            By <strong>${escapeHtml(j.author_name)}</strong> &middot;
                            Uploaded <time class="local-time" datetime="${escapeHtml(j.created_at)}">${escapeHtml(formatIndianTime(j.created_at))}</time>
                            <span class="flair-badge">${flairText}</span>
                        </div>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                        ${badge}
                        <a class="btn" href="/journal/${j.id}#comments">Comments (${Number(j.comment_count || 0)})</a>
                        <a class="btn btn-primary" href="/journal/${j.id}">Read</a>
                    </div>
                </div>
            </article>
        `;
    }).join("");

    formatLocalTimes(container);
}

document.addEventListener("DOMContentLoaded", () => {
    formatLocalTimes();

    const searchInput = document.getElementById("journalSearchInput");
    const searchFilterBy = document.getElementById("searchFilterBy");
    const searchForm = document.getElementById("searchForm");
    const clearBtn = document.getElementById("clearSearchBtn");
    let debounceTimer = null;

    async function runSearch() {
        const q = searchInput.value.trim();
        const by = searchFilterBy ? searchFilterBy.value : "all";
        clearBtn.classList.toggle("hidden", !q);
        const res = await fetch(`/api/journals?q=${encodeURIComponent(q)}&by=${encodeURIComponent(by)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.ok) {
            renderJournals(data.journals, q);
        }
    }

    searchInput.addEventListener("input", () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => runSearch(), 180);
    });

    if (searchFilterBy) {
        searchFilterBy.addEventListener("change", () => runSearch());
    }

    searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        runSearch();
    });

    clearBtn.addEventListener("click", () => {
        searchInput.value = "";
        runSearch();
        searchInput.focus();
    });
});
