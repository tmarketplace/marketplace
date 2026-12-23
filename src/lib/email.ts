// Transactional email via Brevo (free plan: 300 emails/day, no credit card).
// Only ever imported from server code (route handlers) — the API key must
// never reach the browser bundle.

const BREVO_API_KEY = process.env.BREVO_API_KEY;
const FROM_EMAIL = process.env.BREVO_FROM_EMAIL;
const FROM_NAME = process.env.BREVO_FROM_NAME || "Tonlists";

/** Public site URL used inside email links. */
export const SITE_URL = (
  process.env.SITE_URL || "https://tonlists.netlify.app"
).replace(/\/+$/, "");

export function emailConfigured(): boolean {
  return Boolean(BREVO_API_KEY && FROM_EMAIL);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Escaped text that keeps line breaks when rendered as HTML. */
function escapeMultiline(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, "<br>");
}

type Template = { subject: string; html: string; text: string };

type ShellOptions = {
  heading: string;
  /** Already-escaped HTML for the body paragraphs. */
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote: string;
};

function bodyOf(bodyHtml: string): string {
  return `<div style="font-size:14px;line-height:1.7;color:#3f3f46;">${bodyHtml}</div>`;
}

/** Branded wrapper shared by every Tonlists email. */
function shell(opts: ShellOptions): { html: string } {
  const cta =
    opts.ctaLabel && opts.ctaUrl
      ? `<p style="margin:28px 0 0;text-align:center;">
           <a href="${escapeHtml(opts.ctaUrl)}"
              style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 28px;border-radius:9999px;">
              ${escapeHtml(opts.ctaLabel)}
           </a>
         </p>`
      : "";

  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 0;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e4e7;">
          <tr>
            <td style="background:#059669;padding:20px 28px;">
              <span style="font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-0.5px;">Tonlists</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 16px;font-size:20px;line-height:1.4;color:#18181b;">${escapeHtml(opts.heading)}</h1>
              ${bodyOf(opts.bodyHtml)}
              ${cta}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background:#fafafa;border-top:1px solid #e4e4e7;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#71717a;">
                ${opts.footerNote}<br>
                <a href="${SITE_URL}" style="color:#71717a;">Tonlists</a> — buy &amp; sell anything, anywhere.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { html };
}

export type SendResult = {
  ok: boolean;
  status: number;
  id?: string;
  error?: string;
};

/** Send one email through Brevo's SMTP API. */
export async function sendEmail(opts: {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendResult> {
  if (!BREVO_API_KEY || !FROM_EMAIL) {
    return { ok: false, status: 0, error: "email not configured" };
  }

  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": BREVO_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: FROM_NAME, email: FROM_EMAIL },
        to: opts.toName ? [{ email: opts.to, name: opts.toName }] : [{ email: opts.to }],
        subject: opts.subject,
        htmlContent: opts.html,
        textContent: opts.text,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messageId?: string | number;
      code?: string;
      message?: string;
    };

    if (!res.ok) {
      console.error("Brevo error", res.status, data.message ?? data.code ?? "");
      return {
        ok: false,
        status: res.status,
        error: data.message || data.code || `Brevo ${res.status}`,
      };
    }

    return { ok: true, status: res.status, id: String(data.messageId ?? "") };
  } catch (err) {
    console.error("Brevo request failed", err);
    return { ok: false, status: 0, error: "network error" };
  }
}

// --------------------------------------------------------------- templates

export function messageEmail(opts: {
  recipientName?: string;
  senderName: string;
  listingTitle: string;
  preview: string;
  conversationId: string;
}): Template {
  const greeting = opts.recipientName
    ? `Hi ${escapeHtml(opts.recipientName)},<br><br>`
    : "";
  const preview = opts.preview.trim()
    ? `<p style="margin:14px 0 0;padding:14px 16px;background:#f4f4f5;border-left:3px solid #059669;border-radius:6px;color:#3f3f46;font-size:14px;line-height:1.6;">${escapeMultiline(opts.preview.trim())}</p>`
    : "";

  const { html } = shell({
    heading: "You have a new message",
    bodyHtml: `${greeting}<strong>${escapeHtml(opts.senderName)}</strong> sent you a message about <strong>&ldquo;${escapeHtml(opts.listingTitle)}&rdquo;</strong> on Tonlists.${preview}`,
    ctaLabel: "Open conversation",
    ctaUrl: `${SITE_URL}/chat/${opts.conversationId}`,
    footerNote:
      "You're receiving this because someone messaged you on Tonlists.",
  });

  const textLines = [
    "Tonlists",
    "",
    `${opts.senderName} sent you a message about "${opts.listingTitle}" on Tonlists.`,
    "",
  ];
  if (opts.preview.trim()) {
    textLines.push(`> ${opts.preview.trim()}`, "");
  }
  textLines.push(
    `Open the conversation: ${SITE_URL}/chat/${opts.conversationId}`,
  );

  return {
    subject: `New message about "${opts.listingTitle}" on Tonlists`,
    html,
    text: textLines.join("\n"),
  };
}

export function approvedEmail(opts: {
  recipientName?: string;
  listingTitle: string;
  listingId: string;
}): Template {
  const greeting = opts.recipientName
    ? `Hi ${escapeHtml(opts.recipientName)},<br><br>`
    : "";
  const { html } = shell({
    heading: "Your ad is live \u{1F389}",
    bodyHtml: `${greeting}Your ad <strong>&ldquo;${escapeHtml(opts.listingTitle)}&rdquo;</strong> has been approved and is now visible to buyers on Tonlists.`,
    ctaLabel: "View your ad",
    ctaUrl: `${SITE_URL}/listings/${opts.listingId}`,
    footerNote: "Need a change? You can edit your ad anytime from My Ads.",
  });

  const text = [
    "Tonlists",
    "",
    `Your ad "${opts.listingTitle}" has been approved and is now live.`,
    "",
    `View it: ${SITE_URL}/listings/${opts.listingId}`,
  ].join("\n");

  return {
    subject: `Your ad "${opts.listingTitle}" is live on Tonlists`,
    html,
    text,
  };
}

export function rejectedEmail(opts: {
  recipientName?: string;
  listingTitle: string;
  listingId: string;
}): Template {
  const greeting = opts.recipientName
    ? `Hi ${escapeHtml(opts.recipientName)},<br><br>`
    : "";
  const { html } = shell({
    heading: "Your ad needs a change",
    bodyHtml: `${greeting}Your ad <strong>&ldquo;${escapeHtml(opts.listingTitle)}&rdquo;</strong> wasn't approved this time. Make the needed changes and resubmit — it goes straight back into review.`,
    ctaLabel: "Edit your ad",
    ctaUrl: `${SITE_URL}/my-ads/${opts.listingId}/edit`,
    footerNote:
      "Every ad on Tonlists is reviewed to keep the marketplace safe.",
  });

  const text = [
    "Tonlists",
    "",
    `Your ad "${opts.listingTitle}" wasn't approved this time.`,
    "Edit it and resubmit — it goes straight back into review.",
    "",
    `Edit it: ${SITE_URL}/my-ads/${opts.listingId}/edit`,
  ].join("\n");

  return {
    subject: `Your ad "${opts.listingTitle}" needs a change`,
    html,
    text,
  };
}
