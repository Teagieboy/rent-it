# Rent it!

A map of rentals near UB South Campus in Buffalo, NY. Click a house to see its bedrooms, walk to campus, rental status and code violations.

## Open it
Live at https://teagieboy.github.io/rent-it/. It loads a copy of the city's data that GitHub refreshes every night,
so the map opens in a few seconds.

You can also open `index.html` in Chrome, Edge or Safari. Without the nightly copy it asks the City of Buffalo
live, which takes much longer, and you need to be online.

## The nightly data copy
`scripts/make-snapshot.mjs` asks the city and FEMA for everything the map needs and saves it as `data/snapshot.json`.
`.github/workflows/snapshot.yml` runs it every night and after every change to `main`, then publishes the site.
To make one yourself: `node scripts/make-snapshot.mjs` (needs Node 22).

## City requests
Students in other college towns can ask for Rent it! there. Requests are saved in Supabase
(`supabase/setup.sql`, `supabase/functions/request-city`) behind a Cloudflare Turnstile bot check.
The city list, `assets/places.json`, is built with `node scripts/make-places.mjs`.

## Data
- City of Buffalo Open Data: 2026 Assessment Roll, Code Violations, Rental Registry
- FEMA USA Structures (building outlines)
- NFTA schedule data (bus and Metro stops)
- OpenStreetMap contributors, via OpenFreeMap (streets, UB Stampede stops)
- U.S. Census Bureau population estimates and Department of Education IPEDS (city and college list)

Some records are out of date or wrong. Check with the landlord or the city before signing a lease.
