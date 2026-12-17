/**
 * Google Apps Script — Free Gmail Relay for Cloudflare Workers
 *
 * Setup (2 minutes):
 * 1. Open https://script.google.com while signed into your Gmail account.
 * 2. Click "New project", paste this entire code, and save.
 * 3. Change WEBHOOK_SECRET below to a long random secret (and put the exact same
 *    value in Cloudflare Worker -> Settings -> Variables & Secrets -> GMAIL_WEBHOOK_SECRET).
 * 4. Click Deploy -> New deployment -> Select type: "Web app".
 *    - Execute as: "Me"
 *    - Who has access: "Anyone"
 * 5. Authorize Gmail permission when prompted, then copy the Web App URL into
 *    Cloudflare Worker -> Settings -> Variables & Secrets -> GMAIL_WEBHOOK_URL.
 */

const WEBHOOK_SECRET = "CHANGE_THIS_TO_YOUR_RANDOM_SECRET";

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents || "{}");
    if (!WEBHOOK_SECRET || payload.secret !== WEBHOOK_SECRET) {
      return ContentService
        .createTextOutput(JSON.stringify({ ok: false, error: "Unauthorized" }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const to = String(payload.to || "").trim();
    const subject = String(payload.subject || "").trim();
    const body = String(payload.body || "");

    if (!to || !subject) {
      return ContentService
        .createTextOutput(JSON.stringify({ ok: false, error: "Missing to or subject" }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    GmailApp.sendEmail(to, subject, body);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
