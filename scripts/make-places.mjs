// Builds assets/places.json: every US city and town, plus its colleges, for the
// "Want Rent it! in your city?" form. Run by hand when the federal lists update (about once a year):
//   node scripts/make-places.mjs
// Sources (public domain, U.S. government):
//   Census population estimates for cities, villages and towns (sub-est2023.csv)
//   NCES IPEDS directory of colleges (HD2023)
// Needs `unzip` (it's on GitHub's runners and most Linux and Mac machines).

import {writeFileSync, mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const CENSUS = 'https://www2.census.gov/programs-surveys/popest/datasets/2020-2023/cities/totals/sub-est2023.csv';
const COLLEGES = 'https://nces.ed.gov/ipeds/datacenter/data/HD2023.zip';
const STATES = {AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming'};
const ABBR = Object.fromEntries(Object.entries(STATES).map(([a, n]) => [n, a]));

// The same rule index.html uses to match what people type: "St. Louis" and "saint louis" are one place.
// (Keep the two copies the same.)
const key = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’.]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(w => ({st: 'saint', ste: 'sainte', ft: 'fort', mt: 'mount'})[w] || w).join(' ');

// "Buffalo city" → "Buffalo", "Nashville-Davidson metropolitan government (balance)" → "Nashville"
// A few places go by a different name than the Census or the college list uses
const RENAME = {'ID:Boise City': 'Boise'};                                   // Census name → what people say
const COLLEGE_TOWN = {'PA:University Park': 'State College', 'IN:Notre Dame': 'South Bend'};   // college's mailing town → the town people say

function clean(name) {
  let n = name.replace(/ \(balance\)$/, '');
  const gov = n.match(/^([^-/]+)[-/].*\b(County|government|county)\b/);
  if (gov) return gov[1].trim();
  return n.replace(/ (unified government|consolidated government|metro government|metropolitan government|urban county|city and borough|charter township|township|city|town|village|borough|municipality|plantation|corporation|CDP)$/, '');
}

// A small CSV reader: handles quotes and commas inside quotes
function csv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows; const names = head.map(h => h.replace(/^\uFEFF|^ï»¿/, '').trim());
  return rest.filter(r => r.length === names.length).map(r => Object.fromEntries(names.map((h, i) => [h, r[i]])));
}

async function download(url) {
  for (let attempt = 1; ; attempt++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error('error ' + r.status); return Buffer.from(await r.arrayBuffer()); }
    catch (e) { if (attempt === 4) throw new Error(`Gave up on ${url}: ${e.message}`); await new Promise(ok => setTimeout(ok, 5000 * attempt)); }
  }
}

const places = new Map();          // "NY:amherst" → {id, name, st, pop}
const add = (name, st, pop) => {
  const id = st + ':' + key(name), had = places.get(id);
  if (!had) places.set(id, {id, name, st, pop});
  else if (pop > had.pop) Object.assign(had, {name, pop});        // a city and a town with one name count once
  return places.get(id);
};

console.log('Asking the Census for cities and towns…');
for (const r of csv((await download(CENSUS)).toString('latin1'))) {
  const st = ABBR[r.STNAME], pop = +r.POPESTIMATE2023;
  if (!st) continue;
  const name = n => RENAME[st + ':' + clean(n)] || clean(n);
  if (r.SUMLEV === '162') add(name(r.NAME), st, pop);                                   // cities, villages, boroughs
  // Towns and townships the Census files separately (Amherst, NY is one). Skip tiny or unnamed ones.
  else if (r.SUMLEV === '061' && r.FUNCSTAT === 'A' && pop >= 1000 && !/( UT|\d|Reservation|gore|grant|location|purchase)$/.test(r.NAME)) add(name(r.NAME), st, pop);
}

console.log('Asking the Department of Education for colleges…');
const dir = join(tmpdir(), 'rent-it-places'); mkdirSync(dir, {recursive: true});
writeFileSync(join(dir, 'hd.zip'), await download(COLLEGES));
const hd = csv(execFileSync('unzip', ['-p', join(dir, 'hd.zip')], {maxBuffer: 64e6}).toString('latin1'));
const colleges = [];
for (const r of hd) {
  if (r.CYACTIVE !== '1' || r.DEGGRANT !== '1' || !STATES[r.STABBR]) continue;          // open, gives degrees, in a state or DC
  const town = COLLEGE_TOWN[r.STABBR + ':' + r.CITY.trim()] || r.CITY.trim();
  const place = add(town, r.STABBR, 0);                                         // a college town the Census list missed (e.g. Honolulu)
  colleges.push({name: r.INSTNM.replace(/\s+/g, ' ').trim(), place, size: +r.INSTSIZE > 0 ? +r.INSTSIZE : 0});
}

// Biggest first, so "Buffalo, NY" comes before "Buffalo, WY"; college towns the Census missed go by college count
const count = new Map(); colleges.forEach(c => count.set(c.place, (count.get(c.place) || 0) + 1));
const list = [...places.values()].sort((a, b) => b.pop - a.pop || (count.get(b) || 0) - (count.get(a) || 0) || a.id.localeCompare(b.id));
const at = new Map(list.map((p, i) => [p, i]));
colleges.sort((a, b) => at.get(a.place) - at.get(b.place) || b.size - a.size || a.name.localeCompare(b.name));

const out = {made: new Date().toISOString().slice(0, 10), sources: [CENSUS, COLLEGES], states: STATES,
  places: list.map(p => [p.id, p.name, p.st, p.pop]), colleges: colleges.map(c => [c.name, at.get(c.place)])};
mkdirSync('assets', {recursive: true});
writeFileSync('assets/places.json', JSON.stringify(out));
console.log(`Saved assets/places.json: ${list.length} places, ${colleges.length} colleges`);
