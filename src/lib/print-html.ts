/**
 * Print an HTML document without window.open().
 *
 * window.open("", "_blank") returns null inside the Tauri desktop webview, so
 * the old "open a window, document.write, print" approach silently did nothing
 * in the desktop app. A hidden same-document iframe works in browsers, the
 * Windows WebView2 desktop app and Android alike.
 */
export function printHtml(html: string): void {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  Object.assign(iframe.style, {
    position: "fixed", right: "0", bottom: "0",
    width: "0", height: "0", border: "0", visibility: "hidden",
  });
  document.body.appendChild(iframe);

  const cleanup = () => setTimeout(() => iframe.remove(), 1000);
  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) { iframe.remove(); return; }

  doc.open();
  doc.write(html);
  doc.close();

  const go = () => {
    try {
      iframe.contentWindow!.focus();
      iframe.contentWindow!.addEventListener("afterprint", cleanup, { once: true });
      iframe.contentWindow!.print();
    } finally {
      // Fallback in case afterprint never fires.
      setTimeout(() => iframe.remove(), 60000);
    }
  };
  // Let images (school logo) load before printing.
  const imgs = Array.from(doc.images);
  if (imgs.every((i) => i.complete)) go();
  else {
    let left = imgs.filter((i) => !i.complete).length;
    const done = () => { if (--left <= 0) go(); };
    imgs.filter((i) => !i.complete).forEach((i) => { i.onload = done; i.onerror = done; });
    setTimeout(go, 3000);
  }
}
