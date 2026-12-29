# HEATWISE — Intervention Evidence & Parameter Notes

> **Scientific Distinction:** HEATWISE separates **intervention suitability** (contextual fit derived from land-cover, thermal, built-up, road, and population proxies) from **demonstrated cooling effectiveness** (which requires microclimate modeling or local field monitoring). No ward-specific °C reductions are invented or promised.

---

## 1. Epistemic Classification of Parameters

To prevent conflating peer-reviewed science with planning placeholders, every parameter is classified explicitly:

1. **Literature-supported intervention principles:** Qualitative physical mechanisms (evapotranspiration, shading, solar reflectance, acute exposure relief) backed by verifiable DOIs or authoritative institutional URLs below.
2. **Heuristic suitability weights:** Transparent linear weights combining normalized remote-sensing/exposure indicators (`0–100` score). Provisional planning heuristics — **not** empirically calibrated regression coefficients.
3. **Capacity proxy coefficients:** Area/road/population multipliers (e.g., `60 trees/ha`, `35%` of built surface, `1 facility / 40,000 residents`) used solely to cap scenario allocations — **not** municipal parcel surveys.
4. **Illustrative costs:** Configurable INR Lakh/unit placeholders for demonstrating constrained MILP optimization — **not** verified BBMP tender schedules.
5. **Unvalidated utility weights:** Dimensionless relative preference weights `uᵢ` forming an ordinal scenario index — **not** measured °C reductions or health-outcome weights.

---

## 2. Verifiable Authoritative Sources

| Intervention | Verifiable Source / DOI / Authoritative URL | Evidence Quality | Uncertainty |
|---|---|---|---|
| **Urban Tree Planting** | U.S. EPA, *Reducing Urban Heat Islands: Compendium of Strategies* ([epa.gov/heat-islands/heat-island-compendium](https://www.epa.gov/heat-islands/heat-island-compendium)); Oke, T. R., Mills, G., Christen, A., & Voogt, J. A. (2017), *Urban Climates*, Cambridge University Press ([doi:10.1017/9781139016476](https://doi.org/10.1017/9781139016476)) | Moderate | Medium |
| **Cool Roofs (High-Albedo Coatings)** | U.S. EPA, *Reducing Urban Heat Islands: Compendium of Strategies* ([epa.gov/heat-islands/heat-island-compendium](https://www.epa.gov/heat-islands/heat-island-compendium)) | Moderate | Medium |
| **Cool Pavements** | Taleghani, M. (2018), *Outdoor thermal comfort by different heat mitigation strategies — A review*, Renewable and Sustainable Energy Reviews, 81, 2011–2018 ([doi:10.1016/j.rser.2017.06.010](https://doi.org/10.1016/j.rser.2017.06.010)); U.S. EPA Compendium ([epa.gov/heat-islands/heat-island-compendium](https://www.epa.gov/heat-islands/heat-island-compendium)) | Low-Moderate | High |
| **Shaded Pedestrian Corridors** | WHO Regional Office for Europe (2008), *Heat-Health Action Plans: Guidance*, ISBN 978-92-890-7191-8 ([iris.who.int/handle/10665/107588](https://iris.who.int/handle/10665/107588)); Taleghani (2018) ([doi:10.1016/j.rser.2017.06.010](https://doi.org/10.1016/j.rser.2017.06.010)) | Moderate | Medium |
| **Green Spaces & Pocket Parks** | Bowler, D. E., Buyung-Ali, L., Knight, T. M., & Pullin, A. S. (2010), *Urban greening to cool towns and cities: A systematic review of the empirical evidence*, Landscape and Urban Planning, 97(3), 147–155 ([doi:10.1016/j.landurbplan.2010.05.006](https://doi.org/10.1016/j.landurbplan.2010.05.006)); WHO Regional Office for Europe (2016), *Urban green spaces and health* ([iris.who.int/handle/10665/344280](https://iris.who.int/handle/10665/344280)) | Moderate | Medium |
| **Public Cooling Facilities & Hydration** | NDMA India, *Guidelines for Preparation of Action Plan — Prevention and Management of Heat Wave* ([ndma.gov.in PDF](https://ndma.gov.in/sites/default/files/PDF/Guidelines/Guidelines-for-Heat-Wave.pdf)); WHO (2008) *Heat-Health Action Plans* ([iris.who.int/handle/10665/107588](https://iris.who.int/handle/10665/107588)) | Moderate | Medium |
| **Water-Sensitive Urban Design (WSUD)** | Oke et al. (2017), *Urban Climates* ([doi:10.1017/9781139016476](https://doi.org/10.1017/9781139016476)); Bowler et al. (2010) ([doi:10.1016/j.landurbplan.2010.05.006](https://doi.org/10.1016/j.landurbplan.2010.05.006)) | Low-Moderate | High |

---

## 3. Heuristic Suitability Weights & Capacity Proxies

| Intervention | Heuristic Suitability Formula (`0–100`) | Capacity Proxy Rule (Illustrative) |
|---|---|---|
| `urban_tree_planting` | `0.40 H + 0.35 V + 0.15 open_land + 0.10 E` | `max(50, round(tree_area_ha × 60))` trees |
| `cool_roofs` | `0.40 H + 0.35 built + 0.15 E + 0.10 NDBI` | `max(1, 0.35 × built_surface_m² / 10⁴)` ha |
| `cool_pavements` | `0.40 H + 0.30 road_density + 0.20 built + 0.10 V` | `max(0.5, 0.30 × OSM major_road_km)` km |
| `shaded_pedestrian_corridors` | `0.35 H + 0.30 E + 0.20 road_density + 0.15 V` | `max(0.5, 0.40 × OSM major_road_km)` km |
| `green_spaces` | `0.30 H + 0.30 park_deficit + 0.20 E + 0.20 open_land` | `clip(area_ha × (0.04 open + 0.08 bare), 0.5, 15)` ha |
| `public_cooling_facilities` | `0.40 E + 0.35 H + 0.25 facility_gap` | `clip(ceil(pop / 40,000), 1, 8)` facilities |
| `water_sensitive_urban_design` | `0.25 H + 0.25 bare + 0.25 water + 0.25 grass` | `clip(area_ha × (0.06 grass + 0.05 bare + 0.05 water + 0.01), 0.5, 20)` ha |

---

## 4. Illustrative Cost Assumptions & Unvalidated Utility Weights

| Intervention | Illustrative Cost (INR Lakh / unit) | Unvalidated Utility Weight `uᵢ` | Variable Type |
|---|---:|---:|---|
| `urban_tree_planting` | 0.08 / tree | 0.12 | Integer |
| `cool_roofs` | 12.0 / ha | 16.0 | Continuous |
| `cool_pavements` | 45.0 / km | 36.0 | Continuous |
| `shaded_pedestrian_corridors` | 60.0 / km | 62.0 | Continuous |
| `green_spaces` | 80.0 / ha | 88.0 | Continuous |
| `public_cooling_facilities` | 25.0 / facility | 42.0 | Integer |
| `water_sensitive_urban_design` | 50.0 / ha | 52.0 | Continuous |

Every ward recommendation carries `site_feasibility_required = True`. Municipal engineers must perform parcel-level checks for utilities, soil/irrigation, roof ownership, glare/durability, footpath accessibility, power backup, and stormwater hydrology before committing public funds.
