import { AlertCircle, RefreshCw } from "lucide-react";

export function LoadingState({ label = "Loading geospatial intelligence…" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-4 py-16 text-[#94A3B8]"
    >
      <div className="relative w-12 h-12">
        <div className="absolute inset-0 border border-[#54D6F5]/20 rounded-full" />
        <div className="absolute inset-0 border-t border-[#54D6F5] rounded-full animate-spin" />
      </div>
      <span className="text-xs font-mono uppercase tracking-[0.18em] text-center px-4 max-w-full leading-relaxed">{label}</span>
    </div>
  );
}

export function SkeletonBlock({ className = "h-24 w-full" }: { className?: string }) {
  return <div className={`animate-pulse bg-[#07152B]/80 border border-slate-800/60 ${className}`} />;
}

export function ApiErrorPanel({
  title = "Backend data unavailable",
  error,
  onRetry,
}: {
  title?: string;
  error: unknown;
  onRetry?: () => void;
}) {
  const msg = error instanceof Error ? error.message : "Could not reach HEATWISE FastAPI service.";
  return (
    <div className="hairline-card p-6 flex flex-col items-start gap-3 max-w-xl">
      <div className="flex items-center gap-2 text-[#FCA5A5]">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span className="font-display text-sm tracking-wide uppercase">{title}</span>
      </div>
      <p className="text-xs text-[#94A3B8] leading-relaxed">
        {msg}. HEATWISE never substitutes fabricated mock data when the FastAPI backend is offline.
        Verify that <code className="font-mono text-[#54D6F5]">uvicorn api.main:app --port 8000</code> is running.
      </p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono uppercase tracking-wider border border-[#54D6F5]/50 text-[#54D6F5] hover:bg-[#54D6F5]/10 transition"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry Connection
        </button>
      )}
    </div>
  );
}
