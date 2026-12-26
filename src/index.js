import {
  isGmailWebhookConfigured,
  notifyOwnersAccessRequest,
  sendEmail,
  sendPostNotifications,
  utcNowIso,
} from "./emailer.js";
import {
  clampFloat,
  clampInt,
  countWords,
  sanitizeJournalHtml,
  validateFontFamily,
  validateHexColor,
  validateTextAlign,
} from "./sanitizer.js";
import {
  renderAccessPage,
  renderIndexPage,
  renderJournalPage,
  renderLoginPage,
  renderMissingDbPage,
  renderNotFoundPage,
  renderOutboxPage,
  renderProfilePage,
  renderWritePage,
} from "./views.js";

const SESSION_COOKIE_NAME = "journal_session";
const SESSION_TTL_DAYS = 7;

let schemaReady = false;

async function ensureSchema(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      is_owner INTEGER NOT NULL DEFAULT 0,
      access_status TEXT NOT NULL DEFAULT 'approved',
      approved_by TEXT,
      created_at TEXT NOT NULL,
      last_login_at TEXT,
      last_logout_at TEXT
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS access_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      requested_at TEXT NOT NULL,
      reviewed_at TEXT,
      reviewed_by TEXT
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS journals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      journal_name TEXT NOT NULL,
      flair TEXT NOT NULL DEFAULT 'General',
      content_html TEXT NOT NULL,
      content_text TEXT NOT NULL,
      font_size INTEGER NOT NULL DEFAULT 14,
      line_spacing REAL NOT NULL DEFAULT 1.5,
      letter_spacing REAL NOT NULL DEFAULT 0.0,
      text_color TEXT NOT NULL DEFAULT '#000000',
      bg_color TEXT NOT NULL DEFAULT '#FFFFFF',
      is_bold_default INTEGER NOT NULL DEFAULT 0,
      font_family TEXT NOT NULL DEFAULT 'Consolas, "Lucida Console", monospace',
      text_align TEXT NOT NULL DEFAULT 'left',
      author_id INTEGER NOT NULL,
      author_email TEXT NOT NULL,
      author_name TEXT NOT NULL,
      written_as_admin INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    )`),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_journals_created_at ON journals(created_at DESC, id DESC)`
    ),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_journals_name ON journals(journal_name)`
    ),
    db.prepare(`CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      journal_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      author_email TEXT NOT NULL,
      author_name TEXT NOT NULL,
      comment_text TEXT NOT NULL,
      word_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (journal_id) REFERENCES journals(id) ON DELETE CASCADE,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    )`),
    db.prepare(
      `CREATE INDEX IF NOT EXISTS idx_comments_journal_id ON comments(journal_id, created_at ASC, id ASC)`
    ),
    db.prepare(`CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      email_type TEXT NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT,
      created_at TEXT NOT NULL
    )`),
  ]);

  // Safely add flair column if upgrading an existing D1 journals table
  const journalCols = await db.prepare("PRAGMA table_info(journals)").all();
  const colNames = new Set((journalCols.results || []).map((c) => c.name));
  if (!colNames.has("flair")) {
    await db
      .prepare("ALTER TABLE journals ADD COLUMN flair TEXT NOT NULL DEFAULT 'General'")
      .run();
  }

  schemaReady = true;
}

async function queryJournals(db, query, filterBy) {
  const q = String(query || "").trim();
  const by = ["title", "author", "all"].includes(filterBy) ? filterBy : "all";
  const baseSelect = `
    SELECT j.id, j.journal_name, j.flair, j.author_id, j.author_email, j.author_name,
           j.written_as_admin, j.created_at, j.updated_at,
           (SELECT COUNT(*) FROM comments c WHERE c.journal_id = j.id) AS comment_count
    FROM journals j
  `;

  if (!q) {
    const { results } = await db
      .prepare(`${baseSelect} ORDER BY j.created_at DESC, j.id DESC`)
      .all();
    return results || [];
  }

  const pattern = `%${q}%`;
  if (by === "title") {
    const { results } = await db
      .prepare(
        `${baseSelect} WHERE LOWER(j.journal_name) LIKE LOWER(?) ORDER BY j.created_at DESC, j.id DESC`
      )
      .bind(pattern)
      .all();
    return results || [];
  }
  if (by === "author") {
    const { results } = await db
      .prepare(
        `${baseSelect} WHERE LOWER(j.author_name) LIKE LOWER(?) ORDER BY j.created_at DESC, j.id DESC`
      )
      .bind(pattern)
      .all();
    return results || [];
  }

  const { results } = await db
    .prepare(
      `${baseSelect} WHERE LOWER(j.journal_name) LIKE LOWER(?) OR LOWER(j.author_name) LIKE LOWER(?) ORDER BY j.created_at DESC, j.id DESC`
    )
    .bind(pattern, pattern)
    .all();
  return results || [];
}

function htmlResponse(html, status = 200, extraHeaders = {}) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      ...extraHeaders,
    },
  });
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      ...extraHeaders,
    },
  });
}

function redirectResponse(location, extraHeaders = {}) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      ...extraHeaders,
    },
  });
}

function parseCookies(request) {
  const header = request.headers.get("Cookie") || "";
  const map = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  }
  return map;
}

function randomSessionToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function futureIsoDays(days) {
  return new Date(Date.now() + days * 86400 * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
}

function buildSessionCookie(token, isHttps) {
  const secure = isHttps ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_DAYS * 86400}${secure}`;
}

