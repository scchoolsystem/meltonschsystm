// Desktop SPA entry point — used only by vite.config.desktop.ts
// No SSR, no hydration — plain client-side React render.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createHashHistory, createRouter } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { routeTree } from "./routeTree.gen";
import { Skeleton } from "@/components/ui/skeleton";
import "./styles.css";

// ── On-screen diagnostics (inline styles only, no Tailwind) ────────────────
// Shows that JS is running, ticks once a second (proves the page is repainting),
// and prints any uncaught error so we don't need devtools to see it.
(function bootDiag() {
  const bar = document.createElement("div");
  bar.style.cssText = ("position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#111;color:#9f9;font:11px/1.4 monospace;padding:4px 8px;max-height:40vh;overflow:auto;white-space:pre-wrap;word-break:break-all");
  const status = document.createElement("div");
  const errs = document.createElement("div");
  errs.style.cssText = "color:#fca5a5";
  bar.appendChild(status);
  bar.appendChild(errs);
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(bar));
  if (document.body) document.body.appendChild(bar);
  const t0 = Date.now();
  const w: any = window;
  setInterval(() => {
    status.textContent = "boot v1.5.10-probe | js alive " + Math.round((Date.now() - t0) / 1000) + "s | tauri=" + String(w.__TAURI__ !== undefined) + " internals=" + String(w.__TAURI_INTERNALS__ !== undefined) + " | " + location.protocol + "//" + location.host + location.hash;
  }, 1000);
  let lastEv = "none";
  ["focusin","keydown","input"].forEach((t) => document.addEventListener(t, (e: any) => { lastEv = t + ":" + (e.target?.id || e.target?.tagName || "?") + "@" + (Date.now() - t0) + "ms"; }, true));
  setInterval(() => { status.textContent += " | last=" + lastEv; }, 1000);
  let down = "none";
  document.addEventListener("mousedown", (e: MouseEvent) => { const d = (x: any) => (x?.id || x?.tagName || "?") + "." + String(x?.className?.baseVal ?? x?.className ?? "").slice(0, 25); down = e.clientX + "," + e.clientY + " trusted=" + e.isTrusted + " stack=[" + document.elementsFromPoint(e.clientX, e.clientY).slice(0, 4).map(d).join(" > ") + "]"; }, true);
  setInterval(() => { status.textContent += " | inner=" + innerWidth + "x" + innerHeight + " dpr=" + devicePixelRatio + " down=" + down; }, 1000);
  setInterval(() => {
    const pw: any = document.getElementById("pw");
    let probe = "pw=none";
    if (pw) {
      const r = pw.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const el: any = document.elementFromPoint(cx, cy);
      probe = "pwCenter=" + Math.round(cx) + "," + Math.round(cy) + " topAtPw=" + (el ? (el.id || el.tagName) : "null");
    }
    const a: any = document.activeElement;
    status.textContent += " | " + probe + " active=" + (a?.id || a?.tagName) + " win=" + outerWidth + "x" + outerHeight + "@" + screenX + "," + screenY;
  }, 1000);
  const add = (m: string) => { errs.textContent += m + "\n"; };
  window.addEventListener("error", (e) => add("ERROR: " + (e.message || e.type) + " @" + (e.filename || "") + ":" + (e.lineno || "")));
  window.addEventListener("unhandledrejection", (e: any) => add("REJECTION: " + (e.reason?.message ?? String(e.reason))));
  const origErr = console.error;
  console.error = (...a: any[]) => { add("console.error: " + a.map((x) => (x?.message ?? String(x))).join(" ")); origErr.apply(console, a); };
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
  scrollRestoration: true,
  defaultPreloadStaleTime: 0,
  defaultPreload: "intent",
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
