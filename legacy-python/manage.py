"""Command-line helper to manage Shared Journals access from PowerShell."""
import sys

from db import get_connection, init_db, utc_now_iso


def list_all() -> None:
    conn = get_connection()
    try:
        users = conn.execute(
            "SELECT id, email, display_name, is_owner, access_status FROM users ORDER BY id"
        ).fetchall()
        reqs = conn.execute(
            "SELECT id, email, display_name, status, requested_at FROM access_requests ORDER BY id"
        ).fetchall()
    finally:
        conn.close()

    print("\n=== Registered Users ===")
    if not users:
        print("  (none)")
    for u in users:
        role = "OWNER" if u["is_owner"] else "member"
        print(f"  [{u['id']}] {u['email']} ({u['display_name']}) - {u['access_status']} [{role}]")

    print("\n=== Access Requests ===")
    if not reqs:
        print("  (none)")
    for r in reqs:
        print(f"  [{r['id']}] {r['email']} ({r['display_name']}) - {r['status']} ({r['requested_at']})")
    print()


def grant_email(email: str, name: str | None = None, make_owner: bool = False) -> None:
    email_clean = email.strip().lower()
    if "@" not in email_clean:
        print("Error: please provide a valid email address.")
        sys.exit(1)

    now = utc_now_iso()
    conn = get_connection()
    try:
        req = conn.execute(
            "SELECT display_name FROM access_requests WHERE LOWER(email) = LOWER(?)",
            (email_clean,),
        ).fetchone()
        display_name = (name or (req["display_name"] if req else email_clean.split("@", 1)[0])).strip()

        existing = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = LOWER(?)", (email_clean,)
        ).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE users
                SET access_status = 'approved',
                    display_name = ?,
                    is_owner = CASE WHEN ? = 1 THEN 1 ELSE is_owner END,
                    approved_by = 'cli_manage'
                WHERE id = ?
                """,
                (display_name, 1 if make_owner else 0, existing["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO users (email, display_name, is_owner, access_status, approved_by, created_at)
                VALUES (?, ?, ?, 'approved', 'cli_manage', ?)
                """,
                (email_clean, display_name, 1 if make_owner else 0, now),
            )

        conn.execute(
            """
            UPDATE access_requests
            SET status = 'approved', reviewed_at = ?, reviewed_by = 'cli_manage'
            WHERE LOWER(email) = LOWER(?)
            """,
            (now, email_clean),
        )
        conn.commit()
    finally:
        conn.close()

    role_label = "owner" if make_owner else "approved member"
    print(f"Granted access to {email_clean} ({display_name}) as {role_label}.")


def approve_all_pending() -> None:
    conn = get_connection()
    try:
        pending = conn.execute(
            "SELECT email, display_name FROM access_requests WHERE status = 'pending'"
        ).fetchall()
    finally:
        conn.close()

    if not pending:
        print("No pending access requests found.")
        return

    for row in pending:
        grant_email(row["email"], row["display_name"])


def print_usage() -> None:
    print(
        "Usage:\n"
        "  python manage.py list\n"
        "  python manage.py approve <email>\n"
        "  python manage.py approve-all\n"
        "  python manage.py grant <email> [name]\n"
        "  python manage.py make-owner <email> [name]\n"
    )


if __name__ == "__main__":
    init_db()
    if len(sys.argv) < 2:
        print_usage()
        sys.exit(0)

    cmd = sys.argv[1].lower()
    if cmd == "list":
        list_all()
    elif cmd == "approve" and len(sys.argv) >= 3:
        grant_email(sys.argv[2], sys.argv[3] if len(sys.argv) >= 4 else None)
    elif cmd == "approve-all":
        approve_all_pending()
    elif cmd == "grant" and len(sys.argv) >= 3:
        grant_email(sys.argv[2], sys.argv[3] if len(sys.argv) >= 4 else None)
    elif cmd == "make-owner" and len(sys.argv) >= 3:
        grant_email(sys.argv[2], sys.argv[3] if len(sys.argv) >= 4 else None, make_owner=True)
    else:
        print_usage()
        sys.exit(1)
