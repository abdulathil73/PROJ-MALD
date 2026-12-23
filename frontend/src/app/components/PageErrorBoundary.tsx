import React, { Component } from "react";
import { AlertTriangle } from "lucide-react";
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
        <div
          role="alert"
          aria-live="assertive"
          className="p-4 sm:p-6 max-w-xl mx-auto my-6 sm:my-10 bg-card border border-border rounded-lg space-y-3 text-foreground font-sans"
        >
          <div className="flex items-center gap-2.5 text-destructive font-semibold text-base border-b border-border pb-3">
            <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />
            <span>Something went wrong</span>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Try again in a moment
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

export default PageErrorBoundary;
