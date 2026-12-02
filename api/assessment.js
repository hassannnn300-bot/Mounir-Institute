// 1-to-1 and Maqamaat Mastery assessments (2 December 2026), sent from assessment.html. Saves the applicant's answers
// in the assessments table (docs/assessments.sql) and returns a one-time Supabase Storage link for their recitation,
// which the browser then sends straight to Storage, like api/recitation-upload.js does for the questionnaire. The
// recording goes in the private "recitations" bucket under assessments/YYYY-MM-DD/name-<assessment id>.ext, where
// the owners' Leads page finds it. If the recording link can't be made, the answers are still saved and upload_url
// is null, so the page falls back to the old download-and-attach email. Uses SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
const BUCKET = 'recitations', MAX_BYTES = 20 * 1024 * 1024;
const EXT = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/ogg': 'ogg', 'audio/x-caf': 'caf', 'audio/3gpp': '3gp', 'audio/amr': 'amr', 'audio/flac': 'flac', 'audio/x-flac': 'flac' };
const text = (v, max) => typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : '';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: 'Assessments are not set up yet.' });
  const d = req.body || {};
  const row = {
    programme: d.programme === 'mastery' ? 'mastery' : 'one_to_one',
    name: text(d.name, 200), email: text(d.email, 200).toLowerCase(), phone: text(d.phone, 20),
    q1: text(d.q1, 500), q2: text(d.q2, 500), q3: text(d.q3, 500),
    notes: typeof d.notes === 'string' ? d.notes.trim().slice(0, 2000) : '',
    foundations_recommended: d.foundations_recommended === true
  };
  if (!row.name || !row.q1 || !row.q2 || !row.q3) return res.status(400).json({ error: 'Please complete every question.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (!/^\+[1-9]\d{7,14}$/.test(row.phone)) return res.status(400).json({ error: 'Please enter a valid WhatsApp number.' });
  const type = String(d.type || '').split(';')[0].trim().toLowerCase(), size = Number(d.size);
  if (!/^audio\/[a-z0-9.+-]+$/.test(type)) return res.status(400).json({ error: 'Please choose an audio file, such as a voice memo.' });
  if (!(size > 0 && size <= MAX_BYTES)) return res.status(400).json({ error: 'That file is over 20 MB. Please choose a smaller recording.' });

  const base = process.env.SUPABASE_URL.replace(/\/$/, ''), key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  let saved;
  try {
    const r = await fetch(base + '/rest/v1/assessments', { method: 'POST', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify(row) });
    if (!r.ok) { console.error('Assessment: could not save', r.status, (await r.text()).slice(0, 600)); return res.status(502).json({ error: 'We could not save your assessment.' }); }
    saved = (await r.json())[0];
    if (!saved || !saved.id) return res.status(502).json({ error: 'We could not save your assessment.' });
  } catch (e) { console.error('Assessment: Supabase unavailable'); return res.status(502).json({ error: 'We could not save your assessment.' }); }

  // The recording link. Any problem here leaves upload_url null and the page offers the email attachment instead.
  try {
    const slug = row.name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'applicant';
    const path = 'assessments/' + String(saved.created_at).slice(0, 10) + '/' + slug + '-' + saved.id + '.' + (EXT[type] || type.split('/')[1].replace(/[^a-z0-9]/g, '') || 'audio');
    const sign = () => fetch(base + '/storage/v1/object/upload/sign/' + BUCKET + '/' + path, { method: 'POST', headers: { ...headers, 'x-upsert': 'true' }, body: '{}' });
    let signed = await sign();
    if (!signed.ok) {
      const detail = await signed.text();
      // A missing bucket says "Bucket not found" or, since late 2026, "The related resource does not exist".
      if (/bucket not found|related resource does not exist|"statusCode":"404"/i.test(detail)) {
        await fetch(base + '/storage/v1/bucket', { method: 'POST', headers, body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: MAX_BYTES, allowed_mime_types: ['audio/*'] }) });
        signed = await sign();
      } else console.error('Assessment: recording link failed', signed.status, detail.slice(0, 600));
    }
    const link = signed.ok ? (await signed.json()).url : '';
    if (!link) console.error('Assessment: no recording link', signed.status);
    return res.status(201).json({ id: saved.id, upload_url: link ? base + '/storage/v1' + link : null });
  } catch (e) {
    console.error('Assessment: recording link unavailable');
    return res.status(201).json({ id: saved.id, upload_url: null });
  }
}
