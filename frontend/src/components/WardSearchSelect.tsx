import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import type { WardSummary } from "@/types/api";

export function WardSearchSelect({
  wards,
  selectedId,
  onSelect,
  placeholder = "Search 225 wards…",
  className = "",
}: {
  wards: WardSummary[];
  selectedId?: number | null;
  onSelect: (wardId: number) => void;
  placeholder?: string;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const selected = useMemo(
    () => wards.find((w) => w.ward_id === selectedId) ?? null,
    [wards, selectedId]
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? wards.filter(
          (w) =>
            w.ward_name.toLowerCase().includes(q) ||
            String(w.ward_id).includes(q)
        )
      : [...wards].sort((a, b) => (a.priority_rank ?? 999) - (b.priority_rank ?? 999));
    return list.slice(0, 12);
  }, [wards, query]);

  return (
    <div className={`relative ${className}`}>
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 pointer-events-none" />
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-label={placeholder}
          value={open ? query : selected ? `${selected.ward_id} · ${selected.ward_name}` : query}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            setQuery("");
          }}
          onBlur={() => setTimeout(() => setOpen(false), 160)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          className="w-full bg-[#07152B]/85 border border-slate-700/70 focus:border-[#54D6F5]/75 text-[13px] font-sans text-[#F1F5F9] placeholder-[#CBD5E1]/60 pl-8 pr-7 py-1.5 outline-none transition"
        />
        {(query || selected) && (
          <button
            type="button"
            aria-label="Clear search"
            onMouseDown={(e) => {
              e.preventDefault();
              setQuery("");
              setOpen(true);
            }}
            className="absolute right-2 text-[#94A3B8] hover:text-[#F1F5F9]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <ul
          role="listbox"
          className="absolute z-40 mt-1 w-full max-h-64 overflow-y-auto bg-[#07152B] border border-[#54D6F5]/35 shadow-2xl divide-y divide-slate-800/70"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-xs text-[#94A3B8]">No matching wards</li>
          ) : (
            matches.map((w) => (
              <li
                key={w.ward_id}
                role="option"
                aria-selected={w.ward_id === selectedId}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(w.ward_id);
                  setOpen(false);
                  setQuery("");
                }}
                className="px-3 py-2 text-xs flex items-center justify-between gap-2 cursor-pointer hover:bg-[#103C80]/45 text-[#F1F5F9]"
              >
                <span className="truncate">
                  <span className="font-mono text-[#54D6F5] mr-1.5">#{w.ward_id}</span>
                  {w.ward_name}
                </span>
                <span className="font-mono text-[10px] text-[#94A3B8] tabular shrink-0">
                  P {w.priority_score?.toFixed(1) ?? "—"}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
