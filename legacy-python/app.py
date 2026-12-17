import os
import secrets
from datetime import datetime, timedelta, timezone
from functools import wraps

from flask import (
    Flask,
    g,
    jsonify,
    make_response,
    redirect,
    render_template,
    request,
    url_for,
)
from werkzeug.middleware.proxy_fix import ProxyFix

from db import get_connection, init_db, utc_now_iso
from emailer import (
    is_smtp_configured,
    load_dotenv,
    notify_owner_access_request_async,
    send_email,
    send_post_notifications_async,
)
from sanitizer import (
    clamp_float,
    clamp_int,
    sanitize_journal_html,
    validate_font_family,
    validate_hex_color,
    validate_text_align,
)

load_dotenv()

app = Flask(__name__)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
app.config["SECRET_KEY"] = os.environ.get("FLASK_SECRET_KEY", "dev-journal-blog-secret-key")
SESSION_COOKIE_NAME = "journal_session"
SESSION_TTL_DAYS = 7

init_db()


def _parse_iso(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        return datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _future_iso(days: int = 7) -> str:
    dt = datetime.now(timezone.utc) + timedelta(days=days)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _dev_outbox_enabled() -> bool:
    return os.environ.get("DEV_OUTBOX", "1").strip() == "1"


def _get_base_url() -> str:
    configured = os.environ.get("APP_BASE_URL", "").strip()
    if configured:
        return configured.rstrip("/")
    return request.host_url.rstrip("/")


def _pending_request_count() -> int:
    conn = get_connection()
    try:
        return conn.execute(
            "SELECT COUNT(*) AS cnt FROM access_requests WHERE status = 'pending'"
        ).fetchone()["cnt"]
    finally:
        conn.close()


@app.before_request
def load_current_user() -> None:
    """Resolve authenticated user from SQLite sessions table."""
    g.current_user = None
    g.pending_requests_count = 0
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        return

    conn = get_connection()
    try:
        row = conn.execute(
            """
            SELECT u.*, s.token AS session_token, s.expires_at AS session_expires_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND s.is_active = 1 AND u.access_status = 'approved'
            """,
            (token,),
        ).fetchone()
        if not row:
            return
        expires = _parse_iso(row["session_expires_at"])
        if not expires or expires <= datetime.now(timezone.utc):
            conn.execute("UPDATE sessions SET is_active = 0 WHERE token = ?", (token,))
            conn.commit()
            return
        g.current_user = dict(row)
        if g.current_user.get("is_owner"):
            g.pending_requests_count = conn.execute(
                "SELECT COUNT(*) AS cnt FROM access_requests WHERE status = 'pending'"
            ).fetchone()["cnt"]
    finally:
        conn.close()


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.current_user is None:
            if request.path.startswith("/api/"):
                return jsonify({"ok": False, "error": "Please enter your approved email first."}), 401
            return redirect(url_for("login_page"))
        return view(*args, **kwargs)

    return wrapped


def owner_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.current_user is None:
            return jsonify({"ok": False, "error": "Authentication required."}), 401
        if not g.current_user.get("is_owner"):
            return jsonify({"ok": False, "error": "Only the blog owner can manage access."}), 403
        return view(*args, **kwargs)

    return wrapped


def _open_session_response(user_id: int, redirect_url: str):
    now = utc_now_iso()
    session_token = secrets.token_urlsafe(32)
    session_expires = _future_iso(days=SESSION_TTL_DAYS)

    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO sessions (token, user_id, created_at, expires_at, is_active)
            VALUES (?, ?, ?, ?, 1)
            """,
            (session_token, user_id, now, session_expires),
        )
        conn.execute(
            "UPDATE users SET last_login_at = ? WHERE id = ?",
            (now, user_id),
        )
        conn.commit()
    finally:
        conn.close()

    resp = make_response(jsonify({"ok": True, "redirect": redirect_url}))
    resp.set_cookie(
        SESSION_COOKIE_NAME,
        session_token,
        httponly=True,
        samesite="Lax",
        max_age=SESSION_TTL_DAYS * 86400,
    )
    return resp


# ---------------------------------------------------------------------------
# Passwordless Email Entry & Access Request Flow
# ---------------------------------------------------------------------------


@app.route("/login", methods=["GET"])
def login_page():
    if g.current_user is not None:
        return redirect(url_for("index"))

    conn = get_connection()
    try:
        approved_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM users WHERE access_status = 'approved'"
        ).fetchone()["cnt"]
    finally:
        conn.close()

    return render_template(
        "login.html",
        needs_bootstrap=(approved_count == 0),
        logged_out=(request.args.get("logged_out") == "1"),
        smtp_configured=is_smtp_configured(),
        dev_outbox_enabled=_dev_outbox_enabled(),
    )


@app.route("/api/auth/bootstrap", methods=["POST"])
def auth_bootstrap():
    """Register the very first blog owner when the database has zero approved users."""
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    display_name = (data.get("display_name") or "").strip()

    if "@" not in email or "." not in email.split("@", 1)[1]:
        return jsonify({"ok": False, "error": "Please enter a valid email address."}), 400
    if not display_name:
        return jsonify({"ok": False, "error": "Please enter your name."}), 400

    conn = get_connection()
    try:
        approved_count = conn.execute(
            "SELECT COUNT(*) AS cnt FROM users WHERE access_status = 'approved'"
        ).fetchone()["cnt"]
        if approved_count > 0:
            return jsonify(
                {
                    "ok": False,
                    "error": "Blog owner already initialized. Please sign in or request access.",
                }
            ), 403

        now = utc_now_iso()
        cur = conn.execute(
            """
            INSERT INTO users
                (email, display_name, is_owner, access_status, approved_by, created_at)
            VALUES (?, ?, 1, 'approved', 'owner_setup', ?)
            """,
            (email, display_name, now),
        )
        user_id = cur.lastrowid
        conn.commit()
    finally:
        conn.close()

    return _open_session_response(user_id, url_for("index"))


@app.route("/api/auth/enter", methods=["POST"])
def auth_enter():
    """Enter directly using an approved email ID (no password required)."""
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()

    if "@" not in email or "." not in email.split("@", 1)[1]:
        return jsonify({"ok": False, "error": "Please enter a valid email ID."}), 400

    conn = get_connection()
    try:
        user = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(?) AND access_status = 'approved'",
            (email,),
        ).fetchone()

        if user:
            user_id = user["id"]
            return _open_session_response(user_id, url_for("index"))

        req_row = conn.execute(
            "SELECT status, display_name FROM access_requests WHERE LOWER(email) = LOWER(?)",
            (email,),
        ).fetchone()
        req_status = req_row["status"] if req_row else None
    finally:
        conn.close()

    return jsonify(
        {
            "ok": False,
            "registered": False,
            "email": email,
            "request_status": req_status,
            "error": "This email is not registered yet. Please request access.",
        }
    ), 403


@app.route("/api/access-requests", methods=["POST"])
def submit_access_request():
    """Allow an unregistered person to submit their Name and Email ID to request access."""
    data = request.get_json(silent=True) or {}
    display_name = (data.get("name") or data.get("display_name") or "").strip()
    email = (data.get("email") or "").strip().lower()

    if not display_name:
        return jsonify({"ok": False, "error": "Please enter your name."}), 400
    if "@" not in email or "." not in email.split("@", 1)[1]:
        return jsonify({"ok": False, "error": "Please enter a valid email ID."}), 400

    conn = get_connection()
    try:
        approved = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND access_status = 'approved'",
            (email,),
        ).fetchone()
        if approved:
            return jsonify(
                {
                    "ok": True,
                    "already_approved": True,
                    "message": "Your email is already approved! You can enter directly.",
                }
            )

        existing = conn.execute(
            "SELECT id, status FROM access_requests WHERE LOWER(email) = LOWER(?)",
            (email,),
        ).fetchone()
        now = utc_now_iso()
        if existing:
            if existing["status"] == "pending":
                conn.execute(
                    "UPDATE access_requests SET display_name = ?, requested_at = ? WHERE id = ?",
                    (display_name, now, existing["id"]),
                )
                conn.commit()
                return jsonify(
                    {
                        "ok": True,
                        "status": "pending",
                        "message": f"Your request for {email} is already pending approval from the owner.",
                    }
                )
            conn.execute(
                """
                UPDATE access_requests
                SET display_name = ?, status = 'pending', requested_at = ?, reviewed_at = NULL, reviewed_by = NULL
                WHERE id = ?
                """,
                (display_name, now, existing["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO access_requests (email, display_name, status, requested_at)
                VALUES (?, ?, 'pending', ?)
                """,
                (email, display_name, now),
            )
        conn.commit()
    finally:
        conn.close()

    notify_owner_access_request_async(display_name, email, _get_base_url())

    return jsonify(
        {
            "ok": True,
            "status": "pending",
            "message": f"Access request sent! Once the owner approves {email}, you can enter with just your email ID.",
        }
    ), 201


