/* Ambient Board v3.2 — Customizable Input Bindings, Conflict Detector & Command Registry
 * Persists inside Desk.prefs.input (and synced to settings.json in Phase 2).
 * Migrates v3.1 Alt collisions cleanly: Alt+Left pans canvas, Ctrl picks single group member,
 * Shift bypasses snap during drag — all remappable with live conflict detection.
 */
(function () {
  "use strict";

  const DEFAULTS = Object.freeze({
    emptyLeftDrag: "select", // "select" | "pan" | "none"
    panModifierDrag: "Alt+Left", // "Alt+Left" | "Space+Left" | "Ctrl+Alt+Left" | "None"
    middleDrag: "pan", // "pan" | "none"
    wheelAction: "none", // "none" | "pan" | "zoom"
    zoomWheelModifier: "Ctrl", // "Ctrl" | "Alt" | "Shift"
    groupSingleModifier: "Ctrl", // "Ctrl" | "Meta" | "Alt"
    snapBypassModifier: "Shift", // "Shift" | "Ctrl" | "Alt" | "None"
    shortcutUndo: "Ctrl+Z",
    shortcutRedo: "Ctrl+Y",
    shortcutGroup: "Ctrl+G",
    shortcutUngroup: "Ctrl+Shift+G",
    shortcutDelete: "Delete",
    shortcutFitAll: "0",
    shortcutResetZoom: "Ctrl+0",
    shortcutSettings: "Ctrl+,",
    shortcutShortcuts: "Alt+K",
  });

  const SHORTCUT_FIELDS = [
    ["shortcutUndo", "撤销"],
    ["shortcutRedo", "重做"],
    ["shortcutGroup", "编组"],
    ["shortcutUngroup", "解组"],
    ["shortcutDelete", "移出所选组件"],
    ["shortcutFitAll", "显示全部组件"],
    ["shortcutResetZoom", "恢复 100% 缩放"],
    ["shortcutSettings", "打开设置"],
    ["shortcutShortcuts", "打开快捷键设置"],
  ];

  function get() {
    const saved = (window.Desk && Desk.prefs && Desk.prefs.input) || {};
    return { ...DEFAULTS, ...saved };
  }

  function set(patch, silent = false) {
    if (!window.Desk || !patch || typeof patch !== "object") return get();
    const next = { ...get(), ...patch };
    Desk.prefs.input = next;
    const vp = document.getElementById("viewport");
    if (vp) vp.dataset.emptyDrag = next.emptyLeftDrag;
    if (!silent) Desk.saveNow();
    return next;
  }

  function reset() {
    return set({ ...DEFAULTS });
  }

  function normalizeCombo(str) {
    if (!str || typeof str !== "string") return "";
    const parts = str
      .split("+")
      .map((s) => s.trim())
      .filter(Boolean);
    const mods = [];
    let key = "";
    for (const p of parts) {
      const up = p.toUpperCase();
      if (up === "CTRL" || up === "CONTROL") {
        if (!mods.includes("Ctrl")) mods.push("Ctrl");
      } else if (up === "ALT") {
        if (!mods.includes("Alt")) mods.push("Alt");
      } else if (up === "SHIFT") {
        if (!mods.includes("Shift")) mods.push("Shift");
      } else if (up === "META" || up === "WIN" || up === "CMD") {
        if (!mods.includes("Meta")) mods.push("Meta");
      } else {
        key = up.length === 1 ? up : p;
      }
    }
    const order = ["Ctrl", "Alt", "Shift", "Meta"];
    mods.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return key ? [...mods, key].join("+") : mods.join("+");
  }

  function formatKeyEvent(e) {
    const mods = [];
    if (e.ctrlKey) mods.push("Ctrl");
    if (e.altKey) mods.push("Alt");
    if (e.shiftKey) mods.push("Shift");
    if (e.metaKey) mods.push("Meta");
    const k = e.key;
    if (!k || ["Control", "Alt", "Shift", "Meta"].includes(k)) return "";
    const normKey = k === " " ? "Space" : k.length === 1 ? k.toUpperCase() : k;
    return [...mods, normKey].join("+");
  }

  function matchesKeyCombo(e, combo) {
    const norm = normalizeCombo(combo);
    if (!norm) return false;
    const parts = norm.split("+");
    const needCtrl = parts.includes("Ctrl");
    const needAlt = parts.includes("Alt");
    const needShift = parts.includes("Shift");
    const needMeta = parts.includes("Meta");
    const keyPart = parts.find((p) => !["Ctrl", "Alt", "Shift", "Meta"].includes(p)) || "";
    if (!keyPart) return false;

    const hasCtrl = e.ctrlKey || (needCtrl && e.metaKey && !needMeta);
    if (hasCtrl !== needCtrl) return false;
    if (!!e.altKey !== needAlt) return false;
    if (!!e.shiftKey !== needShift) return false;
    if (!needCtrl && !!e.metaKey !== needMeta) return false;

    const ek = e.key === " " ? "SPACE" : String(e.key || "").toUpperCase();
    return ek === keyPart.toUpperCase();
  }

  function matchesModKey(e, modName) {
    if (!modName || modName === "None") return false;
    if (modName === "Ctrl") return !!(e.ctrlKey || e.metaKey);
    if (modName === "Alt") return !!e.altKey;
    if (modName === "Shift") return !!e.shiftKey;
    if (modName === "Meta") return !!e.metaKey;
    return false;
  }

  function matchesPanModDrag(e, spec, spaceHeld) {
    if (!spec || spec === "None") return false;
    if (spec === "Alt+Left") return e.altKey && !e.ctrlKey && !e.metaKey;
    if (spec === "Space+Left") return !!spaceHeld;
    if (spec === "Ctrl+Alt+Left") return e.ctrlKey && e.altKey;
    return false;
  }

  function detectConflicts(cfg = get(), extraGlobal = []) {
    const out = [];
    if (cfg.panModifierDrag === "Alt+Left" && cfg.groupSingleModifier === "Alt") {
      out.push({
        fields: ["panModifierDrag", "groupSingleModifier"],
        message: "「平移修饰键 (Alt+左键)」与「组内单选 (Alt)」冲突",
      });
    }
    if (cfg.panModifierDrag === "Ctrl+Alt+Left" && (cfg.groupSingleModifier === "Ctrl" || cfg.groupSingleModifier === "Alt")) {
      out.push({
        fields: ["panModifierDrag", "groupSingleModifier"],
        message: "「Ctrl+Alt+左键平移」可能与「组内单选」按键重叠",
      });
    }
    if (cfg.panModifierDrag === "Alt+Left" && cfg.snapBypassModifier === "Alt") {
      out.push({
        fields: ["panModifierDrag", "snapBypassModifier"],
        message: "「Alt+左键平移」与「临时取消吸附 (Alt)」存在修饰键重叠",
      });
    }
    const seen = new Map();
    const checkOne = (field, label, raw) => {
      if (!raw || String(raw).toLowerCase() === "none") return;
      const norm = normalizeCombo(raw);
      if (!norm) return;
      if (seen.has(norm)) {
        const prev = seen.get(norm);
        out.push({
          fields: [prev.field, field],
          message: "快捷键 " + norm + " 同时分配给了「" + prev.label + "」与「" + label + "」",
        });
      } else {
        seen.set(norm, { field, label });
      }
    };
    for (const g of extraGlobal || []) {
      if (g && g.field) checkOne(g.field, g.label || g.field, g.combo);
    }
    for (const [field, label] of SHORTCUT_FIELDS) {
      checkOne(field, label, cfg[field]);
    }
    return out;
  }

  window.InputBindings = {
    DEFAULTS,
    SHORTCUT_FIELDS,
    get,
    set,
    reset,
    normalizeCombo,
    formatKeyEvent,
    matchesKeyCombo,
    matchesModKey,
    matchesPanModDrag,
    detectConflicts,
  };
})();
