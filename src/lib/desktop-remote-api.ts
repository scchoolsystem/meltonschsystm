/**
 * Desktop (Tauri) app is a static bundle served from tauri://localhost, so
 * relative requests like /_serverFn/<id> or /api/ai-remark have no server.
 * Send them to the hosted app instead.
 */
const API_ORIGIN: string =
  (import.meta as any).env?.VITE_API_ORIGIN || "https://app.smartdev.co.ke";
const REMOTE_PATHS = /^\/(_serverFn|api|lovable|email)\//;

export function installRemoteApi(): void {
  if (typeof window === "undefined" || (window as any).__SD_REMOTE_API__) return;
  (window as any).__SD_REMOTE_API__ = true;
  const original = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    try {
      if (typeof input === "string" && REMOTE_PATHS.test(input)) {
        return original(API_ORIGIN + input, init);
      }
      if (input instanceof URL && input.origin === window.location.origin && REMOTE_PATHS.test(input.pathname)) {
        return original(API_ORIGIN + input.pathname + input.search, init);
      }
      if (typeof Request !== "undefined" && input instanceof Request) {
        const u = new URL(input.url);
        if (u.origin === window.location.origin && REMOTE_PATHS.test(u.pathname)) {
          return original(new Request(API_ORIGIN + u.pathname + u.search, input), init);
        }
      }
    } catch { /* fall through to normal fetch */ }
    return original(input as any, init);
  }) as typeof window.fetch;
}
