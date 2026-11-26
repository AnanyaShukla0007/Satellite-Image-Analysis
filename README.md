# TerraWatch — See how any place on Earth has changed

**Live:** https://terrawatch-lacf.onrender.com

Pick any place, such as your city, a forest or a reservoir, and two dates. TerraWatch pulls real **Sentinel-2** satellite photos, drapes them over **3D terrain**, and writes a plain-language report on what changed.

## Features
- **Guided stories:** one click flies to Sundarbans mangroves, Navi Mumbai airport construction, Bengaluru sprawl, the Punjab harvest, Chennai's 2019 water crisis or Himalayan snow, and runs the analysis.
- **5 map layers:** true-colour photo, land-cover classes, greenery (NDVI), water (NDWI) and dryness (NDMI).
- **Time slider and flip animation** between the two dates, plus a **3D terrain + orbit** mode.
- **Area report:**
  - land-cover breakdown (water / built-up / crops / trees) before and after, in % and km²
  - an automatic "what changed and why" explanation
  - greenery and moisture health scores
  - **climate context** for the 12 months before each date: average temperature, rainfall and days ≥ 40 °C. This separates weather-driven change from human-driven change.
  - "Did you know" facts about how satellites see.

## Architecture
A static HTML/CSS/JS frontend with no backend, so it's always on:

| Concern | Service |
|---|---|
| Scene search | Microsoft Planetary Computer STAC API (least-cloudy Sentinel-2 L2A scene per month) |
| Index rendering | Planetary Computer TiTiler: band maths such as `(B08-B04)/(B08+B04)` → colour-mapped XYZ tiles |
| Statistics | TiTiler `/statistics` on a GeoJSON polygon → histograms → land-cover shares |
| 3D | MapLibre GL + AWS Terrarium elevation tiles |
| Climate | Open-Meteo ERA5 archive API |
| Geocoding | OpenStreetMap Nominatim |

## Origin
It started as a Colab notebook (`Sundarbans_Satellite_Imagery_Analysis_using_Python.ipynb`, still in this repo) that computes NDVI/SAVI/MNDWI from static band files with earthpy/rasterio. TerraWatch turns that into a live, any-location web app.

## Run locally
```bash
python -m http.server 8000
```
