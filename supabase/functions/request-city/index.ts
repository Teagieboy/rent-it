// Rent it! "request-city": the one small program the site talks to for city requests.
// Lives in Supabase (Edge Functions → request-city). Paste this file there to update it.
//   GET  → the "Most requested" list: [{place_id, place_name, requests}]
//   POST → saves one request after the bot check, answers {place_name, count}
// Secrets it needs (Edge Functions → Secrets): TURNSTILE_SECRET. Supabase adds SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY by itself.
import {createClient} from 'npm:@supabase/supabase-js@2';

const SITE = 'https://teagieboy.github.io/rent-it';            // change when the site moves to its own domain
const ORIGINS = ['https://teagieboy.github.io', 'http://localhost:8000', 'http://127.0.0.1:8000'];
const PER_HOUR = 5, PER_DAY = 20;                                // requests from one internet address

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {auth: {persistSession: false}});

// The city list, so only real places count. Loaded once, then kept while the program stays awake.
let places: Promise<{ids: Map<string, string>, colleges: Map<string, Set<string>>}> | null = null;
const loadPlaces = () => places ||= fetch(SITE + '/assets/places.json').then(r => {
  if (!r.ok) throw new Error('city list ' + r.status); return r.json();
}).then(d => {
  const ids = new Map<string, string>(), colleges = new Map<string, Set<string>>();
  d.places.forEach((p: [string, string, string]) => ids.set(p[0], p[1] + ', ' + p[2]));
  d.colleges.forEach(([name, i]: [string, number]) => { const id = d.places[i][0]; if (!colleges.has(id)) colleges.set(id, new Set()); colleges.get(id)!.add(name); });
  return {ids, colleges};
}).catch(e => { places = null; throw e; });

// Scramble an id so the table never holds a real internet address
const scramble = async (text: string) => {
  const bytes = new TextEncoder().encode((Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '') + '|' + text);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
};

Deno.serve(async req => {
  const origin = req.headers.get('origin') ?? '';
  const head = {'content-type': 'application/json', 'access-control-allow-origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'vary': 'origin'};
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), {status, headers: head});
  if (req.method === 'OPTIONS') return new Response(null, {headers: head});

  try {
    if (req.method === 'GET') {
      const {data, error} = await db.rpc('leaderboard', {top: 10});
      if (error) throw error;
      return answer(200, data);
    }
    if (req.method !== 'POST') return answer(405, {error: 'Use GET or POST'});

    const b = await req.json().catch(() => null);
    if (!b || typeof b.place_id !== 'string' || typeof b.device !== 'string' || typeof b.token !== 'string') return answer(400, {error: 'Something’s missing. Reload and try again.'});
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';

    // 1. Bot check (Cloudflare Turnstile)
    const form = new FormData();
    form.append('secret', Deno.env.get('TURNSTILE_SECRET') ?? ''); form.append('response', b.token); form.append('remoteip', ip);
    const check = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {method: 'POST', body: form})).json();
    if (!check.success) return answer(403, {error: 'The bot check didn’t pass. Try again.'});

    // 2. A real place, and a college from that place (or none)
    const {ids, colleges} = await loadPlaces();
    const place_name = ids.get(b.place_id);
    if (!place_name) return answer(400, {error: 'Pick your city from the list.'});
    const college = typeof b.college === 'string' && b.college.trim() ? b.college.trim().slice(0, 150) : null;
    if (college && !colleges.get(b.place_id)?.has(college)) return answer(400, {error: 'Pick your college from the list, or leave it blank.'});
    const email = typeof b.email === 'string' && b.email.trim() ? b.email.trim().toLowerCase().slice(0, 254) : null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return answer(400, {error: 'Check your email address.'});

    // 3. Speed limit per internet address
    const ip_hash = await scramble('ip:' + ip), device_hash = await scramble('device:' + b.device.slice(0, 64));
    const since = (ms: number) => new Date(Date.now() - ms).toISOString();
    const recent = async (ms: number) => (await db.from('city_requests').select('id', {count: 'exact', head: true}).eq('ip_hash', ip_hash).gte('created_at', since(ms))).count ?? 0;
    if (await recent(36e5) >= PER_HOUR || await recent(864e5) >= PER_DAY) return answer(429, {error: 'Lots of requests from here. Try again later.'});

    // 4. Save it. Asking twice for one city counts once.
    const {error} = await db.from('city_requests').insert({place_id: b.place_id, place_name, college, email, wants_updates: !!email,
      consent_at: email ? new Date().toISOString() : null, device_hash, ip_hash});
    if (error && error.code !== '23505') throw error;

    const {count} = await db.from('city_requests').select('id', {count: 'exact', head: true}).eq('place_id', b.place_id);
    return answer(200, {place_name, count: count ?? 1, again: !!error});
  } catch (problem) {
    console.error(problem);
    return answer(500, {error: 'Something went wrong on our end. Try again in a minute.'});
  }
});
