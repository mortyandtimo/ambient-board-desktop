(function () {
  "use strict";
  const P = Plane,
    R = AmbientRenderer,
    { esc, clone } = R;
  const vault =
    typeof window.__ambientAttachDesktopVault === "function"
      ? window.__ambientAttachDesktopVault()
      : null;
  const appInfo = vault ? vault.getAppInfo() : { desktop: false, version: "0.1.0", sdkVersion: "1.0", engine: "web", backdropSupported: false };

  // One-time sealed handoffs strictly to RssCard, PluginRuntime & AmbientSDK at boot.
  function sealOnce(name, factory) {
    let claimed = false;
    Object.defineProperty(window, name, {
      configurable: true,
      enumerable: false,
      value: function () {
        if (claimed) return null;
        claimed = true;
        delete window[name];
        return factory();
      },
    });
  }
  const pickVault = (keys) =>
    vault ? Object.freeze(Object.fromEntries(keys.map((k) => [k, (...a) => vault[k](...a)]))) : null;
  sealOnce("__ambientClaimFeedFetcher", () =>
    vault && typeof vault.fetchFeed === "function" ? (url) => vault.fetchFeed(url) : null,
  );
  sealOnce("__ambientClaimPluginBridge", () =>
    pickVault(["loadInitialPlugins", "pluginHttpGet", "pluginStorageGet", "pluginStorageSet", "pluginSetGrants", "pluginInstall", "pluginUninstall", "pluginReloadAll"]),
  );
  sealOnce("__ambientClaimWidgetBridge", () =>
    pickVault(["loadSeparatedState", "loadInitialWidgets", "saveInstanceData", "widgetSaveUser", "widgetRollbackUser", "widgetSetEnabled", "widgetUninstallUser", "widgetReloadAll", "widgetHttpGet"]),
  );

  const surfaces = new Map(),
    nodes = new Map(),
    events = new Map(),
    commands = new Map();
  const shellConfigKey = "ambient.shell.v3";

  function defaultSourceRules() {
    return {
      default: { label: "默认外部来源", dir: "NE", anim: "glide", retention: "inherit" },
      notification: { label: "消息通知", dir: "NE", anim: "glide", retention: "60" },
      feed: { label: "信息推送", dir: "E", anim: "flip", retention: "60" },
      agent: { label: "任务卡片", dir: "SE", anim: "pop", retention: "pin" },
    };
  }

  const SNAP_LEVELS = { off: 0, gentle: 4, normal: 6, strong: 9 };
  const prefs = {
    title: "我的桌面",
    surface: "daylight",
    gap: 16,
    snapLevel: "gentle",
    snapThreshold: 4,
    dots: true,
    dnd: false,
    closeToTray: true,
    sourceRules: defaultSourceRules(),
  };

  let shellCfg = {
    layerMode: "dynamic",
    keepOnShowDesktop: true,
    showInTaskbar: false,
    clickThrough: false,
    clickThroughHotkey: "Ctrl+Alt+T",
    alwaysOnTop: false,
    peekEnabled: false,
    coverage: "workarea",
    opacity: 88,
    backdrop: "none",
    hotkey: "F7",
    closeToTray: true,
  };
  let peekingTopmost = false;
  let cardsHidden = false;
  let timer,
    noticeTimer,
    started = false,
    customized = false;

  function icon(name, size = 18) {
    const def = lucide.icons[name] || lucide.icons.Square;
    const svg = lucide.createElement(def);
    svg.style.width = size + "px";
    svg.style.height = size + "px";
    svg.setAttribute("aria-hidden", "true");
    return svg.outerHTML;
  }
  function toast(msg) {
    const out = document.querySelector("#notice");
    if (!out) return;
    out.textContent = msg;
    out.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (out.hidden = true), 2400);
  }
  const all = () => [...surfaces.values()];
  const peers = (s) => all().filter((b) => b !== s);
  const element = (s) => nodes.get(s.id);
  function snapshot(s) {
    if (!s) return null;
    return clone({ ...s, computed: R.computeDerivations(s.state, s.computed, s) });
  }
  function emit(event, detail) {
    for (const fn of events.get(event) || []) fn(detail);
  }
  function on(event, fn) {
    if (!events.has(event)) events.set(event, new Set());
    events.get(event).add(fn);
    return () => events.get(event).delete(fn);
  }

  function refreshHud() {
    const hud = document.getElementById("hud-pill");
    if (!hud) return;
    const pct = Math.round(P.scale() * 100);
    const parts = [];
    if (shellCfg.clickThrough) {
      const hk = shellCfg.clickThroughHotkey && shellCfg.clickThroughHotkey !== "None"
        ? "按 " + shellCfg.clickThroughHotkey + " 或托盘恢复"
        : "从托盘菜单恢复";
      parts.push('<button type="button" data-hud="exit-ct">' + icon("MousePointerClick", 14) + "<span>点击穿透中 · " + esc(hk) + "</span></button>");
    }
    if (cardsHidden) {
      parts.push('<button type="button" data-hud="reveal">' + icon("Eye", 14) + "<span>组件已隐藏 · 双击空白恢复</span></button>");
    }
    if (peekingTopmost) {
      parts.push('<button type="button" data-hud="dismiss">' + icon("Layers", 14) + "<span>置顶速览 · Esc 退回桌面层</span></button>");
    }
    if (pct !== 100) {
      parts.push('<button type="button" data-hud="actual" id="percent">' + pct + "% · 恢复</button>");
    }
    if (!parts.length) {
      hud.hidden = true;
      hud.innerHTML = "";
      return;
    }
    hud.innerHTML = parts.join("");
    hud.hidden = false;
  }

  function applyShellVisuals() {
    const op = Math.max(0, Math.min(100, Number(shellCfg.opacity) ?? 88));
    document.documentElement.style.setProperty("--canvas-opacity", String(op));
    document.documentElement.dataset.layer = shellCfg.layerMode || "desktop";
    document.documentElement.dataset.clickThrough = shellCfg.clickThrough ? "1" : "0";
    refreshHud();
  }

  async function setShellConfig(patch) {
    if (!patch || typeof patch !== "object") return shellCfg;
    shellCfg = { ...shellCfg, ...patch };
    if (patch.opacity !== undefined) shellCfg.opacity = Math.max(0, Math.min(100, Math.round(Number(patch.opacity))));
    applyShellVisuals();
    if (vault) {
      const res = await vault.setShellConfig(patch);
      if (res && res.config) {
        shellCfg = { ...shellCfg, ...res.config };
        applyShellVisuals();
      }
      if (res && typeof res.hotkeyRegistered === "boolean") appInfo.hotkeyRegistered = res.hotkeyRegistered;
      if (res && typeof res.clickThroughHotkeyRegistered === "boolean") appInfo.clickThroughHotkeyRegistered = res.clickThroughHotkeyRegistered;
      if (patch.hotkey !== undefined && res && res.hotkeyRegistered === false && shellCfg.hotkey !== "None") {
        toast("快捷键 " + shellCfg.hotkey + " 可能被其他软件占用，可换一组热键");
      }
      if (patch.clickThroughHotkey !== undefined && res && res.clickThroughHotkeyRegistered === false && shellCfg.clickThroughHotkey !== "None") {
        toast("穿透快捷键 " + shellCfg.clickThroughHotkey + " 可能被其他软件占用，可换一组热键");
      }
      return { ...shellCfg, _hkReg: res?.hotkeyRegistered, _ctHkReg: res?.clickThroughHotkeyRegistered };
    } else {
      try {
        localStorage.setItem(shellConfigKey, JSON.stringify(shellCfg));
      } catch {}
    }
    return { ...shellCfg, _hkReg: true, _ctHkReg: true };
  }

  function toggleCardsHidden(force) {
    cardsHidden = typeof force === "boolean" ? force : !cardsHidden;
    document.body.classList.toggle("cards-hidden", cardsHidden);
    refreshHud();
    if (cardsHidden) toast("已隐藏桌面组件（双击空白处恢复）");
  }

  function saveNow() {
    if (!started) return;
    clearTimeout(timer);
    const pan = P.camera.getPan();
    const ok = BoardStorage.save(vault, {
      prefs,
      customized,
      cards: all().filter((s) => s.pinned),
      pan: { ...pan, k: P.scale() },
      width: innerWidth,
    });
    if (!ok) toast("本地存储不可用，本次更改仅在当前页面保留");
  }
  function save() {
    clearTimeout(timer);
    timer = setTimeout(saveNow, 180);
  }
  function manual() {
    customized = true;
    save();
  }
  function paint(s) {
    const el = element(s);
    if (!el) return;
    el.style.transform = "translate3d(" + s.x + "px," + s.y + "px,0)";
    el.style.width = s.w + "px";
    el.style.height = s.h + "px";
    el.classList.toggle("locked", !!s.locked);
    el.classList.toggle("capsule", !!s.capsule);
    if (s.groupId) el.dataset.groupId = s.groupId;
    else delete el.dataset.groupId;
    if (window.AppearanceEngine) AppearanceEngine.applyToCard(s);
  }
  function measure(s) {
    if (s.capsule) {
      s.w = 212;
      s.h = 56;
      return;
    }
    s.w = P.clamp(Number(s.w) || 288, s.minW || 120, s.maxW || 1800);
    if (s.sizing === "aspect") s.h = s.w / (s.ratio || 1);
    else if (s.local || s.pluginCard || s.packageId || s.sizing === "fixed") s.h = Math.max(s.minH || 54, Number(s.h) || 110);
    else {
      const el = element(s);
      el.style.width = s.w + "px";
      el.style.height = "auto";
      s.h = Math.max(s.minH || 52, Math.ceil(el.offsetHeight), s.customH || 0);
    }
  }
  function render(s) {
    const el = element(s);
    if (!el) return;
    const body = el.querySelector(".surface-body") || el.firstElementChild;
    el.setAttribute("aria-label", s.title);
    if (s.packageId && s.capsule && window.AmbientSDK) AmbientSDK.v1.unmountSurface(s.id);
    if (s.packageId && !s.capsule && window.AmbientSDK) AmbientSDK.v1.mountSurface(s, body);
    else if (s.local && !s.capsule) LocalCards.render(s, body);
    else if (s.pluginCard && !s.capsule && window.AmbientShell) AmbientShell.renderPluginCard(s, body);
    else body.innerHTML = R.renderSurfaceBody(s);
    el.querySelectorAll(":scope > .resize,:scope > .lifetime").forEach((e) => e.remove());
    if (!s.locked && !s.capsule && s.sizing !== "fixed") {
      const dirs = s.sizing === "width-only" ? ["e"] : s.sizing === "aspect" ? ["se"] : ["e", "s", "se"];
      for (const d of dirs)
        el.insertAdjacentHTML("beforeend", '<div class="resize ' + d + '" data-resize="' + d + '"></div>');
    }
    if (!s.pinned && s.ttl) el.insertAdjacentHTML("beforeend", '<div class="lifetime"></div>');
    measure(s);
    paint(s);
  }
  function settleUser(anchors) {
    const list = Array.isArray(anchors) ? anchors : [anchors];
    const pushed = P.resolveUserDrop(list, all(), prefs.gap);
    for (const a of list) paint(a);
    for (const u of pushed) {
      const el = element(u);
      if (el) {
        el.classList.add("settling");
        paint(u);
        setTimeout(() => el.classList.remove("settling"), 210);
      }
    }
    save();
    return pushed;
  }
  function settle(s) {
    return settleUser([s]);
  }
  function resolveSourceRule(source) {
    const map = prefs.sourceRules || defaultSourceRules();
    return map[source] || map.default || { dir: "NE", anim: "glide", retention: "inherit" };
  }
  function enterVector(dir) {
    const d = String(dir || "C").toUpperCase();
    const x = d.includes("E") ? "20px" : d.includes("W") ? "-20px" : "0px";
    const y = d.includes("N") ? "-14px" : d.includes("S") ? "14px" : "10px";
    return [x, y];
  }
  function create(spec, opts = {}) {
    if (!spec || typeof spec !== "object" || (!opts.local && !spec.view && !spec.pluginCard && !spec.packageId)) {
      throw Error("缺少组件视图");
    }
    const s = clone(spec);
    s.id = String(s.id || crypto.randomUUID());
    if (surfaces.has(s.id)) {
      if (surfaces.get(s.id).local && !opts.local) throw Error("组件 ID 与本地组件重复");
      update(s.id, s);
      return s.id;
    }
    s.local = opts.local || null;
    s.packageId = s.packageId || null;
    s.skin = s.skin || null;
    s.config = s.config || {};
    s.pluginCard = s.pluginCard || null;
    s.source = s.source || (s.packageId ? "bundled" : s.pluginCard ? s.pluginCard.split(":")[0] : "plugin");
    s.title = s.title || s.id;
    s.state = s.state || {};
    s.permissions = s.permissions || {};
    s.sizing = s.sizing || "free";
    const rule = !s.local && !s.pluginCard && !s.packageId && !opts.restoring ? resolveSourceRule(s.source) : null;
    if (rule && spec.pinned === undefined && spec.ttl === undefined && rule.retention && rule.retention !== "inherit") {
      if (rule.retention === "pin") {
        s.pinned = true;
        s.ttl = null;
      } else {
        s.pinned = false;
        s.ttl = Number(rule.retention) || 60;
      }
    } else {
      s.pinned = s.pinned ?? !(s.ttl > 0);
    }
    s.remainingMs = s.ttl * 1000 || 0;
    if (!opts.restoring && !s.local && !s.pluginCard && !s.packageId) {
      s.w = Math.min(Number(s.w) || 296, Math.max(s.minW || 100, P.visible().w));
    }
    s.defaultW = s.defaultW || s.w;
    s.defaultH = s.defaultH || s.h;
    const hasPosition = Number.isFinite(s.x) && Number.isFinite(s.y);
    if (opts.center) {
      s.x = opts.center.x;
      s.y = opts.center.y;
    }
    if (!hasPosition && !opts.center && rule) {
      s.preferredDir = spec.preferredDir || rule.dir || "NE";
    }
    const el = document.createElement("article");
    const kindCls = s.packageId ? "widget-pkg" : s.local ? "local " + s.local : s.pluginCard ? "plugin-card" : "external";
    el.className = "surface-card panzoom-exclude " + kindCls;
    el.dataset.surfaceId = s.id;
    if (s.pluginCard) el.dataset.pluginCard = s.pluginCard;
    if (s.packageId) el.dataset.widgetPkg = s.packageId;
    if (s.skin) el.dataset.widgetSkin = s.skin;
    el.innerHTML = '<div class="surface-bg" aria-hidden="true"></div><div class="surface-body"></div>';
    P.world.append(el);
    surfaces.set(s.id, s);
    nodes.set(s.id, el);
    let placedInView = true;
    try {
      render(s);
      if (opts.center) {
        placedInView = P.placeNear(s, opts.center, peers(s), prefs.gap).placedInView;
      } else if (!hasPosition) {
        P.spawn(s, peers(s), prefs.gap);
      } else if (!opts.restoring) {
        settleUser([s]);
      }
      paint(s);
    } catch (error) {
      surfaces.delete(s.id);
      nodes.delete(s.id);
      el.remove();
      throw error;
    }
    if (started && !opts.restoring) {
      if (!s.quiet && !prefs.dnd) {
        const anim = rule?.anim || "pop";
        const [ex, ey] = enterVector(s.preferredDir || rule?.dir || "C");
        el.style.setProperty("--enter-x", ex);
        el.style.setProperty("--enter-y", ey);
        const cls = "enter-" + (["glide", "pop", "flip", "fade"].includes(anim) ? anim : "pop");
        el.classList.add("enter", cls);
        el.addEventListener("animationend", () => el.classList.remove("enter", cls), { once: true });
      }
      if (opts.focus) {
        if (opts.center) {
          if (!placedInView) P.reveal(s);
        } else {
          P.focus(s);
        }
      }
      if (!opts.automatic) manual();
      emit("created", { surfaceId: s.id, surface: snapshot(s) });
    }
    return s.id;
  }
  function update(id, patch) {
    const s = surfaces.get(id);
    if (!s || !patch) return false;
    const p = clone(patch);
    if (p.state) s.state = p.replaceState ? p.state : { ...s.state, ...p.state };
    if (p.capsule !== undefined && !!p.capsule !== !!s.capsule) {
      if (p.capsule) s.expanded = { w: s.w, h: s.h };
      else Object.assign(s, s.expanded);
    }
    const patchKeys = [
      "title", "sizing", "tone", "w", "h", "minW", "maxW", "minH", "customH", "view", "computed",
      "actions", "capsuleView", "capsule", "tickAction", "tickIntervalMs", "acceptsDrop", "dragPayload",
      "pinned", "locked", "groupId", "pluginCard", "packageId", "skin", "config", "appearance", "ttl",
    ];
    for (const k of patchKeys) {
      if (p[k] !== undefined) s[k] = p[k];
    }
    if (p.ttl !== undefined) s.remainingMs = s.ttl * 1000;
    if (p.locked !== undefined || p.capsule !== undefined || p.groupId !== undefined) customized = true;
    const prevW = s.w,
      prevH = s.h;
    render(s);
    if ((s.w > prevW + 0.5 || s.h > prevH + 0.5) && peers(s).some((b) => P.collide(s, b, 0))) {
      settleUser([s]);
    } else {
      save();
    }
    if (started && !s.local && !s.pluginCard && !s.packageId && !prefs.dnd && p.locked === undefined && p.groupId === undefined) {
      const el = element(s);
      if (el) {
        el.classList.remove("flash-update");
        void el.offsetWidth;
        el.classList.add("flash-update");
        setTimeout(() => el.classList.remove("flash-update"), 420);
      }
    }
    emit("updated", { surfaceId: id, surface: snapshot(s) });
    return true;
  }
  function remove(id, reason, opts = {}) {
    const s = surfaces.get(id);
    if (!s) return false;
    if (s.packageId && window.AmbientSDK) AmbientSDK.v1.unmountSurface(id);
    const el = element(s);
    surfaces.delete(id);
    nodes.delete(id);
    if (el && opts.animate && !prefs.dnd) {
      el.className = "surface-exit-ghost";
      el.removeAttribute("data-surface-id");
      setTimeout(() => el.remove(), 170);
    } else if (el) {
      el.remove();
    }
    if (reason) toast(reason);
    emit("removed", { surfaceId: id, surface: snapshot(s), reason });
    save();
    return true;
  }
  function dispatchAction(id, action, payload = {}, extra = {}) {
    const s = surfaces.get(id);
    if (!s) return false;
    const detail = { surfaceId: id, action, payload, ...extra };
    const fx = R.applyDeclarativeAction(s, action, detail);
    if (fx.removeSource && extra.sourceSurfaceId) remove(extra.sourceSurfaceId);
    if (fx.surfacePatch && s.permissions.canUpdateSelf !== false) {
      if (s.permissions.canPinSelf === false) delete fx.surfacePatch.pinned;
      update(id, fx.surfacePatch);
    } else if (fx.mutated) {
      render(s);
      settleUser([s]);
    }
    if (fx.whisper) toast(fx.whisper);
    emit("action", { ...detail, surface: snapshot(s) });
    if (fx.removeSelf && s.permissions.canRemoveSelf !== false) remove(id, fx.removeSelf);
    return true;
  }
  function contract(src, dst) {
    const type = src?.dragPayload?.mime;
    return type && dst?.acceptsDrop?.find((r) => r.mime === type || r.mime === "*");
  }
  function performDrop(sourceId, targetId) {
    const a = surfaces.get(sourceId),
      b = surfaces.get(targetId),
      rule = contract(a, b);
    if (!rule || a === b) return false;
    const mime = a.dragPayload.mime;
    dispatchAction(targetId, rule.action || "drop", clone(a.dragPayload.data || {}), {
      sourceSurfaceId: sourceId,
      dropMime: mime,
    });
    emit("drop", { sourceSurfaceId: sourceId, targetSurfaceId: targetId, mime });
    return true;
  }
  function loadJsonSpec(raw, opts) {
    try {
      const before = window.BoardHistory && !opts?.restoring ? BoardHistory.capture() : null;
      const id = create(typeof raw === "string" ? JSON.parse(raw) : raw, opts);
      if (before && !opts?.automatic) BoardHistory.commit(before, "导入组件");
      return { ok: true, id };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  function applyPrefs(patch) {
    const next = { ...patch };
    if (patch && patch.snapLevel !== undefined && SNAP_LEVELS[patch.snapLevel] !== undefined) {
      next.snapThreshold = SNAP_LEVELS[patch.snapLevel];
    } else if (!started && patch && patch.snapLevel === undefined) {
      next.snapLevel = patch.snapThreshold === 0 ? "off" : "gentle";
      next.snapThreshold = SNAP_LEVELS[next.snapLevel];
    } else if (patch && patch.snapThreshold !== undefined && patch.snapLevel === undefined) {
      const t = Number(patch.snapThreshold) || 0;
      next.snapThreshold = t;
      next.snapLevel = t <= 0 ? "off" : t <= 4 ? "gentle" : t <= 6 ? "normal" : "strong";
    }
    if (patch && patch.sourceRules && typeof patch.sourceRules === "object") {
      const merged = { ...defaultSourceRules(), ...(prefs.sourceRules || {}) };
      for (const [k, v] of Object.entries(patch.sourceRules)) {
        if (v && typeof v === "object") merged[k] = { ...(merged[k] || {}), ...v };
      }
      next.sourceRules = merged;
    } else if (!prefs.sourceRules) {
      next.sourceRules = defaultSourceRules();
    }
    Object.assign(prefs, next);
    document.documentElement.dataset.surface = prefs.surface;
    document.getElementById("viewport").dataset.dots = prefs.dots ? "on" : "off";
    document.title = prefs.title;
    if (vault) {
      if (patch.surface !== undefined || !started) vault.setTheme(prefs.surface);
      if (patch.title !== undefined || !started) vault.setTitle(prefs.title);
    }
    for (const s of all()) if (s.local === "night" || s.local === "quiet") render(s);
    if (window.AppearanceEngine) AppearanceEngine.applyAll();
    save();
  }
  function setDnd(active) {
    applyPrefs({ dnd: !!active });
    emit("dndChanged", { active: !!active });
  }
  function registerCommand(c) {
    if (c?.id && typeof c.run === "function") commands.set(c.id, c);
  }
  function runCommand(query) {
    const c =
      commands.get(query) || [...commands.values()].find((c) => c.label === query || c.keywords?.includes(query));
    if (!c) return false;
    c.run(api, query);
    return true;
  }
  function arrange() {
    const before = window.BoardHistory ? BoardHistory.capture() : null;
    const list = all();
    const gap = prefs.gap;
    const max = Math.max(300, (innerWidth - 50) / P.scale());
    const seenGroups = new Set();
    const fixed = [];
    const movableUnits = [];
    let pinnedGroupCount = 0;

    for (const s of list) {
      if (s.groupId) {
        if (seenGroups.has(s.groupId)) continue;
        seenGroups.add(s.groupId);
        const members = list.filter((c) => c.groupId === s.groupId);
        if (members.some((m) => m.locked)) {
          pinnedGroupCount++;
          fixed.push(...members);
        } else {
          movableUnits.push(P.packGroup(members, list, gap, max));
        }
      } else if (s.locked) {
        fixed.push(s);
      } else {
        movableUnits.push({ members: [{ card: s, ox: 0, oy: 0 }], w: s.w, h: s.h });
      }
    }

    const start = P.point(innerWidth / 2, innerHeight / 2);
    const maxUnitW = movableUnits.length ? Math.max(...movableUnits.map((u) => u.w)) : 300;
    const width = Math.max(
      maxUnitW,
      Math.min(max, Math.sqrt(list.reduce((sum, s) => sum + s.w * s.h, 0) * 2)),
    );
    const rowLeft = start.x - width / 2;
    let x = rowLeft, y = start.y - 220, height = 0;
    for (const u of movableUnits) {
      if (x > rowLeft + 0.5 && x + u.w > rowLeft + width + 0.5) {
        x = rowLeft;
        y += height + gap;
        height = 0;
      }
      const box = { x, y, w: u.w, h: u.h };
      P.place(box, fixed, gap);
      for (const m of u.members) {
        m.card.x = Math.round((box.x + m.ox) * 10) / 10;
        m.card.y = Math.round((box.y + m.oy) * 10) / 10;
        paint(m.card);
      }
      fixed.push(box);
      x += u.w + gap;
      height = Math.max(height, u.h);
    }
    P.fit(list);
    manual();
    if (pinnedGroupCount > 0) toast("含锁定成员的编组已保持原位");
    if (before) BoardHistory.commit(before, "自动排列");
  }

  function applyLayoutPatch(id, patch) {
    const s = surfaces.get(id);
    if (!s || !patch) return;
    let needsRender = false;
    for (const [k, v] of Object.entries(patch)) {
      if ((k === "locked" || k === "capsule" || k === "pinned" || k === "ttl") && s[k] !== v) {
        needsRender = true;
      }
      if (k === "appearance") {
        if (v) s.appearance = clone(v);
        else delete s.appearance;
        continue;
      }
      s[k] = v && typeof v === "object" ? clone(v) : v;
      if (k === "ttl") s.remainingMs = (Number(v) || 0) * 1000;
    }
    if (needsRender) render(s);
    else paint(s);
  }

  function restoreSnapshot(snap) {
    if (!snap || !Array.isArray(snap.cards)) return;
    customized = !!snap.customized;
    const targetIds = new Set(snap.cards.map((c) => c.id));
    for (const id of [...surfaces.keys()]) {
      if (!targetIds.has(id)) {
        const old = surfaces.get(id);
        if (old && old.packageId && window.AmbientSDK) AmbientSDK.v1.unmountSurface(id);
        const el = nodes.get(id);
        surfaces.delete(id);
        nodes.delete(id);
        if (el) el.remove();
      }
    }
    for (const spec of snap.cards) {
      const existing = surfaces.get(spec.id);
      if (existing) {
        applyLayoutPatch(spec.id, {
          x: spec.x, y: spec.y, w: spec.w, h: spec.h, customH: spec.customH ?? null,
          locked: !!spec.locked, capsule: !!spec.capsule, expanded: spec.expanded || null,
          groupId: spec.groupId || null, pinned: !!spec.pinned, ttl: spec.ttl ?? null,
        });
      } else {
        create(clone(spec), { local: spec.local, restoring: true });
      }
    }
    if (snap.pan) P.go(snap.pan.x, snap.pan.y, snap.pan.k);
    LocalCards.syncCalendars();
    saveNow();
  }

  const api = {
    create: (spec) => create(spec),
    update,
    remove,
    get: (id) => snapshot(surfaces.get(id)),
    list: () => all().map(snapshot),
    dispatchAction,
    performDrop,
    loadJsonSpec,
    on,
    off: (name, fn) => events.get(name)?.delete(fn),
    registerCommand,
    listCommands: () => [...commands.values()].map(({ id, label, desc }) => ({ id, label, desc })),
    runCommand,
    getAppearance: () => clone(prefs),
    setAppearance: applyPrefs,
    setDnd,
    isDnd: () => prefs.dnd,
    setWhisper: toast,
  };
  window.AmbientBoardHost = api;

  async function init() {
    if (vault) {
      shellCfg = { ...shellCfg, ...(vault.loadShellConfig() || {}) };
    } else {
      try {
        const rawCfg = localStorage.getItem(shellConfigKey);
        if (rawCfg) shellCfg = { ...shellCfg, ...JSON.parse(rawCfg) };
      } catch {}
    }
    applyShellVisuals();

    if (window.AmbientSDK) await AmbientSDK.v1.boot();
    const data = window.BoardStorage ? BoardStorage.load(vault) : null;
    applyPrefs(data?.prefs || {});
    if (window.AmbientShell) await AmbientShell.boot();

    if (data?.cards) {
      customized = data.customized;
      for (const s of data.cards) create(s, { local: s.local, restoring: true });
      LocalCards.syncCalendars();
      if (!customized && data.width !== innerWidth) LocalCards.layout();
      else if (data.pan) P.go(data.pan.x, data.pan.y, data.pan.k);
    } else LocalCards.seed();

    started = true;
    saveNow();
    P.world.addEventListener("panzoomchange", save);
    window.addEventListener("pagehide", saveNow);
    window.addEventListener("beforeunload", saveNow);

    const hud = document.getElementById("hud-pill");
    if (hud) {
      hud.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-hud]");
        if (!btn) return;
        const act = btn.dataset.hud;
        if (act === "actual") P.zoom(1);
        else if (act === "reveal") toggleCardsHidden(false);
        else if (act === "exit-ct") setShellConfig({ clickThrough: false });
        else if (act === "dismiss" && vault) vault.dismissSurface();
      });
    }

    if (vault) {
      vault.onFlush(saveNow);
      vault.onShellState((m) => {
        if (m.config) shellCfg = { ...shellCfg, ...m.config };
        peekingTopmost = !!m.peeking;
        applyShellVisuals();
      });
      if (typeof vault.onOpenSettings === "function") {
        vault.onOpenSettings(() => {
          if (window.SettingsPanel) SettingsPanel.open();
        });
      }
      if (typeof vault.onOpenShortcuts === "function") {
        vault.onOpenShortcuts(() => {
          if (window.ShortcutsWindow) ShortcutsWindow.open();
        });
      }
      vault.notifyReady();
    }
    if (window.AppearanceEngine) AppearanceEngine.applyAll();
    window.addEventListener("resize", () => {
      if (!customized && Math.abs(P.scale() - 1) < 0.001) LocalCards.layout();
    });
    let last = Date.now();
    setInterval(() => {
      const now = Date.now(),
        delta = now - last;
      last = now;
      for (const s of all()) {
        const el = element(s);
        if (!el) continue;
        if (s.local) LocalCards.tick(s, el, now);
        if (el.matches(":hover") || s.capsule) continue;
        if (s.tickAction && s.tickIntervalMs && now - (s.lastTick || 0) >= s.tickIntervalMs) {
          s.lastTick = now;
          dispatchAction(s.id, s.tickAction, { auto: true });
        }
        if (prefs.dnd || s.pinned || !(s.ttl > 0)) continue;
        s.remainingMs -= delta;
        if (s.remainingMs <= 0) {
          remove(s.id, null, { animate: true });
          continue;
        }
        const bar = el.querySelector(".lifetime");
        if (bar) bar.style.transform = "scaleX(" + s.remainingMs / (1000 * s.ttl) + ")";
      }
    }, 250);
  }

  window.Desk = {
    init, prefs, appInfo,
    shellConfig: () => ({ ...shellCfg }), setShellConfig,
    areCardsHidden: () => cardsHidden, toggleCardsHidden, refreshHud, defaultSourceRules,
    surfaces, all, peers, element, render, paint, measure, settle, settleUser, save, saveNow, manual,
    isCustomized: () => customized, setCustomized: (val) => { customized = !!val; },
    cloneSpec: (s) => clone(s), applyLayoutPatch, restoreSnapshot,
    toast, esc, icon, create, contract, arrange, api, desktop: !!vault,
    dismissSurface: () => { if (vault) vault.dismissSurface(); },
    hideToTray: () => { saveNow(); if (vault) vault.hideSurface(); },
    openPluginsDir: () => { if (vault) vault.openPluginsDir(); },
    quitApp: () => { saveNow(); if (vault) vault.quitApp(); },
  };
})();
