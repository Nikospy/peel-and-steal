import { useEffect, useRef } from "react";

export interface ToastBannerProps {
  /** Current toast message; `null` hides the toast. */
  message: string | null;
  /** Visual tone. Defaults to "info". */
  tone?: "info" | "success" | "alert";
  /** Auto-dismiss delay in ms. Defaults to 2600. Pass 0 to stick around. */
  duration?: number;
  /** Called when the toast auto-dismisses so the parent can clear state. */
  onDismissed?: () => void;
}

/**
 * Crisp non-blocking floating pill for reconnect status, host transfer,
 * live snatch alerts and clipboard confirmations. Announced politely to
 * screen readers, auto-dismisses, never steals focus or blocks taps.
 */
export function ToastBanner({
  message,
  tone = "info",
  duration = 2600,
  onDismissed,
}: ToastBannerProps) {
  const timerRef = useRef<number | null>(null);
  const onDismissedRef = useRef(onDismissed);
  onDismissedRef.current = onDismissed;

  useEffect(() => {
    if (message === null || duration <= 0) return;
    timerRef.current = window.setTimeout(() => {
      onDismissedRef.current?.();
    }, duration);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [message, duration]);

  if (message === null) return null;

  const toneClass =
    tone === "success"
      ? " toast-banner--success"
      : tone === "alert"
        ? " toast-banner--alert"
        : "";

  return (
    <div className={`toast-banner${toneClass}`} role="status" aria-live="polite">
      <span className="toast-banner__dot" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export default ToastBanner;