function clearSessionCookie(isHttps) {
  const secure = isHttps ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function isValidEmail(email) {
  if (!email || !email.includes("@")) return false;
  const parts = email.split("@");
  return parts.length === 2 && parts[0].length > 0 && parts[1].includes(".");
}

async function readJsonBody(request) {
  try {
    return (await request.json()) || {};
  } catch {
    return {};
  }
}

async function loadCurrentUser(request, db) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return { user: null, pendingCount: 0, token: null };

  const row = await db
    .prepare(
      `SELECT u.*, s.token AS session_token, s.expires_at AS session_expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.is_active = 1 AND u.access_status = 'approved'`
    )
    .bind(token)
    .first();

  if (!row) return { user: null, pendingCount: 0, token };

  if (!row.session_expires_at || Date.parse(row.session_expires_at) <= Date.now()) {
    await db
      .prepare("UPDATE sessions SET is_active = 0 WHERE token = ?")
      .bind(token)
      .run();
    return { user: null, pendingCount: 0, token };
  }

  let pendingCount = 0;
  if (row.is_owner) {
    const cntRow = await db
      .prepare("SELECT COUNT(*) AS cnt FROM access_requests WHERE status = 'pending'")
      .first();
    pendingCount = Number(cntRow?.cnt || 0);
  }

  return { user: row, pendingCount, token };
}

