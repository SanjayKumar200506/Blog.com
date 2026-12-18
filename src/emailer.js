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

async function deliverViaGmailWebhook(env, recipientEmail, subject, body) {
  const webhookUrl = String(env.GMAIL_WEBHOOK_URL || "").trim();
  const webhookSecret = String(env.GMAIL_WEBHOOK_SECRET || "").trim();

  if (!webhookUrl || !webhookSecret) {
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
      return { ok: false, mode: errMsg };
    }

    return { ok: true, mode: "sent_gmail" };
  } catch (err) {
    return { ok: false, mode: String(err) };
  }
}

export async function sendEmail(env, recipientEmail, subject, body, emailType) {
  const result = await deliverViaGmailWebhook(
    env,
    recipientEmail,
    subject,
    body
  );
  const status = result.ok ? result.mode : "failed";
  const errMsg = result.ok ? null : result.mode;

  await recordEmailLog(
    env.DB,
    recipientEmail,
    subject,
    body,
    emailType,
    status,
    errMsg
  );
  return result;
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
  { journalId, journalName, authorName, baseUrl }
) {
  const journalUrl = `${baseUrl.replace(/\/+$/, "")}/journal/${journalId}`;
  const commonMessage = `Admin wrote this blog ["${journalName}" - "By ${authorName}"]`;
  const subject = commonMessage;
  const emailBody = `${commonMessage}\n\nRead it here: ${journalUrl}\n`;

  let logStatus = "logged_common";
  let lastError = null;

  if (isGmailWebhookConfigured(env)) {
    const { results } = await env.DB.prepare(
      "SELECT email FROM users WHERE access_status = 'approved'"
    ).all();
    const members = results || [];
    let sentCount = 0;
    let failCount = 0;

    for (const member of members) {
      const res = await deliverViaGmailWebhook(
        env,
        member.email,
        subject,
        emailBody
      );
      if (res.ok) {
        sentCount += 1;
      } else {
        failCount += 1;
        lastError = res.mode;
      }
    }

    if (failCount > 0 && sentCount === 0) {
      logStatus = "failed";
    } else if (sentCount > 0) {
      logStatus = "sent_gmail";
    }
  }

  // Keep a single common notification entry in Email Logs without exposing blog content or individual emails.
  await recordEmailLog(
    env.DB,
    "Common Notification",
    subject,
    `${commonMessage}\nLink: ${journalUrl}`,
    "post_notification",
    logStatus,
    lastError
  );
}
