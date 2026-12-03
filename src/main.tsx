import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-[var(--bg-canvas)] p-6 text-center text-[var(--text-primary)]">
          <div className="max-w-md space-y-2 rounded-2xl border border-white/[0.08] bg-[var(--bg-surface)] p-6">
            <div className="font-display text-[17px] font-semibold">
              Something went wrong in the UI
            </div>
            <p className="text-[12px] text-[var(--text-muted)] break-words">
              {this.state.error.message || "Unexpected render error."}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="btn-press inline-flex h-8 items-center rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
              >
                Reload Halcyon
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
