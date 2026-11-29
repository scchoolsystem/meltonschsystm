import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  HeadContent,
  Scripts,
  Link,
  useRouter,
} from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { AuthProvider } from "@/hooks/use-auth";
import { ThemeProvider } from "@/hooks/use-theme";
import { TenantProvider } from "@/hooks/use-tenant";
import { Toaster } from "@/components/ui/sonner";
import { reportError } from "@/lib/report-error";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <img src="/favicon.ico" alt="Logo" className="mx-auto mb-6 h-16 w-16" />
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Page not found</h2>
        <div className="mt-6">
          <Link to="/" className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  reportError(error, { source: "client", code: "ROUTE_ERROR_BOUNDARY" });
  const router = useRouter();
  // A stale tab after a deploy points at old hashed chunks that no longer
  // exist; retrying the router can never fix that — only a full reload can.
  const isStaleChunk = /dynamically imported module|Importing a module script failed|Loading chunk|error loading dynamically/i.test(error?.message ?? "");
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <img src="/favicon.ico" alt="Logo" className="mx-auto mb-6 h-16 w-16" />
        <h1 className="text-xl font-semibold">{isStaleChunk ? "A new version is available" : "This page didn't load"}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isStaleChunk ? "SmartDev was just updated. Reload to continue." : error.message}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <button
            onClick={() => { if (isStaleChunk) { window.location.reload(); return; } router.invalidate(); reset(); }}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >{isStaleChunk ? "Reload" : "Try again"}</button>
          <a href="/" className="rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent">Home</a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Smartdev ERP — School Management System" },
      { name: "description", content: "SmartDev ERP: all-in-one school management for Kenya — academics, fees & M-Pesa, boarding, transport, clinic, library, security, live classes & parent portals." },
      { property: "og:title", content: "Smartdev ERP — School Management System" },
      { name: "twitter:title", content: "Smartdev ERP — School Management System" },
      { property: "og:description", content: "SmartDev ERP: all-in-one school management for Kenya — academics, fees & M-Pesa, boarding, transport, clinic, library, security, live classes & parent portals." },
      { name: "twitter:description", content: "SmartDev ERP: all-in-one school management for Kenya — academics, fees & M-Pesa, boarding, transport, clinic, library, security, live classes & parent portals." },
      { property: "og:image", content: "https://smartdev.co.ke/images/teacher.png" },
      { name: "twitter:image", content: "https://smartdev.co.ke/images/teacher.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "shortcut icon", href: "/favicon.ico" },
      { rel: "stylesheet", href: appCss },
      {
        rel: "stylesheet",
        href: "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css",
        crossOrigin: "anonymous",
        referrerPolicy: "no-referrer",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  // Desktop SPA renders into <div id="root">: no <html>/<head>/<body> shell there. Rendering it
  // nested a document shell inside the div and hoisted a CSP-blocked cdnjs stylesheet.
  if (typeof window !== "undefined" && (window as any).__SD_SPA__) return <>{children}</>;
  return (
    <html lang="en">
      <head><HeadContent /></head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TenantProvider>
          <AuthProvider>
            <Outlet />
            <Toaster richColors position="top-right" />
          </AuthProvider>
        </TenantProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
