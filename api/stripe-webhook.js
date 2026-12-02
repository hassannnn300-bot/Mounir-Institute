import {createHmac,timingSafeEqual} from "node:crypto";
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

 // The follow-up email after a £25 holding payment (Hassan, 2 December 2026), sent through Resend from
 // info@mounirinstitute.com with replies to the same inbox. Needs RESEND_API_KEY in Vercel and mounirinstitute.com
 // verified in Resend; without the key it quietly sends nothing. A failed email is logged but never fails the webhook,
 // so the place is still marked paid. Stripe sends its own receipt separately.
 async function sendHoldEmail(applicationId,session){
  const key=process.env.RESEND_API_KEY;
  if(!key)return;
  try{
   let app={};
   if(applicationId){const r=await fetch(process.env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/founding_applications?select=name,email,phone&id=eq."+encodeURIComponent(applicationId),{headers});if(r.ok)app=(await r.json())[0]||{};}
   const to=(session.customer_details&&session.customer_details.email)||app.email;
   if(!to)return;
   const first=String(app.name||"").trim().split(/\s+/)[0]||"";
   const phone=String(app.phone||"").trim();
   const esc=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
   const greeting="Assalamu alaikum"+(first?" "+first:"")+",";
   const next="we'll message you on WhatsApp"+(phone?" at "+phone:"")+" to confirm your place and talk you through the next steps.";
   const lines=["Thank you, your £25 holding payment has been received and your place on Applied Maqamaat is held.",
    "The £25 comes off your first month. The £159 monthly payments only start at launch, with your go-ahead. If you're not offered a place or decide not to go ahead, it's refunded in full.",
    "Stripe has emailed your receipt separately. Any questions, just reply to this email."];
   const text=[greeting,"",lines[0],"","What happens next: "+next,"",lines[1],"",lines[2],"","Mounir Institute"].join("\n");
   const p=t=>'<p style="margin:0 0 16px">'+t+"</p>";
   const html='<div style="font-family:Georgia,\'Times New Roman\',serif;font-size:16px;line-height:1.6;color:#1d1a14;max-width:560px">'+
    p(esc(greeting))+p(esc(lines[0]))+p("<strong>What happens next:</strong> "+esc(next))+p(esc(lines[1]))+p(esc(lines[2]))+
    '<p style="margin:24px 0 0">Mounir Institute<br><a href="https://www.mounirinstitute.com" style="color:#8b6b2e">www.mounirinstitute.com</a></p></div>';
   const sent=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({from:process.env.RESEND_FROM||"Mounir Institute <info@mounirinstitute.com>",to:[to],reply_to:"info@mounirinstitute.com",subject:"Your Applied Maqamaat place is held",text,html})});
   if(!sent.ok)console.error("Hold email: Resend refused",sent.status,(await sent.text()).slice(0,300));
  }catch(e){console.error("Hold email: could not send");}
 }

 // Checkout sessions carry the reservation id in their metadata.
 if(event.type==="checkout.session.completed"||event.type==="checkout.session.async_payment_succeeded"){
  const id=object.metadata&&object.metadata.reservation_id;
  if(id&&(event.type==="checkout.session.async_payment_succeeded"||object.payment_status==="paid")){
   const values={state:"paid",paid_at:new Date().toISOString()};
   const paymentIntent=paymentIntentOf(object);if(paymentIntent)values.stripe_payment_intent_id=paymentIntent;
   const filter="id=eq."+encodeURIComponent(id)+"&stripe_session_id=eq."+encodeURIComponent(object.id)+"&state=eq.held";
   // Returns the reservation only when this event is the one that marked it paid, so a resent event sends no second email.
   const markPaid=async v=>{const r=await fetch(base+filter,{method:"PATCH",headers:{...headers,Prefer:"return=representation"},body:JSON.stringify(v)});return r.ok?{ok:true,rows:await r.json()}:{ok:false,rows:[]};};
   let marked=await markPaid(values);
   // Until docs/founding-refunds.sql has been run the payment id column does not exist; still mark the place paid.
   if(!marked.ok&&values.stripe_payment_intent_id){delete values.stripe_payment_intent_id;marked=await markPaid(values);}
   if(!marked.ok)return res.status(500).end();
   if(marked.rows.length)await sendHoldEmail(marked.rows[0].application_id,object);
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
   if(!await patch("stripe_payment_intent_id=eq."+encodeURIComponent(paymentIntent)+"&state=eq.paid",values))return res.status(500).end();
  }
  return res.status(200).json({received:true});
 }
 return res.status(200).json({received:true});
}
