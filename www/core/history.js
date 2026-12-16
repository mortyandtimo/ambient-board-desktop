/* Ambient Board — 40-Step Operation-Scoped Delta Undo / Redo History
 * Restores ONLY geometry, lock/group/capsule/pin layout fields actually changed by the
 * operation, plus camera delta if moved, and card add/remove entities — NEVER clobbering
 * unrelated live note text, timers, plugin card updates, or newly arrived cards.
 */
(function () {
  "use strict";

  const D = Desk;
  const P = Plane;
  const MAX = 40;
  const NUM_KEYS = ["x", "y", "w", "h"];
  const OPT_NUM_KEYS = ["customH", "ttl"];
  const BOOL_KEYS = ["locked", "capsule", "pinned"];
  const undoStack = [];
  const redoStack = [];
  let restoring = false;

  function captureCamera() {
    const pan = P.camera.getPan();
    return { x: pan.x, y: pan.y, k: P.scale() };
  }

  function capture() {
    const appRoot = D.prefs && D.prefs.appearance ? D.cloneSpec(D.prefs.appearance) : null;
    const shell = D.shellConfig ? D.shellConfig() : { opacity: 88, backdrop: "none" };
    return {
      customized: D.isCustomized(),
      pan: captureCamera(),
      cards: D.all().map((s) => D.cloneSpec(s)),
      selected: window.Selection ? [...window.Selection.ids()] : [],
      appearance: appRoot,
      surfaceTheme: D.prefs ? D.prefs.surface : "daylight",
      shellBackdrop: shell.backdrop || "none",
    };
  }

  function diffCardLayout(bc, ac) {
    const before = {};
    const after = {};
    let changed = false;
    for (const k of NUM_KEYS) {
      const bv = Number(bc[k]) || 0;
      const av = Number(ac[k]) || 0;
      if (Math.abs(bv - av) > 0.05) {
        before[k] = bv;
        after[k] = av;
        changed = true;
      }
    }
    for (const k of OPT_NUM_KEYS) {
      const bv = bc[k] ?? null;
      const av = ac[k] ?? null;
      if (bv !== av) {
        before[k] = bv;
        after[k] = av;
        changed = true;
      }
    }
    for (const k of BOOL_KEYS) {
      const bv = !!bc[k];
      const av = !!ac[k];
      if (bv !== av) {
        before[k] = bv;
        after[k] = av;
        changed = true;
      }
    }
    const bg = bc.groupId || null;
    const ag = ac.groupId || null;
    if (bg !== ag) {
      before.groupId = bg;
      after.groupId = ag;
      changed = true;
    }
    if (Object.prototype.hasOwnProperty.call(before, "capsule")) {
      before.expanded = bc.expanded ? { ...bc.expanded } : null;
      after.expanded = ac.expanded ? { ...ac.expanded } : null;
    }
    const bApp = JSON.stringify(bc.appearance || null);
    const aApp = JSON.stringify(ac.appearance || null);
    if (bApp !== aApp) {
      before.appearance = bc.appearance ? D.cloneSpec(bc.appearance) : null;
      after.appearance = ac.appearance ? D.cloneSpec(ac.appearance) : null;
      changed = true;
    }
    return changed ? { id: bc.id, before, after } : null;
  }

  function cameraChanged(a, b) {
    if (!a || !b) return false;
    return Math.abs(a.x - b.x) > 0.2 || Math.abs(a.y - b.y) > 0.2 || Math.abs(a.k - b.k) > 0.001;
  }

  function diffSnapshots(before, after) {
    const bMap = new Map(before.cards.map((c) => [c.id, c]));
    const aMap = new Map(after.cards.map((c) => [c.id, c]));
    const added = [];
    const removed = [];
    const patched = [];

    for (const [id, ac] of aMap.entries()) {
      const bc = bMap.get(id);
      if (!bc) {
        added.push(D.cloneSpec(ac));
      } else {
        const d = diffCardLayout(bc, ac);
        if (d) patched.push(d);
      }
    }
    for (const [id, bc] of bMap.entries()) {
      if (!aMap.has(id)) removed.push(D.cloneSpec(bc));
    }

    const cam = cameraChanged(before.pan, after.pan)
      ? { before: { ...before.pan }, after: { ...after.pan } }
      : null;
    const cust =
      before.customized !== after.customized ? { before: before.customized, after: after.customized } : null;
    const globalAppChanged =
      JSON.stringify(before.appearance || null) !== JSON.stringify(after.appearance || null) ||
      before.surfaceTheme !== after.surfaceTheme ||
      before.shellBackdrop !== after.shellBackdrop;
    const globalApp = globalAppChanged
      ? {
          before: { appearance: D.cloneSpec(before.appearance || null), surfaceTheme: before.surfaceTheme, shellBackdrop: before.shellBackdrop },
          after: { appearance: D.cloneSpec(after.appearance || null), surfaceTheme: after.surfaceTheme, shellBackdrop: after.shellBackdrop },
        }
      : null;

    if (!added.length && !removed.length && !patched.length && !cam && !globalApp) return null;
    return {
      added,
      removed,
      patched,
      camera: cam,
      customized: cust,
      globalApp,
      selected: { before: [...(before.selected || [])], after: [...(after.selected || [])] },
    };
  }

  function commit(before, label = "画布调整") {
    if (restoring || !before) return false;
    const delta = diffSnapshots(before, capture());
    if (!delta) return false;
    undoStack.push({ delta, label });
    if (undoStack.length > MAX) undoStack.shift();
    redoStack.length = 0;
    return true;
  }

  function applyDelta(delta, dir) {
    restoring = true;
    try {
      const isUndo = dir === "undo";
      const toRemove = isUndo ? delta.added : delta.removed;
      const toCreate = isUndo ? delta.removed : delta.added;
      let touchCal = false;

      // Refresh live specs before removing so symmetrical redo/undo keeps edits on recreated cards.
      for (let i = 0; i < toRemove.length; i++) {
        const live = D.surfaces.get(toRemove[i].id);
        if (live) {
          toRemove[i] = D.cloneSpec(live);
          if (live.local === "tasks" || live.local === "calendar") touchCal = true;
          D.api.remove(live.id);
        }
      }

      for (const spec of toCreate) {
        if (!D.surfaces.has(spec.id)) {
          D.create(D.cloneSpec(spec), { local: spec.local, restoring: true });
          if (spec.local === "tasks" || spec.local === "calendar") touchCal = true;
        }
      }

      for (const item of delta.patched) {
        D.applyLayoutPatch(item.id, isUndo ? item.before : item.after);
      }

      if (delta.globalApp) {
        const g = isUndo ? delta.globalApp.before : delta.globalApp.after;
        if (g.appearance) D.prefs.appearance = D.cloneSpec(g.appearance);
        if (g.surfaceTheme && D.prefs.surface !== g.surfaceTheme) {
          D.api.setAppearance({ surface: g.surfaceTheme });
        }
        const op = g.appearance && g.appearance.desktop && g.appearance.desktop.bgOpacity !== undefined
          ? g.appearance.desktop.bgOpacity
          : D.shellConfig().opacity;
        D.setShellConfig({ opacity: op, backdrop: g.shellBackdrop || "none" });
      }
      if (delta.customized) {
        D.setCustomized(isUndo ? delta.customized.before : delta.customized.after);
      }
      if (delta.camera) {
        const cam = isUndo ? delta.camera.before : delta.camera.after;
        P.go(cam.x, cam.y, cam.k);
      }
      if (window.AppearanceEngine) AppearanceEngine.applyAll();
      if (window.Selection) {
        const selIds = (isUndo ? delta.selected.before : delta.selected.after).filter((id) => D.surfaces.has(id));
        window.Selection.set(selIds);
      }
      if (touchCal && window.LocalCards) LocalCards.syncCalendars();
      D.saveNow();
    } finally {
      restoring = false;
    }
  }

  function undo() {
    if (!undoStack.length) return false;
    const entry = undoStack.pop();
    redoStack.push(entry);
    if (redoStack.length > MAX) redoStack.shift();
    applyDelta(entry.delta, "undo");
    D.toast("已撤销：" + entry.label);
    return true;
  }

  function redo() {
    if (!redoStack.length) return false;
    const entry = redoStack.pop();
    undoStack.push(entry);
    if (undoStack.length > MAX) undoStack.shift();
    applyDelta(entry.delta, "redo");
    D.toast("已重做：" + entry.label);
    return true;
  }

  window.BoardHistory = {
    capture,
    commit,
    undo,
    redo,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    peekUndo: () => (undoStack.length ? undoStack[undoStack.length - 1].label : ""),
    peekRedo: () => (redoStack.length ? redoStack[redoStack.length - 1].label : ""),
    isRestoring: () => restoring,
    clear: () => {
      undoStack.length = 0;
      redoStack.length = 0;
    },
  };
})();
