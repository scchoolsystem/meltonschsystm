import { createStart, createMiddleware, createCsrfMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Server functions are protected from cross-site requests. Same-origin always
// passes; the Tauri desktop app (a different origin) is allowed by exact
// Origin match only. Requests are authenticated with a Bearer token, not cookies.
const DESKTOP_ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx: any) => ctx.handlerType === "serverFn",
  secFetchSite: (value: string, ctx: any) =>
    value === "same-origin" || DESKTOP_ORIGINS.includes(ctx.request.headers.get("origin") ?? ""),
  origin: (value: string) => value === "" || DESKTOP_ORIGINS.includes(value),
} as any);

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware, csrfMiddleware],
  functionMiddleware: [attachSupabaseAuth],
}));