@app.route("/logout", methods=["GET", "POST"])
def logout():
    """Sign out of the current session."""
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if token:
        conn = get_connection()
        try:
            row = conn.execute(
                "SELECT user_id FROM sessions WHERE token = ?", (token,)
            ).fetchone()
            conn.execute("UPDATE sessions SET is_active = 0 WHERE token = ?", (token,))
            if row:
                conn.execute(
                    "UPDATE users SET last_logout_at = ? WHERE id = ?",
                    (utc_now_iso(), row["user_id"]),
                )
            conn.commit()
        finally:
            conn.close()

    resp = make_response(redirect(url_for("login_page", logged_out="1")))
    resp.delete_cookie(SESSION_COOKIE_NAME)
    return resp


# ---------------------------------------------------------------------------
# Blog Feed, Search, Reader & Admin Notepad Writing Page
# ---------------------------------------------------------------------------


@app.route("/", methods=["GET"])
@login_required
def index():
    query = (request.args.get("q") or "").strip()
    conn = get_connection()
    try:
        if query:
            rows = conn.execute(
                """
                SELECT * FROM journals
                WHERE LOWER(journal_name) LIKE LOWER(?)
                ORDER BY created_at DESC, id DESC
                """,
                (f"%{query}%",),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM journals ORDER BY created_at DESC, id DESC"
            ).fetchall()
        journals = [dict(r) for r in rows]
    finally:
        conn.close()

    return render_template(
        "index.html",
        user=g.current_user,
        pending_count=g.pending_requests_count,
        journals=journals,
        query=query,
        smtp_configured=is_smtp_configured(),
        dev_outbox_enabled=_dev_outbox_enabled(),
    )


