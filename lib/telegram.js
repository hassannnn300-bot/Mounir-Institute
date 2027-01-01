// Telegram alerts for the owners (Hassan, 2 December 2026: "a Telegram chatbot that gives us a notification when
// someone's purchased something"). api/stripe-webhook.js calls these when Stripe confirms a payment or a holding payment
// is refunded; the owners' Leads page (api/admin-leads.js) uses findChats and the test message to set it up.
//   TELEGRAM_BOT_TOKEN  the bot's token from @BotFather (secret; saved in Vercel by the owners, never in this repo).
//   TELEGRAM_CHAT_ID    where alerts go: the owners' group (a negative number) or one or more private chats with the
//                       bot, separated by commas. Not secret, but kept out of this public repo.
// Without both, nothing is sent. Every call has a time limit and never throws, so a Telegram outage can never stop a
// payment being recorded. Kept outside /api so it is not a function.
const API = "https://api.telegram.org/bot";
const esc = v => String(v == null ? "" : v).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export const telegramReady = () => Boolean((process.env.TELEGRAM_BOT_TOKEN || "").trim() && chatIds().length);
export function chatIds() {
  return String(process.env.TELEGRAM_CHAT_ID || "").split(/[\s,]+/).filter(id => /^-?\d{1,20}$/.test(id));
}

async function call(method, payload) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!token) return { ok: false, description: "TELEGRAM_BOT_TOKEN is not set" };
  try {
    const r = await fetch(API + token + "/" + method, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload || {}),
      signal: AbortSignal.timeout(6000)
    });
    return await r.json();
  } catch (e) { return { ok: false, description: "Telegram unreachable" }; }
}

// Sends one message to every chat in TELEGRAM_CHAT_ID (or to the chats given). Returns { ok, sent, failed: [{chat, why}] }.
export async function sendTelegram(html, chats = chatIds()) {
  if (!chats.length) return { ok: false, sent: 0, failed: [{ chat: "", why: "TELEGRAM_CHAT_ID is not set" }] };
  const failed = [];
  let sent = 0;
  await Promise.all(chats.map(async chat => {
    const message = id => call("sendMessage", { chat_id: id, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
    let r = await message(chat);
    // A group that Telegram upgrades to a supergroup gets a new id; send there and log it so the owners can update Vercel.
    const moved = r && r.parameters && r.parameters.migrate_to_chat_id;
    if (!r.ok && moved) { console.error("Telegram: chat " + chat + " moved to " + moved + "; update TELEGRAM_CHAT_ID"); r = await message(String(moved)); }
    if (r.ok) sent++; else failed.push({ chat, why: r.description || "refused" });
  }));
  if (failed.length) console.error("Telegram: not sent", JSON.stringify(failed));
  return { ok: sent > 0 && !failed.length, sent, failed };
}

// The chats that have messaged the bot or added it to a group in the last 24 hours (Telegram keeps updates that long).
// Reading them does not mark them read, so pressing "Find" twice shows the same list.
export async function findChats() {
  const r = await call("getUpdates", { limit: 100, allowed_updates: ["message", "my_chat_member", "channel_post", "edited_message"] });
  if (!r.ok) return { ok: false, why: r.description || "refused", chats: [] };
  const chats = new Map();
  for (const update of r.result || []) {
    for (const part of Object.values(update)) {
      const chat = part && typeof part === "object" && part.chat;
      if (!chat || chats.has(String(chat.id))) continue;
      const name = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(" ") || chat.username || "Chat";
      chats.set(String(chat.id), { id: String(chat.id), name, type: chat.type });
    }
  }
  const me = await call("getMe");
  return { ok: true, bot: me.ok ? "@" + me.result.username : "", chats: [...chats.values()] };
}

const PLANS = {
  founding_presale: "Applied Maqamaat £25 holding payment",
  mastery_presale: "Maqamaat Mastery £100 holding payment",
  monthly: "Applied Maqamaat (£159 a month)",
  mentoring: "Maqamaat Mastery (£299 a month)",
  adhaan: "Adhaan Course (£159 a month)",
  recorded: "Recorded Maqamaat Lessons"
};
const money = (pence, currency) => {
  const n = Number(pence || 0) / 100;
  const sign = String(currency || "gbp").toLowerCase() === "gbp" ? "£" : String(currency || "").toUpperCase() + " ";
  return sign + (Number.isInteger(n) ? n : n.toFixed(2));
};
const wa = phone => { const d = String(phone || "").replace(/\D/g, ""); return d ? '<a href="https://wa.me/' + d + '">' + esc(phone) + "</a> (WhatsApp)" : ""; };

// The alert for a confirmed payment. session is the Stripe Checkout Session; app is the questionnaire application (name,
// email, phone) when there is one; placesPaid is how many Applied Maqamaat places are paid so far, if known.
export function purchaseMessage({ session = {}, app = {}, placesPaid = null, test = false }) {
  const details = session.customer_details || {};
  const meta = session.metadata || {};
  const name = app.name || details.name || "Someone";
  const phone = app.phone || details.phone || "";
  const email = app.email || details.email || "";
  const source = [meta.utm_source, meta.utm_medium, meta.utm_campaign].filter(Boolean).join(" / ");
  const lines = [
    (test ? "🧪 <b>TEST</b> " : "") + "💰 <b>New purchase: " + esc(money(session.amount_total, session.currency)) + "</b>",
    esc(PLANS[meta.plan] || meta.plan || "Payment"),
    "",
    "👤 " + esc(name),
    phone ? "📱 " + wa(phone) : "",
    email ? "✉️ " + esc(email) : "",
    source ? "📍 Came from: " + esc(source) : ""
  ].filter((l, i) => l || i === 2);
  if (meta.plan === "founding_presale") {
    lines.push("");
    if (placesPaid != null) lines.push("That's " + placesPaid + " place" + (placesPaid === 1 ? "" : "s") + " paid so far.");
    lines.push("They've been emailed that we'll message them on WhatsApp.");
  }
  if (meta.plan === "mastery_presale") {
    lines.push("");
    if (meta.assessment_id) lines.push("🎙️ Paid straight after their assessment: listen to it on the Leads page.");
    lines.push("They've been emailed that we'll message them on WhatsApp. Monthly payments start at launch.");
  }
  if (meta.plan === "mentoring") {
    lines.push("");
    lines.push("Message them on WhatsApp to book their first lesson with Hassan.");
  }
  if (meta.plan === "adhaan") {
    lines.push("");
    lines.push("Message them on WhatsApp to book their first Adhaan lesson with the teacher.");
  }
  return lines.join("\n");
}

// The alert when a holding payment is refunded in full. reason is set when it was refunded from the owners' page.
export function refundMessage({ app = {}, amount, currency, reason = "" }) {
  const why = reason === "declined" ? "Not offered a place" : reason === "withdrawn" ? "Decided not to go ahead" : "";
  return "↩️ <b>Refunded: " + esc(money(amount, currency)) + "</b>\n" + esc(PLANS.founding_presale) + "\n\n👤 " + esc(app.name || "Someone") +
    (app.email ? "\n✉️ " + esc(app.email) : "") + (why ? "\nReason: " + why : "") + "\n\nTheir place is free again.";
}
