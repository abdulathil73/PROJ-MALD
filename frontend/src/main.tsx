import React, { Component } from "react";
import { createRoot } from "react-dom/client";
import App from "./app/App.tsx";
import "./styles/index.css";
import { installStickyKeyColumns } from "./app/utils/stickyKeyColumn";
import { installEntryReady } from "./app/utils/entryReady";
import {
  installGlobalChunkRecovery,
  isChunkLoadError,
  triggerChunkRecoveryReload,
} from "./app/utils/chunkRecovery";

installGlobalChunkRecovery();

// Automatically route all backend /api/* requests through the active company's dedicated route
// (/api/company/<companyId>/...) and attach X-Company-Id so each of the 4 companies uses its own isolated DB.
if (typeof window !== "undefined" && typeof window.fetch === "function") {
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const originPrefix = `${window.location.origin}/api/`;
    const isRelativeApi = rawUrl.startsWith("/api/") && !rawUrl.startsWith("/api/company/");
    const isAbsoluteApi = rawUrl.startsWith(originPrefix) && !rawUrl.startsWith(`${window.location.origin}/api/company/`);

    if (isRelativeApi || isAbsoluteApi) {
      const headers = new Headers(
        init?.headers || (input instanceof Request ? input.headers : undefined)
      );
      const explicitCompany = headers.get("X-Company-Id");
      const activeCompanyId = explicitCompany || localStorage.getItem("active_company_id") || "city_sales";
      if (!headers.has("X-Company-Id")) {
        headers.set("X-Company-Id", activeCompanyId);
      }

      const rewrittenUrl = isRelativeApi
        ? `/api/company/${encodeURIComponent(activeCompanyId)}/${rawUrl.slice("/api/".length)}`
        : `${window.location.origin}/api/company/${encodeURIComponent(activeCompanyId)}/${rawUrl.slice(originPrefix.length)}`;

      if (input instanceof Request) {
        return originalFetch(new Request(rewrittenUrl, input), { ...init, headers });
      }
      return originalFetch(rewrittenUrl, { ...init, headers });
    }

    return originalFetch(input, init);
  };
}

window.addEventListener("error", (event) => {
  console.error("Global Window Error:", event.error || event.message);
});

window.addEventListener("unhandledrejection", (event) => {
  console.error("Unhandled Rejection:", event.reason);
});

class GlobalErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; error: any; reloading: boolean }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null, reloading: false };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error, reloading: isChunkLoadError(error) };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("GlobalErrorBoundary caught error:", error, errorInfo);
    if (isChunkLoadError(error)) {
      const triggered = triggerChunkRecoveryReload();
      if (!triggered) {
        this.setState({ reloading: false });
      }
    }
  }

  render() {
    if (this.state.hasError) {
      const isUpdating = this.state.reloading && isChunkLoadError(this.state.error);
      return (
        <div
          role="alert"
          aria-live="assertive"
          style={{
            padding: "20px",
            boxSizing: "border-box",
            fontFamily: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
            backgroundColor: "#F5F6F4",
            color: "#141D18",
            minHeight: "100dvh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textTransform: "none",
          }}
        >
          <div
            style={{
              maxWidth: "520px",
              width: "100%",
              background: "#FFFFFF",
              border: "1px solid #D6DDD8",
              padding: "24px",
              borderRadius: "8px",
              boxSizing: "border-box",
            }}
          >
            <h2
              style={{
                color: isUpdating ? "#1F543D" : "#B42318",
                margin: "0 0 12px 0",
                paddingBottom: "12px",
                borderBottom: "1px solid #D6DDD8",
                fontSize: "16px",
                fontWeight: 600,
              }}
            >
              {isUpdating ? "Updating to latest version…" : "Something went wrong"}
            </h2>
            <p style={{ color: "#526058", fontSize: "14px", lineHeight: 1.5, margin: "0 0 16px 0" }}>
              {isUpdating
                ? "A newer version of RJ Group ERP was just published. Refreshing automatically…"
                : "A new update or temporary connection drop interrupted this screen."}
            </p>
            <button
              type="button"
              onClick={() => triggerChunkRecoveryReload({ force: true })}
              style={{
                backgroundColor: "#1F543D",
                color: "#FFFFFF",
                border: "none",
                borderRadius: "6px",
                padding: "9px 16px",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById("root");
if (rootElement) {
  installStickyKeyColumns();
  installEntryReady();
  createRoot(rootElement).render(
    <GlobalErrorBoundary>
      <App />
    </GlobalErrorBoundary>
  );
}