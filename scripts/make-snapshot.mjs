/* ---------------------------------------------------------------------
   MAKE THE NIGHTLY SNAPSHOT
   Asks the City of Buffalo and FEMA the same questions index.html used to
   ask from every visitor's browser, and saves the answers in one file:
   data/snapshot.json. The map loads that file instead, which is much faster.

   GitHub runs this every night (see .github/workflows/snapshot.yml).
   To run it yourself:  node scripts/make-snapshot.mjs

   If you change a question here, change the same one in index.html
   (STEP 2 and STEP 3). Those are only used when the snapshot is missing.
--------------------------------------------------------------------- */
import {writeFile, mkdir} from 'node:fs/promises';

const CITY = 'https://data.buffalony.gov/resource/';
const VIOLATIONS = 'ivrf-k9vm', PROPERTIES = '4t8s-9yih', RENTALS = 'hpqg-ihzt';
const AREAS = ['University Heights', 'Kensington-Bailey', 'Central Park', 'Fillmore-Leroy', 'North Park'];
const BOX = [-78.8782, 42.9250, -78.7989, 42.9588];          // west, south, east, north
const COMPANY = ['LLC', 'INC', 'CORP', 'LTD', 'LP', 'PROPERTIES', 'HOLDINGS', 'REALTY', 'RENTALS', 'MANAGEMENT', 'HOUSING'];
const FEMA = 'https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/FeatureServer/0/query?';
const LIMIT = 50000;

// Try a web address up to 4 times, waiting a little longer each time
async function getJSON(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('answered with error ' + response.status);
      return await response.json();
    } catch (problem) {
      if (attempt === 4) throw new Error(`Gave up on ${url}: ${problem.message}`);
      console.log(`  Try ${attempt} failed (${problem.message}), trying again...`);
      await new Promise(ok => setTimeout(ok, attempt * 5000));
    }
  }
}

const quoted = t => "'" + String(t).replace(/'/g, "''") + "'";
const list = items => items.map(quoted).join(',');

async function ask(dataset, question, why) {
  const url = CITY + dataset + '.json?' + new URLSearchParams({...question, $limit: LIMIT});
  const rows = await getJSON(url);
  if (rows.length >= LIMIT) throw new Error(`${why} hit the ${LIMIT}-row limit, so some rows are missing.`);
  console.log(`${rows.length} rows: ${why}`);
  return {why, url, rows};
}

async function askCity() {
  const here = `neighborhood in(${list(AREAS)})`;
  const homes = here + " AND (property_class_code between '210' and '283' OR property_class_code in('411','414','415','416','418','480','481','482','483'))";
  const company = COMPANY.map(w => `upper(owner1) like '% ${w}%'`).join(' OR ');
  const [properties, ownHomes, active, closed, rentals] = await Promise.all([
    ask(PROPERTIES, {$select: 'sbl,house_number,street,neighborhood,latitude,longitude,front,depth,of_beds,number_of_units', $where: homes}, 'Got every place people live: houses, apartments and flats over shops. Vacant lots, parking lots and businesses are left out.'),
    ask(PROPERTIES, {$select: 'sbl', $where: homes + ` AND starts_with(upper(mail3), house_number || ' ' || upper(street)) AND NOT (${company})`}, 'Asked which owners get their tax mail at the house itself, a good sign they live there.'),
    ask(VIOLATIONS, {$select: 'sbl,description,count(*) as n,max(date) as last', $where: here + " AND status='ACTIVE'", $group: 'sbl,description'}, 'Got the active violations at each one.'),
    ask(VIOLATIONS, {$select: 'sbl,count(*) as n', $where: here + " AND (status!='ACTIVE' OR status is null)", $group: 'sbl'}, 'Counted the closed ones.'),
    ask(RENTALS, {$select: 'sbl,max(expdttm) as expires', $where: here, $group: 'sbl'}, 'Got the registered rentals.')]);
  return {properties, ownHomes, active, closed, rentals};
}

async function askFEMA() {
  const get = more => getJSON(FEMA + new URLSearchParams({where: '1=1', geometry: BOX.join(), geometryType: 'esriGeometryEnvelope', inSR: 4326, f: 'json', ...more}))
    .then(answer => { if (answer.error) throw new Error('FEMA answered with an error: ' + JSON.stringify(answer.error)); return answer; });
  const {count} = await get({returnCountOnly: true}), pages = Math.ceil(count / 2000);     // it hands out 2,000 at a time
  const outlines = [];
  for (let i = 0; i < pages; i++) {                                                        // one page at a time, to be polite
    const answer = await get({outFields: '', returnGeometry: true, outSR: 4326, geometryPrecision: 6, orderByFields: 'OBJECTID', resultOffset: i * 2000, resultRecordCount: 2000});
    for (const f of answer.features || []) if (f.geometry?.rings?.length) outlines.push(f.geometry.rings);
  }
  console.log(`${outlines.length} building outlines from FEMA, in ${pages} batches`);
  if (outlines.length < count * .95) throw new Error(`FEMA said ${count} buildings but only ${outlines.length} came back.`);
  return outlines;
}

const [city, outlines] = await Promise.all([askCity(), askFEMA()]);

// Never save a broken snapshot. If the city or FEMA had a bad night, keep yesterday's.
if (city.properties.rows.length < 5000) throw new Error('Too few properties came back. Keeping the old snapshot.');
if (outlines.length < 10000) throw new Error('Too few building outlines came back. Keeping the old snapshot.');

// Shrink the outlines: each corner is stored in millionths of a degree, as a
// small step from the corner before it. [-78.823411, 42.951202, -78.823398, 42.951250]
// becomes [-78823411, 42951202, 13, 48]. index.html undoes this (unpack).
const packed = outlines.map(rings => rings.map(ring => {
  let x0 = 0, y0 = 0;
  return ring.flatMap(([lon, lat]) => {
    const x = Math.round(lon * 1e6), y = Math.round(lat * 1e6), step = [x - x0, y - y0];
    x0 = x; y0 = y;
    return step;
  });
}));

await mkdir('data', {recursive: true});
await writeFile('data/snapshot.json', JSON.stringify({made: new Date().toISOString(), box: BOX, city, outlines: packed}));
console.log('Saved data/snapshot.json');
