/**
 * A fence around each part of the page. Without it, one answer that cannot be drawn takes the whole page with it, and as the
 * answer is kept, every time that its conversation is opened.
 */

import { Component, type ReactNode } from "react";
import { Button, useSay } from "./ui.tsx";

interface Props {
  children: ReactNode;
  /** What is drawn. If it changes, it is tried again. */
  of?: unknown;
  /** What is seen instead. If it does not say, that something failed. */
  instead?: ReactNode;
  /** So that it can be opened again. */
  onFail?: () => void;
  className?: string;
}

export class Boundary extends Component<Props, { of?: unknown; failed: boolean }> {
  override state = { of: this.props.of, failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  static getDerivedStateFromProps = ({ of }: Props, state: { of?: unknown }) =>
    of === state.of ? null : { of, failed: false };

  override componentDidCatch() {
    this.props.onFail?.();
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return this.props.instead !== undefined
      ? this.props.instead
      : <Failed className={this.props.className} onAgain={() => this.setState({ failed: false })} />;
  }
}

function Failed({ className, onAgain }: { className?: string; onAgain: () => void }) {
  const say = useSay();
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-3 p-5 text-muted-foreground ${className ?? ""}`}
    >
      <p className="min-w-0 flex-1 basis-60">{say("internalError")}</p>
      <Button onClick={onAgain}>{say("retry")}</Button>
    </div>
  );
}
