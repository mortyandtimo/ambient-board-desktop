/* Ambient Board v3.2 — 4-Tier Appearance Inheritance & Draft Preview Engine
 * Resolution order (low -> high):
 *   1. Package Default  2. Desktop / Theme Default  3. Card Type Default  4. Card Instance Override
 * Strict nullish inheritance: ONLY null/undefined inherits; explicit 0 (0% opacity, 0px square, 0% blur)
 * is preserved verbatim. Transparency affects ONLY background layer (.surface-bg), never text or controls.
 */
(function () {
  "use strict";

  const DESKTOP_DEFAULTS = Object.freeze({
    bgOpacity: 88,
    cardBgColor: null,
    cardBgOpacity: 100,
    cardBlur: 0,
    shapeMode: "rounded", // "square" | "rounded" | "pill" | "circle" | "package"
    radiusPx: 18,
  });

  const TYPE_LABELS = {
    clock: "时钟",
    note: "便签",
    calendar: "日历",
    tasks: "待办",
    focus: "专注计时",
    rss: "RSS 订阅",
    links: "快捷访问",
    device: "本机状态",
    quiet: "勿扰开关",
    sound: "白噪音开关",
    night: "深色开关",
    photo: "照片",
  };

  let draft = null; // When active, preview renders from draft without touching disk!

  function isSet(v) {
    return v !== undefined && v !== null && v !== "";
  }

  function clampInt(v, lo, hi, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  }

  function cardTypeKey(s) {
    if (!s) return "external";
    return s.packageId || s.local || s.pluginCard || s.source || "external";
  }

  function cardTypeLabel(key) {
    if (TYPE_LABELS[key]) return TYPE_LABELS[key];
    if (window.AmbientSDK && AmbientSDK.v1.getPackage) {
      const p = AmbientSDK.v1.getPackage(key);
      if (p && p.name) return p.name;
    }
    return key;
  }

  function getStoredRoot() {
    if (!window.Desk) return { desktop: { ...DESKTOP_DEFAULTS }, types: {} };
    if (!Desk.prefs.appearance || typeof Desk.prefs.appearance !== "object") {
      Desk.prefs.appearance = { desktop: { ...DESKTOP_DEFAULTS }, types: {} };
    }
    const root = Desk.prefs.appearance;
    if (!root.desktop || typeof root.desktop !== "object") root.desktop = { ...DESKTOP_DEFAULTS };
    if (!root.types || typeof root.types !== "object") root.types = {};
    return root;
  }

  function getActiveRoot() {
    return draft ? draft.current : getStoredRoot();
  }

  function getPackageDefault(s) {
    const base = {
      cardBgColor: null,
      cardBgOpacity: 100,
      cardBlur: 0,
      shapeMode: "rounded",
      radiusPx: 18,
    };
    if (s && s.packageId && window.AmbientSDK && AmbientSDK.v1.getPackage) {
      const pkg = AmbientSDK.v1.getPackage(s.packageId);
      if (pkg && pkg.defaultAppearance) return { ...base, ...pkg.defaultAppearance };
    }
    return base;
  }

  function pickTier(pkgVal, deskVal, typeVal, instVal) {
    if (isSet(instVal)) return { value: instVal, source: "instance" };
    if (isSet(typeVal)) return { value: typeVal, source: "type" };
    if (isSet(deskVal)) return { value: deskVal, source: "desktop" };
    return { value: pkgVal, source: "package" };
  }

  function getDesktopEffective() {
    const root = getActiveRoot();
    const d = root.desktop || {};
    const shell = window.Desk ? Desk.shellConfig() : { opacity: 88, backdrop: "none" };
    return {
      bgOpacity: isSet(d.bgOpacity) ? clampInt(d.bgOpacity, 0, 100, 88) : clampInt(shell.opacity, 0, 100, 88),
      surface: draft ? draft.surface : window.Desk ? Desk.prefs.surface : "daylight",
      backdrop: draft ? draft.backdrop : shell.backdrop || "none",
      cardBgColor: isSet(d.cardBgColor) ? d.cardBgColor : null,
      cardBgOpacity: isSet(d.cardBgOpacity) ? clampInt(d.cardBgOpacity, 0, 100, 100) : 100,
      cardBlur: isSet(d.cardBlur) ? clampInt(d.cardBlur, 0, 100, 0) : 0,
      shapeMode: isSet(d.shapeMode) ? d.shapeMode : "rounded",
      radiusPx: isSet(d.radiusPx) ? clampInt(d.radiusPx, 0, 64, 18) : 18,
    };
  }

  function getInstanceOverride(s) {
    if (!s) return {};
    if (draft && draft.cards.has(s.id)) return draft.cards.get(s.id).appearance || {};
    return s.appearance || {};
  }

  function resolveForCard(s) {
    const root = getActiveRoot();
    const pkg = getPackageDefault(s);
    const desk = getDesktopEffective();
    const tKey = cardTypeKey(s);
    const tObj = (root.types && root.types[tKey]) || {};
    const iObj = getInstanceOverride(s);

    const bgColor = pickTier(pkg.cardBgColor, desk.cardBgColor, tObj.cardBgColor, iObj.cardBgColor);
    const bgOpacity = pickTier(pkg.cardBgOpacity, desk.cardBgOpacity, tObj.cardBgOpacity, iObj.cardBgOpacity);
    const blur = pickTier(pkg.cardBlur, desk.cardBlur, tObj.cardBlur, iObj.cardBlur);
    const shape = pickTier(pkg.shapeMode, desk.shapeMode, tObj.shapeMode, iObj.shapeMode);
    const radius = pickTier(pkg.radiusPx, desk.radiusPx, tObj.radiusPx, iObj.radiusPx);

    return {
      cardBgColor: bgColor.value,
      cardBgOpacity: clampInt(bgOpacity.value, 0, 100, 100),
      cardBlur: clampInt(blur.value, 0, 100, 0),
      shapeMode: shape.value || "rounded",
      radiusPx: clampInt(radius.value, 0, 64, 18),
      sources: {
        cardBgColor: bgColor.source,
        cardBgOpacity: bgOpacity.source,
        cardBlur: blur.source,
        shapeMode: shape.source,
        radiusPx: radius.source,
      },
    };
  }

  function computeRadiusCss(shapeMode, radiusPx) {
    if (shapeMode === "square") return "0px";
    if (shapeMode === "pill") return "999px";
    if (shapeMode === "circle") return "50%";
    if (shapeMode === "package") return "var(--pkg-radius, var(--radius, 18px))";
    return clampInt(radiusPx, 0, 64, 18) + "px";
  }

  function applyDesktopVisuals() {
    const d = getDesktopEffective();
    document.documentElement.style.setProperty("--canvas-opacity", String(d.bgOpacity));
    document.documentElement.dataset.surface = d.surface || "daylight";
  }

  function enforceCircleGeometry(s, shapeMode) {
    if (!s || s.capsule) return;
    if (shapeMode === "circle") {
      if (!s._preCircleSize && Math.abs(s.w - s.h) > 0.5) {
        s._preCircleSize = { w: s.w, h: s.h };
      }
      const minSide = Math.max(s.minW || 96, s.minH || 96);
      const side = Math.max(minSide, Math.round(Math.min(s.w, s.h)));
      if (Math.abs(s.w - side) > 0.5 || Math.abs(s.h - side) > 0.5) {
        s.w = side;
        s.h = side;
        if (window.Desk) Desk.paint(s);
      }
    } else if (s._preCircleSize) {
      s.w = s._preCircleSize.w;
      s.h = s._preCircleSize.h;
      delete s._preCircleSize;
      if (window.Desk) Desk.paint(s);
    }
  }

  function applyToCard(s) {
    if (!s || !window.Desk) return;
    const el = Desk.element(s);
    if (!el) return;
    const eff = resolveForCard(s);
    const blurPx = Math.round((eff.cardBlur / 100) * 32 * 10) / 10;

    el.dataset.shape = eff.shapeMode;
    el.style.setProperty("--card-bg-alpha", String(eff.cardBgOpacity));
    el.style.setProperty("--card-blur-px", blurPx + "px");
    el.style.setProperty("--card-radius", computeRadiusCss(eff.shapeMode, eff.radiusPx));

    if (isSet(eff.cardBgColor)) {
      el.style.setProperty("--card-custom-fill", eff.cardBgColor);
      el.classList.add("has-custom-fill");
    } else {
      el.style.removeProperty("--card-custom-fill");
      el.classList.remove("has-custom-fill");
    }

    if (eff.cardBgOpacity < 100 || eff.cardBlur > 0) {
      el.classList.add("has-alpha-bg");
    } else {
      el.classList.remove("has-alpha-bg");
    }

    enforceCircleGeometry(s, eff.shapeMode);
  }

  function applyAll() {
    applyDesktopVisuals();
    if (!window.Desk) return;
    for (const s of Desk.all()) applyToCard(s);
  }

  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function beginDraft() {
    if (draft) return draft;
    const stored = getStoredRoot();
    const shell = window.Desk ? Desk.shellConfig() : { opacity: 88, backdrop: "none" };
    const desktopClone = {
      ...DESKTOP_DEFAULTS,
      ...clone(stored.desktop || {}),
      bgOpacity: isSet(stored.desktop?.bgOpacity) ? stored.desktop.bgOpacity : shell.opacity,
    };
    const typesClone = clone(stored.types || {});
    const cardSnap = new Map();
    if (window.Desk) {
      for (const s of Desk.all()) {
        cardSnap.set(s.id, {
          appearance: clone(s.appearance || {}),
          w: s.w,
          h: s.h,
          preCircle: s._preCircleSize ? { ...s._preCircleSize } : null,
        });
      }
    }
    draft = {
      baseline: {
        root: clone({ desktop: desktopClone, types: typesClone }),
        surface: window.Desk ? Desk.prefs.surface : "daylight",
        backdrop: shell.backdrop || "none",
        cards: new Map([...cardSnap.entries()].map(([id, v]) => [id, clone(v)])),
      },
      current: clone({ desktop: desktopClone, types: typesClone }),
      surface: window.Desk ? Desk.prefs.surface : "daylight",
      backdrop: shell.backdrop || "none",
      cards: cardSnap,
      dirty: false,
      dirtyDesktop: false,
      dirtyCards: new Set(),
    };
    return draft;
  }

  function refreshDirtyFlag() {
    if (!draft) return;
    draft.dirty = !!(draft.dirtyDesktop || draft.dirtyCards.size > 0);
  }

  function ensureCardDraft(id) {
    if (!draft) beginDraft();
    if (!draft.cards.has(id)) {
      const s = Desk.surfaces.get(id);
      draft.cards.set(id, {
        appearance: clone((s && s.appearance) || {}),
        w: s ? s.w : 280,
        h: s ? s.h : 180,
        preCircle: s && s._preCircleSize ? { ...s._preCircleSize } : null,
      });
    }
    return draft.cards.get(id);
  }

  function preview(scope, targetId, patch) {
    if (!draft) beginDraft();
    if (scope === "desktop") {
      draft.dirtyDesktop = true;
      for (const [k, v] of Object.entries(patch)) {
        if (k === "surface") draft.surface = v;
        else if (k === "backdrop") draft.backdrop = v;
        else draft.current.desktop[k] = v;
      }
    } else if (scope === "type" && targetId) {
      draft.dirtyDesktop = true;
      if (!draft.current.types[targetId]) draft.current.types[targetId] = {};
      Object.assign(draft.current.types[targetId], patch);
    } else if (scope === "instance" && targetId) {
      draft.dirtyCards.add(targetId);
      const rec = ensureCardDraft(targetId);
      Object.assign(rec.appearance, patch);
    }
    refreshDirtyFlag();
    applyAll();
  }

  function resetField(scope, targetId, field) {
    if (scope === "desktop") {
      if (field === "surface") preview("desktop", null, { surface: "daylight" });
      else if (field === "backdrop") preview("desktop", null, { backdrop: "none" });
      else preview("desktop", null, { [field]: DESKTOP_DEFAULTS[field] });
    } else {
      preview(scope, targetId, { [field]: null });
    }
  }

  function resetScope(scope, targetId) {
    if (!draft) beginDraft();
    if (scope === "desktop") {
      draft.dirtyDesktop = true;
      draft.current.desktop = { ...DESKTOP_DEFAULTS };
      draft.surface = "daylight";
      draft.backdrop = "none";
    } else if (scope === "type" && targetId) {
      draft.dirtyDesktop = true;
      delete draft.current.types[targetId];
    } else if (scope === "instance" && targetId) {
      draft.dirtyCards.add(targetId);
      const rec = ensureCardDraft(targetId);
      rec.appearance = {};
    }
    refreshDirtyFlag();
    applyAll();
  }

  function cancelDraft(scope, targetId) {
    if (!draft) return false;
    if (scope === "instance" && targetId) {
      const orig = draft.baseline.cards.get(targetId);
      if (orig) {
        draft.cards.set(targetId, clone(orig));
        const s = window.Desk ? Desk.surfaces.get(targetId) : null;
        if (s) {
          s.w = orig.w;
          s.h = orig.h;
          if (orig.preCircle) s._preCircleSize = { ...orig.preCircle };
          else delete s._preCircleSize;
          Desk.paint(s);
        }
      } else {
        draft.cards.delete(targetId);
      }
      draft.dirtyCards.delete(targetId);
      refreshDirtyFlag();
      if (!draft.dirty) draft = null;
      applyAll();
      return true;
    }
    if (scope === "desktop") {
      draft.current.desktop = clone(draft.baseline.root.desktop);
      draft.surface = draft.baseline.surface;
      draft.backdrop = draft.baseline.backdrop;
      draft.dirtyDesktop = false;
      refreshDirtyFlag();
      if (!draft.dirty) draft = null;
      applyAll();
      return true;
    }
    const base = draft.baseline;
    draft = null;
    if (window.Desk) {
      for (const [id, orig] of base.cards.entries()) {
        const s = Desk.surfaces.get(id);
        if (!s) continue;
        s.w = orig.w;
        s.h = orig.h;
        if (orig.preCircle) s._preCircleSize = { ...orig.preCircle };
        else delete s._preCircleSize;
        Desk.paint(s);
      }
    }
    applyAll();
    return true;
  }

  function commitDraft(scope, targetId) {
    if (!draft) return false;
    if (scope === "instance" && targetId) {
      const beforeSnap = window.BoardHistory ? BoardHistory.capture() : null;
      const orig = draft.baseline.cards.get(targetId);
      if (beforeSnap && orig) {
        const bc = beforeSnap.cards.find((c) => c.id === targetId);
        if (bc) {
          bc.appearance = clone(orig.appearance);
          bc.w = orig.w;
          bc.h = orig.h;
        }
      }
      const s = Desk.surfaces.get(targetId);
      const rec = draft.cards.get(targetId);
      if (s && rec) {
        const cleaned = {};
        for (const [k, v] of Object.entries(rec.appearance || {})) {
          if (isSet(v)) cleaned[k] = v;
        }
        if (Object.keys(cleaned).length) s.appearance = cleaned;
        else delete s.appearance;
        draft.baseline.cards.set(targetId, {
          appearance: clone(s.appearance || {}),
          w: s.w,
          h: s.h,
          preCircle: s._preCircleSize ? { ...s._preCircleSize } : null,
        });
      }
      draft.dirtyCards.delete(targetId);
      refreshDirtyFlag();
      if (!draft.dirty) draft = null;
      Desk.manual();
      Desk.saveNow();
      if (beforeSnap && window.BoardHistory) {
        BoardHistory.commit(beforeSnap, "调整组件外观");
      }
      applyAll();
      return true;
    }
    if (scope === "desktop") {
      const beforeSnap = window.BoardHistory ? BoardHistory.capture() : null;
      if (beforeSnap) {
        beforeSnap.appearance = clone(draft.baseline.root);
        beforeSnap.surfaceTheme = draft.baseline.surface;
        beforeSnap.shellBackdrop = draft.baseline.backdrop;
      }
      const root = getStoredRoot();
      root.desktop = clone(draft.current.desktop);
      const nextSurface = draft.surface;
      const nextBackdrop = draft.backdrop;
      const nextOp = clampInt(root.desktop.bgOpacity, 0, 100, 88);
      draft.baseline.root.desktop = clone(root.desktop);
      draft.baseline.surface = nextSurface;
      draft.baseline.backdrop = nextBackdrop;
      draft.dirtyDesktop = false;
      refreshDirtyFlag();
      if (!draft.dirty) draft = null;
      if (Desk.prefs.surface !== nextSurface) {
        Desk.api.setAppearance({ surface: nextSurface });
      }
      Desk.setShellConfig({ opacity: nextOp, backdrop: nextBackdrop });
      Desk.manual();
      Desk.saveNow();
      if (beforeSnap && window.BoardHistory) {
        BoardHistory.commit(beforeSnap, "调整外观");
      }
      applyAll();
      return true;
    }
    const d = draft;
    const beforeSnap = window.BoardHistory ? BoardHistory.capture() : null;
    // Temporarily ensure beforeSnap reflects baseline (not live previewed sizes/appearance!)
    if (beforeSnap) {
      beforeSnap.appearance = clone(d.baseline.root);
      beforeSnap.surfaceTheme = d.baseline.surface;
      beforeSnap.shellBackdrop = d.baseline.backdrop;
      for (const c of beforeSnap.cards) {
        const orig = d.baseline.cards.get(c.id);
        if (orig) {
          c.appearance = clone(orig.appearance);
          c.w = orig.w;
          c.h = orig.h;
        }
      }
    }

    // Apply draft cleanly into real Desk state
    const root = getStoredRoot();
    root.desktop = clone(d.current.desktop);
    root.types = clone(d.current.types);
    for (const [id, rec] of d.cards.entries()) {
      const s = Desk.surfaces.get(id);
      if (!s) continue;
      const cleaned = {};
      for (const [k, v] of Object.entries(rec.appearance || {})) {
        if (isSet(v)) cleaned[k] = v;
      }
      if (Object.keys(cleaned).length) s.appearance = cleaned;
      else delete s.appearance;
    }

    const nextSurface = d.surface;
    const nextBackdrop = d.backdrop;
    const nextOp = clampInt(root.desktop.bgOpacity, 0, 100, 88);
    draft = null;

    if (Desk.prefs.surface !== nextSurface) {
      Desk.api.setAppearance({ surface: nextSurface });
    }
    Desk.setShellConfig({ opacity: nextOp, backdrop: nextBackdrop });
    applyAll();
    Desk.manual();
    Desk.saveNow();

    if (beforeSnap && window.BoardHistory) {
      BoardHistory.commit(beforeSnap, "调整外观");
    }
    return true;
  }

  function getRawField(scope, targetId, field) {
    const root = getActiveRoot();
    if (scope === "desktop") {
      if (field === "surface") return draft ? draft.surface : Desk.prefs.surface;
      if (field === "backdrop") return draft ? draft.backdrop : Desk.shellConfig().backdrop;
      return root.desktop ? root.desktop[field] : DESKTOP_DEFAULTS[field];
    }
    if (scope === "type") return root.types && root.types[targetId] ? root.types[targetId][field] : null;
    if (scope === "instance") {
      const s = Desk.surfaces.get(targetId);
      const o = getInstanceOverride(s);
      return o ? o[field] : null;
    }
    return null;
  }

  function resolveForScope(scope, targetId) {
    if (scope === "desktop") return getDesktopEffective();
    if (scope === "instance") {
      const s = Desk.surfaces.get(targetId);
      return s ? resolveForCard(s) : getDesktopEffective();
    }
    // Type scope
    const dummy = { id: "__type_preview__", local: targetId, packageId: targetId, appearance: {} };
    return resolveForCard(dummy);
  }

  function syncRangeVisual(el) {
    if (!el || el.type !== "range") return;
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const val = Number(el.value || 0);
    const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    el.style.setProperty("--range-pct", pct + "%");
  }

  function syncAllRanges(root = document) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('input[type="range"]').forEach(syncRangeVisual);
  }

  document.addEventListener("input", (e) => {
    if (e.target && e.target.type === "range") syncRangeVisual(e.target);
  });

  window.AppearanceEngine = {
    DESKTOP_DEFAULTS,
    cardTypeKey,
    cardTypeLabel,
    getDesktopEffective,
    resolveForCard,
    resolveForScope,
    getRawField,
    applyToCard,
    applyAll,
    syncRangeVisual,
    syncAllRanges,
    beginDraft,
    preview,
    resetField,
    resetScope,
    cancelDraft,
    commitDraft,
    isDraftDirty: (scope, targetId) => {
      if (!draft) return false;
      if (scope === "desktop") return !!draft.dirtyDesktop;
      if (scope === "instance" && targetId) return draft.dirtyCards.has(targetId);
      return !!draft.dirty;
    },
    hasDraft: () => !!draft,
  };
})();
