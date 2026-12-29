export interface DemoSceneMeta {
  id: number;
  act: string;
  actTitle: string;
  presenter: string;
  title: string;
  durationHint: string;
  cue: string;
}

export const DEMO_SCENES: DemoSceneMeta[] = [
  {
    id: 1,
    act: "Act I",
    actTitle: "The Problem",
    presenter: "Navya Nawal",
    title: "Opening",
    durationHint: "0:30",
    cue: "Introduce HEATWISE and the Bengaluru urban heat challenge.",
  },
  {
    id: 2,
    act: "Act I",
    actTitle: "The Problem",
    presenter: "Navya Nawal",
    title: "A city heating unevenly",
    durationHint: "0:45",
    cue: "Point out contrast between cool leafy wards and high-temperature cores.",
  },
  {
    id: 3,
    act: "Act I",
    actTitle: "The Problem",
    presenter: "Navya Nawal",
    title: "Heat alone is not the complete problem",
    durationHint: "0:45",
    cue: "Walk through surface temp, vegetation deficit, and population density.",
  },
  {
    id: 4,
    act: "Act II",
    actTitle: "The Science",
    presenter: "Gaurav S",
    title: "Observing Bengaluru",
    durationHint: "0:40",
    cue: "Explain how seven independent datasets fuse into 225 wards.",
  },
  {
    id: 5,
    act: "Act II",
    actTitle: "The Science",
    presenter: "Gaurav S",
    title: "Five years of evidence",
    durationHint: "0:40",
    cue: "Step through 2022–2026 summers and switch to persistent hotspots.",
  },
  {
    id: 6,
    act: "Act II",
    actTitle: "The Science",
    presenter: "Gaurav S",
    title: "Scientific reliability",
    durationHint: "0:40",
    cue: "Address the +6.54°C Landsat–MODIS offset honestly; note pending field checks.",
  },
  {
    id: 7,
    act: "Act III",
    actTitle: "From Data to Decisions",
    presenter: "KK Praveen",
    title: "Prioritising neighbourhoods",
    durationHint: "0:45",
    cue: "Show 45/25/30 weights merging into the 3D analytical priority model.",
  },
  {
    id: 8,
    act: "Act III",
    actTitle: "From Data to Decisions",
    presenter: "KK Praveen",
    title: "Understanding a neighbourhood",
    durationHint: "0:40",
    cue: "Explain why Padarayanapura (#153) ranks #1 citywide.",
  },
  {
    id: 9,
    act: "Act III",
    actTitle: "From Data to Decisions",
    presenter: "KK Praveen",
    title: "Choosing an appropriate intervention",
    durationHint: "0:45",
    cue: "Switch Cool roofs, Tree planting, and Cool pavements; distinguish fit vs °C.",
  },
  {
    id: 10,
    act: "Act IV",
    actTitle: "Municipal Action",
    presenter: "Priyanshu Prakash",
    title: "The budget problem",
    durationHint: "0:45",
    cue: "Frame the illustrative ₹100 crore scenario and equity constraints.",
  },
  {
    id: 11,
    act: "Act IV",
    actTitle: "Municipal Action",
    presenter: "Priyanshu Prakash",
    title: "Optimisation in action",
    durationHint: "1:00",
    cue: "Reveal verified HiGHS output; optionally trigger live solver if online.",
  },
  {
    id: 12,
    act: "Act IV",
    actTitle: "Municipal Action",
    presenter: "Priyanshu Prakash",
    title: "From intelligence to action",
    durationHint: "0:45",
    cue: "Summarize full workflow and present team credits.",
  },
];

export const DATA_SOURCE_LAYERS = [
  { name: "Landsat 8/9", role: "Daytime surface temperature & 5-year history", detail: "54 scenes · 100 m native thermal" },
  { name: "Sentinel-2", role: "Vegetation, water & built-up indices", detail: "39 scenes · 10–20 m optical/SWIR" },
  { name: "GHSL 2025", role: "Estimated residential population & built footprint", detail: "100 m gridded exposure" },
  { name: "Dynamic World", role: "Land-cover probabilities & entropy", detail: "26 images · 10 m classification" },
  { name: "OpenStreetMap", role: "Parks, major roads & public facilities", detail: "ODbL vector context" },
  { name: "MODIS MOD11A1", role: "Independent cross-sensor thermal check", detail: "7 matched dates · 1 km grid" },
  { name: "ERA5-Land", role: "Regional summer meteorological context", detail: "460 daily rows · ~11.1 km" },
];

export const TEAM_CREDITS = [
  "Navya Nawal",
  "Gaurav S",
  "KK Praveen",
  "Priyanshu Prakash",
];
