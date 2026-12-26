document.addEventListener("DOMContentLoaded", () => {
    const msgBox = document.getElementById("authMessage");
    const bootstrapForm = document.getElementById("bootstrapForm");
    const enterForm = document.getElementById("enterEmailForm");
    const enterEmailInput = document.getElementById("enterEmail");
    const enterNameInput = document.getElementById("enterName");
    const toggleEnterName = document.getElementById("toggleEnterName");

    const modalBackdrop = document.getElementById("requestModalBackdrop");
    const closeModalBtn = document.getElementById("closeModalBtn");
    const cancelModalBtn = document.getElementById("cancelModalBtn");
    const modalMessage = document.getElementById("modalMessage");
    const modalSubtitle = document.getElementById("modalSubtitle");
    const requestAccessForm = document.getElementById("requestAccessForm");
    const reqNameInput = document.getElementById("reqName");
    const reqEmailInput = document.getElementById("reqEmail");

    function showMessage(text, kind) {
        msgBox.textContent = text;
        msgBox.className = `alert alert-${kind}`;
    }

    function showModalMessage(text, kind) {
        modalMessage.textContent = text;
        modalMessage.className = `alert alert-${kind}`;
    }

    function openRequestModal(email, name, requestStatus) {
        reqEmailInput.value = email || "";
        reqNameInput.value = name || "";
        modalMessage.className = "alert hidden";
        if (requestStatus === "pending") {
            modalSubtitle.textContent =
                "Your access request is currently pending owner approval. You can update your name or re-send below.";
        } else {
            modalSubtitle.textContent =
                "This email is not registered yet. Enter your name and email ID to request access.";
        }
        modalBackdrop.classList.remove("hidden");
        if (reqNameInput.value) {
            reqNameInput.select();
        } else {
            reqNameInput.focus();
        }
    }

    function closeRequestModal() {
        modalBackdrop.classList.add("hidden");
    }

    if (toggleEnterName && enterNameInput) {
        toggleEnterName.addEventListener("change", () => {
            enterNameInput.type = toggleEnterName.checked ? "text" : "password";
        });
    }

    if (closeModalBtn) closeModalBtn.addEventListener("click", closeRequestModal);
    if (cancelModalBtn) cancelModalBtn.addEventListener("click", closeRequestModal);
    if (modalBackdrop) {
        modalBackdrop.addEventListener("click", (e) => {
            if (e.target === modalBackdrop) closeRequestModal();
        });
    }

    if (bootstrapForm) {
        bootstrapForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const display_name = document.getElementById("bootstrapName").value.trim();
            const email = document.getElementById("bootstrapEmail").value.trim();

            const res = await fetch("/api/auth/bootstrap", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, display_name }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) {
                showMessage(data.error || "Could not initialize owner account.", "error");
                return;
            }
            window.location.href = data.redirect || "/";
        });
    }

    if (enterForm) {
        enterForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            msgBox.className = "alert hidden";
            const email = enterEmailInput.value.trim();
            const name = enterNameInput ? enterNameInput.value.trim() : "";

            const res = await fetch("/api/auth/enter", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email, name }),
            });
            const data = await res.json();
            if (res.ok && data.ok) {
                window.location.href = data.redirect || "/";
                return;
            }

            if (data.registered === false) {
                openRequestModal(data.email || email, data.name || name, data.request_status);
                return;
            }
            showMessage(data.error || "Could not enter blog.", "error");
        });
    }

    if (requestAccessForm) {
        requestAccessForm.addEventListener("submit", async (e) => {
            e.preventDefault();
            const name = reqNameInput.value.trim();
            const email = reqEmailInput.value.trim();

            const res = await fetch("/api/access-requests", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, email }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) {
                showModalMessage(data.error || "Could not send access request.", "error");
                return;
            }
            showModalMessage(data.message, "success");
            if (data.already_approved && enterEmailInput) {
                enterEmailInput.value = email;
                if (enterNameInput) enterNameInput.value = name;
            }
        });
    }
});
