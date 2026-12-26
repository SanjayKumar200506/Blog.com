document.addEventListener("DOMContentLoaded", () => {
    const editor = document.getElementById("notepadEditor");
    const journalNameInput = document.getElementById("journalNameInput");
    const journalFlairInput = document.getElementById("journalFlairInput");
    const windowTitleText = document.getElementById("windowTitleText");
    const boldBtn = document.getElementById("boldBtn");
    const italicBtn = document.getElementById("italicBtn");
    const underlineBtn = document.getElementById("underlineBtn");
    const strikeBtn = document.getElementById("strikeBtn");
    const blockStyleSelect = document.getElementById("blockStyleSelect");
    const fontFamilySelect = document.getElementById("fontFamilySelect");
    const fontSizeSelect = document.getElementById("fontSizeSelect");
    const textAlignSelect = document.getElementById("textAlignSelect");
    const lineSpacingSelect = document.getElementById("lineSpacingSelect");
    const letterSpacingSelect = document.getElementById("letterSpacingSelect");
    const textColorInput = document.getElementById("textColorInput");
    const highlightColorInput = document.getElementById("highlightColorInput");
    const applyHighlightBtn = document.getElementById("applyHighlightBtn");
    const bgColorInput = document.getElementById("bgColorInput");
    const publishBtn = document.getElementById("publishBtn");
    const toast = document.getElementById("npToast");
    const statusBar = document.getElementById("npStatusBar");
    const cursorPosEl = document.getElementById("cursorPos");
    const wordCountEl = document.getElementById("wordCount");
    const charCountEl = document.getElementById("charCount");
    const styleSummaryEl = document.getElementById("styleSummary");

    const journalId = editor.dataset.journalId ? Number(editor.dataset.journalId) : null;
    let isBoldDefault = editor.dataset.boldDefault === "1";
    let wordWrap = true;

    function showToast(msg, kind) {
        toast.textContent = msg;
        toast.className = `np-toast show ${kind}`;
    }

    function hideToast() {
        toast.className = "np-toast";
    }

    function updateWindowTitle() {
        const name = journalNameInput.value.trim() || "Untitled";
        windowTitleText.textContent = `${name} - Notepad`;
        document.title = `${name} - Notepad`;
    }

    function applyBaseEditorStyles() {
        const fontFamily = fontFamilySelect.value || 'Consolas, "Lucida Console", monospace';
        const fontSize = Number(fontSizeSelect.value) || 14;
        const textAlign = textAlignSelect.value || "left";
        const lineSpacing = Number(lineSpacingSelect.value) || 1.5;
        const letterSpacing = Number(letterSpacingSelect.value) || 0;
        const textColor = textColorInput.value || "#000000";
        const bgColor = bgColorInput.value || "#FFFFFF";

        editor.style.fontFamily = fontFamily;
        editor.style.fontSize = `${fontSize}px`;
        editor.style.textAlign = textAlign;
        editor.style.lineHeight = String(lineSpacing);
        editor.style.letterSpacing = `${letterSpacing}px`;
        editor.style.color = textColor;
        editor.style.backgroundColor = bgColor;
        editor.style.fontWeight = isBoldDefault ? "bold" : "normal";
        boldBtn.classList.toggle("active", isBoldDefault);
        styleSummaryEl.textContent = `${fontSize}px · Line ${lineSpacing} · ${textAlign}`;
    }

    function hasEditorSelection() {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
        const range = sel.getRangeAt(0);
        return editor.contains(range.commonAncestorContainer);
    }

    function wrapSelectionWithStyle(styleProp, styleVal) {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
        const range = sel.getRangeAt(0);
        if (!editor.contains(range.commonAncestorContainer)) return false;

        const span = document.createElement("span");
        span.style[styleProp] = styleVal;
        try {
            const fragment = range.extractContents();
            span.appendChild(fragment);
            range.insertNode(span);
            sel.removeAllRanges();
            const nextRange = document.createRange();
            nextRange.selectNodeContents(span);
            sel.addRange(nextRange);
            return true;
        } catch (_err) {
            return false;
        }
    }

    function toggleBold() {
        if (hasEditorSelection()) {
            editor.focus();
            document.execCommand("bold", false, null);
        } else {
            isBoldDefault = !isBoldDefault;
            applyBaseEditorStyles();
            editor.focus();
        }
    }

    function execInlineCommand(cmd) {
        editor.focus();
        document.execCommand(cmd, false, null);
    }

    function transformSelectionCase(mode) {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
            showToast("Select some text first to transform its case.", "error");
            return;
        }
        const range = sel.getRangeAt(0);
        if (!editor.contains(range.commonAncestorContainer)) return;
        const raw = sel.toString();
        let transformed = raw;
        if (mode === "upper") transformed = raw.toUpperCase();
        else if (mode === "lower") transformed = raw.toLowerCase();
        else if (mode === "title") {
            transformed = raw.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        }
        document.execCommand("insertText", false, transformed);
    }

    function updateStatusBar() {
        const text = editor.innerText || "";
        const normalized = text.replace(/\r/g, "");
        const trimmed = normalized.trim();
        const words = trimmed ? trimmed.split(/\s+/).length : 0;
        const chars = normalized.endsWith("\n") ? normalized.length - 1 : normalized.length;

        wordCountEl.textContent = `Words: ${words}`;
        charCountEl.textContent = `Chars: ${Math.max(0, chars)}`;

        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && editor.contains(sel.anchorNode)) {
            try {
                const preRange = document.createRange();
                preRange.selectNodeContents(editor);
                preRange.setEnd(sel.anchorNode, sel.anchorOffset);
                const beforeText = preRange.toString();
                const lines = beforeText.split("\n");
                const ln = lines.length;
                const col = lines[lines.length - 1].length + 1;
                cursorPosEl.textContent = `Ln ${ln}, Col ${col}`;
            } catch (_err) {
                cursorPosEl.textContent = "Ln 1, Col 1";
            }
        }
    }

    // Menu Bar Dropdowns
    const menuItems = document.querySelectorAll(".np-menu-item");
    menuItems.forEach((item) => {
        const trigger = item.querySelector(".np-menu-trigger");
        trigger.addEventListener("click", (e) => {
            e.stopPropagation();
            const wasOpen = item.classList.contains("open");
            menuItems.forEach((m) => m.classList.remove("open"));
            if (!wasOpen) item.classList.add("open");
        });
    });
    document.addEventListener("click", () => {
        menuItems.forEach((m) => m.classList.remove("open"));
    });

    // Formatting Listeners
    journalNameInput.addEventListener("input", updateWindowTitle);
    boldBtn.addEventListener("click", toggleBold);
    italicBtn.addEventListener("click", () => execInlineCommand("italic"));
    underlineBtn.addEventListener("click", () => execInlineCommand("underline"));
    strikeBtn.addEventListener("click", () => execInlineCommand("strikeThrough"));

    blockStyleSelect.addEventListener("change", () => {
        const tag = blockStyleSelect.value;
        if (!tag) return;
        editor.focus();
        document.execCommand("formatBlock", false, tag);
        blockStyleSelect.value = "";
    });

    fontFamilySelect.addEventListener("change", () => {
        if (hasEditorSelection()) {
            wrapSelectionWithStyle("fontFamily", fontFamilySelect.value);
        } else {
            applyBaseEditorStyles();
        }
    });

    fontSizeSelect.addEventListener("change", () => {
        const sz = `${fontSizeSelect.value}px`;
        if (hasEditorSelection()) {
            wrapSelectionWithStyle("fontSize", sz);
        } else {
            applyBaseEditorStyles();
        }
    });

    textAlignSelect.addEventListener("change", applyBaseEditorStyles);
    lineSpacingSelect.addEventListener("change", applyBaseEditorStyles);
    letterSpacingSelect.addEventListener("change", applyBaseEditorStyles);

    textColorInput.addEventListener("input", () => {
        const color = textColorInput.value;
        if (hasEditorSelection()) {
            wrapSelectionWithStyle("color", color);
        } else {
            applyBaseEditorStyles();
        }
    });

    applyHighlightBtn.addEventListener("click", () => {
        if (!hasEditorSelection()) {
            showToast("Select text inside the Notepad to highlight it.", "error");
            return;
        }
        wrapSelectionWithStyle("backgroundColor", highlightColorInput.value);
    });

    bgColorInput.addEventListener("input", applyBaseEditorStyles);

    document.querySelectorAll(".text-swatch").forEach((btn) => {
        btn.addEventListener("click", () => {
            textColorInput.value = btn.dataset.color;
            if (hasEditorSelection()) {
                wrapSelectionWithStyle("color", btn.dataset.color);
            } else {
                applyBaseEditorStyles();
            }
        });
    });

    document.querySelectorAll(".bg-swatch").forEach((btn) => {
        btn.addEventListener("click", () => {
            bgColorInput.value = btn.dataset.color;
            applyBaseEditorStyles();
        });
    });

    // Notepad Tab Key & Keyboard Shortcuts
    editor.addEventListener("keydown", (e) => {
        if (e.key === "Tab") {
            e.preventDefault();
            document.execCommand("insertText", false, "    ");
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
            e.preventDefault();
            toggleBold();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "i") {
            e.preventDefault();
            execInlineCommand("italic");
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "u") {
            e.preventDefault();
            execInlineCommand("underline");
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            publishJournal();
        }
    });

    editor.addEventListener("input", () => {
        hideToast();
        updateStatusBar();
    });
    editor.addEventListener("keyup", updateStatusBar);
    editor.addEventListener("click", updateStatusBar);

    // Menu Actions
    function toggleWordWrap() {
        wordWrap = !wordWrap;
        editor.classList.toggle("no-wrap", !wordWrap);
        document.getElementById("wrapCheck").textContent = wordWrap ? "On" : "Off";
    }

    document.getElementById("toggleWrapBtn").addEventListener("click", toggleWordWrap);
    document.getElementById("menuWrapBtn").addEventListener("click", toggleWordWrap);
    document.getElementById("menuBoldBtn").addEventListener("click", toggleBold);
    document.getElementById("menuItalicBtn").addEventListener("click", () => execInlineCommand("italic"));
    document.getElementById("menuUnderlineBtn").addEventListener("click", () => execInlineCommand("underline"));
    document.getElementById("menuStrikeBtn").addEventListener("click", () => execInlineCommand("strikeThrough"));
    document.getElementById("menuUpperBtn").addEventListener("click", () => transformSelectionCase("upper"));
    document.getElementById("menuLowerBtn").addEventListener("click", () => transformSelectionCase("lower"));
    document.getElementById("menuTitleCaseBtn").addEventListener("click", () => transformSelectionCase("title"));
    document.getElementById("menuPublishBtn").addEventListener("click", publishJournal);

    document.getElementById("menuNewBtn").addEventListener("click", () => {
        if (editor.innerText.trim() && !confirm("Clear current note and start a new journal?")) return;
        journalNameInput.value = "";
        editor.innerHTML = "";
        updateWindowTitle();
        updateStatusBar();
    });
    document.getElementById("menuUndoBtn").addEventListener("click", () => {
        editor.focus();
        document.execCommand("undo");
    });
    document.getElementById("menuRedoBtn").addEventListener("click", () => {
        editor.focus();
        document.execCommand("redo");
    });
    document.getElementById("menuSelectAllBtn").addEventListener("click", () => {
        editor.focus();
        document.execCommand("selectAll");
    });
    document.getElementById("menuClearBtn").addEventListener("click", () => {
        if (confirm("Clear all text in the editor?")) {
            editor.innerHTML = "";
            updateStatusBar();
        }
    });

    document.getElementById("menuLargerBtn").addEventListener("click", () => {
        const idx = fontSizeSelect.selectedIndex;
        if (idx < fontSizeSelect.options.length - 1) {
            fontSizeSelect.selectedIndex = idx + 1;
            applyBaseEditorStyles();
        }
    });
    document.getElementById("menuSmallerBtn").addEventListener("click", () => {
        const idx = fontSizeSelect.selectedIndex;
        if (idx > 0) {
            fontSizeSelect.selectedIndex = idx - 1;
            applyBaseEditorStyles();
        }
    });

    function setClassicPreset() {
        isBoldDefault = false;
        fontFamilySelect.value = 'Consolas, "Lucida Console", monospace';
        fontSizeSelect.value = "14";
        textAlignSelect.value = "left";
        lineSpacingSelect.value = "1.5";
        letterSpacingSelect.value = "0";
        textColorInput.value = "#000000";
        bgColorInput.value = "#FFFFFF";
        applyBaseEditorStyles();
    }

    function setWarmPreset() {
        fontFamilySelect.value = 'Georgia, "Times New Roman", serif';
        textColorInput.value = "#2B2118";
        bgColorInput.value = "#FFFDF5";
        applyBaseEditorStyles();
    }

    function setDarkPreset() {
        textColorInput.value = "#F3F4F6";
        bgColorInput.value = "#1E1E1E";
        applyBaseEditorStyles();
    }

    document.getElementById("menuResetStyleBtn").addEventListener("click", setClassicPreset);
    document.getElementById("presetClassicBtn").addEventListener("click", setClassicPreset);
    document.getElementById("presetWarmBtn").addEventListener("click", setWarmPreset);
    document.getElementById("presetDarkBtn").addEventListener("click", setDarkPreset);
    document.getElementById("menuStatusBarBtn").addEventListener("click", () => {
        const hidden = statusBar.classList.toggle("hidden");
        document.getElementById("statusBarCheck").textContent = hidden ? "Off" : "On";
    });

    async function publishJournal() {
        hideToast();
        const journal_name = journalNameInput.value.trim();
        const flair = journalFlairInput ? journalFlairInput.value.trim() : "";
        const plain = (editor.innerText || "").trim();
        const content_html = editor.innerHTML;

        if (!journal_name) {
            showToast("Please enter a Journal Name before publishing.", "error");
            journalNameInput.focus();
            return;
        }
        if (!flair) {
            showToast("Please enter a Flair (Genre) before publishing.", "error");
            if (journalFlairInput) journalFlairInput.focus();
            return;
        }
        if (!plain) {
            showToast("Write something in your Notepad before publishing.", "error");
            editor.focus();
            return;
        }

        publishBtn.disabled = true;
        const endpoint = journalId ? `/api/journals/${journalId}` : "/api/journals";
        const method = journalId ? "PUT" : "POST";

        try {
            const res = await fetch(endpoint, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    journal_name,
                    flair,
                    content_html,
                    font_family: fontFamilySelect.value,
                    font_size: Number(fontSizeSelect.value),
                    text_align: textAlignSelect.value,
                    line_spacing: Number(lineSpacingSelect.value),
                    letter_spacing: Number(letterSpacingSelect.value),
                    text_color: textColorInput.value,
                    bg_color: bgColorInput.value,
                    is_bold_default: isBoldDefault,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.ok) {
                showToast(data.error || "Could not save journal.", "error");
                publishBtn.disabled = false;
                return;
            }
            showToast(
                journalId
                    ? "Journal updated! Redirecting..."
                    : "Journal published & email notifications queued! Redirecting...",
                "success"
            );
            setTimeout(() => {
                window.location.href = data.redirect || "/";
            }, 500);
        } catch (_err) {
            showToast("Network error while publishing.", "error");
            publishBtn.disabled = false;
        }
    }

    publishBtn.addEventListener("click", publishJournal);

    updateWindowTitle();
    applyBaseEditorStyles();
    updateStatusBar();
});
