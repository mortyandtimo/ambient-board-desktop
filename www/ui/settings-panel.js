/* Ambient Board v4.6 — Shell Settings Router, Host Bridge & Un-brickable Recovery
 * Settings itself is now a first-class plugin (scope: "shell:settings").
 * - Any plugin with "shell:settings" can register a full settings provider (highest priority wins)
 *   or inject/override individual settings sections in the active provider.
 * - If all settings providers are disabled, SettingsPanel.open() opens a core shell recovery modal
 *   so the user can never brick Settings.
 */
(function () {
  "use strict";

  const providers = new Map(); // pluginId -> { pluginId, priority, seq, open, close, refresh, isOpen }
  const sections = new Map(); // sectionId -> { pluginId, id, label, icon, kw, order, replaces, render, reset }
  let activeProvider = null;
  let seqCounter = 0;

  function pickProvider() {
    if (!providers.size) return null;
    return [...providers.values()].sort((a, b) => b.priority - a.priority || b.seq - a.seq)[0] || null;
  }

  function isOpen() {
    for (const p of providers.values()) {
      try {
        if (p.isOpen && p.isOpen()) return true;
      } catch {}
    }
    return false;
  }

  function refresh() {
    const prov = (activeProvider && providers.get(activeProvider)) || pickProvider();
    if (!prov) return;
    try {
      if (prov.isOpen && prov.isOpen() && prov.refresh) prov.refresh();
    } catch (err) {
      console.error("[SettingsRouter] refresh error", err);
    }
  }

  function close() {
    for (const p of providers.values()) {
      try {
        if (p.isOpen && p.isOpen()) p.close();
      } catch {}
    }
    activeProvider = null;
  }

  function openRecoveryDialog(requestedCat) {
    if (!window.BoardControls || typeof BoardControls.modal !== "function") return;
    const html =
      '<div class="sw-card-sec">' +
      '<p class="sw-inh" style="font-size:13px;line-height:1.6;color:var(--fg-sec)">' +
      '当前没有已启用的设置面板插件（权限 <code>shell:settings</code>）。你可以一键恢复内置「系统设置面板」插件，或在插件与样式中心中启用、客制化你自己的设置面板。' +
      "</p>" +
      '<div class="sw-foot-act" style="justify-content:flex-end;margin-top:4px">' +
      '<button type="button" id="sr-open-pc">打开插件与样式中心…</button>' +
      '<button type="button" class="primary" id="sr-reenable-default">一键恢复内置设置面板</button>' +
      "</div></div>";
    BoardControls.modal("设置面板未启用 · 安全恢复", html, () => {
      const btnRestore = document.getElementById("sr-reenable-default");
      const btnPc = document.getElementById("sr-open-pc");
      if (btnRestore) {
        btnRestore.onclick = () => {
          if (window.AmbientShell) {
            const sys = AmbientShell.listPlugins().find((p) => p.id === "system-settings");
            if (sys) {
              const scopes = [...new Set([...(sys.declaredScopes || []), "shell:settings"])];
              AmbientShell.setPluginGrants("system-settings", true, scopes);
            }
          }
          BoardControls.close();
          if (pickProvider()) {
            open(requestedCat || "window");
            if (window.Desk) Desk.toast("已恢复内置系统设置面板");
          }
        };
      }
      if (btnPc) {
        btnPc.onclick = () => {
          if (window.PluginCenter) PluginCenter.open("installed");
        };
      }
    });
  }

  function open(category = "window") {
    if (window.DesktopMenu) DesktopMenu.hide();
    const prov = pickProvider();
    if (!prov) {
      openRecoveryDialog(category);
      return;
    }
    if (activeProvider && activeProvider !== prov.pluginId) {
      const prev = providers.get(activeProvider);
      if (prev && prev.isOpen && prev.isOpen()) {
        try {
          prev.close();
        } catch {}
      }
    }
    activeProvider = prov.pluginId;
    try {
      prov.open(category);
    } catch (err) {
      console.error("[SettingsRouter] open error in provider", prov.pluginId, err);
      openRecoveryDialog(category);
    }
  }

  function openAppearanceForInstance(surfaceId) {
    if (window.CardSettingsWindow) return CardSettingsWindow.open(surfaceId, "appearance");
    open("appearance");
  }

  function registerProvider(pluginId, spec) {
    if (!pluginId || !spec || typeof spec.open !== "function" || typeof spec.close !== "function") {
      throw new Error("设置面板提供者必须实现 open 与 close 方法");
    }
    const wasOpen = isOpen();
    const prevId = activeProvider;
    const prevProv = prevId ? providers.get(prevId) : null;
    providers.set(pluginId, {
      pluginId,
      priority: Number.isFinite(Number(spec.priority)) ? Number(spec.priority) : 50,
      seq: ++seqCounter,
      open: spec.open,
      close: spec.close,
      refresh: typeof spec.refresh === "function" ? spec.refresh : () => {},
      isOpen: typeof spec.isOpen === "function" ? spec.isOpen : () => false,
    });
    const winner = pickProvider();
    if (wasOpen && winner && winner.pluginId === pluginId && prevProv && prevProv.pluginId !== pluginId) {
      try {
        prevProv.close();
      } catch {}
      activeProvider = pluginId;
      try {
        winner.open("window");
      } catch {}
    }
  }

  function registerSection(pluginId, spec) {
    if (!pluginId || !spec || !spec.id || typeof spec.render !== "function") {
      throw new Error("设置分类扩展必须包含 id 与 render(container, api) 方法");
    }
    const sid = String(spec.id).trim();
    sections.set(sid, {
      pluginId,
      id: sid,
      label: String(spec.label || sid),
      icon: String(spec.icon || "Sparkles"),
      kw: String(spec.kw || ""),
      order: Number.isFinite(Number(spec.order)) ? Number(spec.order) : 90,
      replaces: spec.replaces ? String(spec.replaces) : null,
      render: spec.render,
      reset: typeof spec.reset === "function" ? spec.reset : null,
    });
    if (isOpen()) refresh();
  }

  function unregisterPlugin(pluginId) {
    if (!pluginId) return;
    const prov = providers.get(pluginId);
    if (prov) {
      try {
        if (prov.isOpen && prov.isOpen()) prov.close();
      } catch {}
      providers.delete(pluginId);
      if (activeProvider === pluginId) activeProvider = null;
    }
    let secRemoved = false;
    for (const [sid, sec] of [...sections.entries()]) {
      if (sec.pluginId === pluginId) {
        sections.delete(sid);
        secRemoved = true;
      }
    }
    if (secRemoved && isOpen()) refresh();
  }

  function getSections() {
    return [...sections.values()].sort((a, b) => a.order - b.order);
  }

  function buildForkSpec(sourceId = "system-settings") {
    const plugins = window.AmbientShell ? AmbientShell.listPlugins() : [];
    const src = plugins.find((p) => p.id === sourceId) || plugins.find((p) => p.id === "system-settings");
    const existing = new Set(plugins.map((p) => p.id));
    let newId = "custom-settings";
    let n = 2;
    while (existing.has(newId)) {
      newId = "custom-settings-" + n++;
    }
    let jsCode = src && src.jsCode ? src.jsCode : "";
    if (jsCode) {
      jsCode = jsCode
        .replace(new RegExp('definePlugin\\(\\s*["\']' + (src ? src.id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "system-settings") + '["\']'), 'definePlugin("' + newId + '"')
        .replace(/priority\s*:\s*\d+/, "priority: 100");
    }
    const cssCode =
      (src && src.cssCode ? src.cssCode + "\n" : "") +
      "/* 在此自由覆盖 #settings-win 的布局、变量与样式 */\n";
    return {
      id: newId,
      name: "我的自定义设置面板",
      description: "基于「" + (src ? src.name : "系统设置面板") + "」复制，优先级 100，启用即自动接管设置窗口",
      scopes: ["shell:settings", "style:global", "storage:kv"],
      cssCode,
      jsCode,
    };
  }

  async function forkSettingsPlugin(sourceId = "system-settings", opts = {}) {
    const spec = buildForkSpec(sourceId);
    if (opts && opts.autoInstall && window.AmbientShell) {
      return AmbientShell.installPlugin(spec);
    }
    if (window.PluginCenter && typeof PluginCenter.open === "function") {
      PluginCenter.open("studio", spec);
    }
    return { ok: true, id: spec.id, spec };
  }

  function hostApi() {
    return Object.freeze({
      desk: Desk,
      plane: Plane,
      appearance: AppearanceEngine,
      bindings: InputBindings,
      windowStack: () => window.WindowStack || null,
      componentManager: () => window.ComponentManager || null,
      shortcutsWindow: () => window.ShortcutsWindow || null,
      cardSettingsWindow: () => window.CardSettingsWindow || null,
      pluginCenter: () => window.PluginCenter || null,
      localCards: () => window.LocalCards || null,
      desktopMenu: () => window.DesktopMenu || null,
      shellConfig: () => Desk.shellConfig(),
      setShellConfig: (patch) => Desk.setShellConfig(patch),
      prefs: () => Desk.prefs,
      setAppearance: (patch) => Desk.api.setAppearance(patch),
      setDnd: (v) => Desk.api.setDnd(v),
      appInfo: () => Desk.appInfo,
      isDesktop: () => !!Desk.desktop,
      openPluginsDir: () => Desk.openPluginsDir(),
      toast: (msg) => Desk.toast(msg),
      esc: Desk.esc,
      icon: Desk.icon,
      forkSettingsPlugin,
    });
  }

  window.SettingsPanel = {
    open,
    openAppearanceForInstance,
    close,
    refresh,
    isOpen,
    activeProviderId: () => pickProvider()?.pluginId || null,
    registerProvider,
    registerSection,
    unregisterPlugin,
    getSections,
    hostApi,
    forkSettingsPlugin,
  };
})();
