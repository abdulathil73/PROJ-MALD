import React, { Component } from "react";
import {
  RefreshCw, AlertTriangle, Trash2
} from "lucide-react";
import type { ErrorBoundaryState } from "../types";

class PageErrorBoundary extends Component<{ children: React.ReactNode; pageName?: string; onReset?: () => void }, ErrorBoundaryState> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("PageErrorBoundary caught error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 max-w-2xl mx-auto my-12 bg-card border border-red-500/30 rounded-2xl shadow-2xl space-y-4 text-foreground font-sans">
          <div className="flex items-center gap-3 text-red-500 font-serif font-bold text-xl border-b border-border pb-3">
            <AlertTriangle size={24} />
            <span>Console Auto-Recovery Intercepted an Error</span>
          </div>
          <p className="text-xs text-muted-foreground font-mono">
            A temporary render error occurred while loading the {this.props.pageName || "active"} module.
          </p>
          <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs font-mono text-red-400 overflow-x-auto select-all space-y-2">
            <div className="font-bold">{this.state.error?.toString() || "Unknown error"}</div>
            {this.state.error?.stack && (
              <pre className="text-[10px] opacity-80 whitespace-pre-wrap font-mono select-all overflow-x-auto max-h-40">{this.state.error.stack}</pre>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                if (this.props.onReset) this.props.onReset();
              }}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-xl font-mono text-xs font-bold hover:opacity-90 transition-all flex items-center gap-2 shadow"
            >
              <RefreshCw size={14} /> Reload Module Console
            </button>
            <button
              type="button"
              onClick={() => {
                try { localStorage.clear(); sessionStorage.clear(); } catch(e){}
                window.location.reload();
              }}
              className="px-4 py-2 bg-amber-600 text-white border border-amber-500 rounded-xl font-mono text-xs font-bold hover:bg-amber-700 transition-all shadow flex items-center gap-2"
            >
              <Trash2 size={14} /> Hard Reset & Clear Cache
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-secondary text-foreground border border-border rounded-xl font-mono text-xs font-bold hover:bg-secondary/80 transition-all"
            >
              Full Browser Refresh
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default PageErrorBoundary;
