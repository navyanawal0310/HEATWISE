/** Lightweight inline SVG architectural illustrations for Scene 9 (zero WebGL overhead). */

export function ReflectiveRoofsSVG({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 180 120" className="w-full h-28" aria-hidden="true">
      {/* Reflected sun rays */}
      <g stroke={active ? "#54D6F5" : "#475569"} strokeWidth="1.5" opacity={active ? 0.9 : 0.45}>
        <line x1="62" y1="18" x2="78" y2="42" />
        <line x1="78" y1="42" x2="94" y2="18" />
        <line x1="100" y1="22" x2="112" y2="42" />
        <line x1="112" y1="42" x2="124" y2="22" />
      </g>
      {/* Flat building roof plane (high reflectance) */}
      <polygon
        points="28,62 92,38 152,62 88,86"
        fill={active ? "#E2E8F0" : "#334155"}
        stroke={active ? "#54D6F5" : "#64748B"}
        strokeWidth="1.2"
      />
      {/* Building walls */}
      <polygon points="28,62 88,86 88,108 28,84" fill="#0F2138" stroke="#334155" strokeWidth="1" />
      <polygon points="88,86 152,62 152,84 88,108" fill="#091526" stroke="#334155" strokeWidth="1" />
    </svg>
  );
}

export function TreeLinedStreetsSVG({ active }: { active: boolean }) {
  const canopy = active ? "#4E8A63" : "#334155";
  const rim = active ? "#7DA88A" : "#64748B";
  return (
    <svg viewBox="0 0 180 120" className="w-full h-28" aria-hidden="true">
      {/* Road corridor */}
      <polygon points="18,102 162,102 132,74 48,74" fill="#0F2138" stroke="#334155" strokeWidth="1" />
      <line x1="90" y1="76" x2="90" y2="100" stroke="#64748B" strokeWidth="1" strokeDasharray="4 4" />
      {/* Tree trunks */}
      <g stroke="#64748B" strokeWidth="3">
        <line x1="48" y1="88" x2="48" y2="54" />
        <line x1="132" y1="88" x2="132" y2="54" />
        <line x1="90" y1="72" x2="90" y2="44" />
      </g>
      {/* Overlapping canopy */}
      <circle cx="48" cy="48" r="21" fill={canopy} stroke={rim} strokeWidth="1.2" />
      <circle cx="132" cy="48" r="21" fill={canopy} stroke={rim} strokeWidth="1.2" />
      <circle cx="90" cy="39" r="19" fill={canopy} stroke={rim} strokeWidth="1.2" />
    </svg>
  );
}

export function CoolRoadSurfacesSVG({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 180 120" className="w-full h-28" aria-hidden="true">
      {/* Light-toned pavement road */}
      <polygon
        points="20,104 160,104 124,44 56,44"
        fill={active ? "#94A3B8" : "#1E293B"}
        stroke={active ? "#C9B27C" : "#475569"}
        strokeWidth="1.2"
      />
      <line x1="90" y1="48" x2="90" y2="100" stroke={active ? "#030711" : "#64748B"} strokeWidth="1.4" strokeDasharray="6 5" />
      {/* Subtle reflected arrows */}
      <g stroke={active ? "#C9B27C" : "#475569"} strokeWidth="1.5">
        <line x1="72" y1="68" x2="58" y2="26" />
        <line x1="108" y1="68" x2="122" y2="26" />
      </g>
    </svg>
  );
}
