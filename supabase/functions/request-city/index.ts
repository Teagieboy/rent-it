// request-city: saves one "Want Rent it! in your city?" request.
// Runs on Supabase (Edge Functions). The site sends:
//   {place: "NY:ithaca", college?: "Cornell University", email?: "...", device: "<random id>", token: "<Turnstile answer>"}
// and gets back {ok: true, place: "Ithaca, NY", requests: 41, rank: 1, already?: true} or {ok: false, error: "..."}.
//
// Checks, in order: the site asking is ours, the bot check passed, not too many requests from one
// internet address, the city and college are on the list. Then it saves (one per browser per city).
//
// Secrets (Edge Functions → Secrets): TURNSTILE_SECRET (required), HASH_SALT (optional).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are filled in by Supabase.
import {createClient} from 'npm:@supabase/supabase-js@2';

const PLACES_URL = Deno.env.get('PLACES_URL') || 'https://teagieboy.github.io/rent-it/assets/places.json';
const SITES = [/^https:\/\/teagieboy\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];   // add your own domain here
const PER_HOUR = 5, PER_DAY = 20;

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {auth: {persistSession: false}});
const salt = Deno.env.get('HASH_SALT') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// The city list, fetched once and kept while the function stays warm
let places: Promise<{name: Map<string, string>, colleges: Map<string, Set<string>>}> | null = null;
const loadPlaces = () => places ||= fetch(PLACES_URL).then(r => { if (!r.ok) throw new Error('city list ' + r.status); return r.json(); })
  .then(d => {
    const name = new Map<string, string>(), colleges = new Map<string, Set<string>>();
    d.places.forEach((p: [string, string, string, number]) => name.set(p[0], p[1] + ', ' + p[2]));
    d.colleges.forEach(([college, at]: [string, number]) => {
      const id = d.places[at][0]; if (!colleges.has(id)) colleges.set(id, new Set()); colleges.get(id)!.add(college); });
    return {name, colleges};
  }).catch(e => { places = null; throw e; });

const hash = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '|' + text)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');

Deno.serve(async req => {
  const origin = req.headers.get('origin') || '';
  const ours = SITES.some(s => s.test(origin));
  const headers = {'content-type': 'application/json', 'vary': 'origin',
    ...(ours ? {'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST'} : {})};
  const answer = (body: object, status = 200) => new Response(JSON.stringify(body), {status, headers});
  const no = (error: string, status = 400) => answer({ok: false, error}, status);

  if (req.method === 'OPTIONS') return new Response(null, {status: ours ? 204 : 403, headers});
  if (!ours) return no('not our site', 403);
  if (req.method !== 'POST') return no('send a POST', 405);

  let d: Record<string, unknown>;
  try { d = await req.json(); } catch { return no('not json'); }
  const text = (v: unknown, max: number) => typeof v === 'string' ? v.trim().slice(0, max) : '';
  const place = text(d.place, 90), device = text(d.device, 64), token = text(d.token, 2048);
  const email = text(d.email, 254).toLowerCase();
  if (!/^[\w-]{8,64}$/.test(device)) return no('bad device');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return no('bad email');

  // 1. Bot check
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {method: 'POST',
    body: new URLSearchParams({secret: Deno.env.get('TURNSTILE_SECRET') || '', response: token, ...(ip ? {remoteip: ip} : {})})})
    .then(r => r.json()).catch(() => ({success: false}));
  if (!check.success) return no('bot check failed', 403);

  // 2. Rate limit by scrambled internet address
  const ipHash = await hash('ip:' + ip);
  const since = (ms: number) => db.from('city_requests').select('id', {count: 'exact', head: true}).eq('ip_hash', ipHash).gte('created_at', new Date(Date.now() - ms).toISOString());
  const [hour, day] = await Promise.all([since(3600e3), since(86400e3)]);
  if (hour.error || day.error) return no('database trouble', 500);
  if ((hour.count ?? 0) >= PER_HOUR || (day.count ?? 0) >= PER_DAY) return no('too many requests, try later', 429);

  // 3. The city must be on the list; a college must belong to that city (otherwise it's dropped)
  let list; try { list = await loadPlaces(); } catch { return no('city list unavailable', 503); }
  const placeName = list.name.get(place);
  if (!placeName) return no('unknown city');
  const college = list.colleges.get(place)?.has(text(d.college, 150)) ? text(d.college, 150) : null;

  // 4. Save. One per browser per city, and one per email per city.
  const saved = await db.from('city_requests').insert({place_id: place, place_name: placeName, college,
    email: email || null, wants_updates: !!email, consent_at: email ? new Date().toISOString() : null,
    device_hash: await hash('device:' + device), ip_hash: ipHash});
  const already = saved.error?.code === '23505';                    // unique: they asked for this city before
  if (saved.error && !already) return no('database trouble', 500);

  const rank = await db.rpc('city_rank', {p: place});
  if (rank.error) return no('database trouble', 500);
  return answer({ok: true, place: placeName, requests: rank.data[0].requests, rank: rank.data[0].rank, ...(already ? {already: true} : {})});
});