@app.route("/api/journals", methods=["GET"])
@login_required
def api_list_journals():
    """Return journals in newest-first chronological order, optionally filtered by journal_name."""
    query = (request.args.get("q") or "").strip()
    conn = get_connection()
    try:
        if query:
            rows = conn.execute(
                """
                SELECT * FROM journals
                WHERE LOWER(journal_name) LIKE LOWER(?)
                ORDER BY created_at DESC, id DESC
                """,
                (f"%{query}%",),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM journals ORDER BY created_at DESC, id DESC"
            ).fetchall()
        return jsonify({"ok": True, "journals": [dict(r) for r in rows]})
    finally:
        conn.close()


@app.route("/journal/<int:journal_id>", methods=["GET"])
@login_required
def view_journal(journal_id: int):
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT * FROM journals WHERE id = ?", (journal_id,)
        ).fetchone()
    finally:
        conn.close()

    if not row:
        return render_template("not_found.html", user=g.current_user), 404

    return render_template("journal.html", user=g.current_user, journal=dict(row))


@app.route("/write", methods=["GET"])
@app.route("/write/<int:journal_id>", methods=["GET"])
@login_required
def write_as_admin(journal_id: int | None = None):
    """Windows Notepad-style writing page accessed via 'Write as Admin'."""
    journal = None
    if journal_id is not None:
        conn = get_connection()
        try:
            row = conn.execute(
                "SELECT * FROM journals WHERE id = ?", (journal_id,)
            ).fetchone()
            if row:
                journal = dict(row)
        finally:
            conn.close()

    return render_template("write.html", user=g.current_user, journal=journal)


