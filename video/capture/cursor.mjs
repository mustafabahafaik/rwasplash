// A drawn mouse pointer with a click ripple, added to every page that is recorded, and smooth mouse moves.
// Only DOM calls and CSSOM styles, so it also works on pages with a strict content security policy.

export const CURSOR_SCRIPT = () => {
  if (window.top !== window) return;
  const NS = "http://www.w3.org/2000/svg";
  let host = null;
  const put = (el, style) => {
    for (const k in style) el.style.setProperty(k, style[k]);
    return el;
  };
  const mount = () => {
    if (host?.isConnected) return host;
    host = put(document.createElement("div"), { position: "fixed", left: "0", top: "0", width: "0", height: "0", "z-index": "2147483647", "pointer-events": "none" });
    host.setAttribute("aria-hidden", "true");
    const svg = put(document.createElementNS(NS, "svg"), { position: "absolute", left: "-4px", top: "-3px", width: "34px", height: "34px", overflow: "visible", filter: "drop-shadow(0 2px 3px rgb(27 22 34 / 0.35))" });
    svg.setAttribute("viewBox", "0 0 24 24");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", "M3 2 L3 19 L7.6 14.9 L10.6 21.4 L13.5 20.1 L10.6 13.8 L16.8 13.4 Z");
    path.setAttribute("fill", "#1B1622");
    path.setAttribute("stroke", "#ffffff");
    path.setAttribute("stroke-width", "1.4");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    host.append(svg);
    document.documentElement.append(host);
    return host;
  };
  const at = (x, y) => put(mount(), { transform: `translate(${x}px, ${y}px)` });
  const saved = (window.name.match(/cursor:(\d+),(\d+)/) ?? []).slice(1).map(Number);
  const start = () => at(saved[0] ?? 960, saved[1] ?? 620);
  if (document.documentElement) start();
  document.addEventListener("DOMContentLoaded", start);
  window.addEventListener("mousemove", (e) => at(e.clientX, e.clientY), { capture: true, passive: true });
  window.addEventListener(
    "mousedown",
    (e) => {
      window.name = `cursor:${e.clientX},${e.clientY}`; // survives a page change in the same tab
      for (const [delay, size, color] of [[0, 92, "#F1A6D6"], [90, 60, "#B8367F"]]) {
        const ring = put(document.createElement("div"), {
          position: "fixed", left: `${e.clientX - size / 2}px`, top: `${e.clientY - size / 2}px`, width: `${size}px`, height: `${size}px`,
          "box-sizing": "border-box", "border-radius": "50%", border: `4px solid ${color}`, background: `${color}33`, "z-index": "2147483646", "pointer-events": "none",
        });
        document.documentElement.append(ring);
        ring.animate([{ transform: "scale(0.15)", opacity: 1 }, { transform: "scale(1)", opacity: 0 }], { duration: 520, delay, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)", fill: "both" }).onfinish = () => ring.remove();
      }
    },
    { capture: true, passive: true },
  );
};

const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Mouse {
  constructor(page) {
    this.page = page;
    this.x = 960;
    this.y = 620;
  }
  /** Along a slight curve, easing in and out. */
  async to(x, y, ms = 650) {
    const { x: x0, y: y0 } = this;
    const bend = Math.min(60, Math.hypot(x - x0, y - y0) * 0.08);
    const start = performance.now();
    for (;;) {
      const p = Math.min(1, (performance.now() - start) / ms);
      const k = easeInOut(p);
      await this.page.mouse.move(x0 + (x - x0) * k, y0 + (y - y0) * k - Math.sin(Math.PI * k) * bend);
      if (p >= 1) break;
      await sleep(9);
    }
    this.x = x;
    this.y = y;
  }
  async overBox(box, ms) {
    await this.to(box.x + box.width / 2 + Math.min(12, box.width * 0.1), box.y + box.height / 2 + 4, ms);
  }
  async click() {
    await this.page.mouse.down();
    await sleep(70);
    await this.page.mouse.up();
  }
}
