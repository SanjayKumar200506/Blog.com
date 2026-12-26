document.addEventListener("DOMContentLoaded", () => {
    const msg = document.getElementById("accessMsg");
    const grantForm = document.getElementById("grantAccessForm");

    function showMsg(text, kind) {
        msg.textContent = text;
        msg.className = `alert alert-${kind}`;
    }

    if (grantForm) {
        grantForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const display_name = document.getElementById("grantName").value.trim();
            const email = document.getElementById("grantEmail").value.trim();

            const res = await fetch("/api/access/grant", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, display_name }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) {
                showMsg(data.error || "Could not grant access.", "error");
                return;
            }
            showMsg(data.message, "success");
            setTimeout(() => window.location.reload(), 600);
        });
    }

    document.querySelectorAll(".approve-req-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const res = await fetch(`/api/access-requests/${btn.dataset.id}/approve`, {
                method: "POST",
            });
            const data = await res.json();
            if (!res.ok || !data.ok) {
                showMsg(data.error || "Failed to approve request.", "error");
                return;
            }
            showMsg(data.message, "success");
            setTimeout(() => window.location.reload(), 500);
        });
    });

    document.querySelectorAll(".deny-req-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            if (!confirm("Deny this access request?")) return;
            const res = await fetch(`/api/access-requests/${btn.dataset.id}/deny`, {
                method: "POST",
            });
            if (res.ok) window.location.reload();
        });
    });

    document.querySelectorAll(".edit-member-name-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const currentName = btn.dataset.name || "";
            const nextName = prompt("Enter the new name (also updates their login password):", currentName);
            if (nextName === null) return;
            const trimmed = nextName.trim();
            if (!trimmed) {
                showMsg("Name cannot be empty.", "error");
                return;
            }
            const res = await fetch(`/api/users/${btn.dataset.id}/name`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ display_name: trimmed }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) {
                showMsg(data.error || "Could not update name.", "error");
                return;
            }
            showMsg(data.message, "success");
            setTimeout(() => window.location.reload(), 600);
        });
    });

    document.querySelectorAll(".revoke-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            if (!confirm("Revoke access for this member?")) return;
            const res = await fetch(`/api/access/${btn.dataset.id}`, { method: "DELETE" });
            if (res.ok) window.location.reload();
        });
    });
});
