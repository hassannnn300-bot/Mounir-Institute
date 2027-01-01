import { timingSafeEqual } from "node:crypto";
import { sendHoldEmail } from "../lib/hold-email.js";
import { sendTelegram, findChats, purchaseMessage, chatIds } from "../lib/telegram.js";

// Owners' endpoint for leads (1 December 2026): everyone who left their details in the questionnaire.
//   GET                  lists the newest 1000 applications with their answers, their £25 hold (if any) and whether
//                        a recitation was uploaded, plus (since 2 December 2026) the newest 500 1-to-1 and Maqamaat
//                        Mastery assessments from assessment.html (docs/assessments.sql) with their recordings, and
//                        (since 1 January 2027) the newest 1000 Adhaan Course leads from checkout (docs/adhaan-leads.sql).
//   GET ?recording=PATH  returns a link to that recitation in the private "recitations" bucket, valid for an hour.
//   GET ?test_email=1    sends the £25 follow-up email (lib/hold-email.js) to info@mounirinstitute.com, marked TEST, so
//                        the owners can check it arrives (2 December 2026).
//   GET ?telegram=chats  lists the Telegram chats that messaged the owners' alert bot (lib/telegram.js) in the last day,
//                        with their ids, to put in TELEGRAM_CHAT_ID (2 December 2026).
//   GET ?telegram=test   sends a sample purchase alert, marked TEST, to TELEGRAM_CHAT_ID, or to &chat=ID if given.
// Protected by ADMIN_API_TOKEN, sent as "Authorization: Bearer <token>", like /api/admin-holding-payments.
// Used by /admin/leads.html.

const SELECT = "id,created_at,name,email,phone,region,age,goal,format,start,presale_interest,status," +
  "reservations:founding_reservations(state,paid_at,refunded_at)";
const BUCKET = "recitations";

