// Desktop SPA entry point — used only by vite.config.desktop.ts
// No SSR, no hydration — plain client-side React render.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createHashHistory, createRouter } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { routeTree } from "./routeTree.gen";
import { Skeleton } from "@/components/ui/skeleton";
import "./styles.css";

// Tells the root route to skip its <html> shell (see __root.tsx RootShell).
(window as any).__SD_SPA__ = true;

// Light on-screen diagnostics: 1s timer only, no hit-testing, no layout reads.
(function bootDiag() {
  const LS = "sd_diag_prev";
  const bar = document.createElement("div");
  bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:2147483647;pointer-events:none;background:#111;color:#9f9;font:11px/1.4 monospace;padding:2px 8px;max-height:30vh;overflow:hidden;white-space:pre-wrap;word-break:break-all";
  const status = document.createElement("div");
  const errs = document.createElement("div");
  errs.style.cssText = "color:#fca5a5";
  bar.appendChild(status); bar.appendChild(errs);
  const attach = () => { if (!bar.isConnected) document.body.appendChild(bar); };
  attach(); document.addEventListener("DOMContentLoaded", attach);
  const t0 = Date.now();
  let prev = ""; try { prev = localStorage.getItem(LS) ?? ""; } catch { /* ignore */ }
  let last = Date.now(), maxDrift = 0;
  setInterval(() => {
    const now = Date.now(); const drift = now - last - 1000; last = now; if (drift > maxDrift) maxDrift = drift;
    const line = "v1.6.3 | js " + Math.round((now - t0) / 1000) + "s | maxBlock=" + maxDrift + "ms | vis=" + document.visibilityState + " focus=" + document.hasFocus() + " | " + location.hash;
    status.textContent = line + (prev ? "\nprev: " + prev : "");
    try { localStorage.setItem(LS, line); } catch { /* ignore */ }
  }, 1000);
  const describe = (r: any): string => r instanceof Event
    ? "EVENT " + r.type + " target=" + ((r.target as any)?.constructor?.name ?? "?") + " " + ((r.target as any)?.url || (r.target as any)?.src || "")
    : (r?.message ?? String(r));
  const add = (m: string) => { errs.textContent = (errs.textContent + m + "\n").slice(-600); };
  window.addEventListener("error", (e) => add("ERROR: " + (e.message || e.type)));
  window.addEventListener("unhandledrejection", (e: any) => add("REJECTION: " + describe(e.reason)));
})();

const queryClient = new QueryClient();
const history = createHashHistory();

function DefaultPending() {
  return (
    <div className="p-6 space-y-4">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

const router = createRouter({
  routeTree,
  history,
  context: { queryClient },
  scrollRestoration: false,
  defaultPreload: false,
  defaultPendingMs: 150,
  defaultPendingMinMs: 200,
  defaultPendingComponent: DefaultPending,
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
);
