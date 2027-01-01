import {createHmac,timingSafeEqual} from "node:crypto";
import {sendHoldEmail as sendHold} from "../lib/hold-email.js";
import {sendTelegram,purchaseMessage,refundMessage,telegramReady} from "../lib/telegram.js";
export const config={api:{bodyParser:false}};
async function raw(req){const chunks=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));return Buffer.concat(chunks);}
export default async function handler(req,res){
 if(req.method!=="POST")return res.status(405).end();
 if(!process.env.STRIPE_WEBHOOK_SECRET||!process.env.SUPABASE_URL||!process.env.SUPABASE_SERVICE_ROLE_KEY)return res.status(503).end();
 const body=await raw(req),header=req.headers["stripe-signature"]||"";
 const parts=Object.fromEntries(header.split(",").map(x=>x.split("=")));
 const stamp=Number(parts.t);if(!stamp||Math.abs(Date.now()/1000-stamp)>300)return res.status(400).end();
 const expected=createHmac("sha256",process.env.STRIPE_WEBHOOK_SECRET).update(stamp+"."+body.toString()).digest("hex");
 if(!parts.v1||parts.v1.length!==expected.length||!timingSafeEqual(Buffer.from(parts.v1),Buffer.from(expected)))return res.status(400).end();
 let event;try{event=JSON.parse(body.toString());}catch{return res.status(400).end();}
 const object=(event.data&&event.data.object)||{};
 const base=process.env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/founding_reservations?";
 const headers={apikey:process.env.SUPABASE_SERVICE_ROLE_KEY,Authorization:"Bearer "+process.env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json",Prefer:"return=minimal"};
 async function patch(filter,values){const response=await fetch(base+filter,{method:"PATCH",headers,body:JSON.stringify(values)});return response.ok;}
 const paymentIntentOf=o=>typeof o.payment_intent==="string"?o.payment_intent:(o.payment_intent&&o.payment_intent.id)||null;

 const db=process.env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1";
 // The questionnaire application behind a reservation (name, email, WhatsApp number), or {} if it cannot be read.
 async function appOf(applicationId){
  if(!applicationId)return {};
  try{const r=await fetch(db+"/founding_applications?select=name,email,phone&id=eq."+encodeURIComponent(applicationId),{headers});return r.ok?((await r.json())[0]||{}):{};}catch{return {};}
 }
 // How many Applied Maqamaat places are paid, for the Telegram alert. null if Supabase does not say.
 async function placesPaid(){
  try{const r=await fetch(base+"select=id&state=eq.paid",{method:"HEAD",headers:{...headers,Prefer:"count=exact"}});const m=/\/(\d+)$/.exec(r.headers.get("content-range")||"");return m?Number(m[1]):null;}catch{return null;}
 }
 // Owners' Telegram alerts (lib/telegram.js, 2 December 2026). Need TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID; a failed
 // alert is logged but never fails the webhook.
 async function alertPurchase(session,app){
  if(!telegramReady())return;
  const placesNow=session.metadata&&session.metadata.plan==="founding_presale"?await placesPaid():null;
  await sendTelegram(purchaseMessage({session,app,placesPaid:placesNow}));
 }

 // The follow-up email after a £25 holding payment (Hassan, 2 December 2026), built and sent by lib/hold-email.js.
 // Needs RESEND_API_KEY; without it nothing is sent. A failed email is logged but never fails the webhook.
 // programme is "applied" (the £25 hold) or "mastery" (the £100 Maqamaat Mastery hold, which has no application row, so
 // its name and phone come from Stripe's checkout details).
 async function sendHoldEmail(app,session,programme="applied"){
  if(!process.env.RESEND_API_KEY)return;
  try{
   const details=session.customer_details||{};
   const to=details.email||app.email;
   if(!to)return;
   const sent=await sendHold({to,name:app.name||details.name,phone:app.phone||details.phone,programme});
   if(!sent.ok)console.error("Hold email: Resend refused",sent.status,sent.detail);
  }catch(e){console.error("Hold email: could not send");}
 }

 // Checkout sessions carry the reservation id in their metadata.
 if(event.type==="checkout.session.completed"||event.type==="checkout.session.async_payment_succeeded"){
  const id=object.metadata&&object.metadata.reservation_id;
  const paidNow=event.type==="checkout.session.async_payment_succeeded"||object.payment_status==="paid";
  // Other purchases (no reservation): tell the owners. The £100 Maqamaat Mastery hold also emails the buyer.
  if(!id&&paidNow){
   const meta=object.metadata||{},mastery=meta.plan==="mastery_presale",adhaan=meta.plan==="adhaan";
   // A Mastery hold reached from the assessment, and an Adhaan Course payment (1 January 2027), carry the buyer's name
   // and WhatsApp number in their metadata.
   const app=mastery||adhaan?{name:meta.name,phone:meta.phone}:{};
   // The Adhaan lead saved at checkout (docs/adhaan-leads.sql) is marked paid; a failure is logged, never fatal.
   if(adhaan&&/^[0-9a-f-]{36}$/i.test(meta.lead_id||"")){
    try{const r=await fetch(db+"/adhaan_leads?id=eq."+meta.lead_id+"&paid_at=is.null",{method:"PATCH",headers,body:JSON.stringify({paid_at:new Date().toISOString()})});if(!r.ok)console.error("Webhook: could not mark the Adhaan lead paid",r.status);}
    catch(e){console.error("Webhook: could not mark the Adhaan lead paid");}
   }
   await Promise.all([alertPurchase(object,app),mastery?sendHoldEmail(app,object,"mastery"):null]);
  }
  if(id&&paidNow){
   const values={state:"paid",paid_at:new Date().toISOString()};
   const paymentIntent=paymentIntentOf(object);if(paymentIntent)values.stripe_payment_intent_id=paymentIntent;
   const filter="id=eq."+encodeURIComponent(id)+"&stripe_session_id=eq."+encodeURIComponent(object.id)+"&state=eq.held";
   // Returns the reservation only when this event is the one that marked it paid, so a resent event sends no second email.
   const markPaid=async v=>{const r=await fetch(base+filter,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(v)});return r.ok?{ok:true,rows:await r.json()}:{ok:false,rows:[]};};
   let marked=await markPaid(values);
   // Until docs/founding-refunds.sql has been run the payment id column does not exist; still mark the place paid.
   if(!marked.ok&&values.stripe_payment_intent_id){delete values.stripe_payment_intent_id;marked=await markPaid(values);}
   if(!marked.ok)return res.status(500).end();
   // Only the event that turned the hold paid emails the buyer and alerts the owners, so a resent event does neither twice.
   if(marked.rows.length){const app=await appOf(marked.rows[0].application_id);await Promise.all([sendHoldEmail(app,object),alertPurchase(object,app)]);}
  }
  return res.status(200).json({received:true});
 }
 if(event.type==="checkout.session.expired"||event.type==="checkout.session.async_payment_failed"){
  const id=object.metadata&&object.metadata.reservation_id;
  if(id&&!await patch("id=eq."+encodeURIComponent(id)+"&stripe_session_id=eq."+encodeURIComponent(object.id)+"&state=eq.held",{state:"released"}))return res.status(500).end();
  return res.status(200).json({received:true});
 }
 // A full refund made anywhere (the owners' page or the Stripe dashboard) marks the reservation refunded, which frees the place.
 if(event.type==="charge.refunded"){
  const paymentIntent=paymentIntentOf(object);
  const fullyRefunded=object.refunded===true||(typeof object.amount_refunded==="number"&&object.amount_refunded>=object.amount);
  if(paymentIntent&&fullyRefunded){
   const values={state:"refunded",refunded_at:new Date().toISOString()};
   const refundId=object.refunds&&object.refunds.data&&object.refunds.data[0]&&object.refunds.data[0].id;if(refundId)values.stripe_refund_id=refundId;
   const r=await fetch(base+"stripe_payment_intent_id=eq."+encodeURIComponent(paymentIntent)+"&state=eq.paid",{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(values)});
   if(!r.ok)return res.status(500).end();
   // Alert the owners only if this event freed the place (a refund from the owners' page alerts from there instead).
   const rows=await r.json();
   if(rows.length&&telegramReady())await sendTelegram(refundMessage({app:await appOf(rows[0].application_id),amount:object.amount_refunded,currency:object.currency}));
  }
  return res.status(200).json({received:true});
 }
 return res.status(200).json({received:true});
}
