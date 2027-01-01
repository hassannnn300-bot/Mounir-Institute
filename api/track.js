// Records one step of a visit for the owners' Stats page (sent by assets/track.js), 1 December 2026. Needs
// docs/funnel-events.sql run in Supabase; until then, or if Supabase is unavailable, it quietly records nothing.
// Nothing personal is kept: a random visit id, the step, the plan, where the visit came from (utm tags, an ad click
// or the referring site) and whether the screen was a phone, tablet or desktop. Each step counts once per visit.
const VISIT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STEPS = new Set(["visit", "plans_view", "plan_click", "quiz_start", "question_1", "question_2", "question_3", "question_4", "question_5",
  "details_view", "recitation_added", "details_done", "secure_click", "lead_saved", "checkout_view", "checkout_open", "paid",
  "assessment_view", "assessment_done"]);
const PLANS = new Set(["", "recorded", "founding_presale", "monthly", "mentoring", "mastery_presale", "adhaan"]);
const DEVICES = new Set(["phone", "tablet", "desktop"]);
const text = v => String(v || "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Method not allowed" }); }
  let d = req.body || {};
  // navigator.sendBeacon can arrive as plain text.
  if (typeof d === "string") { try { d = JSON.parse(d); } catch { d = {}; } }
  if (/bot|crawl|spider|slurp|headless|preview|facebookexternalhit|lighthouse/i.test(String(req.headers["user-agent"] || ""))) return res.status(204).end();
  const visit = String(d.v || "").toLowerCase(), step = String(d.step || ""), plan = String(d.plan || "");
  if (!VISIT.test(visit) || !STEPS.has(step) || !PLANS.has(plan)) return res.status(400).json({ error: "Invalid event." });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(204).end();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const row = { p_visit: visit, p_step: step, p_plan: plan || null, p_source: text(d.source) || "direct", p_medium: text(d.medium) || null,
    p_campaign: text(d.campaign) || null, p_content: text(d.content) || null, p_referrer: text(d.referrer) || null,
    p_device: DEVICES.has(d.device) ? d.device : null };
  try {
    // record_funnel_event also deletes counts older than 13 months.
    const saved = await fetch(process.env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1/rpc/record_funnel_event", {
      method: "POST",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(row)
    });
    if (!saved.ok && saved.status !== 404) console.error("Track: could not save", saved.status, (await saved.text()).slice(0, 200));
  } catch (e) { console.error("Track: Supabase unavailable"); }
  return res.status(204).end();
}
