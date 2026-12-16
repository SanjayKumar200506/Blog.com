# Shared Journals — Private Access Blog Website

A Python (Flask) + SQL (SQLite) + HTML/CSS/JS private journal blog where approved friends can read and write journals together — with zero passwords to remember.

## Features Implemented

- **Passwordless Email Access + Request Access Popup**:
  - Approved users enter using **only their Email ID** (no password required).
  - If someone enters an unregistered email ID, a **Request Access** popup opens asking for their **Name** and **Email ID**.
  - Once the blog owner approves the request at `/access` (or grants access directly), that email is saved permanently in SQLite so they can enter, read, and write anytime.
- **Chronological Feed**:
  - Newest posts appear at the top; older posts move down every time a new journal arrives (`ORDER BY created_at DESC, id DESC`).
- **Search by Journal Name**:
  - Every journal has a name/title and can be searched instantly from the search bar.
- **Write as Admin (Windows Notepad Editor with Rich Text Styles)**:
  - Every approved member sees **Write as Admin**, opening a Windows Notepad-style writing page (`<Journal Name> - Notepad`, menu bar, status bar with `Ln/Col`, word/char counts).
  - Includes controls for **Font Family**, **Bold**, **Italic**, **Underline**, **Strikethrough**, **Headings / Quote Block**, **Text Case** transforms, **Text Alignment**, **Text Size** (`10px`–`36px`), **Line & Letter Spacing**, **Text Color**, **Highlight Color**, and **Paper / Background Color**.
- **Gmail Notifications**:
  - Sends email notifications to approved members' respective Gmail/email addresses whenever a new journal is published, notifies the owner on new access requests, and notifies the requester when approved.

---

## Step 1: Set Up Gmail Sending (Required for Live Invites & Post Notifications)

Google requires a **16-character App Password** (not your regular Gmail password) for SMTP:

1. Enable **2-Step Verification** on your Google Account.
2. Go to Google Account -> Security -> **App passwords** and create an App Password for "Mail".
3. Copy `.env.example` to `.env` in this folder and fill in your details:
   ```env
   FLASK_SECRET_KEY=put-a-long-random-string-here
   DEV_OUTBOX=0
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=yourgmail@gmail.com
   SMTP_PASSWORD=your16charapppassword
   SMTP_FROM=yourgmail@gmail.com
   SMTP_USE_TLS=1
   ```
4. Test Gmail delivery from PowerShell before sharing:
   ```powershell
   python test_gmail.py friend@gmail.com
   ```

*(Never commit `.env` or `*.db` to GitHub — `.gitignore` already excludes them.)*

---

## Step 2: Run Locally & Share Live via Cloudflare Tunnel

Because this app runs Python (Flask) + SQLite + Gmail SMTP, you can expose it live over HTTPS for free using **Cloudflare Tunnel**:

1. Install dependencies (if needed):
   ```powershell
   pip install -r requirements.txt
   ```
2. Start the Flask server in PowerShell Window 1:
   ```powershell
   python app.py
   ```
3. Install `cloudflared` (once) via `winget install --id Cloudflare.cloudflared`, then in PowerShell Window 2 run:
   ```powershell
   cloudflared tunnel --url http://127.0.0.1:5000
   ```
4. Share the generated `https://*.trycloudflare.com` link with the friends you invite via Gmail!

*(Optional: Use `python manage.py list` or `python manage.py approve <email>` from PowerShell to manage access from the terminal as well.)*

---

## Run Tests

```powershell
python -m unittest test_app.py -v
```
