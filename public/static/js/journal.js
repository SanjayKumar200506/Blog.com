function countCommentWords(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
}

function escapeCommentHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}

function formatLocalTimes(root = document) {
    root.querySelectorAll("time.local-time").forEach((el) => {
        const iso = el.getAttribute("datetime");
        if (!iso) return;
        const dt = new Date(iso);
        if (!Number.isNaN(dt.getTime())) {
            el.textContent = dt.toLocaleString("en-IN", {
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
    });
}

document.addEventListener("DOMContentLoaded", () => {
    formatLocalTimes();

    const deleteJournalBtn = document.getElementById("deleteJournalBtn");
    if (deleteJournalBtn) {
        deleteJournalBtn.addEventListener("click", async (e) => {
            const id = e.currentTarget.dataset.id;
            if (!confirm("Delete this journal entry?")) return;
            const res = await fetch(`/api/journals/${id}`, { method: "DELETE" });
            if (res.ok) window.location.href = "/";
        });
    }

    const commentForm = document.getElementById("commentForm");
    const commentInput = document.getElementById("commentInput");
    const wordCounter = document.getElementById("commentWordCounter");
    const submitBtn = document.getElementById("submitCommentBtn");
    const commentMsg = document.getElementById("commentMsg");
    const commentsList = document.getElementById("commentsList");
    const commentCountVal = document.getElementById("commentCountVal");

    function showCommentMsg(text, kind) {
        commentMsg.textContent = text;
        commentMsg.className = `alert alert-${kind}`;
    }

    function updateWordCounter() {
        const words = countCommentWords(commentInput.value);
        wordCounter.textContent = `${words} / 1000 words`;
        const isOver = words > 1000;
        wordCounter.classList.toggle("word-counter-over", isOver);
        submitBtn.disabled = isOver;
    }

    if (commentInput) {
        commentInput.addEventListener("input", () => {
            commentMsg.className = "alert hidden";
            updateWordCounter();
        });
        updateWordCounter();
    }

    async function handleDeleteComment(btn) {
        const commentId = btn.dataset.commentId;
        if (!confirm("Delete this comment?")) return;
        const res = await fetch(`/api/comments/${commentId}`, { method: "DELETE" });
        const data = await res.json();
        if (!res.ok || !data.ok) {
            showCommentMsg(data.error || "Could not delete comment.", "error");
            return;
        }
        const item = btn.closest(".comment-item");
        if (item) item.remove();
        const nextCount = Math.max(0, Number(commentCountVal.textContent) - 1);
        commentCountVal.textContent = String(nextCount);
        if (nextCount === 0) {
            commentsList.innerHTML = `<p class="muted" id="noCommentsMsg" style="margin: 0;">No comments yet. Share your thoughts on this journal (up to 1000 words)!</p>`;
        }
    }

    document.querySelectorAll(".delete-comment-btn").forEach((btn) => {
        btn.addEventListener("click", () => handleDeleteComment(btn));
    });

    if (commentForm) {
        commentForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            commentMsg.className = "alert hidden";
            const comment_text = commentInput.value.trim();
            const words = countCommentWords(comment_text);

            if (!comment_text) {
                showCommentMsg("Please write a comment before posting.", "error");
                return;
            }
            if (words > 1000) {
                showCommentMsg(`Comments cannot exceed 1000 words (yours has ${words} words).`, "error");
                return;
            }

            submitBtn.disabled = true;
            const journalId = commentForm.dataset.journalId;
            try {
                const res = await fetch(`/api/journals/${journalId}/comments`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ comment_text }),
                });
                const data = await res.json();
                if (!res.ok || !data.ok) {
                    showCommentMsg(data.error || "Could not post comment.", "error");
                    submitBtn.disabled = false;
                    return;
                }

                const emptyMsg = document.getElementById("noCommentsMsg");
                if (emptyMsg) emptyMsg.remove();

                const c = data.comment;
                const itemEl = document.createElement("div");
                itemEl.className = "comment-item";
                itemEl.dataset.commentId = String(c.id);
                itemEl.innerHTML = `
                    <div class="comment-header">
                        <div>
                            <strong>${escapeCommentHtml(c.author_name)}</strong>
                            <span class="muted">(${escapeCommentHtml(c.author_email)})</span> &middot;
                            <time class="local-time muted" datetime="${escapeCommentHtml(c.created_at)}">${escapeCommentHtml(c.created_at)}</time> &middot;
                            <span class="badge">${Number(c.word_count)} words</span>
                        </div>
                        <button class="btn btn-danger delete-comment-btn" data-comment-id="${Number(c.id)}" type="button" style="padding: 4px 10px; font-size: 0.8rem;">Delete</button>
                    </div>
                    <div class="comment-body">${escapeCommentHtml(c.comment_text)}</div>
                `;
                commentsList.appendChild(itemEl);
                formatLocalTimes(itemEl);

                const delBtn = itemEl.querySelector(".delete-comment-btn");
                if (delBtn) {
                    delBtn.addEventListener("click", () => handleDeleteComment(delBtn));
                }

                commentInput.value = "";
                updateWordCounter();
                commentCountVal.textContent = String(Number(commentCountVal.textContent) + 1);
                showCommentMsg("Comment posted!", "success");
            } catch (_err) {
                showCommentMsg("Network error while posting comment.", "error");
                submitBtn.disabled = false;
            }
        });
    }
});
