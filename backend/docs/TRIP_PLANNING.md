# FE Trip Planning + Offline Delhi Map

## Flow
1. **Tele Caller** call update modal me "🚚 yahan se collection utha lo" tick karta hai
   → Home / Other, coordinates (lat,lng ya Google Maps link), date, amount, FE → `POST /api/tele-caller/request-pickup`.
2. **FE app → 🗺 Trip tab** me wo stop map par aa jata hai (green=collection, blue=FI, orange=other location).
   Pending **FI** loans bhi apne aap customer ke address ke saath dikhte hain.
3. Location na ho to FE: *Address se dhundo* (online geocode) / *Map par pin* / *Main yahin hu (GPS)*.
   Home ki location customer par save ho jati hai, agli baar dobara nahi lagani.
4. *Nearest-first order*, ↑↓ se order, *Navigate* / *Google Maps* (multi-stop), *Collect* (existing EMI collect), *Done / Skip*.

## Setup
1. SQL: `backend/supabase/migrations/0062_fe_trip_planning.sql` Supabase me run karein.
2. `npm i maplibre-gl pmtiles @protomaps/basemaps`
3. `bash scripts/download-delhi-map.sh` → `public/maps/delhi.pmtiles` (fonts/sprites already `public/maps/` me hain).
4. Deploy. FE app me "Download Delhi map" dabane se map phone me save ho jata hai; uske baad internet ke bina chalta hai.

## Notes
- Offline me turn-by-turn routing nahi hai (stops ko seedhi line se jodta hai + Google Maps button). Online hone par Google Maps navigation khulta hai.
- "Address se dhundo" internet chahta hai (OpenStreetMap Nominatim). Offline me map par pin lagayein.
- Agar `delhi.pmtiles` deploy nahi hui to map online OpenStreetMap tiles par chalta hai.
