import { Component, type ReactNode } from "react";
import { errorText } from "../errorText";

type Props = {
  /** What failed, for the heading: "This glyph", "The Metrics view", "This panel". */
  what: string;
  /** A way out, such as back to the glyphs; without one only Try again is offered. */
  back?: { label: string; onClick: () => void };
  /** Smaller layout for panels in the dock. */
  compact?: boolean;
  children: ReactNode;
};

/**
 * Catches a render error in one part of the app so the rest stays usable: without it React
 * unmounts the whole tree and the window goes blank. Give it a `key` that changes with what it
 * shows (the glyph, the view) so moving on starts afresh.
 */
export default class ErrorBoundary extends Component<Props, { error: unknown; failed: boolean }> {
  state = { error: null as unknown, failed: false };

  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    console.error(`${this.props.what} failed to draw:`, error, info.componentStack ?? "");
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { what, back, compact } = this.props;
    return (
      <div className={compact ? "error-boundary compact" : "error-boundary"} role="alert">
        <h2>{`${what} couldn't be shown`}</h2>
        <p>Something went wrong while drawing it. Your font is not affected; nothing was changed or lost.</p>
        <pre className="error-boundary-detail">{errorText(this.state.error)}</pre>
        <div className="buttons">
          {back ? <button className="default" onClick={back.onClick}>{back.label}</button> : null}
          <button onClick={() => this.setState({ error: null, failed: false })}>Try again</button>
        </div>
      </div>
    );
  }
}
