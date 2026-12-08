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
        <div className="p-6 max-w-2xl mx-auto my-10 bg-card border border-border rounded-lg space-y-4 text-foreground font-sans">
          <div className="flex items-center gap-2.5 text-destructive font-semibold text-base border-b border-border pb-3">
            <AlertTriangle size={18} />
            <span>Module render error intercepted</span>
          </div>
          <p className="text-sm text-muted-foreground">
            A rendering exception stopped the {this.props.pageName || "active"} workspace module. Reload the module below or clear local browser state if cached data is corrupted.
          </p>
          <div className="p-3 bg-destructive/10 border border-destructive/25 rounded-md text-destructive overflow-x-auto select-all space-y-2">
            <div className="text-[13px] font-semibold">{this.state.error?.toString() || "Unknown runtime error"}</div>
            {this.state.error?.stack && (
              <pre className="text-[13px] font-mono opacity-85 whitespace-pre-wrap select-all overflow-x-auto max-h-40">
                {this.state.error.stack}
              </pre>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, error: null });
                if (this.props.onReset) this.props.onReset();
              }}
              className="px-3.5 py-2 bg-primary text-primary-foreground rounded-md text-xs font-medium hover:opacity-95 transition-opacity flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={13} /> Reload module
            </button>
            <button
              type="button"
              onClick={() => {
                try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
                window.location.reload();
              }}
              className="px-3.5 py-2 bg-card text-destructive border border-destructive/30 rounded-md text-xs font-medium hover:bg-destructive/10 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 size={13} /> Clear cache & reload
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3.5 py-2 bg-card text-foreground border border-border rounded-md text-xs font-medium hover:bg-secondary transition-colors cursor-pointer"
            >
              Refresh browser
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default PageErrorBoundary;
