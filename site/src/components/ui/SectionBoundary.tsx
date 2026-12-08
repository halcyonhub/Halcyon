import { Component, type ErrorInfo, type ReactNode } from "react";

interface SectionBoundaryProps {
  label: string;
  children: ReactNode;
}

interface SectionBoundaryState {
  hasError: boolean;
}

/**
 * Graceful Degradation Error Boundary:
 * Isolates failures in any individual interactive exhibit or canvas so a single
 * GPU/browser glitch degrades only that panel instead of taking down the page.
 */
export class SectionBoundary extends Component<SectionBoundaryProps, SectionBoundaryState> {
  state: SectionBoundaryState = { hasError: false };

  static getDerivedStateFromError(): SectionBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Intentionally silent in production UI; user gets a one-click retry affordance.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="region"
          aria-label={`${this.props.label} fallback`}
          className="mx-auto my-6 max-w-[1320px] px-5 sm:px-10"
        >
          <div
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-6"
            style={{ boxShadow: "var(--surface-shadow)" }}
          >
            <div>
              <div className="text-[14px] font-medium text-[var(--text-primary)]">
                {this.props.label} couldn't render in this browser context
              </div>
              <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                The rest of the page and Windows installer remain ready to use.
              </p>
            </div>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="pressable cursor-pointer rounded-full border border-[var(--border-strong)] bg-[var(--accent-planet-soft)] px-4 py-1.5 text-[12.5px] font-medium text-[var(--accent-planet-bright)] hover:bg-[var(--bg-hover)]"
            >
              Reload preview
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
