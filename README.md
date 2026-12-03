# Mounir Institute

Mounir Institute is a website for learning Qur’an recitation Maqamaat with Hassan Mounir. The current site describes structured lessons, vocal practice, and breathing techniques.

This repository contains the website, assessment and checkout pages, Vercel API functions, and database setup notes. The public website copy can change; check the current files before relying on prices, availability, or programme details.

## Shared project context

Read these files before working with an AI assistant or collaborator:

- [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) — project overview, course facts, and known user-reported needs.
- [DECISIONS.md](DECISIONS.md) — decisions and open questions.
- [TASKS.md](TASKS.md) — current work list.
- [AI_HANDOFF.md](AI_HANDOFF.md) — instructions for assistants and collaborators.

These documents are the shared project notes. Separate ChatGPT accounts do not automatically share memories, so each assistant should read the repository notes directly.

## Main files

- index.html — main website and programme information.
- assessment.html — recitation assessment and questionnaire flow.
- checkout.html and checkout-success.html — checkout experience.
- mastery.html (3 December 2026) — the Maqamaat Mastery place page. Hidden from search engines and not in the menus. The assessment (assessment.html) sends applicants straight here once their answers and recitation are saved, passing their assessment id, name and email in sessionStorage (mi_mastery_applicant); the page thanks them by name and checkout prefills their email and takes their name and WhatsApp number from the saved assessment (so Stripe doesn't ask for the number). Applicants the quiz says need foundations first see that recommendation with the hold offered as an option; if saving fails, the download-and-email fallback stays, with the hold offered after it. The owners can also send www.mounirinstitute.com/mastery directly. Until the course launches it takes a one-off £100 holding payment (plan "mastery_presale", same embedded Stripe Checkout, no subscription); Stripe asks for their phone number for WhatsApp. The webhook sends the Telegram alert and a Maqamaat Mastery version of the follow-up email (lib/hold-email.js, programme "mastery"). There is no reservation row, so refund a £100 hold in the Stripe dashboard, not on the owners' Holding payments page. The "mentoring" plan (the £299 monthly subscription, which requires a box asking for lessons to start straight away) stays in api/create-checkout-session.js for launch but is not sold anywhere; checkout.html?plan=mentoring sends people to mastery.html.
- waiting-list.html — waiting list page.
- api/ — serverless JavaScript endpoints for applications, checkout, the Stripe webhook and the owners' refunds.
- The recitation (added 1 November 2026): assets/recitation.js and assets/recitation.css are one recorder (record on the page or upload, listen back, remove and try again) used in two places. The homepage questionnaire's details step asks for an optional recitation of up to 30 seconds. The 1-to-1 assessment (assessment.html) asks for Surah Al-Fatiha in up to 90 seconds, required; since 2 December 2026 api/assessment.js saves the answers in the assessments table (docs/assessments.sql) and returns a one-time Storage link, the browser sends the recording to recitations/assessments/YYYY-MM-DD/, and the email draft still opens with the answers but needs no attachment (if saving fails, the page falls back to downloading the recording for the applicant to attach, as before). On the homepage the recording is sent when the lead is saved at the details step (since 1 December 2026; before that, at Secure My Place); api/recitation-upload.js then checks the application and returns a one-time Supabase Storage link, and the browser sends the audio straight there. Files go to the private "recitations" bucket (created by the endpoint the first time, 20 MB limit, audio only), one per application, named like 2026-11-01/ahmed-khan-<application id>.webm. Listen to them in Supabase under Storage. If the upload fails, the applicant can try again or carry on to checkout without it.
- admin/refunds.html — the owners' page for refunding holding payments (token-protected).
- admin/leads.html and admin/stats.html (1 December 2026), behind the same ADMIN_API_TOKEN (unlocking one unlocks the others in that tab; shared admin/admin.css and admin/admin.js). Leads (api/admin-leads.js) lists everyone who left their details in the questionnaire, plus (since 2 December 2026) a "1-to-1 assessments" list from assessment.html, with their answers, WhatsApp and email links, £25 hold, a private link to their recitation and a CSV download. Stats (api/admin-stats.js) shows the visit funnel from homepage to payment by source and campaign, by day and by device, plus an advert link maker for utm-tagged links.
- assets/track.js and api/track.js: cookie-free visit statistics for the Stats page. Each page load gets a random visit id kept in memory, carried in links to checkout and back from Stripe (create-checkout-session puts it and the utm tags in the session's metadata and return link); steps are saved once per visit by record_funnel_event in docs/funnel-events.sql, which also deletes counts older than 13 months. Automated browsers and Global Privacy Control are not counted. Vercel Web Analytics (/_vercel/insights/script.js) is on every public page for page-level traffic; it needs turning on in the Vercel project's Analytics tab.
- assets/site.css and assets/site.js: the one shared header, footer and phone layout used by every public page. On phones the homepage plans fill one screen: site.js measures where the plan cards start and site.css stretches them to just above the bottom edge (following Safari's toolbars with dvh), spacing out each card's contents so the button is always on screen. The header dropdowns (Discover, Courses) run from site.js; on phones they open as full-width panels under the header. To change either file, bump its ?v= value in every page's head.
- assets/images/hassan-mounir-stage.webp and assets/images/teacher-*.webp: the homepage photos as WebP (made 31 October 2026). The stage photo is cropped from IMG_8642.jpeg, a phone screenshot, to rows 836 to 1491, the only part the page ever showed; every reference to it (the img, the hidden background layers, the ratio script) uses this one file so it downloads once. teacher-moulay-mounir.webp replaces the 6.9 MB IMG_9031.PNG at 800px wide. The original files are kept but no page links them. Add new photos as WebP at no more than twice their display width.
- assets/mounir-emblem.webp: the logo mark (388x480, transparent, 37 KB) used in the header, footer and video thumbnails. It and every icon (favicon.ico, assets/icons/, assets/og-image.png) were made on 31 October 2026 from the owner's 2000x2000 logo file, always at the mark's own proportions. Pages link the tab icons by versioned file names (assets/icons/favicon-v3.ico, icon-192-v3.png, apple-touch-icon-v3.png). When the icon changes, save it under a new file name and update the links: Safari keeps the icon it saved for a page and ignores ?v= query strings. The root /favicon.ico and /apple-touch-icon.png stay for browsers and crawlers that ask for them directly.
- assets/motion.css and assets/motion.js — the homepage's added motion: the button glows, a soft gold light that follows the mouse, and the orb of light that flows across the four principles (on phones too since 1 November 2026: the numbers sit in a row above a row of cards with the edge of the next one showing; the page's own script in index.html picks the active principle, lingers 8 seconds per principle on phones, and lets visitors tap a number or the card at the side, or swipe). Decoration only; it switches itself off for visitors who ask for reduced motion.
- assets/programme-activity.js and the matching rules in assets/site.css: each homepage plan card has a green animated indicator followed by a randomized number and the exact text "N viewing this programme". The number is illustrative, selected again on each page visit, and is not connected to visitor tracking. The same wording and the Applied Maqamaat plan's number appear in the places pop-up.
- The places pop-up was removed on 1 November 2026 (Hassan did not like it). The plan lists are levelled by assets/site.js: side by side, each "What you get" list takes the height of the longest so "What you miss" starts level; on phones every list takes the width of the widest so the ticks line up, and site.css puts the spare height above the crossed-out items.
- assets/videos/ (2 December 2026): the three student testimonial videos (testimonial-asghar-a.mp4, testimonial-ali-m.mp4, testimonial-sidi-r.mp4; vertical phone videos, H.264 and AAC with the playback index at the start, 1 to 7 MB) and a WebP poster frame for each, served by Vercel instead of Google Drive. The homepage plays them in the browser's own player in a pop-up shaped to the video, starts downloading one as soon as a finger or the mouse is on its card, and keeps it for replays. vercel.json lets browsers keep them for 30 days, so give a replacement video a new file name.
- api/live-viewers.js and docs/live-viewers.sql are legacy files from the former real-count implementation. The homepage no longer calls that endpoint.
- docs/founding-place-limit.sql: lets the owners set how many £25 holds the website may take in total (online_place_limit in the founding_settings table, editable in the Supabase Table Editor). Set on 31 October 2026 to the holds paid by then plus 3, because 27 of the 30 places were already taken.
- docs/ — SQL setup files for application data and a legacy live viewer count.
- privacy.html, cookies.html, terms.html, and safeguarding.html — policy pages.
- vercel.json — Vercel routing and deployment configuration.

## Owners: refunding holding payments

Open `/admin/refunds.html` on the live site and enter the access token. The page lists every £25 holding payment with the applicant's details and refunds one in full with a single click, either because the applicant was not offered a place or because they withdrew. The refund is made in Stripe, the reservation is marked refunded (which frees the place), and the application status is set to declined or withdrawn. A refund made directly in the Stripe dashboard is picked up by the webhook and recorded the same way.

One-off setup:

1. In Vercel, add `ADMIN_API_TOKEN` for Production: a long random string, for example from `openssl rand -hex 32`. Share it only with the owners; it is the only thing protecting the refunds page. Redeploy after adding it.
2. In Supabase, run `docs/founding-refunds.sql` once.
3. In Stripe, under Developers and then Webhooks, the endpoint must be `https://www.mounirinstitute.com/api/stripe-webhook` (not the vercel.app address, which Vercel's login blocks, and not the address without www, which redirects) and listen to `charge.refunded` as well as the four `checkout.session` events.

All three were done by 2 December 2026.

## Environment variables (Vercel)

| Name | Used for |
| --- | --- |
| STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY | Checkout sessions and refunds |
| STRIPE_WEBHOOK_SECRET | Verifying Stripe webhook signatures |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Applications and reservations |
| ADMIN_API_TOKEN | The owners' pages (Leads, Stats, Holding payments). At least 24 characters. The unlock box's "Remember this device" (ticked by default, 2 December 2026) keeps it in that browser until "Forget token"; unticked, it lasts only for the tab. |
| RESEND_API_KEY | The follow-up email after a £25 holding payment (lib/hold-email.js, sent by api/stripe-webhook.js through Resend from info@mounirinstitute.com; the domain is verified in Resend, Ireland region, through three GoDaddy DNS records added 2 December 2026). The Leads page's "Send a test follow-up email" button sends it to info@ marked TEST. Without the key no email is sent. |
| TELEGRAM_BOT_TOKEN | The owners' Telegram sales alerts (lib/telegram.js, 2 December 2026): the bot's token from @BotFather. Secret; the owners paste it into Vercel themselves. |
| TELEGRAM_CHAT_ID | Where the alerts go: the owners' Telegram group (a negative number) or private chats with the bot, separated by commas. Find it with the Leads page's "Find our Telegram chat" button. Without both Telegram values no alert is sent. If Telegram upgrades the group to a supergroup its id changes; the Vercel logs then say "moved to" with the new id. |
| SITE_URL | Optional; the checkout return address |

## Sharing and privacy

GitHub currently reports this repository as public. Anyone can view its code and files. Do not add credentials, API keys, applicant data, private correspondence, or other confidential material here. If the project should become private, confirm that separately before changing the repository visibility.
