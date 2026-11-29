/**
 * Open a URL (e.g. a signed document link) in a way that also works in the
 * Tauri desktop app, where window.open(url, "_blank") does nothing.
 */
export function openExternal(url: string): void {
  const w = window as any;
  const opener = w.__TAURI__?.opener;
  if (opener?.openUrl) {
    opener.openUrl(url).catch(() => { window.location.href = url; });
    return;
  }
  const popup = window.open(url, "_blank", "noopener,noreferrer");
  if (!popup) window.location.href = url;
}
