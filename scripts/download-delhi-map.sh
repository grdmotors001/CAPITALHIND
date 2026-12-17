#!/usr/bin/env bash
# Delhi-NCR offline map (PMTiles) banata hai -> public/maps/delhi.pmtiles
# Run on YOUR computer (needs internet, ~1-2 min). Size ~40-90 MB.
#
#   bash scripts/download-delhi-map.sh
#
set -euo pipefail
OUT="public/maps/delhi.pmtiles"
BBOX="76.75,28.35,77.65,28.95"   # Delhi + Noida/Gurugram/Faridabad/Ghaziabad ke aas-paas
MAXZOOM=15                        # 14 = chhota file, 15 = gali-mohalle tak detail

mkdir -p public/maps
# 1) pmtiles CLI (https://github.com/protomaps/go-pmtiles/releases) — apne OS ke hisaab se
if ! command -v pmtiles >/dev/null 2>&1; then
  echo "pmtiles CLI nahi mila."
  echo "  Mac:     brew install pmtiles"
  echo "  Windows/Linux: https://github.com/protomaps/go-pmtiles/releases se download karke PATH me daalein"
  exit 1
fi

# 2) Protomaps ka daily OpenStreetMap build — sirf Delhi ka hissa nikaalta hai (poora planet download nahi hota)
LATEST=$(curl -s https://build-metadata.protomaps.dev/builds.json | python3 -c "import sys,json; print(json.load(sys.stdin)[-1]['key'])")
echo "Using build: $LATEST"
pmtiles extract "https://build.protomaps.com/$LATEST" "$OUT" --bbox="$BBOX" --maxzoom=$MAXZOOM
ls -lh "$OUT"
echo "Done. Ab ye file project me public/maps/delhi.pmtiles par deploy karein."
