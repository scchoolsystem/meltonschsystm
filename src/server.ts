import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type Env = Record<string, string>;

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => ((m as { default?: ServerEntry }).default ?? (m as unknown as ServerEntry)),
    );
  }
  return serverEntryPromise;
}

function brandedErrorResponse(): Response {
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isCatastrophicSsrErrorBody(body: string, responseStatus: number): boolean {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return false;
  }
  if (!payload || Array.isArray(payload) || typeof payload !== "object") return false;
  const fields = payload as Record<string, unknown>;
  const expectedKeys = new Set(["message", "status", "unhandled"]);
  if (!Object.keys(fields).every((key) => expectedKeys.has(key))) return false;
  return (
    fields.unhandled === true &&
    fields.message === "HTTPError" &&
    (fields.status === undefined || fields.status === responseStatus)
  );
}

async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;
  const body = await response.clone().text();
  if (!isCatastrophicSsrErrorBody(body, response.status)) return response;
  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return brandedErrorResponse();
}

// Strip Cloudflare challenge scripts injected into HTML responses.
// These break React hydration by blocking script execution.
async function stripCfChallengeScripts(response: Response): Promise<Response> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html")) return response;
  let html = await response.text();

  // Remove CF Browser Integrity Check iframe injection (breaks React hydration)
  html = html.replace(/<script>\(function\(\)\{function c\(\)\{var b=a\.contentDocument[\s\S]*?challenge-platform[\s\S]*?\}\)\(\);<\/script>/g, "");

  // Ensure the TanStack entry module script is always present.
  // The $_TSR bootstrap sometimes fails to inject it on subdomain requests.
  const entryMatch = html.match(/["'](\/assets\/index-[^"']+\.js)["']/);
  if (entryMatch && !html.includes('<script type="module" src="' + entryMatch[1])) {
    html = html.replace("</body>", `<script type="module" src="${entryMatch[1]}"></script></body>`);
  }

  return new Response(html, {
    status: response.status,
    headers: response.headers,
  });
}

// ─────────────────────────────────────────────────────────────────────────
// Release download redirect.
//
// The repo is now PUBLIC, so GitHub's release assets are reachable directly
// by anonymous visitors — no server-side proxy or token is required for
// this to work. The Worker just resolves which asset is "latest" and 302s
// the visitor straight to GitHub's CDN (browser_download_url).
//
// The repo is public and unauthenticated, so no GitHub token or secret is
// used at all here anymore — one less thing that can silently expire and
// break this route. If GitHub's public 60 req/hr-per-IP limit is ever hit
// (very unlikely for a low-traffic download link), see the KV-cache note
// at the bottom of this function for how to eliminate that too.
// ─────────────────────────────────────────────────────────────────────────

const RELEASES_GITHUB_REPO = "scchoolsystem/meltonschsystm";

type GithubAsset = { name: string; browser_download_url: string };
type GithubRelease = { assets: GithubAsset[] };

type ReleaseKind = "android" | "windows" | "linux" | "linux-deb" | "linux-rpm";

function pickReleaseAsset(assets: GithubAsset[], kind: ReleaseKind): GithubAsset | undefined {
  if (kind === "android") {
    return assets.find((a) => /\.apk$/i.test(a.name));
  }
  if (kind === "linux") {
    // Default Linux download: AppImage (runs on any distro), then .deb, then .rpm.
    return (
      assets.find((a) => /\.appimage$/i.test(a.name)) ??
      assets.find((a) => /\.deb$/i.test(a.name)) ??
      assets.find((a) => /\.rpm$/i.test(a.name))
    );
  }
  if (kind === "linux-deb") return assets.find((a) => /\.deb$/i.test(a.name));
  if (kind === "linux-rpm") return assets.find((a) => /\.rpm$/i.test(a.name));
  return (
    assets.find((a) => /setup\.exe$/i.test(a.name)) ??
    assets.find((a) => /\.exe$/i.test(a.name)) ??
    assets.find((a) => /\.msi$/i.test(a.name))
  );
}

