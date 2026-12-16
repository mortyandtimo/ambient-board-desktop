/* Ambient Board v4.3 — Unified Modeless Floating Window Z-Order & Active Focus Stack
 * Ensures clicking or focusing ANY open floating window (#settings-win, #shortcuts-win,
 * #card-settings-win, #studio-win) immediately brings it above all sibling floating windows,
 * highlights only the topmost window (.is-front), and makes Escape close the topmost first.
 */
(function () {
  "use strict";

  const SEL = "#settings-win,[data-settings-win],#studio-win,#shortcuts-win,#card-settings-win";
  const INTERACTIVE_SEL = "#settings-win,[data-settings-win],#studio-win,#shortcuts-win,#card-settings-win,dialog[open],.menu:not([hidden])";
  const BASE_Z = 20;
  const hitBridge = typeof window.__ambientClaimHitTestBridge === "function" ? window.__ambientClaimHitTestBridge() : null;
  let order = [];
  let pointerCaptured = false;
  let lastPayloadSig = "";
  let syncRaf = 0;

  function collectInteractivePayload() {
    const rects = [];
    document.querySelectorAll(INTERACTIVE_SEL).forEach((el) => {
      if (!el || !el.isConnected || el.hidden) return;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      const r = el.getBoundingClientRect();
      if (r.width >= 2 && r.height >= 2) {
        rects.push([
          Math.round(r.left * 10) / 10,
          Math.round(r.top * 10) / 10,
          Math.round(r.right * 10) / 10,
          Math.round(r.bottom * 10) / 10,
        ]);
      }
    });
    return {
      vw: Math.max(1, Math.round(innerWidth * 10) / 10),
      vh: Math.max(1, Math.round(innerHeight * 10) / 10),
      captured: pointerCaptured,
      rects,
    };
  }

  function syncInteractiveRectsNow() {
    if (syncRaf) {
      cancelAnimationFrame(syncRaf);
      syncRaf = 0;
    }
    const payload = collectInteractivePayload();
    if (!hitBridge) return payload;
    const sig = JSON.stringify(payload);
    if (sig !== lastPayloadSig) {
      lastPayloadSig = sig;
      hitBridge.setInteractiveRects(payload);
    }
    return payload;
  }

  function scheduleInteractiveSync() {
    if (syncRaf) return;
    syncRaf = requestAnimationFrame(() => {
      syncRaf = 0;
      syncInteractiveRectsNow();
    });
  }

  function resolveEl(elOrId) {
    if (!elOrId) return null;
    return typeof elOrId === "string" ? document.getElementById(elOrId) : elOrId;
  }

  function sync() {
    order = order.filter((el) => el && el.isConnected && !el.hidden);
    const all = document.querySelectorAll(SEL);
    all.forEach((el) => {
      if (!el.hidden) {
        if (!order.includes(el)) order.push(el);
      } else {
        el.classList.remove("is-front");
      }
    });
    for (let i = 0; i < order.length; i++) {
      const el = order[i];
      el.style.zIndex = String(BASE_Z + i);
      el.classList.toggle("is-front", i === order.length - 1);
    }
    scheduleInteractiveSync();
  }

  function bringToFront(elOrId) {
    const el = resolveEl(elOrId);
    if (!el || el.hidden) {
      sync();
      return;
    }
    order = order.filter((x) => x !== el);
    order.push(el);
    sync();
  }

  function notifyClosed(elOrId) {
    const el = resolveEl(elOrId);
    if (el) {
      order = order.filter((x) => x !== el);
      el.classList.remove("is-front");
    }
    sync();
  }

  function topmost() {
    sync();
    return order.length ? order[order.length - 1] : null;
  }

  function closeTopmost() {
    const top = topmost();
    if (!top) return false;
    if (top.id === "settings-win" || top.hasAttribute("data-settings-win")) {
      if (window.SettingsPanel) SettingsPanel.close();
      else top.hidden = true;
    } else if (top.id === "shortcuts-win") {
      if (window.ShortcutsWindow) ShortcutsWindow.close();
      else top.hidden = true;
    } else if (top.id === "card-settings-win") {
      if (window.CardSettingsWindow) CardSettingsWindow.close();
      else top.hidden = true;
    } else if (top.id === "studio-win") {
      if (window.WidgetStudio) WidgetStudio.close();
      else top.hidden = true;
    } else {
      top.hidden = true;
    }
    sync();
    return true;
  }

  // Capture-phase listeners ensure clicking anywhere inside a background floating window
  // (including resizers or controls that stop propagation) immediately raises it to front,
  // and keeps native click-through disengaged while dragging/interacting inside settings UI.
  document.addEventListener(
    "pointerdown",
    (e) => {
      const win = e.target && e.target.closest ? e.target.closest(SEL) : null;
      if (win && !win.hidden) bringToFront(win);
      const hitUi = e.target && e.target.closest ? e.target.closest(INTERACTIVE_SEL) : null;
      if (hitUi && !hitUi.hidden) {
        pointerCaptured = true;
        syncInteractiveRectsNow();
      }
    },
    true,
  );

  const releaseCapture = () => {
    if (!pointerCaptured) return;
    pointerCaptured = false;
    syncInteractiveRectsNow();
  };
  window.addEventListener("pointerup", releaseCapture, true);
  window.addEventListener("pointercancel", releaseCapture, true);
  window.addEventListener("blur", releaseCapture);
  window.addEventListener("resize", scheduleInteractiveSync);

  if (typeof MutationObserver === "function" && document.body) {
    const mo = new MutationObserver(scheduleInteractiveSync);
    mo.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden", "open", "style", "class"],
    });
  }

  document.addEventListener(
    "focusin",
    (e) => {
      const win = e.target && e.target.closest ? e.target.closest(SEL) : null;
      if (win && !win.hidden) bringToFront(win);
    },
    true,
  );

  window.WindowStack = {
    bringToFront,
    notifyClosed,
    topmost,
    closeTopmost,
    sync,
    getInteractiveRects: collectInteractivePayload,
    syncInteractiveRectsNow,
  };
})();
