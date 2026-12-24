# Rent it!

A map of rentals around UB South Campus (Buffalo, NY) for students. Click a house to see bedrooms,
walk time to campus, whether it's a registered rental, code violations and who owns it.
Live at https://teagieboy.github.io/rent-it/ (GitHub Pages, published by a GitHub Action from `main`).

The owner, Teague, is new to coding and learning as he goes. Explain changes in plain words,
keep commits small with clear messages, and say what to check after each change.

## How it's built
- One file: `index.html` (HTML, CSS and JS together). No build step, no framework.
- Map: MapLibre GL 4.7.1 (jsdelivr) on OpenFreeMap vector tiles, custom dark style
  (black ground, white roads, bold street names). Font: Overpass (Google Fonts).
- The code is split into numbered STEP comments (1 ask, 2 load houses, 3 match outlines,
  4 draw map, 5 full record, 6 owner view, 7 search, 8 links (#h= #o= #c= #how),
  9 opening screen, 10 filters, 11 corrections, 12 transit, 13 results list, 14 city requests).

## Data (all public)
- Loading: a nightly GitHub Action (`.github/workflows/snapshot.yml`) runs `scripts/make-snapshot.mjs`, which asks
  the city and FEMA the big questions and saves `data/snapshot.json` (~7 MB, ~1.3 MB gzipped; outlines packed as
  integer steps in millionths of a degree). The Action publishes the site plus snapshot to Pages; the snapshot is
  not committed (`data/` is in .gitignore). If the snapshot is missing, index.html asks the city live (slow).
  The questions exist twice (index.html STEP 2/3 and the script): change both together.
  Per-house questions (full record, owner view) still go to the city live.
- City of Buffalo open data, `https://data.buffalony.gov/resource/<id>.json`, joined by SBL (parcel ID):
  - `4t8s-9yih` 2026 Assessment Roll: address, lat/long, front/depth, `of_beds`, owner1, mail3, property class, year built
  - `ivrf-k9vm` Code Violations: status ACTIVE/COMPLIED, description, date, comments
  - `hpqg-ihzt` Rental Registry: registration expiry
- FEMA USA Structures (ArcGIS FeatureServer) for building outlines, paged 2,000 at a time.
- Transit: NFTA GTFS (bus stops + routes per stop), UB Stampede route/stops from OpenStreetMap, 5 Metro stations.
  Baked into the file as arrays (BUS / METRO / STAMPEDE).
- Homes = property classes 210–283, 411, 414–418, 480–483.
- Tiers: `rent` (in the rental registry), `maybe`, `home` (owner lives there: mailing address = the property,
  not a company, not registered).
- Walk time = straight-line distance to the South Campus edge × 1.3 ÷ 80 m/min.
- Known gaps: two-family houses list total bedrooms for both units; some bedroom counts are wrong;
  108 Merrimac is filed under 110 Merrimac (search has a fallback for this).

## City requests ("Want Rent it! in your city?", STEP 14)
- Link on the opening screen and in How it works opens `#city`. Students pick a city and college from
  `assets/places.json` (built by `scripts/make-places.mjs` from Census + Department of Education lists; run it by hand
  about once a year). Place ids look like `NY:ithaca`; the `key()` rule exists twice (script + STEP 14): change both.
- Database: Supabase project `mxtugdqpacjgncekpasn` (free tier). `supabase/setup.sql` makes `city_requests`
  (locked by row level security: the public key can't read or write it), `leaderboard()` (counts only, public)
  and `city_rank()` (private). Re-running setup.sql is safe. Paste it in SQL Editor → Run.
- `supabase/functions/request-city/index.ts` (Edge Function, "Verify JWT" OFF) checks: our website only, the
  Turnstile bot check, 5 an hour / 20 a day per address, the city and college are on the list. One request per
  browser and per email per city. Internet addresses and browser ids are stored scrambled (SHA-256 with a salt).
  To change it: edit the file here, then paste it into Supabase (Edge Functions → request-city → Code) and Deploy.
- Keys: the Supabase URL, publishable key and Turnstile site key are public and live in index.html. The Turnstile
  SECRET is only in Supabase (Edge Functions → Secrets → `TURNSTILE_SECRET`). Never put a secret key in the repo.
- A new domain needs adding in three places: Turnstile widget hostnames (Cloudflare), `SITES` in request-city,
  and `PLACES_URL` there if the old address stops working.
- `.github/workflows/keepalive.yml` pings the database every Monday (free projects pause after 7 idle days).
- Emails: only with the "Email me" box ticked (`wants_updates`, `consent_at`). Teague reads them in Table Editor
  and exports CSV. Any launch email needs an unsubscribe line (CAN-SPAM). Never show emails on the site.

## Rules we've decided
- Don't scrape Zillow, Realtor.com or other listing sites. Bedrooms come from the city, fixed by user corrections.
  Rent will come from a survey Teague is collecting from students.
- Privacy: show owner names only for registered rentals or companies. Owner-occupied homes stay anonymous.
- Owner addresses (Feature 2a, Dec 2026): companies show the tax-bill mailing street + city + ZIP (mail3, mail4,
  mail_zipcode) and a NY State business lookup link. Never show mail1/mail2 ("C/O" a person, "ATTN").
  People never get an address shown, even for registered rentals (Teague's call). Others: "Owned by a private landlord".
- Corrections live in the visitor's browser (localStorage `rent-it-corrections`) and a copy goes to Teague's private
  Google Sheet via `scripts/corrections-sheet.gs` (Apps Script web app; its URL is `SHEET` in STEP 11, empty = off).
  Copies wait in localStorage `rent-it-outbox` until the script answers "ok" (any other reply = retry next visit). Teague reviews rows by hand; showing approved ones to
  everyone is the next step.
- Commits use the GitHub noreply email (already set in this repo's git config). Never commit secrets.
- Keep the copy short. Users don't want to read.

## Brand
- Logo: "rent it" under a roofline, green "!" as the chimney. Files: `logo.svg` (dark), `logo-light.svg`,
  `icon.svg`, `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`. Letters are outlined, no font needed.
- Colors: Night #050505, Chalk #F5F5F4, For-rent green #3DDC84, Deep green #0F8A4F (on light backgrounds).
- The loading screen fills the logo from the bottom up as data loads; clicking it enters the map.

## Coverage plan (map area)
The map currently ends at the Buffalo city line because it only uses City of Buffalo open data
(bounding box -78.8782, 42.9250 to -78.7989, 42.9588). South Campus sits on the Buffalo–Amherst line;
North Campus and most of Main Street between the campuses are in the Town of Amherst.
1. Tighten Buffalo first: trim the area to neighborhoods students actually rent in (walking, Metro or
   Stampede reach of South Campus). Faster load, feels built for UB. Pairs well with to-do #1 (snapshot).
2. Phase 2, Amherst near South Campus and along the Stampede route:
   - Parcels: Erie County Office of GIS gives tax parcel data free (request form at erie.gov/gis, parcel data).
     Gives address, owner, property class. FEMA outlines already cover Amherst.
   - Amherst has a rental registry (Town Code, L.L. 8-2019: certificate after inspection), but the list
     isn't published as open data, and code violations aren't published at all.
   - Until we have those, label Amherst houses clearly ("Amherst: town doesn't publish violation records").
     Never let missing data look like a clean record.
3. Teague may request Amherst's rental registry and violation records under NY's Freedom of Information Law (FOIL).
   If they arrive, give Amherst houses the same report card as Buffalo.
4. North Campus is a separate question: students there mostly rent in large apartment complexes, not houses.
   Decide later whether a house-by-house map fits.

## To do, in order (from a walkthrough of the live site, Dec 2026)
1. DONE (Dec 2026): load was ~45 s; now a nightly snapshot, ~3.5 s in testing. Needs Pages source set to "GitHub Actions".
2. DONE (Dec 2026): results list in the filter box (STEP 13): matches sorted by walk time, 50 at a time,
   hover lights the house, click opens its card, "Zoom to results" fits them all.
3. DONE (Dec 2026): wording is "Rental" / "Maybe a rental" / "Not a rental: owner's home", counter says "rentals match".
   "Maybe" (1,491 houses) is now dim green #1f5c3f so the 4,684 registered rentals stand out. No nudge text (Teague's call).
4. DONE (Dec 2026): South Campus drawn from the CAMPUS outline (dashed edge, "UB South Campus" on its south
   edge, addCampus in STEP 4). Opening view (home()) moved so campus shows at the top. House numbers stay
   at zoom 16.7+ (Teague's call: one small zoom-in is enough; numbers at the opening view looked busy).
5. DONE (Dec 2026): the full record groups violations by case_number (one visit), newest first:
   "Jul 2025 · Rental inspection / 25 problems, all still open". All-closed visits start folded.
   The city publishes NO close date (only the write-up date), so dates sit on the visit, never next to "Closed".
6. DONE (Dec 2026): owner view puts a pin on each house (addPins/showPins in STEP 6), colored like its tag
   (COLORS by kind), fading out by zoom 16.3. Hovering a list row grows its pin; clicking a pin flies there.
   Phones: Filters bar hides while the panel is open; owner panel is 50% tall (66% otherwise); room() matches.
7. DONE (Dec 2026): snapshot also loads number_of_units; rooms(h) shows "12 apartments" when the city gives units
   but no bedrooms (it never gives both), "87 condo units" for condo addresses (bedrooms hidden: from one unit only).
   "Bedrooms unknown" dropped from 583 places to 176. Bedroom filter unchanged (unknown beds never match).
8. DONE (Dec 2026): "Active violations" chips replace the safety checkbox: "No safety ones" (4,946 rentals) or
   "None at all" (3,457), click again to turn off (want.clean 1/2; map rule uses the `open` count in shape()).
9. DONE (Dec 2026): one house now zooms to 17, not 18 (keeps your zoom if you're closer), and room() keeps
   the house clear of the summary card (left of it on computers, above it on phones).
10. DONE (Dec 2026): credits sit in the corner under the zoom buttons (ⓘ on phones); rentals that don't match
    are hollow grey outlines (owner homes stay solid); bus stops bigger; on phones the key folds to one row
    with a "Key" button (58 px instead of 211) and the zoom buttons are hidden (pinch to zoom, Teague's call).
11. DONE (Dec 2026): "?" button at the end of the key's top row opens a "How to use Rent it!" card (#help):
    4 short lines + "Got it" / "How it works". Opens by itself once per device on first entry (localStorage `rent-it-helped`).
12. DONE (Dec 2026): "Want Rent it! in your city?" city requests (see the City requests section).
13. DONE (Dec 2026): Feature 2a: company tax-bill address + NY State lookup on the house panel and owner view
    (findMailing/companyInfo in STEP 5). Next: 2b landlord claims, 2c message relay (need the domain).
Ideas to stand out later: landlord report card, group/roommate mode, walk-time zones, "public records, not ads".

## Coverage plan (decided Dec 2026)
The map uses City of Buffalo data only, so it stops at the city line. South Campus sits on that line;
North Campus and most of Main St between the campuses are in the Town of Amherst.
1. Tighten the Buffalo area to neighborhoods within walking, Metro or Stampede reach of South Campus
   (faster load, feels built for UB). Do this alongside fix #1.
2. Phase 2: add Amherst near South Campus and along the Stampede route.
   - Property records: Erie County GIS parcel data (free; request form at https://www3.erie.gov/gis/form/parcel-data).
     Has addresses, owners and property class for Amherst. FEMA outlines already cover Amherst.
   - Rental registry and code violations: Amherst requires rental registration and inspection, but doesn't
     publish the list. Teague is requesting them under NY's Freedom of Information Law (FOIL) from the
     Town of Amherst Building Department.
   - Until those arrive, label Amherst houses clearly (e.g. "Amherst: town doesn't publish violation records")
     so they never look cleaner than Buffalo houses just because data is missing.
3. North Campus is a separate question later: students there mostly rent in big apartment complexes, not houses.