async function handleReleaseDownload(kind: ReleaseKind, _env: Env): Promise<Response> {
  const githubHeaders: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "smartdev-erp-release-proxy",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  const releaseRes = await fetch(
    `https://api.github.com/repos/${RELEASES_GITHUB_REPO}/releases/latest`,
    { headers: githubHeaders },
  );
  if (!releaseRes.ok) {
    const body = await releaseRes.text().catch(() => "");
    console.error(`GitHub releases lookup failed: ${releaseRes.status} ${releaseRes.statusText} — ${body}`);
    // GitHub's unauthenticated limit is 60 req/hr shared across the
    // Worker's whole egress IP range. If this route gets busy enough to
    // hit that in practice, add a KV cache here: cache the resolved
    // browser_download_url for ~10 min so most requests never call
    // GitHub at all. Not needed at current traffic levels.
    return new Response("Could not find the latest release.", { status: 502 });
  }
  const release = (await releaseRes.json()) as GithubRelease;
  const asset = pickReleaseAsset(release.assets ?? [], kind);
  if (!asset) {
    console.error(`No matching ${kind} asset in latest release. Assets: ${JSON.stringify(release.assets?.map((a) => a.name))}`);
    return new Response("Release asset not found.", { status: 404 });
  }

  // Public repo: browser_download_url is directly fetchable by anyone,
  // no auth needed. Redirect the visitor straight to GitHub's CDN instead
  // of streaming bytes through the Worker (faster, less Worker CPU/egress).
  return Response.redirect(asset.browser_download_url, 302);
}

const worker = {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    // Bridge Cloudflare Worker vars/secrets into process.env so that
    // process.env.SUPABASE_URL etc. work in SSR code.
    if (env && typeof env === "object") {
      for (const [key, value] of Object.entries(env as Env)) {
        if (typeof value === "string") {
          process.env[key] = value;
        }
      }
    }

    const url = new URL(request.url);
    if (url.pathname === "/dl/android") {
      return handleReleaseDownload("android", env as Env);
    }
    if (url.pathname === "/dl/windows") {
      return handleReleaseDownload("windows", env as Env);
    }
    if (url.pathname === "/dl/linux") {
      return handleReleaseDownload("linux", env as Env);
    }
    if (url.pathname === "/dl/linux-deb") {
      return handleReleaseDownload("linux-deb", env as Env);
    }
    if (url.pathname === "/dl/linux-rpm") {
      return handleReleaseDownload("linux-rpm", env as Env);
    }

    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return await stripCfChallengeScripts(normalized);
    } catch (error) {
      console.error(error);
      return brandedErrorResponse();
    }
  },
};

// ─────────────────────────────────────────────────────────────────────────
// CORS for the Tauri desktop app. The desktop bundle is served from
// tauri://localhost (or http(s)://tauri.localhost on Windows) and calls the
// server functions / API routes here. Auth is a Bearer token (not cookies),
// and only these exact origins are allowed.
// ─────────────────────────────────────────────────────────────────────────
const DESKTOP_ORIGINS = new Set([
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
]);
const CORS_PATHS = /^\/(_serverFn|api|lovable|email)\//;

function corsHeadersFor(request: Request): Record<string, string> | null {
  const origin = request.headers.get("origin");
  if (!origin || !DESKTOP_ORIGINS.has(origin)) return null;
  if (!CORS_PATHS.test(new URL(request.url).pathname)) return null;
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers":
      request.headers.get("access-control-request-headers") ??
      "authorization, content-type, accept, x-tsr-serverfn",
    "access-control-expose-headers": "x-tss-serialized, x-tss-raw, x-tss-context, content-type",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const cors = corsHeadersFor(request);
    if (cors && request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    const response = await worker.fetch(request, env, ctx);
    if (!cors) return response;
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
