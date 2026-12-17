import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = BASE_DIR / "journal_blog.db"
SCHEMA_PATH = BASE_DIR / "schema.sql"


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def get_db_path() -> Path:
    """Return the configured SQLite database file path."""
    env_path = os.environ.get("DATABASE_PATH", "").strip()
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def get_connection() -> sqlite3.Connection:
    """Open a SQLite connection with row access by column name."""
    conn = sqlite3.connect(get_db_path(), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def _existing_columns(conn: sqlite3.Connection, table_name: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return {row["name"] for row in rows}


def _migrate_existing_schema(conn: sqlite3.Connection) -> None:
    """Safely upgrade any existing database created by the previous version."""
    user_cols = _existing_columns(conn, "users")
    if "is_owner" not in user_cols:
        conn.execute("ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0")
    if "access_status" not in user_cols:
        conn.execute("ALTER TABLE users ADD COLUMN access_status TEXT NOT NULL DEFAULT 'approved'")
        if "is_invited" in user_cols:
            conn.execute(
                "UPDATE users SET access_status = CASE WHEN is_invited = 1 THEN 'approved' ELSE 'revoked' END"
            )
    if "approved_by" not in user_cols:
        conn.execute("ALTER TABLE users ADD COLUMN approved_by TEXT")
        if "invited_by" in user_cols:
            conn.execute("UPDATE users SET approved_by = invited_by")

    # Ensure at least the earliest approved user is marked owner if none is set yet.
    owner_count = conn.execute(
        "SELECT COUNT(*) AS cnt FROM users WHERE is_owner = 1 AND access_status = 'approved'"
    ).fetchone()["cnt"]
    if owner_count == 0:
        first_user = conn.execute(
            "SELECT id FROM users WHERE access_status = 'approved' ORDER BY id ASC LIMIT 1"
        ).fetchone()
        if first_user:
            conn.execute("UPDATE users SET is_owner = 1 WHERE id = ?", (first_user["id"],))

    journal_cols = _existing_columns(conn, "journals")
    if "text_align" not in journal_cols:
        conn.execute("ALTER TABLE journals ADD COLUMN text_align TEXT NOT NULL DEFAULT 'left'")


def init_db() -> None:
    """Initialize database tables from schema.sql, migrate if needed, and seed approved emails."""
    schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
    conn = get_connection()
    try:
        conn.executescript(schema_sql)
        _migrate_existing_schema(conn)

        raw_invited = os.environ.get("INVITED_EMAILS", "").strip()
        if raw_invited:
            now = utc_now_iso()
            for idx, item in enumerate(raw_invited.split(",")):
                email = item.strip().lower()
                if "@" in email:
                    display_name = email.split("@", 1)[0]
                    is_owner = 1 if idx == 0 else 0
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO users
                            (email, display_name, is_owner, access_status, approved_by, created_at)
                        VALUES (?, ?, ?, 'approved', 'env_seed', ?)
                        """,
                        (email, display_name, is_owner, now),
                    )
        conn.commit()
    finally:
        conn.close()
