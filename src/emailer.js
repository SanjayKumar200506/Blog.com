export function utcNowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function isGmailWebhookConfigured(env) {
  return Boolean(
    String(env.GMAIL_WEBHOOK_URL || "").trim() &&
      String(env.GMAIL_WEBHOOK_SECRET || "").trim()
  );
}

async function recordEmailLog(
  db,
  recipientEmail,
  subject,
  body,
  emailType,
  status,
  errorMessage = null
) {
  await db
    .prepare(
      `INSERT INTO email_logs
        (recipient_email, subject, body, email_type, status, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      recipientEmail,
      subject,
      body,
      emailType,
      status,
      errorMessage,
      utcNowIso()
    )
    .run();
}

export async function sendEmail(env, recipientEmail, subject, body, emailType) {
  const webhookUrl = String(env.GMAIL_WEBHOOK_URL || "").trim();
  const webhookSecret = String(env.GMAIL_WEBHOOK_SECRET || "").trim();

  if (!webhookUrl || !webhookSecret) {
    await recordEmailLog(
      env.DB,
      recipientEmail,
      subject,
      body,
      emailType,
      "logged_no_webhook",
      null
    );
    return { ok: true, mode: "logged_no_webhook" };
  }

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: webhookSecret,
        to: recipientEmail,
        subject,
        body,
      }),
    });

    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }

    if (!res.ok || (parsed && parsed.ok === false)) {
      const errMsg = (parsed && parsed.error) || `HTTP ${res.status}`;
      await recordEmailLog(
        env.DB,
        recipientEmail,
        subject,
        body,
        emailType,
        "failed",
        errMsg
      );
      return { ok: false, mode: errMsg };
    }

    await recordEmailLog(
      env.DB,
      recipientEmail,
      subject,
      body,
      emailType,
      "sent_gmail",
      null
    );
    return { ok: true, mode: "sent_gmail" };
  } catch (err) {
    const msg = String(err);
    await recordEmailLog(
      env.DB,
      recipientEmail,
      subject,
      body,
      emailType,
      "failed",
      msg
    );
    return { ok: false, mode: msg };
  }
}

export async function notifyOwnersAccessRequest(
  env,
  requesterName,
  requesterEmail,
  baseUrl
) {
  const { results } = await env.DB.prepare(
    "SELECT email, display_name FROM users WHERE is_owner = 1 AND access_status = 'approved'"
  ).all();

  if (!results || results.length === 0) return;

  const accessUrl = `${baseUrl.replace(/\/+$/, "")}/access`;
  for (const owner of results) {
    const subject = `[Access Request] ${requesterName} (${requesterEmail}) wants to join Shared Journals`;
    const body =
      `Hi ${owner.display_name},\n\n` +
      `${requesterName} (${requesterEmail}) requested access to your Shared Journals blog.\n\n` +
      `Review and approve or deny their request here:\n${accessUrl}\n`;
    await sendEmail(env, owner.email, subject, body, "access_request");
  }
}

export async function sendPostNotifications(
  env,
  { journalId, journalName, authorName, authorEmail, previewText, baseUrl }
) {
  const { results } = await env.DB.prepare(
    "SELECT email, display_name FROM users WHERE access_status = 'approved'"
  ).all();

  if (!results || results.length === 0) return;

  const rawPreview = String(previewText || "").trim();
  const snippet =
    rawPreview.length > 280 ? `${rawPreview.slice(0, 280)}...` : rawPreview;
  const journalUrl = `${baseUrl.replace(/\/+$/, "")}/journal/${journalId}`;

  for (const member of results) {
    const isAuthor =
      String(member.email).toLowerCase() === String(authorEmail).toLowerCase();
    const subject = isAuthor
      ? `[Journal Published] ${journalName}`
      : `[New Journal] ${journalName} — by ${authorName}`;

    const body = isAuthor
      ? `Hi ${member.display_name},\n\n` +
        `Your journal "${journalName}" has been published as Admin.\n\n` +
        `Preview:\n${snippet || "(Empty note)"}\n\n` +
        `Read it here: ${journalUrl}\n`
      : `Hi ${member.display_name},\n\n` +
        `${authorName} (${authorEmail}) just shared a new journal titled "${journalName}".\n\n` +
        `Preview:\n${snippet || "(Empty note)"}\n\n` +
        `Read the full journal: ${journalUrl}\n`;

    await sendEmail(env, member.email, subject, body, "post_notification");
  }
}
