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