@app.route("/api/journals", methods=["POST"])
@login_required
def api_create_journal():
    """Create a new journal post as admin and send email notifications to approved members."""
    data = request.get_json(silent=True) or {}
    journal_name = (data.get("journal_name") or "").strip()
    raw_html = data.get("content_html") or ""

    if not journal_name:
        return jsonify({"ok": False, "error": "Please enter a Journal Name."}), 400
    if len(journal_name) > 160:
        return jsonify({"ok": False, "error": "Journal Name must be 160 characters or fewer."}), 400

    safe_html, plain_text = sanitize_journal_html(raw_html)
    if not plain_text:
        return jsonify({"ok": False, "error": "Your journal entry cannot be empty."}), 400

    font_size = clamp_int(data.get("font_size"), 10, 48, 14)
    line_spacing = clamp_float(data.get("line_spacing"), 1.0, 3.0, 1.5)
    letter_spacing = clamp_float(data.get("letter_spacing"), 0.0, 6.0, 0.0)
    text_color = validate_hex_color(data.get("text_color"), "#000000")
    bg_color = validate_hex_color(data.get("bg_color"), "#FFFFFF")
    is_bold_default = 1 if data.get("is_bold_default") else 0
    font_family = validate_font_family(data.get("font_family"))
    text_align = validate_text_align(data.get("text_align"))
    now = utc_now_iso()

    conn = get_connection()
    try:
        cursor = conn.execute(
            """
            INSERT INTO journals (
                journal_name, content_html, content_text,
                font_size, line_spacing, letter_spacing,
                text_color, bg_color, is_bold_default,
                font_family, text_align,
                author_id, author_email, author_name,
                written_as_admin, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            """,
            (
                journal_name,
                safe_html,
                plain_text,
                font_size,
                line_spacing,
                letter_spacing,
                text_color,
                bg_color,
                is_bold_default,
                font_family,
                text_align,
                g.current_user["id"],
                g.current_user["email"],
                g.current_user["display_name"],
                now,
                now,
            ),
        )
        journal_id = cursor.lastrowid
        conn.commit()
    finally:
        conn.close()

    send_post_notifications_async(
        journal_id=journal_id,
        journal_name=journal_name,
        author_name=g.current_user["display_name"],
        author_email=g.current_user["email"],
        preview_text=plain_text,
        base_url=_get_base_url(),
    )

    return jsonify(
        {
            "ok": True,
            "journal_id": journal_id,
            "redirect": url_for("index"),
        }
    ), 201


