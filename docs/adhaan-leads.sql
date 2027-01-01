-- Run once in the Supabase SQL Editor (1 January 2027). Saves everyone who starts the Adhaan Course checkout
-- (checkout.html?plan=adhaan, through api/create-checkout-session.js) with their name, email and WhatsApp number,
-- before Stripe opens, so the owners can follow up even if the payment isn't finished. api/stripe-webhook.js sets
-- paid_at when Stripe confirms the first payment. The owners see the list on /admin/leads.html. Only the server
-- (service role) can read or write this table. Running this again is safe.
create table if not exists public.adhaan_leads (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 name text not null,
 email text not null,
 phone text not null,
 paid_at timestamptz
);
alter table public.adhaan_leads enable row level security;
create index if not exists adhaan_leads_created_idx on public.adhaan_leads(created_at);
