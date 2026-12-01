-- Run once in the Supabase SQL Editor (1 December 2026). Powers the owners' Stats page (/admin/stats.html): how many
-- visits reach each step from the homepage to a payment, where they came from, and on what kind of screen.
-- assets/track.js sends a random visit id (made fresh on each page load, never stored on the visitor's device), the
-- step, the plan, the visit's source (utm tags, an ad click id or the referring site) and phone/tablet/desktop through
-- /api/track. Nothing personal is kept. Running this again is safe.
create table if not exists public.funnel_events (
 id bigint generated always as identity primary key,
 created_at timestamptz not null default now(),
 visit_id uuid not null,
 step text not null,
 plan text,
 source text not null default 'direct',
 medium text,
 campaign text,
 content text,
 referrer text,
 device text,
 unique (visit_id, step)
);
alter table public.funnel_events enable row level security;
create index if not exists funnel_events_created_idx on public.funnel_events(created_at);

-- Saves one step (once per visit) and deletes counts older than 13 months, as the Cookie Notice says.
create or replace function public.record_funnel_event(p_visit uuid, p_step text, p_plan text, p_source text, p_medium text,
 p_campaign text, p_content text, p_referrer text, p_device text)
returns void language plpgsql security definer set search_path=public as $$
begin
 delete from public.funnel_events where created_at < now() - interval '13 months';
 insert into public.funnel_events(visit_id, step, plan, source, medium, campaign, content, referrer, device)
 values (p_visit, p_step, p_plan, coalesce(p_source, 'direct'), p_medium, p_campaign, p_content, p_referrer, p_device)
 on conflict (visit_id, step) do nothing;
end $$;
revoke all on function public.record_funnel_event(uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_funnel_event(uuid, text, text, text, text, text, text, text, text) to service_role;

-- Everything the Stats page shows for the last p_days days (1 to 400), counted in distinct visits.
create or replace function public.funnel_summary(p_days integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 400)));
begin
 return jsonb_build_object(
  'since', since,
  'steps', coalesce((select jsonb_object_agg(step, n) from (
     select step, count(distinct visit_id) as n from public.funnel_events where created_at >= since group by step) s), '{}'::jsonb),
  'sources', coalesce((select jsonb_agg(to_jsonb(t) order by t.visits desc, t.leads desc) from (
     select source, coalesce(campaign, '') as campaign,
      count(distinct visit_id) filter (where step = 'visit') as visits,
      count(distinct visit_id) filter (where step = 'quiz_start') as started,
      count(distinct visit_id) filter (where step = 'details_done') as details,
      count(distinct visit_id) filter (where step = 'lead_saved') as leads,
      count(distinct visit_id) filter (where step = 'checkout_open') as checkouts,
      count(distinct visit_id) filter (where step = 'paid') as paid
     from public.funnel_events where created_at >= since group by 1, 2) t), '[]'::jsonb),
  'devices', coalesce((select jsonb_object_agg(device, n) from (
     select coalesce(device, 'unknown') as device, count(distinct visit_id) as n
     from public.funnel_events where created_at >= since and step = 'visit' group by 1) d), '{}'::jsonb),
  'paid_by_plan', coalesce((select jsonb_object_agg(plan, n) from (
     select coalesce(plan, 'unknown') as plan, count(distinct visit_id) as n
     from public.funnel_events where created_at >= since and step = 'paid' group by 1) p), '{}'::jsonb),
  'days', coalesce((select jsonb_agg(to_jsonb(t) order by t.day) from (
     select to_char(created_at at time zone 'Europe/London', 'YYYY-MM-DD') as day,
      count(distinct visit_id) filter (where step = 'visit') as visits,
      count(distinct visit_id) filter (where step = 'quiz_start') as started,
      count(distinct visit_id) filter (where step = 'lead_saved') as leads,
      count(distinct visit_id) filter (where step = 'paid') as paid
     from public.funnel_events where created_at >= since group by 1) t), '[]'::jsonb)
 );
end $$;
revoke all on function public.funnel_summary(integer) from public, anon, authenticated;
grant execute on function public.funnel_summary(integer) to service_role;