@app.route("/api/journals/<int:journal_id>", methods=["PUT"])
@login_required
def api_update_journal(journal_id: int):
    """Update an existing journal post."""
    data = request.get_json(silent=True) or {}
    journal_name = (data.get("journal_name") or "").strip()
    raw_html = data.get("content_html") or ""

    if not journal_name:
        return jsonify({"ok": False, "error": "Please enter a Journal Name."}), 400

    safe_html, plain_text = sanitize_journal_html(raw_html)
    if not plain_text:
        return jsonify({"ok": False, "error": "Your journal entry cannot be empty."}), 400

    font_size = clamp_int(data.get("font_size"), 10, 48, 14)
    line_spacing = clamp_float(data.get("line_spacing"), 1.0, 3.0, 1.5)
    letter_spacing = clamp_float(data.get("letter_spacing"), 0.0, 6.0, 0.0)
    text_color = validate_hex_color(data.get("text_color"), "#000000")
    bg_color = validate_hex_color(data.get("bg_color"), "#FFFFFF")
    is_bold_default = 1 if data.get("is_bold_default") else 0
    font_family = validate_font_family(data.get("font_family"))
    text_align = validate_text_align(data.get("text_align"))

    conn = get_connection()
    try:
        existing = conn.execute(
            "SELECT id FROM journals WHERE id = ?", (journal_id,)
        ).fetchone()
        if not existing:
            return jsonify({"ok": False, "error": "Journal not found."}), 404

        conn.execute(
            """
            UPDATE journals
            SET journal_name = ?,
                content_html = ?,
                content_text = ?,
                font_size = ?,
                line_spacing = ?,
                letter_spacing = ?,
                text_color = ?,
                bg_color = ?,
                is_bold_default = ?,
                font_family = ?,
                text_align = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                journal_name,
                safe_html,
                plain_text,
                font_size,
                line_spacing,
                letter_spacing,
                text_color,
                bg_color,
                is_bold_default,
                font_family,
                text_align,
                utc_now_iso(),
                journal_id,
            ),
        )
        conn.commit()
    finally:
        conn.close()

    return jsonify(
        {
            "ok": True,
            "journal_id": journal_id,
            "redirect": url_for("view_journal", journal_id=journal_id),
        }
    )


@app.route("/api/journals/<int:journal_id>", methods=["DELETE"])
@login_required
def api_delete_journal(journal_id: int):
    conn = get_connection()
    try:
        cur = conn.execute("DELETE FROM journals WHERE id = ?", (journal_id,))
        conn.commit()
        if cur.rowcount == 0:
            return jsonify({"ok": False, "error": "Journal not found."}), 404
    finally:
        conn.close()
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Access Management (Requests, Approvals & Direct Grant)
# ---------------------------------------------------------------------------


@app.route("/access", methods=["GET"])
@app.route("/invites", methods=["GET"])
@login_required
def access_page():
    conn = get_connection()
    try:
        members = [
            dict(r)
            for r in conn.execute(
                """
                SELECT id, email, display_name, is_owner, access_status,
                       approved_by, created_at, last_login_at
                FROM users
                ORDER BY is_owner DESC, created_at DESC
                """
            ).fetchall()
        ]
        requests_list = [
            dict(r)
            for r in conn.execute(
                """
                SELECT * FROM access_requests
                ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, requested_at DESC
                """
            ).fetchall()
        ]
    finally:
        conn.close()

    return render_template(
        "access.html",
        user=g.current_user,
        members=members,
        access_requests=requests_list,
        pending_count=g.pending_requests_count,
        smtp_configured=is_smtp_configured(),
    )


@app.route("/api/access-requests/<int:req_id>/approve", methods=["POST"])
@owner_required
def api_approve_request(req_id: int):
    """Approve an access request and store the email permanently in users for future usage."""
    conn = get_connection()
    try:
        req_row = conn.execute(
            "SELECT * FROM access_requests WHERE id = ?", (req_id,)
        ).fetchone()
        if not req_row:
            return jsonify({"ok": False, "error": "Access request not found."}), 404

        email = req_row["email"].strip().lower()
        display_name = req_row["display_name"].strip()
        now = utc_now_iso()

        existing_user = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = LOWER(?)", (email,)
        ).fetchone()
        if existing_user:
            conn.execute(
                """
                UPDATE users
                SET display_name = ?, access_status = 'approved', approved_by = ?
                WHERE id = ?
                """,
                (display_name, g.current_user["email"], existing_user["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO users
                    (email, display_name, is_owner, access_status, approved_by, created_at)
                VALUES (?, ?, 0, 'approved', ?, ?)
                """,
                (email, display_name, g.current_user["email"], now),
            )

        conn.execute(
            """
            UPDATE access_requests
            SET status = 'approved', reviewed_at = ?, reviewed_by = ?
            WHERE id = ?
            """,
            (now, g.current_user["email"], req_id),
        )
        conn.commit()
    finally:
        conn.close()

    login_url = f"{_get_base_url()}/login"
    send_email(
        email,
        "Your Shared Journals Access Has Been Approved!",
        (
            f"Hi {display_name},\n\n"
            f"{g.current_user['display_name']} approved your access to Shared Journals.\n"
            f"You can now read, write as admin, and share journals anytime — no password needed!\n\n"
            f"Just open {login_url} and enter your email ID ({email}).\n"
        ),
        "access_approved",
    )

    return jsonify({"ok": True, "message": f"Approved {email} and stored for future access."})


