# Shared Journals (v1.3) — Cloudflare Workers + D1 Blog

A private, invite/approval-only journal blog running 24/7 on **Cloudflare Workers** + **Cloudflare D1 (SQLite)** + **HTML/CSS/JS**, with **Gmail notifications** via Google Apps Script and a **Windows Notepad** admin editor.

## Features (v1.3)

- **Email ID + Name-as-Password Login + Request Access Popup**:
  - Approved friends enter using their **Email ID** and their **Name** (considered as their password).
  - Unregistered emails open a **Request Access** popup asking for **Name** and **Email ID**.
  - The blog owner approves requests at `/access` (visible only to the owner), storing the email permanently in Cloudflare D1.
- **Profile Space & Admins Directory (`/profile`)**:
  - Each member has their own profile space showing their Name (with **Update Name**, which also updates their login password), Email ID, and a list of their own journals with author-only **Edit Journal** controls.
  - Includes an Admins Directory showing each admin's Name, Email ID, and a clickable link to their most recent blog.
- **Organised Feed, Filter Search & Mandatory Flair (Genre)**:
  - The front page shows clean, compact cards (clickable heading/title, admin name, Indian date & time `DD/MM/YYYY` IST, and genre flair) that open into a wide full-journal reader.
  - Search bar filters by **All (Title & Admin)**, **Journal Name**, or **Admin Name**.
  - Publishing requires a **Flair (Genre)** tag.
- **1000-Word Comments**:
  - Members can post and delete comments (up to 1000 words) on each journal page.
- **Write as Admin (Windows Notepad Editor)**:
  - Every approved member sees **Write as Admin**, opening a Windows Notepad-style editor with **Font Family**, **Bold**, **Italic**, **Underline**, **Strikethrough**, **Headings / Quote Block**, **Text Case**, **Alignment**, **Text Size**, **Line & Letter Spacing**, **Text Color**, **Highlight Color**, and **Paper Color**.
- **Gmail Notifications**:
  - Sends Gmail notifications when someone requests access, when access is approved, and whenever a new journal is posted.

---

## How to Deploy on Cloudflare from GitHub (Step-by-Step)

### Step 1: Create the Cloudflare D1 Database
1. Log in at **https://dash.cloudflare.com**.
2. In the left sidebar, go to **Storage & Databases** -> **D1 SQL Database**.
3. Click **Create**, name it **`shared-journals-db`**, and click **Create**.
4. Copy the **Database ID** (UUID) shown on the database overview page.
5. Open the **Console** tab inside that D1 database, paste the entire contents of [`schema.sql`](schema.sql), and click **Execute**.

### Step 2: Add Your Database ID to `wrangler.toml` on GitHub
1. Open [`wrangler.toml`](wrangler.toml) in your GitHub repository (`SanjayKumar200506/Blog.com`).
2. Click the **pencil icon (Edit this file)**.
3. Replace `PASTE_YOUR_CLOUDFLARE_D1_DATABASE_ID_HERE` with your actual D1 **Database ID** from Step 1.
4. Click **Commit changes**.

### Step 3: Deploy via GitHub to Cloudflare Workers
1. In the Cloudflare Dashboard, go to **Compute (Workers & Pages)** -> **Create**.
2. Under **Continue with GitHub**, select your **`Blog.com`** repository.
3. Use these build settings:
   - **Production branch:** `main`
   - **Build command:** *(leave empty)*
   - **Deploy command:** `npx wrangler deploy`
4. Click **Save and Deploy**.
5. Once deployed, Cloudflare gives you a permanent 24/7 URL like `https://shared-journals.<your-name>.workers.dev`.

### Step 4: Enable Free Gmail Notifications (Google Apps Script)
Because Cloudflare Workers cannot connect directly over SMTP port 587, emails are sent through a free Google Apps Script attached to your Gmail account:
1. Open **https://script.google.com** while signed into your Gmail account and click **New project**.
2. Paste the contents of [`google-apps-script/Code.gs`](google-apps-script/Code.gs).
3. Change `WEBHOOK_SECRET` at the top to a random secret phrase of your choice and save.
4. Click **Deploy** -> **New deployment** -> type **Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
5. Authorize Gmail permission when Google asks, and copy the generated **Web app URL** (`https://script.google.com/macros/s/.../exec`).
6. In Cloudflare Dashboard -> **Workers & Pages** -> **`shared-journals`** -> **Settings** -> **Variables and Secrets**, click **Add** twice (choose **Secret** type for both):
   - `GMAIL_WEBHOOK_URL` = your Web App URL
   - `GMAIL_WEBHOOK_SECRET` = the exact secret phrase you put in `Code.gs`

### Step 5: First-Time Blog Setup
1. Open your live `https://shared-journals.<your-name>.workers.dev` URL.
2. Enter **your Name** and **your Email ID** on the First-Time Setup card to become the blog owner.
3. Share the link with your friends — when they enter their email, they'll get the **Request Access** popup, and you can approve them under **Access & Members**!

---

*The original local Python/Flask version is preserved inside [`legacy-python/`](legacy-python/) if you ever want to run locally without Cloudflare.*
