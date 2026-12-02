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
  const p = t => '<p style="margin:0 0 16px">' + t + "</p>";
  const html = '<div style="font-family:Georgia,\'Times New Roman\',serif;font-size:16px;line-height:1.6;color:#1d1a14;max-width:560px">' +
    p(esc(greeting)) + p(esc(lines[0])) + p("<strong>What happens next:</strong> " + esc(next)) + p(esc(lines[1])) + p(esc(lines[2])) +
    '<p style="margin:24px 0 0">Mounir Institute<br><a href="https://www.mounirinstitute.com" style="color:#8b6b2e">www.mounirinstitute.com</a></p></div>';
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
