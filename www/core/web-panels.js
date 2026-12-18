/* Windowed WebViews sit above DOM paint. Hide them under overlapping HTML controls. */
(function () {
  "use strict";
  const views = new Map();
  let frame = 0, observing = false;
  const selectors = "dialog[open],#menu:not([hidden]),#settings-win,[data-settings-win],#studio-win,#shortcuts-win,#card-settings-win,#sel-bar:not([hidden]),#hud-pill:not([hidden]),#notice:not([hidden])";
  const overlaps = (r, b) => b.width && b.height && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
  function sync() {
    frame = 0;
    const covers = Array.from(document.querySelectorAll(selectors), (el) => el.getBoundingClientRect());
    const hide = Desk.areCardsHidden() || Desk.shellConfig().clickThrough ||
      document.hidden || !!document.querySelector("#viewport[data-gesture],.surface-card.moving");
    for (const view of views.values()) {
      const r = view.el.getBoundingClientRect();
      const visible = !hide && r.width > 2 && r.height > 2 && r.left < innerWidth && r.top < innerHeight &&
        r.right > 0 && r.bottom > 0 && !covers.some((b) => overlaps(r, b));
      const next = { visible, left: r.left / innerWidth, right: r.right / innerWidth,
        top: r.top / innerHeight, bottom: r.bottom / innerHeight };
      const sig = JSON.stringify(next);
      if (sig === view.last) continue;
      view.last = sig;
      view.send(next);
    }
  }
  function schedule() {
    if (!frame && views.size) frame = requestAnimationFrame(sync);
  }
  const sizes = new ResizeObserver(schedule);
  const changes = new MutationObserver(schedule);
  function observe(active) {
    if (observing === active) return;
    observing = active;
    if (active) {
      changes.observe(document.body, { attributes: true, childList: true, subtree: true,
        attributeFilter: ["hidden", "style", "open", "class", "data-gesture"] });
    } else {
      sizes.disconnect();
      changes.disconnect();
    }
    for (const event of ["resize", "animationend", "transitionend", "visibilitychange"]) {
      window[active ? "addEventListener" : "removeEventListener"](event, schedule, true);
    }
  }
  function mount(bridge, pluginId, el, href, signal, error) {
    const url = new URL(href);
    if (url.protocol !== "https:" || url.username || url.password || url.href.length > 4096 ||
        url.hostname.includes("ambient.local")) throw Error("仅支持外部 HTTPS 地址");
    if (!bridge?.syncPanel) return false;
    if (signal.aborted || !el.isConnected) return false;
    const panelId = crypto.randomUUID();
    const send = (data) => bridge.syncPanel({ pluginId, panelId, url: url.href, ...data });
    const dispose = () => {
      if (!views.delete(panelId)) return;
      sizes.unobserve(el);
      send({ close: true });
      if (!views.size) observe(false);
    };
    views.set(panelId, { el, send, error: () => { dispose(); error?.(); } });
    signal.addEventListener("abort", dispose, { once: true });
    bridge.onPanelError((id) => views.get(id)?.error());
    sizes.observe(el);
    observe(true);
    schedule();
    return dispose;
  }
  window.AmbientWebPanels = { mount };
})();
