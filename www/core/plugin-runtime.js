/* Ambient Board v3 — First-Class Scope-Governed Plugin Runtime (window.AmbientShell)
 * Gives plugins full freedom within Shell-granted scopes:
 *   card:dom     -> custom HTML/CSS/Canvas/SVG cards with zero forced chrome
 *   style:theme  -> modify :root design tokens with clean rollback
 *   style:global -> inject arbitrary global CSS stylesheets with instant 0ms rollback
 *   board:cards  -> create/update/query/remove cards on the canvas
 *   shell:menu   -> contribute desktop & card right-click menu items / submenus
 *   storage:kv   -> persistent per-plugin JSON storage via Rust shell
 *   net:http     -> SSRF-checked WinHTTP fetch (double-gated in JS and Rust)
 */
(function () {
  "use strict";

  const D = Desk;
  const nativeBridge =
    typeof window.__ambientClaimPluginBridge === "function" ? window.__ambientClaimPluginBridge() : null;

  const ALL_SCOPES = [
    ["runtime:connect", "插件通信", "订阅已公开事件、执行公开命令和使用扩展服务"],
    ["shell:overlay", "画布浮层", "在主画布上创建临时浮层及模态工具"],
    ["view:web", "独立网页视图", "在桌面卡片中加载 HTTPS 网页"],
    ["card:dom", "自定义卡片", "渲染任意 HTML/CSS/Canvas 卡片内容"],
    ["style:theme", "主题变量", "修改画布与卡片 CSS 变量（圆角/配色等）"],
    ["style:global", "任意全局样式", "注入与覆盖画布及卡片任意 CSS 样式"],
    ["board:cards", "画布卡片操作", "读取、新建、移动或更新画布组件"],
    ["shell:menu", "右键菜单扩展", "向桌面与卡片右键菜单添加入口或子菜单"],
    ["shell:settings", "系统设置面板", "读取与修改壳层配置，扩展设置分类或接管替换整个设置界面"],
    ["storage:kv", "独立持久化存储", "将插件配置持久化到本地文件"],
    ["net:http", "受控网络请求", "经由 Rust 原生通道拉取外部公开数据"],
  ];
  const VALID_SCOPE_SET = new Set(ALL_SCOPES.map(([id]) => id));
  const WEB_GRANTS_KEY = "ambient.v3.pluginGrants";
  const WEB_USER_PLUGINS_KEY = "ambient.v3.userPlugins";

  const records = new Map(); // id -> { meta, factory, disposers[], activeScopes: Set, storageCache }
  const cardDefs = new Map(); // "pluginId:typeId" -> { pluginId, typeId, fullKey, def }
  const mountedCards = new Map(); // surfaceId -> { fullKey, cleanup? }
  const desktopMenus = []; // { pluginId, provider }
  const cardMenus = []; // { pluginId, provider }

  let pendingDefineId = null;
  let pendingFactory = null;

  function loadWebJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveWebJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  function definePlugin(id, setupFn) {
    if (typeof setupFn !== "function") return;
    if (pendingDefineId && (!id || id === pendingDefineId)) {
      pendingFactory = setupFn;
      return;
    }
    const rec = records.get(id);
    if (rec) rec.factory = setupFn;
  }

  function compileFactory(id, jsCode) {
    if (!jsCode || !jsCode.trim()) return null;
    pendingDefineId = id;
    pendingFactory = null;
    try {
      const runner = new Function("AmbientShell", jsCode + "\n//# sourceURL=plugin://" + id + "/main.js");
      runner(publicApi);
      return pendingFactory;
    } catch (err) {
      console.error("[AmbientShell] compile error in plugin", id, err);
      return null;
    } finally {
      pendingDefineId = null;
      pendingFactory = null;
    }
  }

  function requireScope(rec, scope) {
    if (!rec.live || !rec.activeScopes.has(scope)) {
      throw new Error("插件 " + rec.meta.id + " 缺少权限范围：" + scope);
    }
  }

  function teardownPlugin(rec) {
    const id = rec.meta.id;
    rec.live = false;
    rec.controller?.abort();
    rec.activeScopes.clear();
    while (rec.disposers.length) {
      const fn = rec.disposers.pop();
      try {
        fn();
      } catch {}
    }
    if (window.SettingsPanel && typeof SettingsPanel.unregisterPlugin === "function") {
      SettingsPanel.unregisterPlugin(id);
    }
    document.querySelectorAll('style[data-plugin-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    for (let i = desktopMenus.length - 1; i >= 0; i--) {
      if (desktopMenus[i].pluginId === id) desktopMenus.splice(i, 1);
    }
    for (let i = cardMenus.length - 1; i >= 0; i--) {
      if (cardMenus[i].pluginId === id) cardMenus.splice(i, 1);
    }
    for (const [k, v] of [...cardDefs.entries()]) {
      if (v.pluginId === id) cardDefs.delete(k);
    }
    // Re-render cards owned by this plugin (if disabled, shows clean dormant placeholder without deleting user data)
    for (const s of D.all()) {
      if (s.pluginCard && s.pluginCard.startsWith(id + ":")) {
        unmountCard(s.id);
        D.render(s);
      }
    }
  }

  function buildContext(rec) {
    const id = rec.meta.id;
    const tokenUndo = new Map();
    rec.disposers.push(() => {
      for (const [prop, prev] of tokenUndo.entries()) {
        if (prev) document.documentElement.style.setProperty(prop, prev);
        else document.documentElement.style.removeProperty(prop);
      }
      tokenUndo.clear();
    });

    const signal = rec.controller.signal;
    const ctx = {
      id, signal,
      ...AmbientExtensions.connect(id, signal, () => rec.activeScopes.has("runtime:connect")),
      overlays: {
        create(className, modal = false) {
          requireScope(rec, "shell:overlay");
          const root = document.createElement(modal ? "dialog" : "div");
          root.className = className;
          root.dataset.overlayOwner = id;
          document.body.append(root);
          const dispose = () => root.remove();
          signal.addEventListener("abort", dispose, { once: true });
          if (modal) {
            root.addEventListener("close", () => {
              signal.removeEventListener("abort", dispose);
              dispose();
            }, { once: true });
            root.showModal();
          }
          return root;
        },
      },
      hasScope: (s) => rec.activeScopes.has(s),
      scopes: () => [...rec.activeScopes],
      toast: (msg) => D.toast(String(msg || "")),
      onCleanup: (fn) => {
        if (typeof fn === "function") rec.disposers.push(fn);
      },
      styles: {
        setTokens(vars) {
          requireScope(rec, "style:theme");
          if (!vars || typeof vars !== "object") return;
          for (const [k, v] of Object.entries(vars)) {
            if (!k.startsWith("--")) continue;
            if (!tokenUndo.has(k)) {
              tokenUndo.set(k, document.documentElement.style.getPropertyValue(k));
            }
            if (v === null || v === undefined || v === "") {
              document.documentElement.style.removeProperty(k);
            } else {
              document.documentElement.style.setProperty(k, String(v));
            }
          }
        },
        resetTokens() {
          for (const [prop, prev] of tokenUndo.entries()) {
            if (prev) document.documentElement.style.setProperty(prop, prev);
            else document.documentElement.style.removeProperty(prop);
          }
          tokenUndo.clear();
        },
        injectCss(key, cssText) {
          requireScope(rec, "style:global");
          const safeKey = String(key || "default");
          let el = document.head.querySelector(
            'style[data-plugin-id="' + CSS.escape(id) + '"][data-style-key="' + CSS.escape(safeKey) + '"]',
          );
          if (!el) {
            el = document.createElement("style");
            el.dataset.pluginId = id;
            el.dataset.styleKey = safeKey;
            document.head.appendChild(el);
          }
          el.textContent = String(cssText || "");
        },
        removeCss(key) {
          const safeKey = String(key || "default");
          const el = document.head.querySelector(
            'style[data-plugin-id="' + CSS.escape(id) + '"][data-style-key="' + CSS.escape(safeKey) + '"]',
          );
          if (el) el.remove();
        },
      },
      cards: {
        registerLegacy(provider) {
          requireScope(rec, "card:dom");
          rec.disposers.push(LocalCards.register(provider));
        },
        define(typeId, def) {
          requireScope(rec, "card:dom");
          const cleanType = String(typeId || "").trim();
          if (!cleanType || !def || typeof def.mount !== "function") {
            throw new Error("卡片定义必须包含 typeId 与 mount(el, cardCtx)");
          }
          const fullKey = id + ":" + cleanType;
          cardDefs.set(fullKey, { pluginId: id, typeId: cleanType, fullKey, def });
          for (const s of D.all()) {
            if (s.pluginCard === fullKey) D.render(s);
          }
        },
      },
      board: {
        list: () => {
          requireScope(rec, "board:cards");
          return D.api.list();
        },
        get: (sid) => {
          requireScope(rec, "board:cards");
          return D.api.get(sid);
        },
        create: (spec) => {
          requireScope(rec, "board:cards");
          return D.api.create({ ...spec, source: spec.source || id });
        },
        update: (sid, patch) => {
          requireScope(rec, "board:cards");
          return D.api.update(sid, patch);
        },
        remove: (sid, reason) => {
          requireScope(rec, "board:cards");
          return D.api.remove(sid, reason);
        },
        on: (ev, fn) => {
          requireScope(rec, "board:cards");
          const off = D.api.on(ev, fn);
          rec.disposers.push(off);
          return off;
        },
      },
      menu: {
        addDesktopItem(provider) {
          requireScope(rec, "shell:menu");
          desktopMenus.push({ pluginId: id, provider });
        },
        addCardItem(provider) {
          requireScope(rec, "shell:menu");
          cardMenus.push({ pluginId: id, provider });
        },
      },
      settings: {
        get host() {
          requireScope(rec, "shell:settings");
          return window.SettingsPanel && SettingsPanel.hostApi ? SettingsPanel.hostApi() : null;
        },
        registerProvider(provider) {
          requireScope(rec, "shell:settings");
          if (!window.SettingsPanel || typeof SettingsPanel.registerProvider !== "function") {
            throw new Error("设置路由器未就绪");
          }
          SettingsPanel.registerProvider(id, provider);
        },
        registerSection(section) {
          requireScope(rec, "shell:settings");
          if (!window.SettingsPanel || typeof SettingsPanel.registerSection !== "function") {
            throw new Error("设置路由器未就绪");
          }
          SettingsPanel.registerSection(id, section);
        },
        getSections() {
          requireScope(rec, "shell:settings");
          return window.SettingsPanel && SettingsPanel.getSections ? SettingsPanel.getSections() : [];
        },
      },
      storage: {
        async loadAll() {
          requireScope(rec, "storage:kv");
          if (rec.storageCache) return rec.storageCache;
          if (nativeBridge) {
            const res = await nativeBridge.pluginStorageGet(id);
            try {
              rec.storageCache = res && res.ok && res.data ? JSON.parse(res.data) : {};
            } catch {
              rec.storageCache = {};
            }
          } else {
            rec.storageCache = loadWebJson("ambient.v3.pstore." + id, {});
          }
          return rec.storageCache;
        },
        async get(key, fallback) {
          const all = await this.loadAll();
          return Object.prototype.hasOwnProperty.call(all, key) ? all[key] : fallback;
        },
        async set(key, value) {
          requireScope(rec, "storage:kv");
          const all = await this.loadAll();
          all[key] = value;
          if (nativeBridge) {
            const result = await nativeBridge.pluginStorageSet(id, JSON.stringify(all));
            if (!result?.ok) throw Error("插件配置保存失败：" + id);
          } else {
            saveWebJson("ambient.v3.pstore." + id, all);
          }
        },
      },
      net: {
        async fetchText(url) {
          requireScope(rec, "net:http");
          if (nativeBridge) {
            return nativeBridge.pluginHttpGet(id, String(url || ""));
          }
          try {
            const r = await fetch(String(url || ""));
            if (!r.ok) return { ok: false, status: r.status, error: "HTTP " + r.status };
            return { ok: true, status: r.status, body: await r.text() };
          } catch (e) {
            return { ok: false, error: e.message || "请求失败" };
          }
        },
      },
    };
    return ctx;
  }

  function activatePlugin(rec) {
    rec.controller = new AbortController();
    rec.live = true;
    rec.meta.status = "active";
    rec.activeScopes = new Set(
      (rec.meta.grantedScopes || []).filter((s) => VALID_SCOPE_SET.has(s)),
    );
    if (!rec.meta.enabled) return;

    // Auto-inject manifest style.css when plugin holds style:global
    if (rec.meta.cssCode && rec.meta.cssCode.trim() && rec.activeScopes.has("style:global")) {
      const el = document.createElement("style");
      el.dataset.pluginId = rec.meta.id;
      el.dataset.styleKey = "__manifest_style";
      el.textContent = rec.meta.cssCode;
      document.head.appendChild(el);
    }

    if (!rec.factory && rec.meta.jsCode) {
      rec.factory = compileFactory(rec.meta.id, rec.meta.jsCode);
    }
    try {
      if (typeof rec.factory !== "function") throw Error("插件没有有效入口");
      const ctx = buildContext(rec);
      const maybeCleanup = rec.factory(ctx);
      if (typeof maybeCleanup === "function") rec.disposers.push(maybeCleanup);
    } catch (err) {
      teardownPlugin(rec);
      rec.meta.status = "error";
      console.error("[AmbientShell] setup error in plugin", rec.meta.id, err);
    }
  }

  const reconcile = (id) => AmbientExtensions.reconcile(records, activatePlugin, teardownPlugin, id);

  function registerRecord(meta) {
    const clean = {
      id: String(meta.id),
      name: String(meta.name || meta.id),
      version: String(meta.version || "1.0.0"),
      description: String(meta.description || ""),
      source: meta.source || "bundled",
      enabled: !!meta.enabled,
      requires: meta.requires && typeof meta.requires === "object" ? { ...meta.requires } : {},
      declaredScopes: Array.isArray(meta.declaredScopes) ? [...meta.declaredScopes] : [],
      grantedScopes: Array.isArray(meta.grantedScopes) ? [...meta.grantedScopes] : [],
      jsCode: String(meta.jsCode || ""),
      cssCode: String(meta.cssCode || ""),
    };
    const prev = records.get(clean.id);
    if (prev) teardownPlugin(prev);
    const rec = {
      meta: clean,
      factory: null, rank: 0, live: false,
      disposers: [],
      activeScopes: new Set(),
      storageCache: null,
    };
    records.set(clean.id, rec);
    reconcile(clean.id);
    return rec;
  }

  function setPluginGrants(id, enabled, scopes) {
    const rec = records.get(id);
    if (!rec) return false;
    const cleanScopes = (Array.isArray(scopes) ? scopes : rec.meta.grantedScopes).filter((s) =>
      VALID_SCOPE_SET.has(s),
    );
    rec.meta.enabled = !!enabled;
    rec.meta.grantedScopes = cleanScopes;
    if (nativeBridge) {
      nativeBridge.pluginSetGrants(id, rec.meta.enabled, cleanScopes);
    } else {
      const saved = loadWebJson(WEB_GRANTS_KEY, {});
      saved[id] = { enabled: rec.meta.enabled, grantedScopes: cleanScopes };
      saveWebJson(WEB_GRANTS_KEY, saved);
    }
    reconcile(id);
    return true;
  }

  async function installPlugin(spec) {
    const id = String(spec?.id || "").trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,48}$/.test(id)) {
      return { ok: false, error: "插件 ID 仅支持 2-48 位小写字母、数字、- 或 _" };
    }
    const scopes = (Array.isArray(spec.scopes) ? spec.scopes : []).filter((s) => VALID_SCOPE_SET.has(s));
    const payload = {
      id,
      name: String(spec.name || id).trim(),
      description: String(spec.description || "").trim(),
      scopes,
      requires: spec.requires || {},
      jsCode: String(spec.jsCode || ""),
      cssCode: String(spec.cssCode || ""),
    };
    if (nativeBridge) {
      const res = await nativeBridge.pluginInstall(payload);
      if (!res || !res.ok || !res.plugin) return { ok: false, error: (res && res.error) || "安装失败" };
      registerRecord(res.plugin);
      return { ok: true, id };
    }
    const meta = {
      ...payload,
      version: "1.0.0",
      source: "user",
      enabled: true,
      declaredScopes: scopes,
      grantedScopes: scopes,
    };
    const userMap = loadWebJson(WEB_USER_PLUGINS_KEY, {});
    userMap[id] = meta;
    saveWebJson(WEB_USER_PLUGINS_KEY, userMap);
    registerRecord(meta);
    return { ok: true, id };
  }

  async function uninstallPlugin(id) {
    const rec = records.get(id);
    if (!rec || rec.meta.source !== "user") return false;
    teardownPlugin(rec);
    records.delete(id);
    reconcile(id);
    if (nativeBridge) {
      await nativeBridge.pluginUninstall(id);
    } else {
      const userMap = loadWebJson(WEB_USER_PLUGINS_KEY, {});
      delete userMap[id];
      saveWebJson(WEB_USER_PLUGINS_KEY, userMap);
    }
    return true;
  }

  function unmountCard(surfaceId) {
    const m = mountedCards.get(surfaceId);
    if (!m) return;
    mountedCards.delete(surfaceId);
    try {
      if (typeof m.cleanup === "function") m.cleanup();
    } catch {}
  }

  function renderPluginCard(s, bodyEl) {
    const current = mountedCards.get(s.id);
    const entry = cardDefs.get(s.pluginCard);
    if (current && entry?.def.preserveView && current.fullKey === entry.fullKey &&
        current.state === s.state && current.body === bodyEl) return;
    unmountCard(s.id);
    if (!entry) {
      bodyEl.innerHTML =
        '<div class="plugin-dormant"><strong>' +
        D.esc(s.title || s.pluginCard) +
        "</strong><small>所属插件未启用或已卸载，可在右键「插件与样式中心」重新启用。</small></div>";
      return;
    }
    bodyEl.innerHTML = "";
    const lifetime = new AbortController();
    const cardCtx = {
      signal: lifetime.signal,
      mountWebView(el, url, onError) {
        const rec = records.get(entry.pluginId);
        requireScope(rec, "view:web");
        if (!bodyEl.contains(el)) throw Error("网页视图必须在当前卡片内");
        return AmbientWebPanels.mount(nativeBridge, entry.pluginId, el, url, lifetime.signal, onError);
      },
      ...AmbientExtensions.connect(entry.pluginId, lifetime.signal, () => records.get(entry.pluginId)?.activeScopes.has("runtime:connect"), s.id),
      surface: s,
      getState: () => s.state || {},
      setState: (patch) => {
        s.state = { ...(s.state || {}), ...(patch || {}) };
        D.save();
        if (typeof entry.def.update === "function") {
          try {
            entry.def.update(bodyEl, cardCtx);
          } catch (e) {
            console.error("[AmbientShell] card update error", e);
          }
        } else {
          renderPluginCard(s, bodyEl);
        }
      },
      updateSurface: (patch) => D.api.update(s.id, patch),
      toast: (msg) => D.toast(msg),
      icon: (name, size) => D.icon(name, size),
      esc: D.esc,
    };
    try {
      const cleanup = entry.def.mount(bodyEl, cardCtx);
      mountedCards.set(s.id, { fullKey: entry.fullKey, body: bodyEl, state: s.state, cleanup: () => { lifetime.abort(); if (typeof cleanup === "function") cleanup(); } });
    } catch (err) {
      lifetime.abort();
      bodyEl.innerHTML = '<div class="plugin-dormant"><strong>插件卡片渲染出错</strong><small>' + D.esc(String(err)) + "</small></div>";
    }
  }

  function addPluginCard(fullKey, opts = {}) {
    const entry = cardDefs.get(fullKey);
    if (!entry) return null;
    const def = entry.def;
    const w = Math.min(Number(def.defaultW) || 304, Math.max(Number(def.minW) || 180, innerWidth - 28));
    const h = Number(def.defaultH) || 210;
    const before = window.BoardHistory ? BoardHistory.capture() : null;
    const id = D.create({
      title: def.title || entry.typeId,
      pluginCard: fullKey,
      source: entry.pluginId,
      w,
      h,
      minW: Number(def.minW) || 180,
      minH: Number(def.minH) || 120,
      sizing: def.sizing || "free",
      state: typeof def.defaultState === "function" ? def.defaultState() : {},
      pinned: true,
    }, opts);
    if (before && window.BoardHistory) BoardHistory.commit(before, "添加" + (def.title || "插件组件"));
    return id;
  }

  function getDesktopMenuItems(point) {
    const out = [];
    for (const { provider } of desktopMenus) {
      try {
        const res = typeof provider === "function" ? provider({ point }) : provider;
        if (Array.isArray(res)) out.push(...res);
        else if (res) out.push(res);
      } catch {}
    }
    return out;
  }

  function getCardMenuItems(s) {
    const out = [];
    if (s.pluginCard && cardDefs.has(s.pluginCard)) {
      const def = cardDefs.get(s.pluginCard).def;
      if (typeof def.contextMenu === "function") {
        try {
          const items = def.contextMenu({
            surface: s,
            getState: () => s.state || {},
            setState: (patch) => {
              s.state = { ...(s.state || {}), ...(patch || {}) };
              D.render(s);
              D.save();
            },
            toast: D.toast,
          });
          if (Array.isArray(items)) out.push(...items);
        } catch {}
      }
    }
    for (const { provider } of cardMenus) {
      try {
        const res = typeof provider === "function" ? provider(s) : provider;
        if (Array.isArray(res)) out.push(...res);
        else if (res) out.push(res);
      } catch {}
    }
    return out;
  }

  async function boot() {
    if (nativeBridge) {
      const list = nativeBridge.loadInitialPlugins() || [];
      for (const meta of list) registerRecord(meta);
      return;
    }
    // Browser / Playwright dev mode: load bundled plugins via /plugins/index.json + saved local user plugins
    const grants = loadWebJson(WEB_GRANTS_KEY, {});
    try {
      const idxResp = await fetch("plugins/index.json");
      if (idxResp.ok) {
        const dirs = await idxResp.json();
        for (const dir of dirs) {
          try {
            const mResp = await fetch("plugins/" + dir + "/plugin.json");
            if (!mResp.ok) continue;
            const m = await mResp.json();
            const [jsResp, cssResp] = await Promise.all([
              fetch("plugins/" + dir + "/" + (m.entry || "main.js")).catch(() => null),
              m.style ? fetch("plugins/" + dir + "/" + m.style).catch(() => null) : Promise.resolve(null),
            ]);
            const jsCode = jsResp && jsResp.ok ? await jsResp.text() : "";
            const cssCode = cssResp && cssResp.ok ? await cssResp.text() : "";
            const g = grants[m.id];
            registerRecord({
              id: m.id,
              name: m.name,
              version: m.version || "1.0.0",
              description: m.description || "",
              source: "bundled",
              enabled: g ? !!g.enabled : !!m.defaultEnabled,
              requires: m.requires,
              declaredScopes: m.scopes || [],
              grantedScopes: g ? g.grantedScopes : m.scopes || [],
              jsCode,
              cssCode,
            });
          } catch {}
        }
      }
    } catch {}
    const userMap = loadWebJson(WEB_USER_PLUGINS_KEY, {});
    for (const meta of Object.values(userMap)) {
      const g = grants[meta.id];
      registerRecord({
        ...meta,
        enabled: g ? !!g.enabled : !!meta.enabled,
        grantedScopes: g ? g.grantedScopes : meta.grantedScopes,
      });
    }
  }

  D.api.on("removed", ({ surfaceId }) => unmountCard(surfaceId));

  const publicApi = {
    ALL_SCOPES,
    definePlugin,
    statusLabel: (p) => ({ error: "加载失败", blocked: "等待依赖", disabled: "已停用", active: "已启用" })[p.status] || "未加载",
    listPlugins: () => [...records.values()].map((r) => ({ ...r.meta, grantedScopes: [...r.meta.grantedScopes] })),
    setPluginGrants,
    installPlugin,
    uninstallPlugin,
    unmountCard,
    hasCard: (key) => cardDefs.has(key),
    getCardDefs: () => [...cardDefs.values()],
    renderPluginCard,
    unmountCard,
    addPluginCard,
    getDesktopMenuItems,
    getCardMenuItems,
    boot,
  };

  window.AmbientShell = publicApi;
})();
