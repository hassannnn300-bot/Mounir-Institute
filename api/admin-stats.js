import { timingSafeEqual } from "node:crypto";

// Owners' statistics (1 December 2026), used by /admin/stats.html.
//   GET ?days=7|30|90|365  the visit funnel from docs/funnel-events.sql (counted by assets/track.js), plus the leads
//                          and paid £25 holds in the database for the same period.
// Protected by ADMIN_API_TOKEN, sent as "Authorization: Bearer <token>", like the other owners' pages.

function authorised(req) {
  const expected = (process.env.ADMIN_API_TOKEN || "").trim();
  const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!expected || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Method not allowed" }); }
  const token = (process.env.ADMIN_API_TOKEN || "").trim();
  if (token.length < 24) return res.status(503).json({ error: "Owners' access is not set up yet. Add ADMIN_API_TOKEN (at least 24 characters) in Vercel and redeploy." });
  if (!authorised(req)) return res.status(401).json({ error: "Not authorised." });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: "Supabase is not configured." });

  const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const db = process.env.SUPABASE_URL.replace(/\/$/, "") + "/rest/v1";
  const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };
  // Counts rows without downloading them: PostgREST puts the total in Content-Range ("0-0/42" or "*/0").
  const count = async query => {
    const r = await fetch(db + query, { headers: { ...headers, Prefer: "count=exact", Range: "0-0" } });
    if (!r.ok) return null;
    const total = Number(String(r.headers.get("content-range") || "").split("/")[1]);
    return Number.isFinite(total) ? total : null;
  };

  try {
    const [funnel, leads, paid] = await Promise.all([
      fetch(db + "/rpc/funnel_summary", { method: "POST", headers, body: JSON.stringify({ p_days: days }) })
        .then(async r => r.ok ? r.json() : (r.status === 404 ? null : Promise.reject(new Error("funnel " + r.status)))),
      count("/founding_applications?select=id&created_at=gte." + encodeURIComponent(since)),
      count("/founding_reservations?select=id&state=eq.paid&paid_at=gte." + encodeURIComponent(since))
    ]);
    return res.status(200).json({ days, since, funnel, leads, paidHolds: paid,
      note: funnel ? "" : "Visit statistics start once docs/funnel-events.sql has been run in Supabase." });
  } catch (e) {
    console.error("Stats: Supabase unavailable", e && e.message);
    return res.status(502).json({ error: "Could not reach Supabase. If it is having an outage, try again later." });
  }
}