function authorised(req) {
  const expected = (process.env.ADMIN_API_TOKEN || "").trim();
  const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!expected || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Paid £100 Maqamaat Mastery holding payments (1 January 2027). They have no reservation row, so they are read from
// Stripe: completed checkout sessions with plan "mastery_presale" that were paid, newest first, up to 500. Each is
// matched to an assessment by the assessment id in its metadata (sent since 3 December 2026), or else by email.
// Returns ok:false if Stripe can't be read, so the page says it couldn't check rather than "Not paid".
async function masteryHolds() {
  const key = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (!key) return { ok: false, holds: [] };
  const holds = [];
  let after = "";
  try {
    for (let page = 0; page < 5; page++) {
      const r = await fetch("https://api.stripe.com/v1/checkout/sessions?status=complete&limit=100" + (after ? "&starting_after=" + encodeURIComponent(after) : ""), { headers: { Authorization: "Bearer " + key } });
      if (!r.ok) { console.error("Leads: could not read Stripe checkouts", r.status); return { ok: false, holds }; }
      const d = await r.json();
      for (const s of d.data || []) {
        const meta = s.metadata || {};
        if (meta.plan !== "mastery_presale" || s.payment_status !== "paid") continue;
        holds.push({
          assessmentId: meta.assessment_id || "",
          email: String((s.customer_details && s.customer_details.email) || s.customer_email || "").toLowerCase(),
          paidAt: new Date(s.created * 1000).toISOString(), amount: s.amount_total, currency: s.currency
        });
      }
      if (!d.has_more || !(d.data || []).length) break;
      after = d.data[d.data.length - 1].id;
    }
    return { ok: true, holds };
  } catch (e) { console.error("Leads: Stripe unavailable"); return { ok: false, holds }; }
}

// The hold that matters most: paid, then refunded, then an unpaid hold.
function hold(reservations) {
  const rows = Array.isArray(reservations) ? reservations : [];
  return rows.find(r => r.state === "paid") || rows.find(r => r.state === "refunded") || rows.find(r => r.state === "held") || null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const token = (process.env.ADMIN_API_TOKEN || "").trim();
  if (token.length < 24) {
    return res.status(503).json({ error: "Owners' access is not set up yet. Add ADMIN_API_TOKEN (at least 24 characters) in Vercel and redeploy." });
  }
  if (!authorised(req)) return res.status(401).json({ error: "Not authorised." });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: "Supabase is not configured." });

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const base = process.env.SUPABASE_URL.replace(/\/$/, "");
  const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };

  if (req.query.telegram === "chats" || req.query.telegram === "test") {
    if (!(process.env.TELEGRAM_BOT_TOKEN || "").trim()) return res.status(503).json({ error: "TELEGRAM_BOT_TOKEN is not set in Vercel yet (or the site has not been redeployed since)." });
    if (req.query.telegram === "chats") {
      const found = await findChats();
      return found.ok ? res.status(200).json({ bot: found.bot, chats: found.chats, saved: chatIds() })
        : res.status(502).json({ error: "Telegram refused: " + found.why + ". Check the token in Vercel." });
    }
    const chat = typeof req.query.chat === "string" ? req.query.chat.trim() : "";
    if (chat && !/^-?\d{1,20}$/.test(chat)) return res.status(400).json({ error: "Invalid chat id." });
    const chats = chat ? [chat] : chatIds();
    if (!chats.length) return res.status(503).json({ error: "TELEGRAM_CHAT_ID is not set in Vercel yet." });
    const sample = { amount_total: 2500, currency: "gbp", metadata: { plan: "founding_presale", utm_source: "instagram" } };
    const sent = await sendTelegram(purchaseMessage({ session: sample, app: { name: "Test Student", email: "test@example.com", phone: "+447700900000" }, placesPaid: 1, test: true }), chats);
    return sent.sent ? res.status(200).json({ sent: sent.sent, failed: sent.failed })
      : res.status(502).json({ error: "Telegram did not send it: " + sent.failed.map(f => f.why).join("; ") + ". The bot must be in the group, or you must have pressed Start in its chat." });
  }

  if (req.query.test_email === "1") {
    const sent = await sendHoldEmail({ to: "info@mounirinstitute.com", name: "Test Student", phone: "+447700900000", subjectPrefix: "TEST: " });
    if (!sent.ok) console.error("Leads: test email failed", sent.status, sent.detail);
    return sent.ok ? res.status(200).json({ sent: true, to: "info@mounirinstitute.com" })
      : res.status(502).json({ error: sent.status === 0 && /not set/.test(sent.detail) ? "RESEND_API_KEY is not set in Vercel yet." : "Resend did not send it (" + sent.status + "). " + sent.detail });
  }

  try {
    const recording = typeof req.query.recording === "string" ? req.query.recording : "";
    if (recording) {
      // Only paths shaped like the ones api/recitation-upload.js makes.
      if (!/^(assessments\/)?\d{4}-\d{2}-\d{2}\/[a-z0-9-]+\.[a-z0-9]+$/.test(recording)) return res.status(400).json({ error: "Invalid recording." });
      const signed = await fetch(base + "/storage/v1/object/sign/" + BUCKET + "/" + recording, { method: "POST", headers, body: JSON.stringify({ expiresIn: 3600 }) });
      const data = signed.ok ? await signed.json() : null;
      const link = data && (data.signedURL || data.signedUrl);
      if (!link) return res.status(404).json({ error: "That recording could not be found." });
      return res.status(200).json({ url: base + "/storage/v1" + link });
    }

    const list = await fetch(base + "/rest/v1/founding_applications?select=" + encodeURIComponent(SELECT) + "&order=created_at.desc&limit=1000", { headers });
    if (!list.ok) {
      console.error("Leads: could not read applications", list.status, (await list.text()).slice(0, 300));
      return res.status(502).json({ error: "Could not read the leads from Supabase. If Supabase is having an outage, try again later." });
    }
    const rows = await list.json();

    // Assessments. Until docs/assessments.sql has been run the table is missing, which just means none yet.
    const assessed = await fetch(base + "/rest/v1/assessments?select=*&order=created_at.desc&limit=500", { headers });
    if (!assessed.ok && assessed.status !== 404) console.error("Leads: could not read assessments", assessed.status, (await assessed.text()).slice(0, 300));
    const assessments = assessed.ok ? await assessed.json() : [];

    // Adhaan Course leads (1 January 2027), saved at checkout. Until docs/adhaan-leads.sql has been run the table is
    // missing, which just means none yet.
    const adhaanRead = await fetch(base + "/rest/v1/adhaan_leads?select=*&order=created_at.desc&limit=1000", { headers });
    if (!adhaanRead.ok && adhaanRead.status !== 404) console.error("Leads: could not read Adhaan leads", adhaanRead.status, (await adhaanRead.text()).slice(0, 300));
    const adhaan = adhaanRead.ok ? await adhaanRead.json() : [];
    const mastery = await masteryHolds();
    const holdFor = a => mastery.holds.find(h => h.assessmentId && h.assessmentId === a.id) || mastery.holds.find(h => !h.assessmentId && h.email && h.email === String(a.email || "").toLowerCase()) || null;

    // Recitations are filed by the day the application was made (YYYY-MM-DD/name-<application id>.ext), so list
    // those day folders and match files to applications by id. A missing bucket just means none were sent yet.
    // Assessment recordings are filed the same way under assessments/.
    const recordings = {};
    const dayOf = r => String(r.created_at).slice(0, 10);
    const days = [...new Set([...rows.map(dayOf), ...assessments.map(r => "assessments/" + dayOf(r))])]
      .filter(d => /^(assessments\/)?\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 240);
    await Promise.all(days.map(async day => {
      const found = await fetch(base + "/storage/v1/object/list/" + BUCKET, { method: "POST", headers, body: JSON.stringify({ prefix: day, limit: 1000 }) });
      if (!found.ok) return;
      for (const file of await found.json()) {
        const match = /-([0-9a-f-]{36})\.[a-z0-9]+$/.exec(file.name || "");
        if (match) recordings[match[1]] = day + "/" + file.name;
      }
    }));

    return res.status(200).json({
      telegram: { token: Boolean((process.env.TELEGRAM_BOT_TOKEN || "").trim()), chats: chatIds().length },
      leads: rows.map(r => {
        const h = hold(r.reservations);
        return {
          id: r.id, createdAt: r.created_at, name: r.name, email: r.email, phone: r.phone,
          region: r.region, age: r.age, goal: r.goal, format: r.format, start: r.start,
          status: r.status, presaleInterest: r.presale_interest,
          hold: h ? { state: h.state, paidAt: h.paid_at, refundedAt: h.refunded_at } : null,
          recording: recordings[r.id] || null
        };
      }),
      masteryHoldsChecked: mastery.ok,
      adhaan: adhaan.map(a => ({ id: a.id, createdAt: a.created_at, name: a.name, email: a.email, phone: a.phone, paidAt: a.paid_at })),
      assessments: assessments.map(a => ({
        id: a.id, createdAt: a.created_at, programme: a.programme, name: a.name, email: a.email, phone: a.phone,
        q1: a.q1, q2: a.q2, q3: a.q3, notes: a.notes, foundationsRecommended: a.foundations_recommended,
        recording: recordings[a.id] || null, masteryHold: holdFor(a)
      }))
    });
  } catch (e) {
    console.error("Leads: Supabase unavailable");
    return res.status(502).json({ error: "Could not reach Supabase. If it is having an outage, try again later." });
  }
}
