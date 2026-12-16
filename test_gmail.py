"""Quick CLI script to verify Gmail SMTP settings in .env."""
import sys

from db import init_db
from emailer import is_smtp_configured, load_dotenv, send_email


def main() -> int:
    load_dotenv()
    init_db()

    if not is_smtp_configured():
        print(
            "Gmail SMTP is NOT configured yet.\n"
            "1. Copy .env.example to .env\n"
            "2. Set SMTP_USER to your Gmail address\n"
            "3. Set SMTP_PASSWORD to your 16-character Google App Password\n"
        )
        return 1

    recipient = sys.argv[1].strip() if len(sys.argv) >= 2 else ""
    if "@" not in recipient:
        print("Usage: python test_gmail.py recipient@gmail.com")
        return 1

    ok, detail = send_email(
        recipient_email=recipient,
        subject="[Shared Journals] Gmail SMTP Test",
        body=(
            "Success! Your Shared Journals app can send emails through Gmail SMTP.\n"
            "Access notifications and new journal notifications are ready.\n"
        ),
        email_type="gmail_test",
    )
    if ok:
        print(f"Test email sent successfully to {recipient} ({detail}).")
        return 0
    print(f"Failed to send test email: {detail}")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
