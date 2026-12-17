import os
import smtplib
import threading
from email.message import EmailMessage
from pathlib import Path

from db import get_connection, utc_now_iso

BASE_DIR = Path(__file__).resolve().parent


def load_dotenv(env_path: Path | None = None) -> None:
    """Load key=value pairs from .env into os.environ if not already set."""
    target = env_path or (BASE_DIR / ".env")
    if not target.exists():
        return
    for raw_line in target.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def is_smtp_configured() -> bool:
    """Return True if SMTP host, user, and password are configured."""
    return bool(
        os.environ.get("SMTP_HOST", "").strip()
        and os.environ.get("SMTP_USER", "").strip()
        and os.environ.get("SMTP_PASSWORD", "").strip()
    )


def _record_email_log(
    recipient_email: str,
    subject: str,
    body: str,
    email_type: str,
    status: str,
    error_message: str | None = None,
) -> None:
    conn = get_connection()
    try:
        conn.execute(
            """
            INSERT INTO email_logs
                (recipient_email, subject, body, email_type, status, error_message, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (recipient_email, subject, body, email_type, status, error_message, utc_now_iso()),
        )
        conn.commit()
    finally:
        conn.close()


def send_email(recipient_email: str, subject: str, body: str, email_type: str) -> tuple[bool, str]:
    """Send an email via SMTP if configured, otherwise log to the dev outbox and console."""
    if not is_smtp_configured():
        _record_email_log(recipient_email, subject, body, email_type, "logged_dev_outbox", None)
        print(f"\n[EMAIL DEV OUTBOX] To: {recipient_email} | Subject: {subject}\n{body}\n")
        return True, "logged_dev_outbox"

    smtp_host = os.environ.get("SMTP_HOST", "").strip()
    smtp_port = int(os.environ.get("SMTP_PORT", "587").strip() or "587")
    smtp_user = os.environ.get("SMTP_USER", "").strip()
    smtp_pass = os.environ.get("SMTP_PASSWORD", "").strip()
    smtp_from = os.environ.get("SMTP_FROM", "").strip() or smtp_user
    use_tls = os.environ.get("SMTP_USE_TLS", "1").strip() != "0"

    msg = EmailMessage()
    msg["From"] = smtp_from
    msg["To"] = recipient_email
    msg["Subject"] = subject
    msg.set_content(body)

    try:
        if smtp_port == 465:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15) as server:
                server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                if use_tls:
                    server.starttls()
                server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        _record_email_log(recipient_email, subject, body, email_type, "sent_smtp", None)
        return True, "sent_smtp"
    except Exception as exc:
        err = str(exc)
        _record_email_log(recipient_email, subject, body, email_type, "failed", err)
        print(f"[EMAIL ERROR] Failed to send to {recipient_email}: {err}")
        return False, err


def notify_owner_access_request_async(
    requester_name: str,
    requester_email: str,
    base_url: str,
) -> None:
    """Notify blog owner(s) via email when someone submits an access request."""
    conn = get_connection()
    try:
        owners = conn.execute(
            "SELECT email, display_name FROM users WHERE is_owner = 1 AND access_status = 'approved'"
        ).fetchall()
        recipients = [(row["email"], row["display_name"]) for row in owners]
    finally:
        conn.close()

    if not recipients:
        return

    access_url = f"{base_url.rstrip('/')}/access"

    def _worker() -> None:
        for owner_email, owner_name in recipients:
            subject = f"[Access Request] {requester_name} ({requester_email}) wants to join Shared Journals"
            body = (
                f"Hi {owner_name},\n\n"
                f"{requester_name} ({requester_email}) requested access to your Shared Journals blog.\n\n"
                f"Review and approve/deny their request here:\n{access_url}\n"
            )
            send_email(owner_email, subject, body, "access_request")

    threading.Thread(target=_worker, daemon=True).start()


def send_post_notifications_async(
    journal_id: int,
    journal_name: str,
    author_name: str,
    author_email: str,
    preview_text: str,
    base_url: str,
) -> None:
    """Notify every approved member's respective email when a new journal post is published."""
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT email, display_name FROM users WHERE access_status = 'approved'"
        ).fetchall()
        recipients = [(row["email"], row["display_name"]) for row in rows]
    finally:
        conn.close()

    if not recipients:
        return

    snippet = preview_text[:280].strip()
    if len(preview_text) > 280:
        snippet += "..."
    journal_url = f"{base_url.rstrip('/')}/journal/{journal_id}"

    def _worker() -> None:
        for email_addr, display_name in recipients:
            if email_addr.lower() == author_email.lower():
                subject = f"[Journal Published] {journal_name}"
                body = (
                    f"Hi {display_name},\n\n"
                    f"Your journal \"{journal_name}\" has been published as Admin.\n\n"
                    f"Preview:\n{snippet or '(Empty note)'}\n\n"
                    f"Read it here: {journal_url}\n"
                )
            else:
                subject = f"[New Journal] {journal_name} — by {author_name}"
                body = (
                    f"Hi {display_name},\n\n"
                    f"{author_name} ({author_email}) just shared a new journal titled \"{journal_name}\".\n\n"
                    f"Preview:\n{snippet or '(Empty note)'}\n\n"
                    f"Read the full journal: {journal_url}\n"
                )
            send_email(email_addr, subject, body, "post_notification")

    threading.Thread(target=_worker, daemon=True).start()
