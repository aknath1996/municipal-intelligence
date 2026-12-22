import "server-only";

const DEFAULT_OWNER_EMAIL = "admin@minlane.com";
const DEFAULT_FROM_EMAIL = "MinLane <hello@minlane.com>";

async function sendResendEmail(payload: {
  to: string;
  subject: string;
  text: string;
  reply_to?: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return false;
  const from = process.env.DIGEST_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        ...(payload.reply_to ? { reply_to: payload.reply_to } : {}),
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.error("[alerts] Resend error", res.status, await res.text().catch(() => ""));
      return false;
    }
    return true;
  } catch (err) {
    console.error("[alerts] Resend request failed", err instanceof Error ? err.message : err);
    return false;
  }
}

export async function notifyOwner(subject: string, lines: string[]): Promise<void> {
  const to = process.env.OWNER_ALERT_EMAIL?.trim() || DEFAULT_OWNER_EMAIL;
  await sendResendEmail({
    to,
    subject: `[MinLane] ${subject}`,
    text: [...lines, "", `Timestamp: ${new Date().toISOString()}`].join("\n"),
  });
}

export async function sendPaymentFailedRecoveryEmail(opts: {
  to: string;
  amountFormatted: string | null;
  hostedInvoiceUrl: string | null;
}): Promise<void> {
  const lines = [
    "Hi there,",
    "",
    `Quick heads-up — your card on file couldn't be charged${opts.amountFormatted ? ` (${opts.amountFormatted})` : ""} for your MinLane subscription.`,
    "",
    opts.hostedInvoiceUrl
      ? `You can update your card in 1 click here so your 7:00 AM daily commercial calls don't pause:\n${opts.hostedInvoiceUrl}`
      : "Please log in to https://minlane.com/settings and click Manage Billing to update your card on file.",
    "",
    "If you need any help, just reply directly to this email.",
    "",
    "— MinLane LLC",
    "hello@minlane.com",
  ];
  await sendResendEmail({
    to: opts.to,
    subject: "Action needed: update your payment method for MinLane",
    text: lines.join("\n"),
    reply_to: "hello@minlane.com",
  });
}
