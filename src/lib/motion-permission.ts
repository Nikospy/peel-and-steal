/**
 * iOS 13+ sends no device-motion events until the page asks for permission
 * from inside a tap. Call this from a tap handler; it asks at most once.
 */
type MotionWithPermission = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

let asked = false;

export function requestMotionPermissionOnce(): void {
  if (asked || typeof window === "undefined" || !("DeviceMotionEvent" in window)) return;
  const Motion = window.DeviceMotionEvent as MotionWithPermission;
  if (typeof Motion.requestPermission !== "function") return;
  asked = true;
  void Motion.requestPermission().catch(() => {});
}