async function openSessionResponse(db, userId, redirectUrl, isHttps) {
  const now = utcNowIso();
  const token = randomSessionToken();
  const expiresAt = futureIsoDays(SESSION_TTL_DAYS);

  await db
    .prepare(
      `INSERT INTO sessions (token, user_id, created_at, expires_at, is_active)
       VALUES (?, ?, ?, ?, 1)`
    )
    .bind(token, userId, now, expiresAt)
    .run();

  await db
    .prepare("UPDATE users SET last_login_at = ? WHERE id = ?")
    .bind(now, userId)
    .run();

  return jsonResponse(
    { ok: true, redirect: redirectUrl },
    200,
    { "Set-Cookie": buildSessionCookie(token, isHttps) }
  );
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const isHttps = url.protocol === "https:";
    const baseUrl = String(env.APP_BASE_URL || url.origin).replace(/\/+$/, "");

    if (path.startsWith("/static/") && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    if (!env.DB) {
      if (path.startsWith("/api/")) {
        return jsonResponse(
          { ok: false, error: "Cloudflare D1 binding DB is not configured yet." },
          500
        );
      }
      return htmlResponse(renderMissingDbPage(), 500);
    }

    await ensureSchema(env.DB);
    const { user, pendingCount, token } = await loadCurrentUser(request, env.DB);

    // --- Auth & Access Request Endpoints ---
    if (path === "/login" && method === "GET") {
      if (user) return redirectResponse("/");
      const row = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM users WHERE access_status = 'approved'"
      ).first();
      return htmlResponse(
        renderLoginPage({
          needsBootstrap: Number(row?.cnt || 0) === 0,
          loggedOut: url.searchParams.get("logged_out") === "1",
        })
      );
    }

    if (path === "/api/auth/bootstrap" && method === "POST") {
      const data = await readJsonBody(request);
      const email = String(data.email || "").trim().toLowerCase();
      const displayName = String(data.display_name || "").trim();

      if (!isValidEmail(email)) {
        return jsonResponse(
          { ok: false, error: "Please enter a valid email address." },
          400
        );
      }
      if (!displayName) {
        return jsonResponse(
          { ok: false, error: "Please enter your name." },
          400
        );
      }

      const row = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM users WHERE access_status = 'approved'"
      ).first();
      if (Number(row?.cnt || 0) > 0) {
        return jsonResponse(
          {
            ok: false,
            error: "Blog owner already initialized. Please sign in or request access.",
          },
          403
        );
      }

      const now = utcNowIso();
      const res = await env.DB.prepare(
        `INSERT INTO users
          (email, display_name, is_owner, access_status, approved_by, created_at)
         VALUES (?, ?, 1, 'approved', 'owner_setup', ?)`
      )
        .bind(email, displayName, now)
        .run();

      return openSessionResponse(env.DB, res.meta.last_row_id, "/", isHttps);
    }

    if (path === "/api/auth/enter" && method === "POST") {
      const data = await readJsonBody(request);
      const email = String(data.email || "").trim().toLowerCase();
      const name = String(data.name || "").trim();

      if (!isValidEmail(email)) {
        return jsonResponse(
          { ok: false, error: "Please enter a valid email ID." },
          400
        );
      }

      const found = await env.DB.prepare(
        "SELECT id, display_name FROM users WHERE LOWER(email) = LOWER(?) AND access_status = 'approved'"
      )
        .bind(email)
        .first();

      if (found) {
        if (!name) {
          return jsonResponse(
            {
              ok: false,
              registered: true,
              error: "Please enter your name (password) to log in.",
            },
            400
          );
        }
        if (name !== String(found.display_name || "").trim()) {
          return jsonResponse(
            {
              ok: false,
              registered: true,
              error:
                "Incorrect name (password) for this email. Check exact spelling and capitalization.",
            },
            401
          );
        }
        return openSessionResponse(env.DB, found.id, "/", isHttps);
      }

      const reqRow = await env.DB.prepare(
        "SELECT status FROM access_requests WHERE LOWER(email) = LOWER(?)"
      )
        .bind(email)
        .first();

      return jsonResponse(
        {
          ok: false,
          registered: false,
          email,
          name,
          request_status: reqRow ? reqRow.status : null,
          error: "This email is not registered yet. Please request access.",
        },
        403
      );
    }

    if (path === "/api/access-requests" && method === "POST") {
      const data = await readJsonBody(request);
      const displayName = String(data.name || data.display_name || "").trim();
      const email = String(data.email || "").trim().toLowerCase();

      if (!displayName) {
        return jsonResponse(
          { ok: false, error: "Please enter your name." },
          400
        );
      }
      if (!isValidEmail(email)) {
        return jsonResponse(
          { ok: false, error: "Please enter a valid email ID." },
          400
        );
      }

      const approved = await env.DB.prepare(
        "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND access_status = 'approved'"
      )
        .bind(email)
        .first();

      if (approved) {
        return jsonResponse({
          ok: true,
          already_approved: true,
          message: "Your email is already approved! You can enter directly.",
        });
      }

      const existing = await env.DB.prepare(
        "SELECT id, status FROM access_requests WHERE LOWER(email) = LOWER(?)"
      )
        .bind(email)
        .first();
      const now = utcNowIso();

      if (existing) {
        if (existing.status === "pending") {
          await env.DB.prepare(
            "UPDATE access_requests SET display_name = ?, requested_at = ? WHERE id = ?"
          )
            .bind(displayName, now, existing.id)
            .run();
          return jsonResponse({
            ok: true,
            status: "pending",
            message: `Your request for ${email} is already pending approval from the owner.`,
          });
        }
        await env.DB.prepare(
          `UPDATE access_requests
           SET display_name = ?, status = 'pending', requested_at = ?, reviewed_at = NULL, reviewed_by = NULL
           WHERE id = ?`
        )
          .bind(displayName, now, existing.id)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO access_requests (email, display_name, status, requested_at)
           VALUES (?, ?, 'pending', ?)`
        )
          .bind(email, displayName, now)
          .run();
      }

      ctx.waitUntil(
        notifyOwnersAccessRequest(env, displayName, email, baseUrl)
      );

      return jsonResponse(
        {
          ok: true,
          status: "pending",
          message: `Access request sent! Once the owner approves ${email}, you can enter with just your email ID.`,
        },
        201
      );
    }

    if (path === "/logout" && (method === "GET" || method === "POST")) {
      if (token) {
        const sRow = await env.DB.prepare(
          "SELECT user_id FROM sessions WHERE token = ?"
        )
          .bind(token)
          .first();
        await env.DB.prepare(
          "UPDATE sessions SET is_active = 0 WHERE token = ?"
        )
          .bind(token)
          .run();
        if (sRow) {
          await env.DB.prepare(
            "UPDATE users SET last_logout_at = ? WHERE id = ?"
          )
            .bind(utcNowIso(), sRow.user_id)
            .run();
        }
      }
      return redirectResponse("/login?logged_out=1", {
        "Set-Cookie": clearSessionCookie(isHttps),
      });
    }

    // --- Outbox / Email Logs ---
    if (path === "/outbox" && method === "GET") {
      const gmailConfigured = isGmailWebhookConfigured(env);
      if (gmailConfigured && !user) {
        return redirectResponse("/login");
      }
      const { results } = await env.DB.prepare(
        "SELECT * FROM email_logs ORDER BY id DESC LIMIT 50"
      ).all();
      return htmlResponse(
        renderOutboxPage({
          user,
          logs: results || [],
          gmailConfigured,
        })
      );
    }

    // --- Protected Routes ---
    if (!user) {
      if (path.startsWith("/api/")) {
        return jsonResponse(
          { ok: false, error: "Please enter your approved email first." },
          401
        );
      }
      if (path === "/" || path === "/write" || path === "/profile" || path === "/access" || path === "/invites" || path.startsWith("/journal/") || path.startsWith("/write/")) {
        return redirectResponse("/login");
      }
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return redirectResponse("/login");
    }

    // --- Blog Feed & Search ---
    if (path === "/" && method === "GET") {
      const query = String(url.searchParams.get("q") || "").trim();
      const filterBy = String(url.searchParams.get("by") || "all").trim();
      const journals = await queryJournals(env.DB, query, filterBy);

      return htmlResponse(
        renderIndexPage({
          user,
          pendingCount,
          journals,
          query,
          filterBy: ["title", "author", "all"].includes(filterBy) ? filterBy : "all",
          outboxEnabled: true,
        })
      );
    }

    if (path === "/api/journals" && method === "GET") {
      const query = String(url.searchParams.get("q") || "").trim();
      const filterBy = String(url.searchParams.get("by") || "all").trim();
      const journals = await queryJournals(env.DB, query, filterBy);
      return jsonResponse({ ok: true, journals });
    }

    // --- Read Journal ---
    const journalViewMatch = /^\/journal\/(\d+)$/.exec(path);
    if (journalViewMatch && method === "GET") {
      const journalId = Number(journalViewMatch[1]);
      const journal = await env.DB.prepare(
        "SELECT * FROM journals WHERE id = ?"
      )
        .bind(journalId)
        .first();
      if (!journal) {
        return htmlResponse(renderNotFoundPage(), 404);
      }
      const commentsRes = await env.DB.prepare(
        `SELECT * FROM comments
         WHERE journal_id = ?
         ORDER BY created_at ASC, id ASC`
      )
        .bind(journalId)
        .all();
      return htmlResponse(
        renderJournalPage({
          journal,
          comments: commentsRes.results || [],
          user,
        })
      );
    }

    // --- Write as Admin (Windows Notepad) ---
    if (path === "/write" && method === "GET") {
      return htmlResponse(renderWritePage({ user, journal: null }));
    }

    const writeEditMatch = /^\/write\/(\d+)$/.exec(path);
    if (writeEditMatch && method === "GET") {
      const journalId = Number(writeEditMatch[1]);
      const journal = await env.DB.prepare(
        "SELECT * FROM journals WHERE id = ?"
      )
        .bind(journalId)
        .first();
      if (!journal) {
        return htmlResponse(renderNotFoundPage(), 404);
      }
      // Only the author who wrote the journal can edit it
      if (Number(journal.author_id) !== Number(user.id)) {
        return redirectResponse(`/journal/${journalId}`);
      }
      return htmlResponse(renderWritePage({ user, journal }));
    }

    if (path === "/api/journals" && method === "POST") {
      const data = await readJsonBody(request);
      const journalName = String(data.journal_name || "").trim();
      const flair = String(data.flair || "").trim();
      const rawHtml = String(data.content_html || "");

      if (!journalName) {
        return jsonResponse(
          { ok: false, error: "Please enter a Journal Name." },
          400
        );
      }
      if (journalName.length > 160) {
        return jsonResponse(
          {
            ok: false,
            error: "Journal Name must be 160 characters or fewer.",
          },
          400
        );
      }
      if (!flair) {
        return jsonResponse(
          {
            ok: false,
            error: "Please enter a Flair (Genre) before publishing.",
          },
          400
        );
      }
      if (flair.length > 40) {
        return jsonResponse(
          { ok: false, error: "Flair must be 40 characters or fewer." },
          400
        );
      }

      const { safeHtml, plainText } = sanitizeJournalHtml(rawHtml);
      if (!plainText) {
        return jsonResponse(
          { ok: false, error: "Your journal entry cannot be empty." },
          400
        );
      }

      const fontSize = clampInt(data.font_size, 10, 48, 14);
      const lineSpacing = clampFloat(data.line_spacing, 1.0, 3.0, 1.5);
      const letterSpacing = clampFloat(data.letter_spacing, 0.0, 6.0, 0.0);
      const textColor = validateHexColor(data.text_color, "#000000");
      const bgColor = validateHexColor(data.bg_color, "#FFFFFF");
      const isBoldDefault = data.is_bold_default ? 1 : 0;
      const fontFamily = validateFontFamily(data.font_family);
      const textAlign = validateTextAlign(data.text_align);
      const now = utcNowIso();

      const res = await env.DB.prepare(
        `INSERT INTO journals (
          journal_name, flair, content_html, content_text,
          font_size, line_spacing, letter_spacing,
          text_color, bg_color, is_bold_default,
          font_family, text_align,
          author_id, author_email, author_name,
          written_as_admin, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
        .bind(
          journalName,
          flair,
          safeHtml,
          plainText,
          fontSize,
          lineSpacing,
          letterSpacing,
          textColor,
          bgColor,
          isBoldDefault,
          fontFamily,
          textAlign,
          user.id,
          user.email,
          user.display_name,
          now,
          now
        )
        .run();

      const journalId = res.meta.last_row_id;
      ctx.waitUntil(
        sendPostNotifications(env, {
          journalId,
          journalName,
          authorName: user.display_name,
          baseUrl,
        })
      );

      return jsonResponse({ ok: true, journal_id: journalId, redirect: "/" }, 201);
    }

    const journalApiMatch = /^\/api\/journals\/(\d+)$/.exec(path);
    if (journalApiMatch && method === "PUT") {
      const journalId = Number(journalApiMatch[1]);
      const data = await readJsonBody(request);
      const journalName = String(data.journal_name || "").trim();
      const flair = String(data.flair || "").trim();
      const rawHtml = String(data.content_html || "");

      if (!journalName) {
        return jsonResponse(
          { ok: false, error: "Please enter a Journal Name." },
          400
        );
      }
      if (!flair) {
        return jsonResponse(
          {
            ok: false,
            error: "Please enter a Flair (Genre) before saving.",
          },
          400
        );
      }
      if (flair.length > 40) {
        return jsonResponse(
          { ok: false, error: "Flair must be 40 characters or fewer." },
          400
        );
      }

      const { safeHtml, plainText } = sanitizeJournalHtml(rawHtml);
      if (!plainText) {
        return jsonResponse(
          { ok: false, error: "Your journal entry cannot be empty." },
          400
        );
      }

      const existing = await env.DB.prepare(
        "SELECT id, author_id FROM journals WHERE id = ?"
      )
        .bind(journalId)
        .first();
      if (!existing) {
        return jsonResponse({ ok: false, error: "Journal not found." }, 404);
      }
      if (Number(existing.author_id) !== Number(user.id)) {
        return jsonResponse(
          { ok: false, error: "Only the author who wrote this journal can edit it." },
          403
        );
      }

      const fontSize = clampInt(data.font_size, 10, 48, 14);
      const lineSpacing = clampFloat(data.line_spacing, 1.0, 3.0, 1.5);
      const letterSpacing = clampFloat(data.letter_spacing, 0.0, 6.0, 0.0);
      const textColor = validateHexColor(data.text_color, "#000000");
      const bgColor = validateHexColor(data.bg_color, "#FFFFFF");
      const isBoldDefault = data.is_bold_default ? 1 : 0;
      const fontFamily = validateFontFamily(data.font_family);
      const textAlign = validateTextAlign(data.text_align);

      await env.DB.prepare(
        `UPDATE journals
         SET journal_name = ?, flair = ?, content_html = ?, content_text = ?,
             font_size = ?, line_spacing = ?, letter_spacing = ?,
             text_color = ?, bg_color = ?, is_bold_default = ?,
             font_family = ?, text_align = ?, updated_at = ?
         WHERE id = ?`
      )
        .bind(
          journalName,
          flair,
          safeHtml,
          plainText,
          fontSize,
          lineSpacing,
          letterSpacing,
          textColor,
          bgColor,
          isBoldDefault,
          fontFamily,
          textAlign,
          utcNowIso(),
          journalId
        )
        .run();

      return jsonResponse({
        ok: true,
        journal_id: journalId,
        redirect: `/journal/${journalId}`,
      });
    }

    if (journalApiMatch && method === "DELETE") {
      const journalId = Number(journalApiMatch[1]);
      const existing = await env.DB.prepare(
        "SELECT id, author_id FROM journals WHERE id = ?"
      )
        .bind(journalId)
        .first();
      if (!existing) {
        return jsonResponse({ ok: false, error: "Journal not found." }, 404);
      }
      if (Number(existing.author_id) !== Number(user.id)) {
        return jsonResponse(
          { ok: false, error: "Only the author who wrote this journal can delete it." },
          403
        );
      }
      await env.DB.prepare("DELETE FROM journals WHERE id = ?")
        .bind(journalId)
        .run();
      return jsonResponse({ ok: true });
    }

    // --- Blog Comments (Max 1000 words per comment) ---
    const commentCreateMatch = /^\/api\/journals\/(\d+)\/comments$/.exec(path);
    if (commentCreateMatch && method === "POST") {
      const journalId = Number(commentCreateMatch[1]);
      const journal = await env.DB.prepare(
        "SELECT id FROM journals WHERE id = ?"
      )
        .bind(journalId)
        .first();
      if (!journal) {
        return jsonResponse({ ok: false, error: "Journal not found." }, 404);
      }

      const data = await readJsonBody(request);
      const commentText = String(data.comment_text || "").trim();
      if (!commentText) {
        return jsonResponse(
          { ok: false, error: "Please write a comment before posting." },
          400
        );
      }

      const wordCount = countWords(commentText);
      if (wordCount > 1000) {
        return jsonResponse(
          {
            ok: false,
            error: `Comments cannot exceed 1000 words (yours has ${wordCount} words).`,
          },
          400
        );
      }

      const now = utcNowIso();
      const res = await env.DB.prepare(
        `INSERT INTO comments
          (journal_id, author_id, author_email, author_name, comment_text, word_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          journalId,
          user.id,
          user.email,
          user.display_name,
          commentText,
          wordCount,
          now
        )
        .run();

      return jsonResponse(
        {
          ok: true,
          comment: {
            id: res.meta.last_row_id,
            journal_id: journalId,
            author_id: user.id,
            author_email: user.email,
            author_name: user.display_name,
            comment_text: commentText,
            word_count: wordCount,
            created_at: now,
          },
        },
        201
      );
    }

    const commentDeleteMatch = /^\/api\/comments\/(\d+)$/.exec(path);
    if (commentDeleteMatch && method === "DELETE") {
      const commentId = Number(commentDeleteMatch[1]);
      const comment = await env.DB.prepare(
        "SELECT id, author_id FROM comments WHERE id = ?"
      )
        .bind(commentId)
        .first();
      if (!comment) {
        return jsonResponse({ ok: false, error: "Comment not found." }, 404);
      }
      if (!user.is_owner && Number(comment.author_id) !== Number(user.id)) {
        return jsonResponse(
          { ok: false, error: "You can only delete your own comments." },
          403
        );
      }
      await env.DB.prepare("DELETE FROM comments WHERE id = ?")
        .bind(commentId)
        .run();
      return jsonResponse({ ok: true });
    }

    // --- Profile Block & Edit Name (v1.3) ---
    if (path === "/profile" && method === "GET") {
      const profilesRes = await env.DB.prepare(
        `SELECT u.id, u.email, u.display_name, u.is_owner, u.created_at,
                (SELECT j.id FROM journals j WHERE j.author_id = u.id ORDER BY j.created_at DESC, j.id DESC LIMIT 1) AS recent_journal_id,
                (SELECT j.journal_name FROM journals j WHERE j.author_id = u.id ORDER BY j.created_at DESC, j.id DESC LIMIT 1) AS recent_journal_name,
                (SELECT j.created_at FROM journals j WHERE j.author_id = u.id ORDER BY j.created_at DESC, j.id DESC LIMIT 1) AS recent_journal_at
         FROM users u
         WHERE u.access_status = 'approved'
         ORDER BY u.is_owner DESC, u.created_at ASC`
      ).all();

      const myJournalsRes = await env.DB.prepare(
        `SELECT id, journal_name, flair, created_at
         FROM journals
         WHERE author_id = ?
         ORDER BY created_at DESC, id DESC`
      )
        .bind(user.id)
        .all();

      return htmlResponse(
        renderProfilePage({
          user,
          profiles: profilesRes.results || [],
          myJournals: myJournalsRes.results || [],
          pendingCount,
          outboxEnabled: true,
        })
      );
    }

    if (path === "/api/profile/name" && method === "PUT") {
      const data = await readJsonBody(request);
      const newName = String(data.display_name || "").trim();
      if (!newName) {
        return jsonResponse(
          { ok: false, error: "Please enter a valid name." },
          400
        );
      }
      if (newName.length > 80) {
        return jsonResponse(
          { ok: false, error: "Name must be 80 characters or fewer." },
          400
        );
      }

      await env.DB.batch([
        env.DB.prepare("UPDATE users SET display_name = ? WHERE id = ?").bind(
          newName,
          user.id
        ),
        env.DB.prepare(
          "UPDATE journals SET author_name = ? WHERE author_id = ?"
        ).bind(newName, user.id),
        env.DB.prepare(
          "UPDATE comments SET author_name = ? WHERE author_id = ?"
        ).bind(newName, user.id),
        env.DB.prepare(
          "UPDATE access_requests SET display_name = ? WHERE LOWER(email) = LOWER(?)"
        ).bind(newName, user.email),
      ]);

      return jsonResponse({
        ok: true,
        display_name: newName,
        message: `Your name was updated to "${newName}". Use this new name as your password next time you log in.`,
      });
    }

    const userRenameMatch = /^\/api\/users\/(\d+)\/name$/.exec(path);
    if (userRenameMatch && method === "PUT") {
      if (!user.is_owner) {
        return jsonResponse(
          { ok: false, error: "Only the blog owner can rename other members." },
          403
        );
      }
      const targetId = Number(userRenameMatch[1]);
      const data = await readJsonBody(request);
      const newName = String(data.display_name || "").trim();
      if (!newName || newName.length > 80) {
        return jsonResponse(
          { ok: false, error: "Please enter a name between 1 and 80 characters." },
          400
        );
      }

      const targetUser = await env.DB.prepare(
        "SELECT id, email FROM users WHERE id = ?"
      )
        .bind(targetId)
        .first();
      if (!targetUser) {
        return jsonResponse({ ok: false, error: "User not found." }, 404);
      }

      await env.DB.batch([
        env.DB.prepare("UPDATE users SET display_name = ? WHERE id = ?").bind(
          newName,
          targetId
        ),
        env.DB.prepare(
          "UPDATE journals SET author_name = ? WHERE author_id = ?"
        ).bind(newName, targetId),
        env.DB.prepare(
          "UPDATE comments SET author_name = ? WHERE author_id = ?"
        ).bind(newName, targetId),
        env.DB.prepare(
          "UPDATE access_requests SET display_name = ? WHERE LOWER(email) = LOWER(?)"
        ).bind(newName, targetUser.email),
      ]);

      return jsonResponse({
        ok: true,
        display_name: newName,
        message: `Updated ${targetUser.email} to "${newName}".`,
      });
    }

    // --- Access Management (Owner-only in v1.3) ---
    if ((path === "/access" || path === "/invites") && method === "GET") {
      /* FUTURE CO-OWNER UPDATION:
         Currently restricted strictly to user.is_owner.
         To allow selective co-owners later, update this check to:
         if (!user.is_owner && !user.is_co_owner) { return redirectResponse("/"); }
      */
      if (!user.is_owner) {
        return redirectResponse("/");
      }
      const membersRes = await env.DB.prepare(
        `SELECT id, email, display_name, is_owner, access_status, approved_by, created_at, last_login_at
         FROM users
         ORDER BY is_owner DESC, created_at DESC`
      ).all();
      const reqsRes = await env.DB.prepare(
        `SELECT * FROM access_requests
         ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, requested_at DESC`
      ).all();

      return htmlResponse(
        renderAccessPage({
          user,
          members: membersRes.results || [],
          accessRequests: reqsRes.results || [],
        })
      );
    }

    const approveMatch = /^\/api\/access-requests\/(\d+)\/approve$/.exec(path);
    if (approveMatch && method === "POST") {
      if (!user.is_owner) {
        return jsonResponse(
          { ok: false, error: "Only the blog owner can manage access." },
          403
        );
      }
      const reqId = Number(approveMatch[1]);
      const reqRow = await env.DB.prepare(
        "SELECT * FROM access_requests WHERE id = ?"
      )
        .bind(reqId)
        .first();
      if (!reqRow) {
        return jsonResponse(
          { ok: false, error: "Access request not found." },
          404
        );
      }

      const email = String(reqRow.email).trim().toLowerCase();
      const displayName = String(reqRow.display_name).trim();
      const now = utcNowIso();

      const existingUser = await env.DB.prepare(
        "SELECT id FROM users WHERE LOWER(email) = LOWER(?)"
      )
        .bind(email)
        .first();

      if (existingUser) {
        await env.DB.prepare(
          `UPDATE users SET display_name = ?, access_status = 'approved', approved_by = ? WHERE id = ?`
        )
          .bind(displayName, user.email, existingUser.id)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO users (email, display_name, is_owner, access_status, approved_by, created_at)
           VALUES (?, ?, 0, 'approved', ?, ?)`
        )
          .bind(email, displayName, user.email, now)
          .run();
      }

      await env.DB.prepare(
        `UPDATE access_requests SET status = 'approved', reviewed_at = ?, reviewed_by = ? WHERE id = ?`
      )
        .bind(now, user.email, reqId)
        .run();

      ctx.waitUntil(
        sendEmail(
          env,
          email,
          "Your Shared Journals Access Has Been Approved!",
          `Hi ${displayName},\n\n` +
            `${user.display_name} approved your access to Shared Journals.\n` +
            `You can now read, write as admin, and share journals anytime — no password needed!\n\n` +
            `Just open ${baseUrl}/login and enter your email ID (${email}).\n`,
          "access_approved"
        )
      );

      return jsonResponse({
        ok: true,
        message: `Approved ${email} and stored for future access.`,
      });
    }

    const denyMatch = /^\/api\/access-requests\/(\d+)\/deny$/.exec(path);
    if (denyMatch && method === "POST") {
      if (!user.is_owner) {
        return jsonResponse(
          { ok: false, error: "Only the blog owner can manage access." },
          403
        );
      }
      const reqId = Number(denyMatch[1]);
      const res = await env.DB.prepare(
        `UPDATE access_requests SET status = 'denied', reviewed_at = ?, reviewed_by = ? WHERE id = ?`
      )
        .bind(utcNowIso(), user.email, reqId)
        .run();
      if (!res.meta || res.meta.changes === 0) {
        return jsonResponse(
          { ok: false, error: "Access request not found." },
          404
        );
      }
      return jsonResponse({ ok: true });
    }

    if (path === "/api/access/grant" && method === "POST") {
      if (!user.is_owner) {
        return jsonResponse(
          { ok: false, error: "Only the blog owner can manage access." },
          403
        );
      }
      const data = await readJsonBody(request);
      const email = String(data.email || "").trim().toLowerCase();
      let displayName = String(data.display_name || "").trim();

      if (!isValidEmail(email)) {
        return jsonResponse(
          { ok: false, error: "Please enter a valid email ID." },
          400
        );
      }
      if (!displayName) displayName = email.split("@")[0];

      const existing = await env.DB.prepare(
        "SELECT id, access_status FROM users WHERE LOWER(email) = LOWER(?)"
      )
        .bind(email)
        .first();
      const now = utcNowIso();

      if (existing) {
        if (existing.access_status === "approved") {
          return jsonResponse(
            { ok: false, error: `${email} already has access.` },
            409
          );
        }
        await env.DB.prepare(
          `UPDATE users SET access_status = 'approved', display_name = ?, approved_by = ? WHERE id = ?`
        )
          .bind(displayName, user.email, existing.id)
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO users (email, display_name, is_owner, access_status, approved_by, created_at)
           VALUES (?, ?, 0, 'approved', ?, ?)`
        )
          .bind(email, displayName, user.email, now)
          .run();
      }

      await env.DB.prepare(
        `UPDATE access_requests SET status = 'approved', reviewed_at = ?, reviewed_by = ? WHERE LOWER(email) = LOWER(?)`
      )
        .bind(now, user.email, email)
        .run();

      ctx.waitUntil(
        sendEmail(
          env,
          email,
          `You Have Access to Shared Journals — ${user.display_name}`,
          `Hi ${displayName},\n\n` +
            `${user.display_name} granted you access to Shared Journals.\n` +
            `Just go to ${baseUrl}/login and enter your email ID (${email}) — no password required.\n`,
          "access_approved"
        )
      );

      return jsonResponse(
        { ok: true, message: `Granted access to ${email}.` },
        201
      );
    }

    const revokeMatch = /^\/api\/access\/(\d+)$/.exec(path);
    if (revokeMatch && method === "DELETE") {
      if (!user.is_owner) {
        return jsonResponse(
          { ok: false, error: "Only the blog owner can manage access." },
          403
        );
      }
      const targetId = Number(revokeMatch[1]);
      if (targetId === Number(user.id)) {
        return jsonResponse(
          { ok: false, error: "You cannot revoke your own owner access." },
          400
        );
      }
      await env.DB.prepare(
        "UPDATE users SET access_status = 'revoked' WHERE id = ?"
      )
        .bind(targetId)
        .run();
      await env.DB.prepare("UPDATE sessions SET is_active = 0 WHERE user_id = ?")
        .bind(targetId)
        .run();
      return jsonResponse({ ok: true });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return htmlResponse(renderNotFoundPage(), 404);
  },
};
