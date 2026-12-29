export function fmtNum(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtInt(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return Math.round(v).toLocaleString("en-IN");
}

export function fmtTemp(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}°C`;
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}%`;
}

export function fmtCrFromLakh(lakh: number | null | undefined, digits = 2): string {
  if (lakh == null || !Number.isFinite(lakh)) return "—";
  return `₹${(lakh / 100).toFixed(digits)} Cr`;
}

export function fmtLakh(lakh: number | null | undefined, digits = 2): string {
  if (lakh == null || !Number.isFinite(lakh)) return "—";
  return `₹${lakh.toFixed(digits)} L`;
}

export function humanizeIntervention(key: string): string {
  return key
    .split("_")
    .map((w) => (w === "wsud" ? "WSUD" : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export function downloadCsv(filename: string, rows: Array<Record<string, any>>): void {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const esc = (v: any) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
