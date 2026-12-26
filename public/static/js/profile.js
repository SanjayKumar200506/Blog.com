document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("time.local-time").forEach((el) => {
        const dt = new Date(el.getAttribute("datetime"));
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

    const form = document.getElementById("editMyNameForm");
    const msgBox = document.getElementById("profileMsg");
    const newNameInput = document.getElementById("myNewName");

    function showMsg(text, kind) {
        msgBox.textContent = text;
        msgBox.className = `alert alert-${kind}`;
    }

    if (form) {
        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const display_name = newNameInput.value.trim();
            if (!display_name) {
                showMsg("Please enter a valid name.", "error");
                return;
            }

            const res = await fetch("/api/profile/name", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ display_name }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) {
                showMsg(data.error || "Could not update your name.", "error");
                return;
            }
            showMsg(data.message, "success");
            setTimeout(() => window.location.reload(), 900);
        });
    }
});
