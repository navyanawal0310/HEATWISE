export interface DemoSceneMeta {
  id: number;
  title: string;
  durationHint: string;
  cue: string;
}

/** Scene index metadata (presenter names appear ONLY in Scene 12 credits). */
export const DEMO_SCENES: DemoSceneMeta[] = [
  { id: 1, title: "Bengaluru from above", durationHint: "0:30", cue: "Open silently as the 225-ward boundary draws in." },
  { id: 2, title: "One city. Different temperatures.", durationHint: "0:45", cue: "Highlight the 5.0°C gap between Kaveripura and Ulsoor." },
  { id: 3, title: "Heat is only part of the problem", durationHint: "0:50", cue: "Show exploded layers converging; contrast hottest vs highest-priority." },
  { id: 4, title: "Observing the city", durationHint: "0:40", cue: "Seven public datasets converging into one ward matrix." },
  { id: 5, title: "Five summers", durationHint: "0:45", cue: "Smooth 2022–2026 thermal sequence, then persistent hotspots." },
  { id: 6, title: "Can we trust the data?", durationHint: "0:45", cue: "Walk through scatter, +6.54°C offset, and pending field checks." },
  { id: 7, title: "Turning evidence into priority", durationHint: "0:50", cue: "45 / 25 / 30 weighted layers rising into 3D analytical extrusion." },
  { id: 8, title: "Inside a neighbourhood", durationHint: "0:45", cue: "Zoom into Padarayanapura (#153) — rank #1 citywide." },
  { id: 9, title: "Different places need different solutions", durationHint: "0:50", cue: "Compare reflective roofs, tree-lined streets, and cool roads." },
  { id: 10, title: "The ₹100 crore question", durationHint: "0:40", cue: "Reveal funding constraints one by one." },
  { id: 11, title: "Optimising Bengaluru", durationHint: "0:55", cue: "Progressive reveal of verified ₹100 Cr allocation + bars." },
  { id: 12, title: "The complete system", durationHint: "0:45", cue: "Closing statement and full project credits." },
];

export const DATA_INTEGRATION_LAYERS = [
  { label: "Surface heat", source: "Landsat 8/9 · MODIS" },
  { label: "Vegetation", source: "Sentinel-2" },
  { label: "Land cover", source: "Dynamic World" },
  { label: "Population", source: "GHSL 2025" },
  { label: "Infrastructure", source: "OpenStreetMap · ERA5-Land" },
];

export const TEAM_CREDITS = [
  "Navya Nawal",
  "Gaurav S",
  "KK Praveen",
  "Priyanshu Prakash",
];
