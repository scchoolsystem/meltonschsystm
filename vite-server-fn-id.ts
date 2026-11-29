import { createHash } from "node:crypto";

/**
 * Stable server-function id shared by the WEB build (which registers the
 * handlers on the Worker) and the DESKTOP build (which calls them remotely).
 * Both must produce the same id for the same `export const fn = createServerFn…`.
 */
export function serverFnId(filename: string, functionName: string): string {
  const f = filename.split("?")[0].replace(/\\/g, "/");
  const i = f.lastIndexOf("/src/");
  const rel = i >= 0 ? f.slice(i + 1) : f;
  // The Start compiler passes "<name>_createServerFn_handler"; normalise so
  // the desktop plugin (which only knows the export name) matches.
  const name = functionName.replace(/_createServerFn_handler$/, "");
  return createHash("sha256").update(`sd:${rel}--${name}`).digest("hex");
}
