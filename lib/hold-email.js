// The follow-up email after a £25 holding payment (Hassan, 2 December 2026): "your place is held, we'll message you on
// WhatsApp". Sent through Resend from info@mounirinstitute.com (verified in Resend, Ireland region) with replies to the
// same inbox. Used by api/stripe-webhook.js when a place is first marked paid, and by the "Send a test follow-up email"
// button on the owners' Leads page (api/admin-leads.js). Needs RESEND_API_KEY. Kept outside /api so it is not a function.
const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function holdEmail({ name, phone }) {
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  const number = String(phone || "").trim();
  const greeting = "Assalamu alaikum" + (first ? " " + first : "") + ",";
  const next = "we'll message you on WhatsApp" + (number ? " at " + number : "") + " to confirm your place and talk you through the next steps.";
  const lines = ["Thank you, your £25 holding payment has been received and your place on Applied Maqamaat is held.",
    "The £25 comes off your first month. The £159 monthly payments only start at launch, with your go-ahead. If you're not offered a place or decide not to go ahead, it's refunded in full.",
    "Stripe has emailed your receipt separately. Any questions, just reply to this email."];
  const text = [greeting, "", lines[0], "", "What happens next: " + next, "", lines[1], "", lines[2], "", "Mounir Institute"].join("\n");
  // Branded like the website (2 December 2026): near-black page, dark panel framed in gold, the gold emblem (a PNG copy,
  // as some email apps cannot show WebP), Georgia headings and plain sans-serif body text. Built from tables with inline
  // styles so Gmail, Apple Mail and Outlook all show it the same way; the page is dark in light and dark mode alike.
  const SITE = "https://www.mounirinstitute.com";
  const sans = "font-family:Arial,Helvetica,sans-serif;";
  const row = (inner, pad) => '<tr><td style="padding:' + pad + '">' + inner + "</td></tr>";
  const body = (t, color, size) => row('<div style="' + sans + "font-size:" + (size || 16) + "px;line-height:1.65;color:" + (color || "#f7f4ec") + '">' + t + "</div>", "14px 32px 0");
  const nextBody = next.charAt(0).toUpperCase() + next.slice(1);
  const preheader = "Your place on Applied Maqamaat is held. We'll message you on WhatsApp.";
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>Your Applied Maqamaat place is held</title></head>' +
    '<body style="margin:0;padding:0;background-color:#090909">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#090909">' + esc(preheader) + "</div>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#090909"><tr><td align="center" style="padding:32px 14px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#121210;border:1px solid #6d5734;border-radius:12px">' +
    row('<img src="' + SITE + '/assets/email/mounir-emblem.png" width="71" height="88" alt="Mounir Institute" style="display:block;margin:0 auto;border:0;outline:none">', "34px 32px 0") +
    row('<div style="' + sans + 'font-size:11px;font-weight:bold;letter-spacing:4px;text-transform:uppercase;color:#d7b56d;text-align:center">Mounir Institute</div>', "12px 32px 0") +
    row('<div style="height:1px;line-height:1px;font-size:0;background-color:#3a3122">&nbsp;</div>', "26px 32px 0") +
    row('<div style="font-family:Georgia,\'Times New Roman\',serif;font-size:27px;line-height:1.25;color:#f0dca5">Your place is held.</div>', "28px 32px 0") +
    body(esc(greeting)) + body(esc(lines[0])) +
    row('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#191814;border:1px solid #4b3d26;border-left:3px solid #d7b56d;border-radius:8px"><tr><td style="padding:16px 18px">' +
      '<div style="' + sans + 'font-size:11px;font-weight:bold;letter-spacing:2.5px;text-transform:uppercase;color:#d7b56d">What happens next</div>' +
      '<div style="' + sans + 'font-size:16px;line-height:1.6;color:#f7f4ec;padding-top:8px">' + esc(nextBody) + "</div></td></tr></table>", "22px 32px 0") +
    body(esc(lines[1]), "#b7b2a5", 15) + body(esc(lines[2]), "#b7b2a5", 15) +
    row('<div style="font-family:Georgia,\'Times New Roman\',serif;font-size:17px;color:#f0dca5">Mounir Institute</div>' +
      '<a href="' + SITE + '" style="' + sans + 'font-size:13px;color:#d7b56d;text-decoration:none">www.mounirinstitute.com</a>', "26px 32px 34px") +
    "</table>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td align="center" style="padding:22px 16px 0;' + sans + 'font-size:12px;line-height:1.7;color:#7d7869">' +
    "Learn the Maqamaat. Master your recitation.<br>" +
    '<a href="https://www.instagram.com/hassanmounirofficial/" style="color:#b39a63;text-decoration:none">Instagram</a> &middot; ' +
    '<a href="https://www.tiktok.com/@hassanmounirofficial" style="color:#b39a63;text-decoration:none">TikTok</a> &middot; ' +
    '<a href="https://www.youtube.com/@Mounir.institute" style="color:#b39a63;text-decoration:none">YouTube</a><br>' +
    'Mounir Academy Ltd &middot; <a href="mailto:info@mounirinstitute.com" style="color:#7d7869;text-decoration:none">info@mounirinstitute.com</a>' +
    "</td></tr></table></td></tr></table></body></html>";
  return { subject: "Your Applied Maqamaat place is held", text, html };
}

// Returns { ok, status, detail }. Never throws.
export async function sendHoldEmail({ to, name, phone, subjectPrefix = "" }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, status: 0, detail: "RESEND_API_KEY is not set" };
  try {
    const email = holdEmail({ name, phone });
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.RESEND_FROM || "Mounir Institute <info@mounirinstitute.com>", to: [to], reply_to: "info@mounirinstitute.com",
        subject: subjectPrefix + email.subject, text: email.text, html: email.html })
    });
    return { ok: r.ok, status: r.status, detail: r.ok ? "" : (await r.text()).slice(0, 300) };
  } catch (e) { return { ok: false, status: 0, detail: "Resend unreachable" }; }
}
