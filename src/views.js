import { escapeHtml } from "./sanitizer.js";

function formatIndianDateTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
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

export function renderLoginPage({ needsBootstrap, loggedOut }) {
  const loggedOutAlert = loggedOut
    ? `<div class="alert alert-info">
        You signed out. Enter your email ID whenever you want to come back.
      </div>`
    : "";

  const authForm = needsBootstrap
    ? `<div id="bootstrapSection">
        <div class="alert alert-info">
            <strong>First-Time Setup:</strong> Register your name and email as the blog owner to get started.
        </div>
        <form id="bootstrapForm">
            <div class="form-group">
                <label for="bootstrapName">Your Name</label>
                <input class="input" id="bootstrapName" type="text" placeholder="e.g. Alex" required>
            </div>
            <div class="form-group">
                <label for="bootstrapEmail">Your Email ID</label>
                <input class="input" id="bootstrapEmail" type="email" placeholder="you@example.com" required>
            </div>
            <button class="btn btn-primary" type="submit" style="width: 100%;">
                Initialize Blog &amp; Enter
            </button>
        </form>
      </div>`
    : `<form id="enterEmailForm">
        <div class="form-group">
            <label for="enterEmail">Your Email ID</label>
            <input class="input" id="enterEmail" type="email" placeholder="name@example.com" required autofocus>
        </div>
        <div class="form-group">
            <label for="enterName">Your Name (Password)</label>
            <input class="input" id="enterName" type="password" placeholder="Enter your profile name" required>
            <label style="display: inline-flex; align-items: center; gap: 6px; margin-top: 6px; font-weight: 400; font-size: 0.84rem; color: var(--muted); cursor: pointer;">
                <input id="toggleEnterName" type="checkbox"> Show name
            </label>
        </div>
        <button class="btn btn-primary" type="submit" style="width: 100%;">
            Enter Blog
        </button>
      </form>
      <p class="muted" style="margin: 12px 0 0; font-size: 0.84rem; text-align: center;">
          New here? Enter your email &amp; name above to request access from the owner.
      </p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Shared Journals v1.3 — Enter</title>
    <link rel="stylesheet" href="/static/css/main.css">
</head>
<body>
    <div class="auth-wrap">
        <div class="card">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                <h1 style="margin: 0; font-size: 1.45rem;">Shared Journals</h1>
                <span class="badge">v1.3</span>
            </div>
            <p class="muted" style="margin-top: 8px;">
                Private journal space for approved members. Enter your Email ID and your Name as your password.
            </p>
            ${loggedOutAlert}
            <div id="authMessage" class="alert hidden"></div>
            ${authForm}
        </div>
    </div>

    <div id="requestModalBackdrop" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
        <div class="modal-card">
            <div class="modal-header">
                <h2 id="modalTitle" style="margin: 0; font-size: 1.2rem;">Request Access</h2>
                <button id="closeModalBtn" class="modal-close" type="button" aria-label="Close popup">&times;</button>
            </div>
            <p id="modalSubtitle" class="muted" style="margin-top: 6px;">
                This email is not registered yet. Enter your name and email ID below to request access from the owner.
            </p>
            <div id="modalMessage" class="alert hidden"></div>
            <form id="requestAccessForm">
                <div class="form-group">
                    <label for="reqName">Your Name</label>
                    <input class="input" id="reqName" type="text" placeholder="Enter your full name" required>
                </div>
                <div class="form-group">
                    <label for="reqEmail">Your Email ID</label>
                    <input class="input" id="reqEmail" type="email" placeholder="you@example.com" required>
                </div>
                <div style="display: flex; gap: 10px; justify-content: flex-end;">
                    <button class="btn" id="cancelModalBtn" type="button">Cancel</button>
                    <button class="btn btn-primary" id="submitRequestBtn" type="submit">Request Access</button>
                </div>
            </form>
        </div>
    </div>

    <script src="/static/js/login.js"></script>
</body>
</html>`;
}

