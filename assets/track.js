/* Visit statistics for the owners' Stats page (/admin/stats.html), 1 December 2026. No cookies, and nothing is
   stored on the visitor's device: each page load gets a random visit id held in memory, which is passed along in the
   links to checkout and back from Stripe, so one visit can be followed from an advert to a payment. Where the visit
   came from is read from the link's utm_ tags, an ad click id (fbclid, gclid, ttclid) or the referring site. Nothing
   personal is sent. Browsers that send Global Privacy Control, and automated browsers, are not counted.
   miTrack(step, plan) records a step once per visit (api/track.js); miTrack.carry(url) adds the visit id and source
   to a link on this site. */
(function () {
  "use strict";
  var w = window, q = new URLSearchParams(location.search);
  var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var clean = function (v) { return String(v || "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60); };
  var visit = q.get("v");
  if (!uuid.test(visit || "")) visit = w.crypto && crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16);
  });
  var referrer = "";
  try {
    var host = new URL(document.referrer).hostname.replace(/^www\./, "");
    if (host && host !== location.hostname.replace(/^www\./, "") && !/(^|\.)mounirinstitute\.com$/.test(host) && !/(^|\.)stripe\.com$/.test(host)) referrer = clean(host);
  } catch (e) {}
  var click = q.get("fbclid") ? "facebook" : (q.get("gclid") || q.get("gbraid") || q.get("wbraid")) ? "google" : q.get("ttclid") ? "tiktok" : "";
  var source = {
    source: clean(q.get("utm_source")) || click || referrer || "direct",
    medium: clean(q.get("utm_medium")) || (click ? "paid" : referrer ? "referral" : "direct"),
    campaign: clean(q.get("utm_campaign")),
    content: clean(q.get("utm_content"))
  };
  var device = w.innerWidth < 761 ? "phone" : w.innerWidth < 1100 ? "tablet" : "desktop";
  var off = navigator.webdriver || navigator.globalPrivacyControl === true;
  var sent = {};

  function track(step, plan) {
    if (off || sent[step]) return;
    sent[step] = true;
    var body = JSON.stringify({ v: visit, step: step, plan: plan || "", source: source.source, medium: source.medium,
      campaign: source.campaign, content: source.content, referrer: referrer, device: device });
    try { if (navigator.sendBeacon && navigator.sendBeacon("/api/track", new Blob([body], { type: "application/json" }))) return; } catch (e) {}
    try { fetch("/api/track", { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: true }); } catch (e) {}
  }
  track.carry = function (url) {
    var u = new URL(url, location.href);
    u.searchParams.set("v", visit);
    u.searchParams.set("utm_source", source.source);
    u.searchParams.set("utm_medium", source.medium);
    if (source.campaign) u.searchParams.set("utm_campaign", source.campaign);
    if (source.content) u.searchParams.set("utm_content", source.content);
    return u.pathname.replace(/^\//, "") + u.search + u.hash;
  };
  track.visit = visit;
  track.source = source;
  w.miTrack = track;
})();
