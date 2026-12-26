import React, { Component } from "react";
import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";
import type { ErrorBoundaryState } from "../types";
import { isChunkLoadError, triggerChunkRecoveryReload } from "../utils/chunkRecovery";

interface PageErrorBoundaryInternalState extends ErrorBoundaryState {
  reloading?: boolean;
}

class PageErrorBoundary extends Component<
  { children: React.ReactNode; pageName?: string; onReset?: () => void },
  PageErrorBoundaryInternalState
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null, reloading: false };
  }

  static getDerivedStateFromError(error: Error): PageErrorBoundaryInternalState {
    return { hasError: true, error, reloading: isChunkLoadError(error) };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("PageErrorBoundary caught error:", error, errorInfo);
    if (isChunkLoadError(error)) {
      const triggered = triggerChunkRecoveryReload({ targetPage: this.props.pageName });
      if (!triggered) {
        this.setState({ reloading: false });
      }
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, reloading: false });
  };

  handleReloadApp = () => {
    triggerChunkRecoveryReload({ targetPage: this.props.pageName, force: true });
  };

  render() {
    if (this.state.hasError) {
      const isChunkError = isChunkLoadError(this.state.error);
      if (isChunkError && this.state.reloading) {
        return (
          <div
            role="status"
            aria-live="polite"
            className="p-4 sm:p-6 max-w-xl mx-auto my-6 sm:my-10 bg-card border border-border rounded-lg space-y-3 text-foreground font-sans"
          >
            <div className="flex items-center gap-2.5 text-primary font-semibold text-base border-b border-border pb-3">
              <RefreshCw size={18} className="shrink-0 animate-spin" aria-hidden="true" />
              <span>Updating to latest version…</span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              A new update was just deployed. Loading the latest version of this page automatically…
            </p>
            <div>
              <button
                type="button"
                onClick={this.handleReloadApp}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
              >
                <RefreshCw size={14} aria-hidden="true" />
                Reload Now
              </button>
            </div>
          </div>
        );
      }

      return (
        <div
          role="alert"
          aria-live="assertive"
          className="p-4 sm:p-6 max-w-xl mx-auto my-6 sm:my-10 bg-card border border-border rounded-lg space-y-4 text-foreground font-sans"
        >
          <div className="flex items-center gap-2.5 text-destructive font-semibold text-base border-b border-border pb-3">
            <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />
            <span>Something went wrong</span>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {isChunkError
              ? "A newer version of this app was deployed or your connection dropped briefly. Reload to load the latest update."
              : "This screen ran into a temporary error. You can retry or reload the application."}
          </p>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-secondary text-foreground border border-border text-xs font-semibold hover:bg-muted transition-colors cursor-pointer"
            >
              <RotateCcw size={14} aria-hidden="true" />
              Try Again
            </button>
            <button
              type="button"
              onClick={this.handleReloadApp}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              <RefreshCw size={14} aria-hidden="true" />
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default PageErrorBoundary;
