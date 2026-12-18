/** Fixed-window counter per key, in memory: one instance serves the whole game. */
export function createRateLimiter(max: number, windowMs: number, nowFn: () => number = Date.now) {
  const windows = new Map<string, { start: number; count: number }>();

  return function allow(key: string): boolean {
    const now = nowFn();
    const current = windows.get(key);
    if (current && now - current.start < windowMs) {
      current.count += 1;
      return current.count <= max;
    }
    // Forget finished windows before the map grows with one-off visitors.
    if (windows.size >= 5000) {
      for (const [k, w] of windows) if (now - w.start >= windowMs) windows.delete(k);
    }
    windows.set(key, { start: now, count: 1 });
    return true;
  };
}