@app.route("/api/access-requests/<int:req_id>/deny", methods=["POST"])
@owner_required
def api_deny_request(req_id: int):
    conn = get_connection()
    try:
        cur = conn.execute(
            """
            UPDATE access_requests
            SET status = 'denied', reviewed_at = ?, reviewed_by = ?
            WHERE id = ?
            """,
            (utc_now_iso(), g.current_user["email"], req_id),
        )
        conn.commit()
        if cur.rowcount == 0:
            return jsonify({"ok": False, "error": "Access request not found."}), 404
    finally:
        conn.close()
    return jsonify({"ok": True})


@app.route("/api/access/grant", methods=["POST"])
@owner_required
def api_grant_access():
    """Directly add and approve an email ID for future usage."""
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    display_name = (data.get("display_name") or "").strip()

    if "@" not in email or "." not in email.split("@", 1)[1]:
        return jsonify({"ok": False, "error": "Please enter a valid email ID."}), 400
    if not display_name:
        display_name = email.split("@", 1)[0]

    conn = get_connection()
    try:
        existing = conn.execute(
            "SELECT id, access_status FROM users WHERE LOWER(email) = LOWER(?)", (email,)
        ).fetchone()
        now = utc_now_iso()
        if existing:
            if existing["access_status"] == "approved":
                return jsonify({"ok": False, "error": f"{email} already has access."}), 409
            conn.execute(
                "UPDATE users SET access_status = 'approved', display_name = ?, approved_by = ? WHERE id = ?",
                (display_name, g.current_user["email"], existing["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO users
                    (email, display_name, is_owner, access_status, approved_by, created_at)
                VALUES (?, ?, 0, 'approved', ?, ?)
                """,
                (email, display_name, g.current_user["email"], now),
            )
        conn.execute(
            """
            UPDATE access_requests
            SET status = 'approved', reviewed_at = ?, reviewed_by = ?
            WHERE LOWER(email) = LOWER(?)
            """,
            (now, g.current_user["email"], email),
        )
        conn.commit()
    finally:
        conn.close()

    login_url = f"{_get_base_url()}/login"
    send_email(
        email,
        f"You Have Access to Shared Journals — {g.current_user['display_name']}",
        (
            f"Hi {display_name},\n\n"
            f"{g.current_user['display_name']} granted you access to Shared Journals.\n"
            f"Just go to {login_url} and enter your email ID ({email}) — no password required.\n"
        ),
        "access_approved",
    )

    return jsonify({"ok": True, "message": f"Granted access to {email}."}), 201


@app.route("/api/access/<int:user_id>", methods=["DELETE"])
@owner_required
def api_revoke_access(user_id: int):
    if user_id == g.current_user["id"]:
        return jsonify({"ok": False, "error": "You cannot revoke your own owner access."}), 400

    conn = get_connection()
    try:
        conn.execute(
            "UPDATE users SET access_status = 'revoked' WHERE id = ?",
            (user_id,),
        )
        conn.execute("UPDATE sessions SET is_active = 0 WHERE user_id = ?", (user_id,))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"ok": True})


@app.route("/outbox", methods=["GET"])
def dev_outbox_page():
    """Local email log viewer for testing notifications without SMTP."""
    if not _dev_outbox_enabled():
        return "Dev outbox is disabled.", 404

    if is_smtp_configured() and g.current_user is None:
        return redirect(url_for("login_page"))

    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT * FROM email_logs ORDER BY id DESC LIMIT 50"
        ).fetchall()
        logs = [dict(r) for r in rows]
    finally:
        conn.close()

    return render_template(
        "outbox.html",
        user=g.current_user,
        logs=logs,
        smtp_configured=is_smtp_configured(),
    )


if __name__ == "__main__":
    host = os.environ.get("APP_HOST", "127.0.0.1")
    port = int(os.environ.get("APP_PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "0").strip() == "1"
    app.run(host=host, port=port, debug=debug)