export function renderIndexPage({
  user,
  pendingCount,
  journals,
  query,
  filterBy = "all",
  outboxEnabled,
}) {
  const ownerBadge = user.is_owner ? " &middot; Owner" : "";
  const pendingPill =
    user.is_owner && pendingCount > 0
      ? `<span class="count-pill">${pendingCount}</span>`
      : "";
  const outboxLink = outboxEnabled
    ? `<a class="btn" href="/outbox">Email Logs</a>`
    : "";
  /* FUTURE CO-OWNER UPDATION (v1.3):
     Currently Access & Members is shown ONLY to the owner (user.is_owner).
     When selective friends are made co-owners later, update this check to (user.is_owner || user.is_co_owner).
     Previous shared button:
     <a class="btn" href="/access">Access &amp; Members ${pendingPill}</a>
  */
  const accessLink = user.is_owner
    ? `<a class="btn" href="/access">
          Access &amp; Members
          ${pendingPill}
       </a>`
    : "";
  const clearClass = query ? "" : "hidden";

  let journalsHtml = "";
  if (journals.length > 0) {
    journalsHtml = journals
      .map((j) => {
        const badge = j.written_as_admin
          ? `<span class="badge">Admin</span>`
          : "";
        const flairText = escapeHtml(j.flair || "General");
        const indianTime = escapeHtml(formatIndianDateTime(j.created_at));
        return `<article class="card journal-card journal-card-compact">
            <div class="journal-card-header" style="margin-bottom: 0;">
                <div>
                    <h2 class="journal-title" style="font-size: 1.28rem;">
                        <a href="/journal/${Number(j.id)}">${escapeHtml(j.journal_name)}</a>
                    </h2>
                    <div class="journal-meta">
                        By <strong>${escapeHtml(j.author_name)}</strong> &middot;
                        Uploaded <time class="local-time" datetime="${escapeHtml(j.created_at)}">${indianTime}</time>
                        <span class="flair-badge">${flairText}</span>
                    </div>
                </div>
                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                    ${badge}
                    <a class="btn" href="/journal/${Number(j.id)}#comments">Comments (${Number(j.comment_count || 0)})</a>
                    <a class="btn btn-primary" href="/journal/${Number(j.id)}">Read</a>
                </div>
            </div>
        </article>`;
      })
      .join("\n");
  } else {
    const emptyMsg = query
      ? `No journals matched "${escapeHtml(query)}".`
      : `No journals posted yet. Click <strong>Write as Admin</strong> to share the first entry!`;
    journalsHtml = `<div class="card"><p class="muted" style="margin: 0;">${emptyMsg}</p></div>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Shared Journals</title>
    <link rel="stylesheet" href="/static/css/main.css">
</head>
<body>
    <header class="topbar">
        <a class="brand" href="/">Shared Journals <span class="badge" style="margin-left: 4px;">v1.3</span></a>
        <nav class="nav-actions">
            <span class="user-pill">${escapeHtml(user.display_name)} (${escapeHtml(user.email)})${ownerBadge}</span>
            <a class="btn btn-admin" href="/write">Write as Admin</a>
            <a class="btn" href="/profile">Profile</a>
            ${accessLink}
            ${outboxLink}
            <form method="post" action="/logout" style="margin: 0;">
                <button class="btn btn-danger" type="submit">Log Out</button>
            </form>
        </nav>
    </header>

    <main class="container">
        <section class="card">
            <div class="feed-header">
                <div>
                    <h1 style="margin: 0; font-size: 1.35rem;">All Journals</h1>
                    <p class="muted" style="margin: 2px 0 0;">
                        Newest journals appear at the top; older posts move down as new ones arrive.
                    </p>
                </div>
                <a class="btn btn-admin" href="/write">+ Write as Admin</a>
            </div>

            <form id="searchForm" class="search-bar" method="get" action="/">
                <select id="searchFilterBy" name="by" class="search-select" title="Filter search by">
                    <option value="all" ${filterBy === "all" ? "selected" : ""}>All (Title &amp; Admin)</option>
                    <option value="title" ${filterBy === "title" ? "selected" : ""}>Journal Name</option>
                    <option value="author" ${filterBy === "author" ? "selected" : ""}>Admin Name</option>
                </select>
                <input
                    id="journalSearchInput"
                    class="search-input"
                    type="search"
                    name="q"
                    value="${escapeHtml(query)}"
                    placeholder="Search by journal name or admin name..."
                    autocomplete="off"
                >
                <button class="btn btn-primary" type="submit">Search</button>
                <button id="clearSearchBtn" class="btn ${clearClass}" type="button">Clear</button>
            </form>
        </section>

        <section id="journalsList">
            ${journalsHtml}
        </section>
    </main>

    <script src="/static/js/feed.js"></script>
</body>
</html>`;
}

export function renderJournalPage({ journal, comments = [], user = null }) {
  const adminBadge = journal.written_as_admin
    ? `<span class="badge">Written as Admin</span>`
    : "";
  const weight = journal.is_bold_default ? "bold" : "normal";
  const isAuthor = user && Number(journal.author_id) === Number(user.id);
  const authorControls = isAuthor
    ? `<a class="btn btn-admin" href="/write/${Number(journal.id)}">Edit in Notepad</a>
       <button id="deleteJournalBtn" class="btn btn-danger" data-id="${Number(journal.id)}" type="button">Delete</button>`
    : "";
  const flairText = escapeHtml(journal.flair || "General");
  const indianTime = escapeHtml(formatIndianDateTime(journal.created_at));

  const commentsHtml = comments.length
    ? comments
        .map((c) => {
          const canDelete =
            user &&
            (Boolean(user.is_owner) || Number(c.author_id) === Number(user.id));
          const deleteBtn = canDelete
            ? `<button class="btn btn-danger delete-comment-btn" data-comment-id="${Number(c.id)}" type="button" style="padding: 4px 10px; font-size: 0.8rem;">Delete</button>`
            : "";
          return `<div class="comment-item" data-comment-id="${Number(c.id)}">
              <div class="comment-header">
                  <div>
                      <strong>${escapeHtml(c.author_name)}</strong>
                      <span class="muted">(${escapeHtml(c.author_email)})</span> &middot;
                      <time class="local-time muted" datetime="${escapeHtml(c.created_at)}">${escapeHtml(formatIndianDateTime(c.created_at))}</time> &middot;
                      <span class="badge">${Number(c.word_count || 0)} words</span>
                  </div>
                  ${deleteBtn}
              </div>
              <div class="comment-body">${escapeHtml(c.comment_text)}</div>
          </div>`;
        })
        .join("\n")
    : `<p class="muted" id="noCommentsMsg" style="margin: 0;">No comments yet. Share your thoughts on this journal (up to 1000 words)!</p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(journal.journal_name)} — Shared Journals</title>
    <link rel="stylesheet" href="/static/css/main.css">
</head>
<body>
    <header class="topbar">
        <a class="brand" href="/">Shared Journals <span class="badge" style="margin-left: 4px;">v1.3</span></a>
        <nav class="nav-actions">
            <a class="btn" href="/">Back to Feed</a>
            <a class="btn" href="/profile">Profile</a>
            ${authorControls}
        </nav>
    </header>

    <main class="container container-wide">
        <article class="card">
            <div class="journal-card-header">
                <div>
                    <h1 style="margin: 0; font-size: 1.55rem;">${escapeHtml(journal.journal_name)}</h1>
                    <div class="journal-meta">
                        By <strong>${escapeHtml(journal.author_name)}</strong> (${escapeHtml(journal.author_email)}) &middot;
                        Published <time class="local-time" datetime="${escapeHtml(journal.created_at)}">${indianTime}</time>
                        <span class="flair-badge">${flairText}</span>
                    </div>
                </div>
                ${adminBadge}
            </div>

            <div
                class="journal-paper"
                style="
                    min-height: 300px;
                    font-family: ${escapeHtml(journal.font_family)};
                    font-size: ${Number(journal.font_size)}px;
                    text-align: ${escapeHtml(journal.text_align || "left")};
                    line-height: ${Number(journal.line_spacing)};
                    letter-spacing: ${Number(journal.letter_spacing)}px;
                    color: ${escapeHtml(journal.text_color)};
                    background-color: ${escapeHtml(journal.bg_color)};
                    font-weight: ${weight};
                "
            >${journal.content_html}</div>
        </article>

        <section class="card" id="comments">
            <div class="feed-header" style="margin-bottom: 10px;">
                <h2 style="margin: 0; font-size: 1.2rem;">Comments (<span id="commentCountVal">${comments.length}</span>)</h2>
                <span class="muted">Up to 1000 words per comment</span>
            </div>

            <div id="commentMsg" class="alert hidden"></div>

            <form id="commentForm" data-journal-id="${Number(journal.id)}" style="margin-bottom: 18px;">
                <div class="form-group" style="margin-bottom: 8px;">
                    <textarea
                        id="commentInput"
                        class="input"
                        rows="5"
                        placeholder="Write a comment for this blog (up to 1000 words)..."
                        required
                    ></textarea>
                </div>
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <span id="commentWordCounter" class="muted">0 / 1000 words</span>
                    <button id="submitCommentBtn" class="btn btn-primary" type="submit">Post Comment</button>
                </div>
            </form>

            <div id="commentsList">
                ${commentsHtml}
            </div>
        </section>
    </main>

    <script src="/static/js/journal.js"></script>
</body>
</html>`;
}

export function renderWritePage({ user, journal }) {
  const titleName = journal ? escapeHtml(journal.journal_name) : "Untitled";
  const actionLabel = journal ? "Update Journal" : "Publish Journal";
  const currentFont = journal
    ? journal.font_family
    : 'Consolas, "Lucida Console", monospace';
  const currentSize = journal ? Number(journal.font_size) : 14;
  const currentAlign = (journal && journal.text_align) || "left";
  const currentLine = journal ? Number(journal.line_spacing) : 1.5;
  const currentLetter = journal ? Number(journal.letter_spacing) : 0;
  const textColor = journal ? escapeHtml(journal.text_color) : "#000000";
  const bgColor = journal ? escapeHtml(journal.bg_color) : "#FFFFFF";
  const boldActive = journal && journal.is_bold_default ? "active" : "";
  const boldDefault = journal && journal.is_bold_default ? "1" : "0";
  const journalId = journal ? Number(journal.id) : "";
  const journalContent = journal ? journal.content_html : "";

  const fontOptions = [
    ['Consolas, "Lucida Console", monospace', "Consolas (Notepad)"],
    ['"Lucida Console", Monaco, monospace', "Lucida Console"],
    ['"Courier New", Courier, monospace', "Courier New"],
    ['"Segoe UI", system-ui, sans-serif', "Segoe UI (Clean)"],
    ['Georgia, "Times New Roman", serif', "Georgia (Serif)"],
    ['"Times New Roman", Times, serif', "Times New Roman"],
  ]
    .map(
      ([val, label]) =>
        `<option value='${escapeHtml(val)}' ${currentFont === val ? "selected" : ""}>${escapeHtml(label)}</option>`
    )
    .join("");

  const sizeOptions = [10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36]
    .map(
      (sz) =>
        `<option value="${sz}" ${currentSize === sz ? "selected" : ""}>${sz}px</option>`
    )
    .join("");

  const alignOptions = [
    ["left", "Left"],
    ["center", "Center"],
    ["right", "Right"],
    ["justify", "Justify"],
  ]
    .map(
      ([val, label]) =>
        `<option value="${val}" ${currentAlign === val ? "selected" : ""}>${label}</option>`
    )
    .join("");

  const lineOptions = [1.0, 1.2, 1.4, 1.5, 1.8, 2.0, 2.5]
    .map(
      (ls) =>
        `<option value="${ls}" ${Math.abs(currentLine - ls) < 0.05 ? "selected" : ""}>${ls}</option>`
    )
    .join("");

  const letterOptions = [0, 0.5, 1, 1.5, 2, 3]
    .map(
      (cs) =>
        `<option value="${cs}" ${Math.abs(currentLetter - cs) < 0.05 ? "selected" : ""}>${cs}px</option>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${titleName} - Notepad</title>
    <link rel="stylesheet" href="/static/css/notepad.css">
</head>
<body>
    <div class="notepad-window" id="notepadWindow">
        <div class="np-titlebar">
            <div class="np-title-left">
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                    <rect x="2" y="1" width="12" height="14" fill="#e8f4fc" stroke="#2b7ab9" stroke-width="1.2"/>
                    <line x1="4" y1="5" x2="12" y2="5" stroke="#2b7ab9" stroke-width="1.2"/>
                    <line x1="4" y1="8" x2="12" y2="8" stroke="#2b7ab9" stroke-width="1.2"/>
                    <line x1="4" y1="11" x2="10" y2="11" stroke="#2b7ab9" stroke-width="1.2"/>
                </svg>
                <span id="windowTitleText">${titleName} - Notepad</span>
                <span class="np-admin-tag">Write as Admin &middot; ${escapeHtml(user.display_name)}</span>
            </div>
            <div class="np-window-controls">
                <a class="np-win-btn" href="/" title="Back to Journals">&minus;</a>
                <button class="np-win-btn" id="toggleWrapBtn" type="button" title="Toggle Word Wrap">&#9633;</button>
                <a class="np-win-btn np-win-close" href="/" title="Close &amp; Return to Blog">&times;</a>
            </div>
        </div>

        <div class="np-menubar" id="npMenuBar">
            <div class="np-menu-item">
                <button class="np-menu-trigger" type="button">File</button>
                <div class="np-dropdown">
                    <button type="button" id="menuNewBtn">New Journal <span class="np-shortcut">Ctrl+N</span></button>
                    <button type="button" id="menuPublishBtn">${actionLabel} <span class="np-shortcut">Ctrl+S</span></button>
                    <div class="np-divider"></div>
                    <a href="/">Back to Shared Journals</a>
                </div>
            </div>
            <div class="np-menu-item">
                <button class="np-menu-trigger" type="button">Edit</button>
                <div class="np-dropdown">
                    <button type="button" id="menuUndoBtn">Undo <span class="np-shortcut">Ctrl+Z</span></button>
                    <button type="button" id="menuRedoBtn">Redo <span class="np-shortcut">Ctrl+Y</span></button>
                    <div class="np-divider"></div>
                    <button type="button" id="menuSelectAllBtn">Select All <span class="np-shortcut">Ctrl+A</span></button>
                    <button type="button" id="menuClearBtn">Clear Text</button>
                </div>
            </div>
            <div class="np-menu-item">
                <button class="np-menu-trigger" type="button">Format</button>
                <div class="np-dropdown">
                    <button type="button" id="menuBoldBtn">Bold <span class="np-shortcut">Ctrl+B</span></button>
                    <button type="button" id="menuItalicBtn">Italic <span class="np-shortcut">Ctrl+I</span></button>
                    <button type="button" id="menuUnderlineBtn">Underline <span class="np-shortcut">Ctrl+U</span></button>
                    <button type="button" id="menuStrikeBtn">Strikethrough</button>
                    <div class="np-divider"></div>
                    <button type="button" id="menuUpperBtn">Transform: UPPERCASE</button>
                    <button type="button" id="menuLowerBtn">Transform: lowercase</button>
                    <button type="button" id="menuTitleCaseBtn">Transform: Title Case</button>
                    <div class="np-divider"></div>
                    <button type="button" id="menuWrapBtn">Word Wrap <span class="np-shortcut" id="wrapCheck">On</span></button>
                    <button type="button" id="menuLargerBtn">Increase Text Size</button>
                    <button type="button" id="menuSmallerBtn">Decrease Text Size</button>
                    <button type="button" id="menuResetStyleBtn">Reset Classic Notepad Style</button>
                </div>
            </div>
            <div class="np-menu-item">
                <button class="np-menu-trigger" type="button">View</button>
                <div class="np-dropdown">
                    <button type="button" id="menuStatusBarBtn">Status Bar <span class="np-shortcut" id="statusBarCheck">On</span></button>
                    <div class="np-divider"></div>
                    <button type="button" id="presetClassicBtn">Classic Light Notepad</button>
                    <button type="button" id="presetWarmBtn">Warm Journal Paper</button>
                    <button type="button" id="presetDarkBtn">Dark Mode Notepad</button>
                </div>
            </div>
        </div>

        <div class="np-toolbar">
            <div class="np-tool-group">
                <label for="journalNameInput">Journal Name:</label>
                <input
                    id="journalNameInput"
                    class="np-name-input"
                    type="text"
                    maxlength="160"
                    placeholder="Enter journal title..."
                    value="${journal ? escapeHtml(journal.journal_name) : ""}"
                    required
                >
                <label for="journalFlairInput">Flair (Genre):</label>
                <input
                    id="journalFlairInput"
                    class="np-name-input"
                    style="width: 150px;"
                    type="text"
                    maxlength="40"
                    list="flairSuggestions"
                    placeholder="e.g. Story, Tech..."
                    value="${journal ? escapeHtml(journal.flair || "") : ""}"
                    required
                >
                <datalist id="flairSuggestions">
                    <option value="Personal">
                    <option value="Story">
                    <option value="Poetry">
                    <option value="Thoughts">
                    <option value="Daily Log">
                    <option value="Tech">
                    <option value="Travel">
                    <option value="Review">
                </datalist>
            </div>

            <div class="np-tool-group">
                <label for="fontFamilySelect">Font:</label>
                <select id="fontFamilySelect" class="np-select" title="Font Style">${fontOptions}</select>

                <label for="fontSizeSelect">Size:</label>
                <select id="fontSizeSelect" class="np-select" title="Text Size">${sizeOptions}</select>
            </div>

            <div class="np-tool-group">
                <button id="boldBtn" class="np-btn ${boldActive}" type="button" title="Bold (Ctrl+B)"><strong>B</strong></button>
                <button id="italicBtn" class="np-btn" type="button" title="Italic (Ctrl+I)"><em>I</em></button>
                <button id="underlineBtn" class="np-btn" type="button" title="Underline (Ctrl+U)"><u>U</u></button>
                <button id="strikeBtn" class="np-btn" type="button" title="Strikethrough"><s>S</s></button>

                <select id="blockStyleSelect" class="np-select" title="Apply Block Style to Selection">
                    <option value="">Style...</option>
                    <option value="div">Normal Text</option>
                    <option value="h1">Heading 1</option>
                    <option value="h2">Heading 2</option>
                    <option value="blockquote">Quote Block</option>
                </select>

                <label for="textAlignSelect">Align:</label>
                <select id="textAlignSelect" class="np-select" title="Text Alignment">${alignOptions}</select>
            </div>

            <div class="np-tool-group">
                <label for="lineSpacingSelect">Line Spacing:</label>
                <select id="lineSpacingSelect" class="np-select" title="Line Spacing">${lineOptions}</select>

                <label for="letterSpacingSelect">Letter Spacing:</label>
                <select id="letterSpacingSelect" class="np-select" title="Letter Spacing">${letterOptions}</select>
            </div>

            <div class="np-tool-group">
                <label for="textColorInput">Text Color:</label>
                <input id="textColorInput" class="np-color-input" type="color" value="${textColor}" title="Text Color">
                <span class="np-swatches" title="Quick Text Colors">
                    <button type="button" class="np-swatch text-swatch" data-color="#000000" style="background:#000000;"></button>
                    <button type="button" class="np-swatch text-swatch" data-color="#000080" style="background:#000080;"></button>
                    <button type="button" class="np-swatch text-swatch" data-color="#006400" style="background:#006400;"></button>
                    <button type="button" class="np-swatch text-swatch" data-color="#8B0000" style="background:#8B0000;"></button>
                    <button type="button" class="np-swatch text-swatch" data-color="#FFFFFF" style="background:#FFFFFF;"></button>
                </span>

                <label for="highlightColorInput" style="margin-left: 6px;">Highlight:</label>
                <input id="highlightColorInput" class="np-color-input" type="color" value="#FFF59D" title="Highlight selected text">
                <button id="applyHighlightBtn" class="np-btn" type="button" title="Highlight Selected Text">Mark</button>

                <label for="bgColorInput" style="margin-left: 6px;">Paper Color:</label>
                <input id="bgColorInput" class="np-color-input" type="color" value="${bgColor}" title="Notepad Background Color">
                <span class="np-swatches" title="Quick Paper Colors">
                    <button type="button" class="np-swatch bg-swatch" data-color="#FFFFFF" style="background:#FFFFFF;"></button>
                    <button type="button" class="np-swatch bg-swatch" data-color="#FFFDF5" style="background:#FFFDF5;"></button>
                    <button type="button" class="np-swatch bg-swatch" data-color="#F2EFE4" style="background:#F2EFE4;"></button>
                    <button type="button" class="np-swatch bg-swatch" data-color="#1E1E1E" style="background:#1E1E1E;"></button>
                </span>
            </div>

            <div class="np-tool-group">
                <a class="np-btn" href="/" style="text-decoration:none;">Cancel</a>
                <button id="publishBtn" class="np-btn-publish" type="button">${actionLabel}</button>
            </div>
        </div>

        <div id="npToast" class="np-toast"></div>

        <div class="np-editor-wrap">
            <div
                id="notepadEditor"
                class="np-editor"
                contenteditable="true"
                spellcheck="true"
                data-journal-id="${journalId}"
                data-bold-default="${boldDefault}"
                data-placeholder="Start typing your journal here just like Windows Notepad..."
            >${journalContent}</div>
        </div>

        <div class="np-statusbar" id="npStatusBar">
            <div class="np-status-cell np-status-left" id="saveHint">Ready &middot; Admin Mode (notifies all approved members on publish)</div>
            <div class="np-status-cell" id="cursorPos">Ln 1, Col 1</div>
            <div class="np-status-cell" id="wordCount">Words: 0</div>
            <div class="np-status-cell" id="charCount">Chars: 0</div>
            <div class="np-status-cell" id="styleSummary">14px &middot; Line 1.5</div>
            <div class="np-status-cell">UTF-8</div>
            <div class="np-status-cell">Windows (CRLF)</div>
        </div>
    </div>

    <script src="/static/js/notepad.js"></script>
</body>
</html>`;
}

export function renderAccessPage({ user, members, accessRequests }) {
  const reqRows = accessRequests
    .map((r) => {
      const approveBtn =
        r.status !== "approved"
          ? `<button class="btn btn-primary approve-req-btn" data-id="${Number(r.id)}" type="button">Approve</button>`
          : "";
      const denyBtn =
        r.status === "pending"
          ? `<button class="btn btn-danger deny-req-btn" data-id="${Number(r.id)}" type="button">Deny</button>`
          : "";
      return `<tr>
          <td>${escapeHtml(r.display_name)}</td>
          <td>${escapeHtml(r.email)}</td>
          <td><span class="badge">${escapeHtml(r.status)}</span></td>
          <td class="muted">${escapeHtml(r.requested_at)}</td>
          <td style="display: flex; gap: 6px;">${approveBtn}${denyBtn}</td>
      </tr>`;
    })
    .join("");

  /* FUTURE CO-OWNER / NON-OWNER ACCESS BLOCK (commented out for v1.3):
     In v1.3, Access & Members is restricted strictly to the owner.
     Previous non-owner view kept here for future co-owner updates:
     : `<section class="card">
         <div class="alert alert-info" style="margin-bottom: 0;">
             You have approved member access — you can read all journals and click <strong>Write as Admin</strong> to publish. Only the blog owner can approve or revoke other emails.
         </div>
       </section>`
  */
  const ownerSections = `<section class="card">
        <h1 style="margin-top: 0; font-size: 1.35rem;">Access Requests</h1>
        <p class="muted">
            When someone enters an unregistered email on the login page, they can request access with their name and email ID. Approve them below to store their email for future access.
        </p>
        ${
          accessRequests.length
            ? `<div style="overflow-x: auto;"><table class="table">
                <thead>
                    <tr><th>Name</th><th>Email ID</th><th>Status</th><th>Requested</th><th>Action</th></tr>
                </thead>
                <tbody>${reqRows}</tbody>
              </table></div>`
            : `<p class="muted" style="margin: 0;">No access requests yet.</p>`
        }
      </section>
      <section class="card">
        <h2 style="margin-top: 0; font-size: 1.15rem;">Grant Access Directly</h2>
        <p class="muted">Pre-approve a friend's email ID so they can enter right away without waiting.</p>
        <form id="grantAccessForm" style="display: flex; gap: 10px; flex-wrap: wrap;">
            <input id="grantName" class="input" type="text" placeholder="Friend Name" required style="flex: 1; min-width: 160px;">
            <input id="grantEmail" class="input" type="email" placeholder="friend@example.com" required style="flex: 2; min-width: 220px;">
            <button class="btn btn-primary" type="submit">Give Access</button>
        </form>
      </section>`;

  const memberRows = members
    .map((m) => {
      const editNameBtn = `<button class="btn edit-member-name-btn" data-id="${Number(m.id)}" data-name="${escapeHtml(m.display_name)}" type="button">Edit Name</button>`;
      let actionCell = "";
      if (user.is_owner) {
        if (m.access_status === "approved" && Number(m.id) !== Number(user.id)) {
          actionCell = `<td style="display: flex; gap: 6px; flex-wrap: wrap;">${editNameBtn}<button class="btn btn-danger revoke-btn" data-id="${Number(m.id)}" type="button">Revoke</button></td>`;
        } else if (Number(m.id) === Number(user.id)) {
          actionCell = `<td style="display: flex; gap: 6px; align-items: center;">${editNameBtn}<span class="muted">You</span></td>`;
        } else {
          actionCell = `<td>${editNameBtn}</td>`;
        }
      }
      return `<tr>
          <td>${escapeHtml(m.display_name)}</td>
          <td>${escapeHtml(m.email)}</td>
          <td>${m.is_owner ? "Owner" : "Member"}</td>
          <td>${escapeHtml(m.access_status)}</td>
          <td>${escapeHtml(m.approved_by || "-")}</td>
          ${actionCell}
      </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Access &amp; Members — Shared Journals</title>
    <link rel="stylesheet" href="/static/css/main.css">
</head>
<body>
    <header class="topbar">
        <a class="brand" href="/">Shared Journals <span class="badge" style="margin-left: 4px;">v1.3</span></a>
        <nav class="nav-actions">
            <a class="btn" href="/">Back to Feed</a>
            <a class="btn" href="/profile">Profile</a>
            <a class="btn btn-admin" href="/write">Write as Admin</a>
            <form method="post" action="/logout" style="margin: 0;">
                <button class="btn btn-danger" type="submit">Log Out</button>
            </form>
        </nav>
    </header>

    <main class="container">
        <div id="accessMsg" class="alert hidden"></div>
        ${ownerSections}
        <section class="card">
            <h2 style="margin-top: 0; font-size: 1.15rem;">Approved Emails (Stored for Future Access)</h2>
            <div style="overflow-x: auto;">
                <table class="table">
                    <thead>
                        <tr>
                            <th>Name</th><th>Email ID</th><th>Role</th><th>Status</th><th>Approved By</th>
                            ${user.is_owner ? "<th>Action</th>" : ""}
                        </tr>
                    </thead>
                    <tbody>${memberRows}</tbody>
                </table>
            </div>
        </section>
    </main>

    <script src="/static/js/access.js"></script>
</body>
</html>`;
}

export function renderOutboxPage({ user, logs, gmailConfigured }) {
  const banner = !gmailConfigured
    ? `<div class="alert alert-info">
        <strong>Gmail Webhook Not Configured Yet:</strong> Add <code>GMAIL_WEBHOOK_URL</code> and <code>GMAIL_WEBHOOK_SECRET</code> in Cloudflare Worker Settings -&gt; Variables &amp; Secrets to send real Gmail emails.
      </div>`
    : "";

  const rowsHtml = logs
    .map(
      (item) => `<tr>
        <td style="white-space: nowrap;">${escapeHtml(item.created_at)}</td>
        <td>${escapeHtml(item.recipient_email)}</td>
        <td><span class="badge">${escapeHtml(item.email_type)}</span></td>
        <td>
            ${escapeHtml(item.status)}
            ${item.error_message ? `<div class="muted" style="color: var(--danger); font-size: 0.8rem;">${escapeHtml(item.error_message)}</div>` : ""}
        </td>
        <td>
            <strong>${escapeHtml(item.subject)}</strong>
            <pre class="email-body">${escapeHtml(item.body)}</pre>
        </td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Email Logs — Shared Journals</title>
    <link rel="stylesheet" href="/static/css/main.css">
</head>
<body>
    <header class="topbar">
        <a class="brand" href="${user ? "/" : "/login"}">Shared Journals</a>
        <nav class="nav-actions">
            <a class="btn" href="${user ? "/" : "/login"}">Back</a>
            <button class="btn btn-primary" type="button" onclick="window.location.reload()">Refresh</button>
        </nav>
    </header>
    <main class="container">
        <section class="card">
            <h1 style="margin-top: 0; font-size: 1.3rem;">Email Notification Logs</h1>
            ${banner}
            ${
              logs.length
                ? `<div style="overflow-x: auto;"><table class="table">
                    <thead><tr><th>Time (UTC)</th><th>Recipient</th><th>Type</th><th>Status</th><th>Message</th></tr></thead>
                    <tbody>${rowsHtml}</tbody>
                  </table></div>`
                : `<p class="muted">No emails logged yet.</p>`
            }
        </section>
    </main>
</body>
</html>`;
}

export function renderNotFoundPage() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Journal Not Found</title>
    <link rel="stylesheet" href="/static/css/main.css">
</head>
<body>
    <div class="container">
        <div class="card">
            <h1 style="margin-top: 0;">Journal Not Found</h1>
            <p class="muted">The journal you requested does not exist or was deleted.</p>
            <a class="btn btn-primary" href="/">Back to Shared Journals</a>
        </div>
    </div>
</body>
</html>`;
}

export function renderMissingDbPage() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Cloudflare D1 Setup Required</title>
    <link rel="stylesheet" href="/static/css/main.css">
</head>
<body>
    <div class="auth-wrap">
        <div class="card">
            <h1 style="margin-top: 0;">D1 Database Not Connected Yet</h1>
            <p class="muted">
                Your Cloudflare Worker is running, but the <code>DB</code> binding is not attached yet.
            </p>
            <ol style="padding-left: 20px; font-size: 0.92rem;">
                <li>Create a D1 database in Cloudflare Dashboard &rarr; <strong>Storage &amp; Databases &rarr; D1</strong>.</li>
                <li>Paste its <code>database_id</code> into <code>wrangler.toml</code> on GitHub and commit.</li>
                <li>Wait for Cloudflare to auto-redeploy, then reload this page.</li>
            </ol>
        </div>
    </div>
</body>
</html>`;
}

export function renderProfilePage({
  user,
  profiles,
  myJournals = [],
  pendingCount,
  outboxEnabled,
}) {
  const ownerBadge = user.is_owner ? " &middot; Owner" : "";
  const pendingPill =
    user.is_owner && pendingCount > 0
      ? `<span class="count-pill">${pendingCount}</span>`
      : "";
  const accessLink = user.is_owner
    ? `<a class="btn" href="/access">
          Access &amp; Members
          ${pendingPill}
       </a>`
    : "";
  const outboxLink = outboxEnabled
    ? `<a class="btn" href="/outbox">Email Logs</a>`
    : "";

  const myProfile =
    profiles.find((p) => Number(p.id) === Number(user.id)) || user;
  const myRecentBlogHtml = myProfile.recent_journal_id
    ? `<a href="/journal/${Number(myProfile.recent_journal_id)}">${escapeHtml(myProfile.recent_journal_name)}</a>`
    : `<span class="muted">No blog posted yet</span>`;

  const myJournalsRows = myJournals.length
    ? myJournals
        .map(
          (j) => `<tr>
              <td><a href="/journal/${Number(j.id)}"><strong>${escapeHtml(j.journal_name)}</strong></a></td>
              <td><span class="flair-badge">${escapeHtml(j.flair || "General")}</span></td>
              <td><time class="local-time" datetime="${escapeHtml(j.created_at)}">${escapeHtml(formatIndianDateTime(j.created_at))}</time></td>
              <td style="display: flex; gap: 6px; flex-wrap: wrap;">
                  <a class="btn" href="/journal/${Number(j.id)}">Read</a>
                  <a class="btn btn-admin" href="/write/${Number(j.id)}">Edit Journal</a>
              </td>
          </tr>`
        )
        .join("")
    : "";

  const profileRows = profiles
    .map((p) => {
      const roleBadge = p.is_owner
        ? `<span class="badge">Owner</span>`
        : `<span class="badge">Admin</span>`;
      const recentLink = p.recent_journal_id
        ? `<a href="/journal/${Number(p.recent_journal_id)}"><strong>${escapeHtml(p.recent_journal_name)}</strong></a>
           <div class="muted" style="font-size: 0.8rem;"><time class="local-time" datetime="${escapeHtml(p.recent_journal_at)}">${escapeHtml(formatIndianDateTime(p.recent_journal_at))}</time></div>`
        : `<span class="muted">No blog posted yet</span>`;
      const isMe = Number(p.id) === Number(user.id) ? ` <span class="muted">(You)</span>` : "";

      return `<tr>
          <td><strong>${escapeHtml(p.display_name)}</strong>${isMe}</td>
          <td>${escapeHtml(p.email)}</td>
          <td>${roleBadge}</td>
          <td>${recentLink}</td>
      </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Profile — Shared Journals v1.3</title>
    <link rel="stylesheet" href="/static/css/main.css">
</head>
<body>
    <header class="topbar">
        <a class="brand" href="/">Shared Journals <span class="badge" style="margin-left: 4px;">v1.3</span></a>
        <nav class="nav-actions">
            <span class="user-pill">${escapeHtml(user.display_name)} (${escapeHtml(user.email)})${ownerBadge}</span>
            <a class="btn" href="/">Back to Feed</a>
            <a class="btn btn-admin" href="/write">Write as Admin</a>
            ${accessLink}
            ${outboxLink}
            <form method="post" action="/logout" style="margin: 0;">
                <button class="btn btn-danger" type="submit">Log Out</button>
            </form>
        </nav>
    </header>

    <main class="container">
        <section class="card">
            <h1 style="margin-top: 0; font-size: 1.35rem;">Your Profile Space</h1>
            <div style="display: grid; gap: 6px; margin-bottom: 16px; font-size: 0.95rem;">
                <div><strong>Name (Login Password):</strong> <span id="currentMyName">${escapeHtml(user.display_name)}</span></div>
                <div><strong>Email ID:</strong> ${escapeHtml(user.email)}</div>
                <div><strong>Your Recent Blog:</strong> ${myRecentBlogHtml}</div>
            </div>

            <div id="profileMsg" class="alert hidden"></div>

            <form id="editMyNameForm" style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center;">
                <input
                    id="myNewName"
                    class="input"
                    type="text"
                    maxlength="80"
                    value="${escapeHtml(user.display_name)}"
                    placeholder="Enter your new name"
                    required
                    style="flex: 1; min-width: 220px;"
                >
                <button class="btn btn-primary" type="submit">Update Name</button>
            </form>
            <p class="muted" style="margin: 8px 0 0; font-size: 0.84rem;">
                Note: Your name is used as your password on the login page. Changing it here updates your login password immediately.
            </p>
        </section>

        <section class="card">
            <div class="feed-header" style="margin-bottom: 10px;">
                <h2 style="margin: 0; font-size: 1.2rem;">Your Journals (${myJournals.length})</h2>
                <a class="btn btn-admin" href="/write">+ Write as Admin</a>
            </div>
            <p class="muted">
                Only you can edit or delete the journals you wrote.
            </p>
            ${
              myJournals.length
                ? `<div style="overflow-x: auto;">
                    <table class="table">
                        <thead>
                            <tr>
                                <th>Journal Name</th>
                                <th>Flair</th>
                                <th>Uploaded (IST)</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody>${myJournalsRows}</tbody>
                    </table>
                  </div>`
                : `<p class="muted" style="margin: 0;">You haven't written any journals yet.</p>`
            }
        </section>

        <section class="card">
            <h2 style="margin-top: 0; font-size: 1.2rem;">Admins Profile Directory</h2>
            <p class="muted">
                Click any admin's recent blog to go straight to that journal.
            </p>
            <div style="overflow-x: auto;">
                <table class="table">
                    <thead>
                        <tr>
                            <th>Admin Name</th>
                            <th>Email ID</th>
                            <th>Role</th>
                            <th>Recent Blog</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${profileRows}
                    </tbody>
                </table>
            </div>
        </section>
    </main>

    <script src="/static/js/profile.js"></script>
</body>
</html>`;
}
