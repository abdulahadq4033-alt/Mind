"use client";

import { Component, type ReactNode } from "react";
import { Icon } from "@/components/icon";

type Props = {
  children: ReactNode;
  onRetry: () => void;
};

type State = { failed: boolean };

/* Catches render or chunk-load failures in the 3D graph and shows an honest
   error with a retry. No fabricated project data is shown. */
export class GraphErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(): void {
    /* The fallback below is the complete error surface. */
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="pcg-root" data-graph-error="true">
          <div className="pcg-state pcg-state-error" role="alert">
            <span className="pcg-state-icon" aria-hidden="true">
              <Icon name="alert" size={18} />
            </span>
            <span className="mono-label">CONTEXT GRAPH UNAVAILABLE</span>
            <h2>The context graph could not be loaded.</h2>
            <p>
              The 3D view failed to start. No placeholder data is shown. Retry
              to load it again.
            </p>
            <button
              type="button"
              className="button button-light"
              onClick={this.props.onRetry}
            >
              <Icon name="rotate-ccw" size={14} />
              Retry
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
