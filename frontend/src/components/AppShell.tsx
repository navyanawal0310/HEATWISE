import { useState } from "react";
import { NavLink, Link } from "react-router-dom";
import { Menu, Play, X } from "lucide-react";
import { useHealth, useWards } from "@/api/hooks";

export const NAV_MODULES = [
  { path: "/command-centre", label: "Command Centre", short: "Command Centre", side: "left" as const, code: "01" },
  { path: "/heat-intelligence", label: "Heat Intelligence", short: "Heat Intelligence", side: "left" as const, code: "02" },
  { path: "/ward-explorer", label: "Ward Explorer", short: "Ward Explorer", side: "left" as const, code: "03" },
  { path: "/intervention-lab", label: "Intervention Lab", short: "Intervention Lab", side: "right" as const, code: "04" },
  { path: "/budget-allocator", label: "Budget Allocator", short: "Budget Allocator", side: "right" as const, code: "05" },
  { path: "/scientific-evidence", label: "Scientific Evidence", short: "Scientific Evidence", side: "right" as const, code: "06" },
];

function HeatwiseMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 transition-transform duration-300 group-hover:scale-105"
    >
      <path d="M12 3L21 8L12 13L3 8L12 3Z" stroke="#54D6F5" strokeWidth="1.5" />
      <path d="M3 12.5L12 17.5L21 12.5" stroke="#94A3B8" strokeWidth="1.3" opacity="0.7" />
      <path d="M3 16.8L12 21.8L21 16.8" stroke="#54D6F5" strokeWidth="1.2" opacity="0.4" />
    </svg>
  );
}

export function AppShell({
  children,
  onStartDemo,
}: {
  children: React.ReactNode;
  onStartDemo: () => void;
}) {
  const { data: health, isError } = useHealth();
  const { data: staticWards } = useWards();
  const [menuOpen, setMenuOpen] = useState(false);

  const mapsReady = (staticWards?.length ?? 0) > 0;
  const statusColor = health?.data_ready
    ? "bg-[#4E8A63]"
    : mapsReady
      ? "bg-[#D9A05B]"
      : isError
        ? "bg-[#DC2626]"
        : "bg-[#D9A05B]";
  const statusText = health?.data_ready
    ? "Optimizer live"
    : mapsReady
      ? "Maps cached"
      : isError
        ? "Optimizer offline"
        : "Connecting";
  const statusTitle = health?.data_ready
    ? "Static map datasets loaded and live budget optimizer connected."
    : mapsReady
      ? "Static map datasets are available offline. Budget optimizer backend is currently waking or offline."
      : "Checking live budget optimizer availability.";

  return (
    <div className="min-h-screen flex flex-col bg-[#030711] text-[#F1F5F9]">
      <header className="sticky top-0 z-50 h-14 hairline-b bg-[#030711]">
        <div className="max-w-[1600px] mx-auto h-full px-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <Link
              to="/"
              className="flex items-center gap-2.5 group shrink-0"
              aria-label="HEATWISE home"
            >
              <HeatwiseMark />
              <span className="font-display font-medium tracking-[0.18em] text-[15px] text-[#F1F5F9]">
                HEATWISE
              </span>
            </Link>

            <nav aria-label="Primary modules" className="hidden lg:flex items-center gap-1">
              {NAV_MODULES.map((m) => (
                <NavLink
                  key={m.path}
                  to={m.path}
                  className={({ isActive }) =>
                    `px-3 py-1.5 text-[13px] font-sans font-normal transition-colors border-b ${
                      isActive
                        ? "text-[#F1F5F9] border-[#54D6F5]"
                        : "text-[#CBD5E1]/75 border-transparent hover:text-[#F1F5F9]"
                    }`
                  }
                >
                  {m.short}
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onStartDemo}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-sans text-[#CBD5E1] hover:text-[#54D6F5] border border-slate-700/70 hover:border-[#54D6F5]/50 transition-colors"
            >
              <Play className="w-3 h-3" /> Guided tour
            </button>
            <div
              className="flex items-center gap-2 text-[12px] font-sans text-[#CBD5E1]/85 px-2.5 py-1"
              title={statusTitle}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${statusColor}`} />
              <span className="hidden md:inline">{statusText}</span>
            </div>
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMenuOpen((o) => !o)}
              className="lg:hidden p-1.5 text-[#CBD5E1] hover:text-[#F1F5F9] border border-slate-800"
            >
              {menuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="lg:hidden bg-[#07152B] hairline-b px-5 py-3 flex flex-col gap-1"
          >
            <Link
              to="/"
              onClick={() => setMenuOpen(false)}
              className="px-2 py-2 text-sm text-[#CBD5E1] hover:text-[#54D6F5]"
            >
              The Living City (3D)
            </Link>
            {NAV_MODULES.map((m) => (
              <NavLink
                key={m.path}
                to={m.path}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `px-2 py-2 text-sm ${
                    isActive ? "text-[#54D6F5]" : "text-[#F1F5F9]"
                  }`
                }
              >
                {m.label}
              </NavLink>
            ))}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onStartDemo();
              }}
              className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm border border-[#54D6F5]/50 text-[#54D6F5]"
            >
              <Play className="w-3.5 h-3.5" /> Start guided tour
            </button>
          </nav>
        )}
      </header>

      <main className="flex-1 flex flex-col">{children}</main>
    </div>
  );
}
