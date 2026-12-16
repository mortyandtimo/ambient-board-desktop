/* Ambient Board v3.2 — Unified Single-Owner Input Dispatcher
 * Guarantees at most ONE active gesture owner per pointer session across:
 *   - Empty-space LMB drag: marquee box-select (default), pan, or none (customizable)
 *   - Alt+LMB / Middle-button drag: canvas pan without selecting, clicking, autoscroll, or Alt menu
 *   - Card drag/resize & widget interactive control isolation
 *   - Independent two-finger touch pinch/pan
 *   - Wheel routing: Ctrl+Wheel zooms at cursor; plain wheel scrolls card content, does NOT pan canvas by default
 *   - Clean abort on window blur, pointercancel, and Escape
 */
(function () {
  "use strict";

  const D = Desk;
  const P = Plane;
  const B = InputBindings;
  const viewport = document.getElementById("viewport");

  const UI_CHROME = "#menu,.menu.submenu,#sel-bar,#hud-pill,#settings-win,#studio-win,#shortcuts-win,#card-settings-win,dialog";
  const TEXT_INPUT = "input,textarea,select,[contenteditable]";
  const WIDGET_CONTROL = "button,a,input,textarea,select,label,[contenteditable],[data-do],[data-ui-action]";
  const TOGGLE_TYPES = new Set(["quiet", "sound", "night"]);

  let gesture = null;
  let spaceHeld = false;
  let altConsumed = false;
  let suppressClickUntil = 0;

  // Touch multi-pointer tracker (independent from mouse gestures)
  const touches = new Map();
  let pinch = null;

  function cardOf(el) {
    const art = el && el.closest ? el.closest(".surface-card") : null;
    return art ? D.surfaces.get(art.dataset.surfaceId) : null;
  }

  function setGestureAttr(mode) {
    if (mode) viewport.dataset.gesture = mode;
    else delete viewport.dataset.gesture;
  }

  function suppressNextClicks(ms = 160) {
    suppressClickUntil = Math.max(suppressClickUntil, Date.now() + ms);
  }

  function abortGesture() {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    setGestureAttr("");
    if (g.type === "marquee" && window.Selection) {
      Selection.hideMarquee();
    } else if ((g.type === "card-drag" || g.type === "card-resize") && window.CardPointer) {
      CardPointer.endGesture(g.state, { pointerId: g.pointerId }, true);
    }
    try {
      if (g.captureEl && g.pointerId != null) g.captureEl.releasePointerCapture(g.pointerId);
    } catch {}
  }

  // Block browser middle-button autoscroll circle cleanly
  viewport.addEventListener(
    "mousedown",
    (e) => {
      if (e.button === 1 && B.get().middleDrag === "pan" && !e.target.closest(UI_CHROME)) {
        e.preventDefault();
      }
    },
    true,
  );

  viewport.addEventListener(
    "auxclick",
    (e) => {
      if (e.button === 1 && !e.target.closest(UI_CHROME)) {
        if (B.get().middleDrag === "pan" || Date.now() < suppressClickUntil) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      }
    },
    true,
  );

  document.addEventListener(
    "click",
    (e) => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );

  function startPinchIfReady() {
    if (touches.size < 2) {
      pinch = null;
      return;
    }
    abortGesture();
    const pts = [...touches.values()];
    const a = pts[0], b = pts[1];
    pinch = {
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
      dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
      scale: P.scale(),
    };
  }

  // Single capture-phase pointerdown arbiter on #viewport
  viewport.addEventListener(
    "pointerdown",
    (e) => {
      if (e.target.closest(UI_CHROME)) return;

      // Touch path (independent two-finger pinch/pan + 1-finger card drag/long-press)
      if (e.pointerType === "touch") {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size >= 2) {
          startPinchIfReady();
          return;
        }
        const s = cardOf(e.target);
        if (s && !e.target.closest(TEXT_INPUT)) {
          const resize = e.target.closest("[data-resize]")?.dataset.resize || null;
          const st = CardPointer.beginGesture(e, s, resize, false, B.get());
          if (st) gesture = { type: resize ? "card-resize" : "card-drag", pointerId: e.pointerId, state: st };
        } else if (!s) {
          gesture = {
            type: "pan",
            pointerId: e.pointerId,
            sx: e.clientX,
            sy: e.clientY,
            lx: e.clientX,
            ly: e.clientY,
            moved: false,
            clearOnTap: true,
          };
        }
        return;
      }

      if (gesture) return;
      const cfg = B.get();

      // 1. Canvas pan: Middle drag OR Pan-Modifier + LMB (default Alt+Left)
      const isMiddlePan = e.button === 1 && cfg.middleDrag === "pan";
      const isModPan = e.button === 0 && B.matchesPanModDrag(e, cfg.panModifierDrag, spaceHeld);
      if (isMiddlePan || isModPan) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.altKey) altConsumed = true;
        gesture = {
          type: "pan",
          pointerId: e.pointerId,
          sx: e.clientX,
          sy: e.clientY,
          lx: e.clientX,
          ly: e.clientY,
          moved: false,
          captureEl: viewport,
        };
        setGestureAttr("pan");
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {}
        return;
      }

      if (e.button !== 0) return;

      // 2. Card hit test
      const s = cardOf(e.target);
      if (s) {
        const resize = e.target.closest("[data-resize]")?.dataset.resize || null;
        if (!resize) {
          if (e.target.closest(TEXT_INPUT)) {
            if (window.Selection && Selection.size()) Selection.clear();
            return;
          }
          const hitControl = e.target.closest(WIDGET_CONTROL);
          const isToggle = !!(hitControl && hitControl.matches("button.toggle") && TOGGLE_TYPES.has(s.local));
          if (hitControl && !isToggle) {
            if (window.Selection && Selection.size()) Selection.clear();
            return;
          }
          const st = CardPointer.beginGesture(e, s, null, isToggle, cfg);
          if (st) {
            gesture = { type: "card-drag", pointerId: e.pointerId, state: st };
          }
          return;
        }
        const st = CardPointer.beginGesture(e, s, resize, false, cfg);
        if (st) gesture = { type: "card-resize", pointerId: e.pointerId, state: st };
        return;
      }

      // 3. Empty desktop canvas LMB drag
      const action = cfg.emptyLeftDrag || "select";
      if (action === "select" || e.shiftKey) {
        e.preventDefault();
        gesture = {
          type: "marquee",
          pointerId: e.pointerId,
          sx: e.clientX,
          sy: e.clientY,
          moved: false,
          shift: e.shiftKey,
          base: e.shiftKey && window.Selection ? new Set(Selection.ids()) : new Set(),
          captureEl: viewport,
        };
        setGestureAttr("marquee");
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {}
      } else if (action === "pan") {
        e.preventDefault();
        gesture = {
          type: "pan",
          pointerId: e.pointerId,
          sx: e.clientX,
          sy: e.clientY,
          lx: e.clientX,
          ly: e.clientY,
          moved: false,
          clearOnTap: !e.shiftKey,
          captureEl: viewport,
        };
        setGestureAttr("pan");
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {}
      } else {
        gesture = { type: "empty-click", pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
      }
    },
    true,
  );

  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" && touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size >= 2) {
        const pts = [...touches.values()];
        const a = pts[0], b = pts[1];
        const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
        const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        P.panByScreen(midX - pinch.midX, midY - pinch.midY);
        P.zoom(pinch.scale * (dist / pinch.dist), midX, midY);
        pinch.midX = midX;
        pinch.midY = midY;
        return;
      }
    }

    if (!gesture || gesture.pointerId !== e.pointerId) return;

    if (gesture.type === "pan") {
      const dx = e.clientX - gesture.lx;
      const dy = e.clientY - gesture.ly;
      gesture.lx = e.clientX;
      gesture.ly = e.clientY;
      if (!gesture.moved && Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy) >= 3) {
        gesture.moved = true;
      }
      if (gesture.moved) P.panByScreen(dx, dy);
      return;
    }

    if (gesture.type === "marquee") {
      const dist = Math.hypot(e.clientX - gesture.sx, e.clientY - gesture.sy);
      if (dist >= 3) gesture.moved = true;
      if (gesture.moved && window.Selection) {
        Selection.updateMarquee(gesture.sx, gesture.sy, e.clientX, e.clientY, gesture.base);
      }
      return;
    }

    if (gesture.type === "card-drag" || gesture.type === "card-resize") {
      CardPointer.moveGesture(gesture.state, e, B.get());
    }
  });

  function finishPointer(e, cancel = false) {
    if (e.pointerType === "touch") {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
    }
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    const g = gesture;
    gesture = null;
    setGestureAttr("");
    try {
      if (g.captureEl) g.captureEl.releasePointerCapture(e.pointerId);
    } catch {}

    if (g.type === "pan") {
      if (g.moved) suppressNextClicks(160);
      else if (!cancel && g.clearOnTap && window.Selection) Selection.clear();
      return;
    }
    if (g.type === "marquee") {
      if (window.Selection) Selection.hideMarquee();
      if (!cancel && !g.moved && !g.shift && window.Selection) Selection.clear();
      return;
    }
    if (g.type === "empty-click") {
      if (!cancel && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 5 && window.Selection) {
        Selection.clear();
      }
      return;
    }
    if (g.type === "card-drag" || g.type === "card-resize") {
      const didMove = CardPointer.endGesture(g.state, e, cancel);
      if (didMove) suppressNextClicks(140);
    }
  }

  document.addEventListener("pointerup", (e) => finishPointer(e, false));
  document.addEventListener("pointercancel", (e) => finishPointer(e, true));
  window.addEventListener("blur", () => {
    spaceHeld = false;
    altConsumed = false;
    touches.clear();
    pinch = null;
    abortGesture();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) abortGesture();
  });

  // Unified Wheel Routing
  viewport.addEventListener(
    "wheel",
    (e) => {
      if (e.target.closest(UI_CHROME)) return;
      const cfg = B.get();
      if (B.matchesModKey(e, cfg.zoomWheelModifier)) {
        e.preventDefault();
        P.zoom(P.scale() * Math.exp(-e.deltaY * 0.006), e.clientX, e.clientY);
        return;
      }
      const scroll = e.target.closest("textarea,.scrollable,.external .surface-body,.widget-scroll");
      if (
        scroll &&
        scroll.scrollHeight > scroll.clientHeight + 1 &&
        (e.deltaY > 0 ? scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight - 1 : scroll.scrollTop > 0)
      ) {
        return;
      }
      e.preventDefault();
      if (cfg.wheelAction === "pan") {
        const n = e.deltaMode === 1 ? 18 : 1;
        P.panByScreen(-(e.shiftKey ? e.deltaY : e.deltaX) * n, (e.shiftKey ? 0 : -e.deltaY) * n);
      } else if (cfg.wheelAction === "zoom") {
        P.zoom(P.scale() * Math.exp(-e.deltaY * 0.006), e.clientX, e.clientY);
      }
      // When wheelAction === "none" (default): canvas stays stationary!
    },
    { passive: false },
  );

  // Unified Keyboard Shortcuts & Windows Alt-Menu Prevention
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !e.target.closest(TEXT_INPUT)) {
      spaceHeld = true;
    }
    const panel = document.getElementById("panel");
    const settingsWin = document.getElementById("settings-win");
    const studioWin = document.getElementById("studio-win");
    const shortcutsWin = document.getElementById("shortcuts-win");
    const cardSettingsWin = document.getElementById("card-settings-win");
    const menuEl = document.getElementById("menu");
    if (e.key === "Escape") {
      if (gesture) {
        e.preventDefault();
        abortGesture();
        return;
      }
      if (window.WindowStack && WindowStack.closeTopmost()) {
        return;
      }
      if (shortcutsWin && !shortcutsWin.hidden) {
        if (window.ShortcutsWindow) ShortcutsWindow.close();
        else shortcutsWin.hidden = true;
        return;
      }
      if (cardSettingsWin && !cardSettingsWin.hidden) {
        if (window.CardSettingsWindow) CardSettingsWindow.close();
        else cardSettingsWin.hidden = true;
        return;
      }
      if (studioWin && !studioWin.hidden) {
        if (window.WidgetStudio) WidgetStudio.close();
        else studioWin.hidden = true;
        return;
      }
      if (settingsWin && !settingsWin.hidden) {
        if (window.SettingsPanel) SettingsPanel.close();
        return;
      }
      if (menuEl && !menuEl.hidden) return;
      if (panel && panel.open) return;
      if (e.target.closest(TEXT_INPUT)) return;
      if (D.areCardsHidden()) {
        D.toggleCardsHidden(false);
        return;
      }
      if (window.Selection && Selection.size() > 0) {
        Selection.clear();
        return;
      }
      D.dismissSurface();
      return;
    }

    if (
      (panel && panel.open) ||
      (settingsWin && !settingsWin.hidden) ||
      (studioWin && !studioWin.hidden) ||
      (shortcutsWin && !shortcutsWin.hidden) ||
      (cardSettingsWin && !cardSettingsWin.hidden)
    ) return;
    if (menuEl && !menuEl.hidden) return;
    if (e.target.closest(TEXT_INPUT)) return;

    const cfg = B.get();
    if (B.matchesKeyCombo(e, cfg.shortcutSettings)) {
      e.preventDefault();
      D.api.runCommand("desk.settings");
      return;
    }
    if (B.matchesKeyCombo(e, cfg.shortcutShortcuts)) {
      e.preventDefault();
      D.api.runCommand("desk.shortcuts");
      return;
    }
    if (B.matchesKeyCombo(e, cfg.shortcutUndo)) {
      if (window.BoardHistory && BoardHistory.canUndo()) {
        e.preventDefault();
        D.api.runCommand("desk.undo");
      }
      return;
    }
    if (B.matchesKeyCombo(e, cfg.shortcutRedo) || ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "z")) {
      if (window.BoardHistory && BoardHistory.canRedo()) {
        e.preventDefault();
        D.api.runCommand("desk.redo");
      }
      return;
    }
    if (B.matchesKeyCombo(e, cfg.shortcutUngroup)) {
      e.preventDefault();
      D.api.runCommand("desk.ungroup");
      return;
    }
    if (B.matchesKeyCombo(e, cfg.shortcutGroup)) {
      e.preventDefault();
      D.api.runCommand("desk.group");
      return;
    }
    if (B.matchesKeyCombo(e, cfg.shortcutDelete) && window.Selection && Selection.size() > 0) {
      e.preventDefault();
      D.api.runCommand("desk.deleteSelected");
      return;
    }
    if (B.matchesKeyCombo(e, cfg.shortcutResetZoom)) {
      e.preventDefault();
      D.api.runCommand("desk.resetZoom");
      return;
    }
    if (B.matchesKeyCombo(e, cfg.shortcutFitAll)) {
      e.preventDefault();
      D.api.runCommand("desk.fitAll");
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === "+" || e.key === "=") P.zoom(P.scale() * 1.2);
      else if (e.key === "-") P.zoom(P.scale() / 1.2);
    }
  });

  document.addEventListener("keyup", (e) => {
    if (e.code === "Space") spaceHeld = false;
    if (e.key === "Alt" && altConsumed) {
      e.preventDefault();
      altConsumed = false;
    }
  });

  // Shared command registry used by both keyboard shortcuts and AmbientSDK.v1.commands
  const builtinCommands = [
    { id: "desk.settings", label: "打开设置", run: () => window.SettingsPanel && SettingsPanel.open() },
    { id: "desk.shortcuts", label: "打开快捷键设置", run: () => window.ShortcutsWindow && ShortcutsWindow.open() },
    { id: "desk.undo", label: "撤销上一步", run: () => window.BoardHistory && BoardHistory.undo() },
    { id: "desk.redo", label: "重做上一步", run: () => window.BoardHistory && BoardHistory.redo() },
    { id: "desk.group", label: "编组选中项", run: () => window.Selection && Selection.groupSelected() },
    { id: "desk.ungroup", label: "解除编组", run: () => window.Selection && Selection.ungroupSelected() },
    { id: "desk.deleteSelected", label: "移出选中项", run: () => window.Selection && Selection.removeSelected() },
    { id: "desk.resetZoom", label: "恢复 100% 缩放", run: () => P.zoom(1) },
    { id: "desk.fitAll", label: "显示全部组件", run: () => P.fit(D.all()) },
    { id: "desk.arrange", label: "整理桌面", run: () => D.arrange() },
  ];
  for (const cmd of builtinCommands) D.api.registerCommand(cmd);

  window.InputDispatcher = { abortGesture, suppressNextClicks, isActive: () => !!gesture };
})();
