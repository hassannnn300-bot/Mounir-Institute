export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Origin");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const origin = req.headers.origin;
  // Stripe sends customers back here after paying. It must be the public site: the *.vercel.app
  // deployment address is behind Vercel's login (Deployment Protection), so it cannot be used.
  const canonicalOrigin = "https://www.mounirinstitute.com";
  const configuredSiteUrl = (process.env.SITE_URL || canonicalOrigin).trim();
  let baseUrl;
  try {
    baseUrl = new URL(configuredSiteUrl).origin;
    // Allow the live production URL and the institute's known domain aliases.
    // SITE_URL controls Stripe's return URL, but an outdated value must not block
    // requests made from the current production site.
    const allowedOrigins = new Set([
      canonicalOrigin,
      "https://mounir-institute-hassannnn300-7147.vercel.app",
      "https://mounir-institute.vercel.app",
      "https://mounirinstitute.com",
      "https://www.mounirinstitute.com",
      baseUrl
    ]);
    if (origin) {
      let requestOrigin;
      try { requestOrigin = new URL(origin).origin; } catch { requestOrigin = ""; }
      if (!allowedOrigins.has(requestOrigin)) {
        return res.status(403).json({ error: "Request origin not allowed." });
      }
    }
    // Always send customers back to the canonical live site, avoiding stale SITE_URL aliases.
    baseUrl = canonicalOrigin;
  } catch (error) {
    console.error("Invalid SITE_URL configuration:", error && error.message);
    return res.status(503).json({
      error: "Checkout configuration issue: Vercel's SITE_URL must be a full valid URL, for example https://www.mounirinstitute.com (without quotes or extra spaces)."
    });
  }

  const secretKey = process.env.STRIPE_SECRET_KEY;
  const publishableKey = process.env.STRIPE_PUBLISHABLE_KEY;
  if (!secretKey || !publishableKey) {
    return res.status(503).json({
      error: "Secure checkout is missing its Stripe keys. In Vercel, check STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY are set for the Production environment."
    });
  }

  // Validate key types before calling Stripe so a secret key in the publishable field, or pasted
  // quotes/spaces, is caught clearly. A restricted key (rk_) works too (1 December 2026: Stripe now
  // creates restricted keys by default); it needs Checkout Sessions: Write and Refunds: Write.
  const secretMatch = /^[sr]k_(test|live)_[A-Za-z0-9]+$/.exec(secretKey.trim());
  const publishableMatch = /^pk_(test|live)_[A-Za-z0-9]+$/.exec(publishableKey.trim());
  if (!secretMatch || !publishableMatch) {
    console.error("Stripe key format check failed. Secret key type:", secretKey.trim().slice(0, 3),
      "publishable key type:", publishableKey.trim().slice(0, 3));
    return res.status(503).json({
      error: "Stripe key configuration issue: Vercel must contain an sk_ secret key or rk_ restricted key and a matching pk_ publishable key, both test or both live, without quotation marks."
    });
  }
  if (secretMatch[1] !== publishableMatch[1]) {
    return res.status(503).json({
      error: "Your Stripe keys do not match: both must be test keys or both must be live keys."
    });
  }

  let body;
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  } catch {
    return res.status(400).json({ error: "Invalid request." });
  }

  const plans = {
    recorded: {
      name: "Recorded Maqamaat Lessons",
      amount: 25000,
      mode: "payment",
      description: "All eight Maqamaat, recorded video lessons, vocal drills and breathing techniques. Immediate access requested at checkout; the 14-day cancellation right ends once access begins."
    },
    monthly: {
      name: "Applied Maqamaat",
      amount: 15900,
      mode: "subscription",
      description: "All eight Maqamaat lessons, two online lessons each week, private student community, daily quizzes and games."
    },
    founding_presale: {name: "Applied Maqamaat Place Reservation", amount: 2500, mode: "payment", description: "£25 holding payment for an Applied Maqamaat place. Comes off your first month if you start. Refunded in full if you are not offered a place or decide not to go ahead. Not a subscription."},
    // Maqamaat Mastery's holding payment (Hassan, 3 December 2026: the course isn't finished, so no monthly payments yet).
    // Sold on mastery.html, reached straight after the assessment or by the link the owners send. One payment, no subscription.
    mastery_presale: {
      name: "Maqamaat Mastery Place Reservation",
      amount: 10000,
      mode: "payment",
      description: "£100 holding payment for a Maqamaat Mastery place. Comes off your first month when we launch. The £299 monthly payments start only at launch, with your separate authorisation. Refunded in full if we don't offer you a place, or if you decide not to go ahead before then. Not a subscription."
    },
    mentoring: {
      name: "Maqamaat Mastery",
      amount: 29900,
      mode: "subscription",
      description: "4 private lessons a month with Hassan Mounir (unused lessons roll over), plus everything in Applied Maqamaat: all eight Maqamaat lessons, two live classes each week and the student community."
    },
    // The Adhaan Course (Hassan, 1 January 2027): 4 private lessons a month with a professional Maqamaat teacher from Morocco,
    // covering the adhaan in all eight Maqamaat. Sold straight from the landing page (checkout.html?plan=adhaan).
    adhaan: {
      name: "Adhaan Course",
      amount: 15900,
      mode: "subscription",
      description: "4 private 1-to-1 lessons a month with a professional Maqamaat teacher from Morocco, learning the adhaan in all eight Maqamaat."
    }
  };

  const plan = plans[body && body.plan];
  if (!plan) return res.status(400).json({ error: "Please select a valid learning plan." });

  // The recorded course is digital content supplied straight away. UK consumer law lets the 14-day
  // cancellation right end only if the buyer expressly asked for immediate access and acknowledged
  // losing that right, so the session is refused without that request, and the request is recorded.
  const DIGITAL_CONSENT_VERSION = "2026-11-01";
  const DIGITAL_CONSENT_TEXT = "I ask for immediate access to the recorded lessons as soon as my payment goes through, and I understand that I then lose my 14-day statutory right to cancel.";
  if (body.plan === "recorded" && body.digital_consent !== true) {
    return res.status(400).json({ error: "Please tick the box asking for immediate access to the recorded lessons before continuing." });
  }
  // Maqamaat Mastery (mastery.html, 3 December 2026) is a service. Lessons may start inside the 14-day cancellation
  // period only at the buyer's express request; if they then cancel within 14 days they pay for the lessons already had.
  // The session is refused without that request, and the request is recorded on the session and the subscription.
  const SERVICE_CONSENT_VERSION = "2026-12-03";
  const SERVICE_CONSENT_TEXT = "Please start my lessons straight away. If I cancel within 14 days, I'll pay only for the lessons I've already had and the rest will be refunded.";
  if ((body.plan === "mentoring" || body.plan === "adhaan") && body.service_consent !== true) {
    return res.status(400).json({ error: "Please tick the box so your lessons can start straight away." });
  }

  const email = typeof body.email === "string" ? body.email.trim().slice(0, 254) : "";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Enter a valid email address." });
  }
  // Adhaan Course leads (Hassan, 1 January 2027): name, email and WhatsApp number are required (checkout.html asks).
  const leadName = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ").slice(0, 200) : "";
  const leadPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  if (body.plan === "adhaan") {
    if (leadName.length < 2) return res.status(400).json({ error: "Please enter your full name." });
    if (!email) return res.status(400).json({ error: "Enter a valid email address." });
    if (!/^\+[1-9]\d{7,14}$/.test(leadPhone)) return res.status(400).json({ error: "Please enter a valid WhatsApp number." });
  }

  let reservationId=null;
  const db=(process.env.SUPABASE_URL||"").replace(/\/$/,"")+"/rest/v1";
  const auth={apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+process.env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json"};
  async function release(){if(reservationId)await fetch(db+"/founding_reservations?id=eq."+reservationId+"&state=eq.held",{method:"PATCH",headers:auth,body:JSON.stringify({state:"released"})});}
  if (body && body.plan === "founding_presale") {
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({error:"Presale reservations are not yet available. Please apply for a place first."});
    const requestedEmail=typeof body.email==="string"?body.email.trim().toLowerCase():"";
    if(!requestedEmail)return res.status(400).json({error:"Complete the Applied Maqamaat application first."});
    try {
      const lookup=await fetch(process.env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/founding_applications?email=eq."+encodeURIComponent(requestedEmail)+"&select=id,status,presale_interest&order=created_at.desc&limit=1",{headers:{apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+process.env.SUPABASE_SERVICE_ROLE_KEY}});
      if(!lookup.ok)return res.status(503).json({error:"Could not verify your application."});
      const rows=await lookup.json();if(!rows.length||!rows[0].presale_interest)return res.status(403).json({error:"Please complete the Applied Maqamaat application before paying."});
      if(["declined","withdrawn"].includes(rows[0].status))return res.status(403).json({error:"This application is not eligible for presale payment."});
      // A visitor who reloads checkout, or redoes the questionnaire, already has an unpaid hold. Clear it so they
      // can continue, but first ask Stripe whether that earlier checkout was completed, so a payment that is still
      // being confirmed is never released or charged twice. Every application with this email counts as one person.
      const appsLookup=await fetch(db+"/founding_applications?email=eq."+encodeURIComponent(requestedEmail)+"&select=id&order=created_at.desc&limit=50",{headers:auth});
      if(!appsLookup.ok)return res.status(503).json({error:"Could not verify your application."});
      const appIds=(await appsLookup.json()).map(a=>a.id).filter(id=>/^[0-9a-f-]{36}$/i.test(id));
      if(appIds.length){
        const prior=await fetch(db+"/founding_reservations?application_id=in.("+appIds.join(",")+")&state=in.(held,paid)&select=id,state,stripe_session_id",{headers:auth});
        if(!prior.ok)return res.status(503).json({error:"Could not check your reservation."});
        const priorRows=await prior.json();
        if(priorRows.some(r=>r.state==="paid"))return res.status(409).json({error:"You have already paid the £25 holding payment, so your place is reserved. If anything looks wrong, email info@mounirinstitute.com."});
        for(const r of priorRows){
          if(r.stripe_session_id){
            const sessionCheck=await fetch("https://api.stripe.com/v1/checkout/sessions/"+encodeURIComponent(r.stripe_session_id),{headers:{Authorization:"Bearer "+secretKey.trim()}});
            const session=sessionCheck.ok?await sessionCheck.json():null;
            if(session&&session.status==="complete")return res.status(409).json({error:"We have received your £25 holding payment and are confirming it. Your place is reserved; there is no need to pay again."});
            if(session&&session.status==="open")await fetch("https://api.stripe.com/v1/checkout/sessions/"+encodeURIComponent(r.stripe_session_id)+"/expire",{method:"POST",headers:{Authorization:"Bearer "+secretKey.trim()}});
          }
          await fetch(db+"/founding_reservations?id=eq."+encodeURIComponent(r.id)+"&state=eq.held",{method:"PATCH",headers:auth,body:JSON.stringify({state:"released"})});
        }
      }
      const hold=await fetch(db+"/rpc/hold_founding_place",{method:"POST",headers:auth,body:JSON.stringify({p_application_id:rows[0].id})});
      if(!hold.ok)return res.status(503).json({error:"Reservations are not configured. No payment was started."});
      const seat=(await hold.json())[0];
      if(!seat||seat.result==="full")return res.status(409).json({error:"All 30 places are taken. Enrolment is closed."});
      if(seat.result==="existing")return res.status(409).json({error:"Your reservation is already being processed. Please wait a minute and try again, or email info@mounirinstitute.com."});
      if(seat.result!=="held")return res.status(403).json({error:"This application is not eligible."});
      reservationId=seat.reservation_id;
    }catch(e){return res.status(503).json({error:"Application verification is unavailable. No payment was started."});}
  }

  const params = new URLSearchParams();
  params.set("ui_mode", "embedded_page");
  // Stripe owns the embedded iframe: brand it through Checkout Session settings.
  params.set("branding_settings[background_color]", "#141310");
  params.set("branding_settings[button_color]", "#D7B56D");
  params.set("branding_settings[display_name]", "Mounir Institute");
  params.set("mode", plan.mode);
  // Visit statistics (assets/track.js): the visit id and source go into Stripe's metadata, so payments show where they
  // came from, and onto the return link, so the success page counts the payment against the same visit.
  const track = body.track && typeof body.track === "object" ? body.track : {};
  const tag = v => String(v || "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  const visitId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(track.v || "")) ? String(track.v) : "";
  const tags = [["utm_source", tag(track.source)], ["utm_medium", tag(track.medium)], ["utm_campaign", tag(track.campaign)], ["utm_content", tag(track.content)]].filter(t => t[1]);
  let back = baseUrl + "/checkout-success.html?session_id={CHECKOUT_SESSION_ID}";
  if (visitId) back += "&v=" + visitId + tags.map(t => "&" + t[0] + "=" + t[1]).join("");
  params.set("return_url", back);
  params.set("line_items[0][quantity]", "1");
  params.set("line_items[0][price_data][currency]", "gbp");
  params.set("line_items[0][price_data][unit_amount]", String(plan.amount));
  params.set("line_items[0][price_data][product_data][name]", plan.name);
  params.set("line_items[0][price_data][product_data][description]", plan.description);
  if (plan.mode === "subscription") {
    params.set("line_items[0][price_data][recurring][interval]", "month");
  }
  if (email) params.set("customer_email", email);
  params.set("billing_address_collection", "auto");
  params.set("allow_promotion_codes", "true");
  params.set("metadata[plan]", body.plan);
  if(reservationId){
    params.set("metadata[reservation_id]",reservationId);
    params.set("payment_intent_data[metadata][reservation_id]",reservationId);
    params.set("payment_intent_data[metadata][plan]","founding_presale");
    params.set("expires_at",String(Math.floor(Date.now()/1000)+1800));
  }
  params.set("metadata[site]", "mounir-institute");
  if (visitId) params.set("metadata[visit_id]", visitId);
  for (const [k, v] of tags) params.set("metadata[" + k + "]", v);
  if (body.plan === "recorded") {
    const consentAt = new Date().toISOString();
    const consentRecord = [
      ["digital_content_consent", "yes"],
      ["digital_consent_version", DIGITAL_CONSENT_VERSION],
      ["digital_consent_at", consentAt],
      ["digital_consent_text", DIGITAL_CONSENT_TEXT]
    ];
    for (const [key, value] of consentRecord) {
      params.set("metadata[" + key + "]", value);
      params.set("payment_intent_data[metadata][" + key + "]", value);
    }
    params.set("custom_text[submit][message]", "By paying, you confirm that you asked for immediate access to the recorded lessons and understand that your 14-day right to cancel ends once access begins.");
  }
  if (body.plan === "mastery_presale") {
    // Since 3 December 2026 assessment.html sends applicants here straight after saving their assessment, with its id and
    // their email. If that assessment is found, its name and WhatsApp number go in the metadata (for the owners' alert and
    // the follow-up email) and Stripe needn't ask for the number again. Otherwise Stripe asks for a phone number, as the
    // owners follow up on WhatsApp.
    let assessment = null;
    const assessmentId = typeof body.assessment_id === "string" && /^[0-9a-f-]{36}$/i.test(body.assessment_id) ? body.assessment_id : "";
    if (assessmentId && email && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const found = await fetch(db + "/assessments?id=eq." + encodeURIComponent(assessmentId) + "&email=eq." + encodeURIComponent(email.toLowerCase()) + "&select=id,name,phone&limit=1", { headers: auth });
        if (found.ok) assessment = (await found.json())[0] || null;
      } catch (e) { console.error("Checkout: could not look up the assessment"); }
    }
    if (assessment) {
      for (const [key, value] of [["assessment_id", assessment.id], ["name", String(assessment.name || "").slice(0, 200)], ["phone", String(assessment.phone || "").slice(0, 20)]]) {
        if (!value) continue;
        params.set("metadata[" + key + "]", value);
        params.set("payment_intent_data[metadata][" + key + "]", value);
      }
    }
    if (!assessment || !assessment.phone) params.set("phone_number_collection[enabled]", "true");
    params.set("payment_intent_data[metadata][plan]", "mastery_presale");
    params.set("payment_intent_data[description]", "Maqamaat Mastery £100 holding payment");
    params.set("custom_text[submit][message]", "£100 today, once. It comes off your first month when we launch. The £299 monthly payments start only at launch, with your go-ahead. Refunded in full if we don't offer you a place, or if you decide not to go ahead before then.");
  }
  if (body.plan === "mentoring") {
    // Not sold yet: Maqamaat Mastery takes the £100 holding payment until launch (mastery_presale above).
    // The owners book the first lesson on WhatsApp, so Stripe asks for a phone number (it also shows in the Telegram alert).
    params.set("phone_number_collection[enabled]", "true");
    params.set("subscription_data[metadata][plan]", "mentoring");
    const consentRecord = [
      ["service_consent", "yes"],
      ["service_consent_version", SERVICE_CONSENT_VERSION],
      ["service_consent_at", new Date().toISOString()],
      ["service_consent_text", SERVICE_CONSENT_TEXT]
    ];
    for (const [key, value] of consentRecord) {
      params.set("metadata[" + key + "]", value);
      params.set("subscription_data[metadata][" + key + "]", value);
    }
    params.set("custom_text[submit][message]", "£299 today, then £299 every month until you cancel. Cancel any time by emailing info@mounirinstitute.com. We'll message you on WhatsApp to book your first lesson.");
  }
  if (body.plan === "adhaan") {
    // The lead is saved (docs/adhaan-leads.sql) before Stripe opens, so the owners have the name, email and WhatsApp
    // number even if the payment isn't finished; the webhook marks it paid. If it can't be saved (say the table hasn't
    // been made yet), checkout still goes ahead and the details still travel with the payment.
    let leadId = "";
    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const saved = await fetch(db + "/adhaan_leads", { method: "POST", headers: { ...auth, Prefer: "return=representation" }, body: JSON.stringify({ name: leadName, email: email.toLowerCase(), phone: leadPhone }) });
        if (saved.ok) leadId = ((await saved.json())[0] || {}).id || "";
        else console.error("Checkout: could not save the Adhaan lead", saved.status, (await saved.text()).slice(0, 300));
      } catch (e) { console.error("Checkout: could not save the Adhaan lead"); }
    }
    // The owners book the lessons on WhatsApp; the number was given on the checkout page, so Stripe needn't ask again.
    for (const [key, value] of [["lead_id", leadId], ["name", leadName], ["phone", leadPhone]]) {
      if (!value) continue;
      params.set("metadata[" + key + "]", value);
      params.set("subscription_data[metadata][" + key + "]", value);
    }
    params.set("subscription_data[metadata][plan]", "adhaan");
    const consentRecord = [
      ["service_consent", "yes"],
      ["service_consent_version", SERVICE_CONSENT_VERSION],
      ["service_consent_at", new Date().toISOString()],
      ["service_consent_text", SERVICE_CONSENT_TEXT]
    ];
    for (const [key, value] of consentRecord) {
      params.set("metadata[" + key + "]", value);
      params.set("subscription_data[metadata][" + key + "]", value);
    }
    params.set("custom_text[submit][message]", "£159 today, then £159 every month until you cancel. Cancel any time by emailing info@mounirinstitute.com. We'll message you on WhatsApp to book your first lesson.");
  }

  try {
    const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + secretKey.trim(),
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: params.toString()
    });
    const session = await stripeResponse.json();
    if (!stripeResponse.ok) {
      await release();
      console.error("Stripe session creation failed:", session.error && session.error.message);
      return res.status(502).json({ error: "Stripe could not start checkout. Please try again in a moment." });
    }
    if(reservationId){
      const link=await fetch(db+"/founding_reservations?id=eq."+reservationId+"&state=eq.held",{method:"PATCH",headers:auth,body:JSON.stringify({stripe_session_id:session.id})});
      if(!link.ok){await release();await fetch("https://api.stripe.com/v1/checkout/sessions/"+session.id+"/expire",{method:"POST",headers:{Authorization:"Bearer "+secretKey.trim()}});return res.status(503).json({error:"Could not secure reservation. No payment was started."});}
    }
    return res.status(200).json({
      clientSecret: session.client_secret,
      publishableKey: publishableKey.trim(),
      plan: body.plan
    });
  } catch (error) {
    try{await release();}catch(e){console.error("Could not release reservation hold");}
    console.error("Stripe request failed:", error && error.message);
    return res.status(502).json({ error: "Unable to connect to secure checkout. Please try again." });
  }
}
