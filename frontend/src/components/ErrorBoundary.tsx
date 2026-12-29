import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; fallbackTitle?: string },
  State
> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || "Unexpected rendering error" };
  }

  componentDidCatch(error: Error): void {
    console.error("HEATWISE ErrorBoundary:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[280px] p-8 hairline-card rounded text-center gap-3">
          <AlertTriangle className="w-6 h-6 text-[#F97316]" />
          <h3 className="font-display text-lg text-[#F1F5F9]">
            {this.props.fallbackTitle || "Module encountered an error"}
          </h3>
          <p className="text-sm text-[#94A3B8] max-w-md font-mono">{this.state.message}</p>
          <button
            onClick={() => this.setState({ hasError: false, message: "" })}
            className="inline-flex items-center gap-2 px-4 py-1.5 text-xs uppercase tracking-widest border border-[#54D6F5]/50 text-[#54D6F5] hover:bg-[#54D6F5]/10 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retry Render
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
