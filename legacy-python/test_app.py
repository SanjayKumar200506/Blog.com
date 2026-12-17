import os
import tempfile
import time
import unittest
from pathlib import Path

# Point test suite to an isolated temporary SQLite file before importing app.
_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["DATABASE_PATH"] = str(Path(_TMP_DIR.name) / "test_journal_blog.db")
os.environ["DEV_OUTBOX"] = "1"
os.environ.pop("SMTP_HOST", None)
os.environ.pop("SMTP_USER", None)
os.environ.pop("SMTP_PASSWORD", None)

import app as blog_app  # noqa: E402
from db import get_connection, init_db  # noqa: E402


class JournalBlogTestCase(unittest.TestCase):
    def setUp(self) -> None:
        db_file = Path(os.environ["DATABASE_PATH"])
        if db_file.exists():
            db_file.unlink()
        init_db()
        blog_app.app.config["TESTING"] = True
        self.client = blog_app.app.test_client()

    def _bootstrap_owner(self, email: str = "owner@example.com", name: str = "Owner"):
        res = self.client.post(
            "/api/auth/bootstrap",
            json={"email": email, "display_name": name},
        )
        self.assertEqual(res.status_code, 200)
        return res

    def test_passwordless_email_entry_request_popup_and_owner_approval(self) -> None:
        # 1. Bootstrap owner (logs straight in without any password)
        self._bootstrap_owner("owner@example.com", "Owner")
        self.assertEqual(self.client.get("/").status_code, 200)

        # 2. Second bootstrap attempt must fail
        res = self.client.post(
            "/api/auth/bootstrap",
            json={"email": "other@example.com", "display_name": "Other"},
        )
        self.assertEqual(res.status_code, 403)

        # 3. Log out and verify unregistered email triggers registered=False (for Request Access popup)
        self.client.post("/logout")
        self.assertEqual(self.client.get("/").status_code, 302)

        enter_unreg = self.client.post(
            "/api/auth/enter",
            json={"email": "friend@example.com"},
        )
        self.assertEqual(enter_unreg.status_code, 403)
        self.assertFalse(enter_unreg.get_json()["registered"])

        # 4. Friend submits Request Access popup with Name + Email ID
        req_res = self.client.post(
            "/api/access-requests",
            json={"name": "Best Friend", "email": "friend@example.com"},
        )
        self.assertEqual(req_res.status_code, 201)

        # Still cannot enter until owner approves
        still_blocked = self.client.post(
            "/api/auth/enter",
            json={"email": "friend@example.com"},
        )
        self.assertEqual(still_blocked.status_code, 403)
        self.assertEqual(still_blocked.get_json()["request_status"], "pending")

        # 5. Owner enters with just email ID (no password!) and approves friend
        owner_enter = self.client.post(
            "/api/auth/enter",
            json={"email": "owner@example.com"},
        )
        self.assertEqual(owner_enter.status_code, 200)

        conn = get_connection()
        try:
            req_id = conn.execute(
                "SELECT id FROM access_requests WHERE email = 'friend@example.com'"
            ).fetchone()["id"]
        finally:
            conn.close()

        approve_res = self.client.post(f"/api/access-requests/{req_id}/approve")
        self.assertEqual(approve_res.status_code, 200)

        # 6. Friend can now enter directly with just their email ID (stored for future usage!)
        self.client.post("/logout")
        friend_enter = self.client.post(
            "/api/auth/enter",
            json={"email": "friend@example.com"},
        )
        self.assertEqual(friend_enter.status_code, 200)
        self.assertEqual(self.client.get("/").status_code, 200)

        # Friend can also open Write as Admin, but cannot approve/revoke others
        self.assertEqual(self.client.get("/write").status_code, 200)
        revoke_attempt = self.client.delete("/api/access/1")
        self.assertEqual(revoke_attempt.status_code, 403)

    def test_chronological_order_search_notepad_text_styles_and_notifications(self) -> None:
        self._bootstrap_owner("owner@example.com", "Owner")

        # Owner grants direct access to a friend
        grant_res = self.client.post(
            "/api/access/grant",
            json={"email": "friend@example.com", "display_name": "BestFriend"},
        )
        self.assertEqual(grant_res.status_code, 201)

        # Verify Write as Admin page includes Notepad + new text styles
        write_page = self.client.get("/write")
        self.assertEqual(write_page.status_code, 200)
        self.assertIn(b"Notepad", write_page.data)
        self.assertIn(b"Line Spacing", write_page.data)
        self.assertIn(b"Highlight:", write_page.data)
        self.assertIn(b"Georgia (Serif)", write_page.data)

        # Post 1 (older) with custom font family, alignment, italic, underline, spacing, colors
        res1 = self.client.post(
            "/api/journals",
            json={
                "journal_name": "Morning Coffee Thoughts",
                "content_html": "<div><i>First</i> <u>journal</u> <s>entry</s></div>",
                "font_family": 'Georgia, "Times New Roman", serif',
                "font_size": 16,
                "text_align": "center",
                "line_spacing": 1.8,
                "letter_spacing": 1.0,
                "text_color": "#000080",
                "bg_color": "#FFFDF5",
                "is_bold_default": True,
            },
        )
        self.assertEqual(res1.status_code, 201)

        # Post 2 (newer) with XSS payload attempt that must be stripped
        res2 = self.client.post(
            "/api/journals",
            json={
                "journal_name": "Midnight Rain Diary",
                "content_html": '<b>Second entry</b><script>alert("xss")</script>',
                "font_family": 'Consolas, "Lucida Console", monospace',
                "font_size": 14,
                "text_align": "left",
                "line_spacing": 1.5,
                "letter_spacing": 0,
                "text_color": "#000000",
                "bg_color": "#FFFFFF",
                "is_bold_default": False,
            },
        )
        self.assertEqual(res2.status_code, 201)

        time.sleep(0.3)

        # Verify newest-first chronological ordering (older goes down)
        feed_res = self.client.get("/api/journals")
        self.assertEqual(feed_res.status_code, 200)
        journals = feed_res.get_json()["journals"]
        self.assertEqual(len(journals), 2)
        self.assertEqual(journals[0]["journal_name"], "Midnight Rain Diary")
        self.assertEqual(journals[1]["journal_name"], "Morning Coffee Thoughts")
        self.assertEqual(journals[1]["text_align"], "center")
        self.assertEqual(journals[1]["font_family"], 'Georgia, "Times New Roman", serif')
        self.assertNotIn("<script>", journals[0]["content_html"])
        self.assertNotIn("alert", journals[0]["content_html"])

        # Verify search by journal name
        search_res = self.client.get("/api/journals?q=Coffee")
        search_data = search_res.get_json()["journals"]
        self.assertEqual(len(search_data), 1)
        self.assertEqual(search_data[0]["journal_name"], "Morning Coffee Thoughts")

        # Verify email notifications were logged for both approved members
        conn = get_connection()
        try:
            notifs = conn.execute(
                "SELECT recipient_email FROM email_logs WHERE email_type = 'post_notification'"
            ).fetchall()
            recipients = {r["recipient_email"] for r in notifs}
        finally:
            conn.close()
        self.assertIn("owner@example.com", recipients)
        self.assertIn("friend@example.com", recipients)


if __name__ == "__main__":
    unittest.main()
