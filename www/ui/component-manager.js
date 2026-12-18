/* Ambient Board v4.5 — Scalable Master-Detail Component & Plugin Manager
 * Handles dozens/hundreds of widget packages, built-in components, live desktop instances
 * (with multi-select batch operations), and style/capability plugins inside Settings.
 */
(function () {
  "use strict";

  const D = Desk;
  const P = Plane;
  const { esc, icon } = D;

  const ICONS = {
    clock: "Clock",
    note: "StickyNote",
    photo: "Image",
    calendar: "Calendar",
    tasks: "CheckSquare",
    focus: "Timer",
    rss: "Rss",
    links: "Globe",
    device: "Monitor",
    quiet: "Moon",
    sound: "AudioLines",
    night: "SunMoon",
  };
  const CAT_LABELS = { productivity: "效率", info: "信息", toggles: "快捷开关", custom: "自制", package: "组件包" };

  let hostEl = null;
  let scope = "catalog"; // "catalog" | "instances" | "custom" | "plugins"
  let localQuery = "";
  let externalQuery = "";
  let filterVal = "all";
  let activeKey = "";
  const selectedInstIds = new Set();

  function effectiveQuery() {
    return (localQuery || externalQuery || "").trim().toLowerCase();
  }

  function buildCatalogEntries() {
    const sdkPkgs = window.AmbientSDK ? AmbientSDK.v1.listPackages() : [];
    const sdkIds = new Set(sdkPkgs.map((p) => p.id));
    const cards = D.all();
    const list = [];

    for (const pkg of sdkPkgs) {
      const insts = cards.filter((s) => s.packageId === pkg.id);
      const cat = pkg.source === "user" ? "custom" : pkg.id === "clock" || pkg.id === "note" ? "productivity" : "package";
      list.push({
        key: "pkg:" + pkg.id,
        id: pkg.id,
        kind: "sdk",
        source: pkg.source || "bundled",
        name: pkg.name || pkg.id,
        desc: pkg.description || "公开组件包",
        version: pkg.version || "1.0.0",
        enabled: pkg.enabled !== false,
        cat,
        iconName: ICONS[pkg.id] || (pkg.source === "user" ? "Sparkles" : "Puzzle"),
        skins: (pkg.manifest && Array.isArray(pkg.manifest.skins) && pkg.manifest.skins) || [],
        instances: insts,
        pkg,
      });
    }

    const localCatalog = (window.WidgetLibrary && WidgetLibrary.CATALOG) || [];
    for (const item of localCatalog) {
      if (sdkIds.has(item.id) || !LocalCards.types[item.id]) continue;
      const title = (window.LocalCards && LocalCards.types[item.id] && LocalCards.types[item.id][0]) || item.id;
      const insts = cards.filter((s) => !s.packageId && s.local === item.id);
      list.push({
        key: "local:" + item.id,
        id: item.id,
        kind: "local",
        source: "builtin",
        name: title,
        desc: item.desc || "内置桌面基础组件",
        version: "内置",
        enabled: true,
        cat: item.cat || "productivity",
        iconName: ICONS[item.id] || "Puzzle",
        skins: [],
        instances: insts,
      });
    }
    return list;
  }

  function hasInstAppearance(s) {
    return !!(s && s.appearance && Object.values(s.appearance).some((v) => v !== null && v !== undefined && v !== ""));
  }

  function iconForSurface(s) {
    return ICONS[s.packageId || s.local] || (s.pluginCard ? "Puzzle" : "Sparkles");
  }

  function locateSurface(s) {
    if (!s) return;
    P.focus(s);
    D.element(s)?.animate(
      [{ outline: "3px solid var(--accent)", outlineOffset: "2px" }, { outline: "1px solid var(--edge)", outlineOffset: "-1px" }],
      { duration: 750 },
    );
  }

  function getFilteredItems() {
    const q = effectiveQuery();
    if (scope === "catalog" || scope === "custom") {
      let items = buildCatalogEntries();
      if (scope === "custom") items = items.filter((it) => it.source === "user");
      if (filterVal === "placed") items = items.filter((it) => it.instances.length > 0);
      else if (filterVal === "disabled") items = items.filter((it) => !it.enabled);
      else if (["productivity", "info", "toggles"].includes(filterVal)) items = items.filter((it) => it.cat === filterVal);
      if (q) items = items.filter((it) => (it.name + " " + it.id + " " + it.desc).toLowerCase().includes(q));
      return items;
    }
    if (scope === "instances") {
      let items = D.all();
      if (filterVal === "custom_app") items = items.filter(hasInstAppearance);
      else if (filterVal === "locked") items = items.filter((s) => !!s.locked);
      else if (filterVal === "pinned") items = items.filter((s) => !!s.pinned);
      else if (filterVal === "ephemeral") items = items.filter((s) => !s.pinned);
      if (q) {
        items = items.filter((s) =>
          ((s.title || "") + " " + s.id + " " + (s.packageId || s.local || s.pluginCard || "")).toLowerCase().includes(q),
        );
      }
      return items.map((s) => ({ key: "inst:" + s.id, id: s.id, surface: s }));
    }
    let plugs = window.AmbientShell ? AmbientShell.listPlugins() : [];
    if (filterVal === "enabled") plugs = plugs.filter((p) => p.enabled);
    else if (filterVal === "disabled") plugs = plugs.filter((p) => !p.enabled);
    else if (filterVal === "global_style") plugs = plugs.filter((p) => (p.declaredScopes || []).includes("style:global"));
    else if (filterVal === "settings_plug") plugs = plugs.filter((p) => (p.declaredScopes || []).includes("shell:settings"));
    if (q) plugs = plugs.filter((p) => (p.name + " " + p.id + " " + (p.description || "")).toLowerCase().includes(q));
    return plugs.map((p) => ({ key: "plug:" + p.id, id: p.id, plugin: p }));
  }

  function filterOptionsHtml() {
    const opts =
      scope === "instances"
        ? [["all", "全部实例"], ["custom_app", "含独立外观"], ["locked", "已锁定"], ["pinned", "常驻组件"], ["ephemeral", "临时气泡"]]
        : scope === "plugins"
          ? [["all", "全部插件"], ["enabled", "已启用"], ["disabled", "已停用"], ["settings_plug", "设置面板插件"], ["global_style", "含全局样式权限"]]
          : [["all", "全部组件"], ["placed", "已在桌面使用"], ["productivity", "效率工具"], ["info", "信息与导航"], ["toggles", "快捷开关"], ["disabled", "已停用"]];
    if (!opts.some(([v]) => v === filterVal)) filterVal = "all";
    return opts.map(([v, t]) => '<option value="' + v + '"' + (filterVal === v ? " selected" : "") + ">" + t + "</option>").join("");
  }

  function renderDetailHtml(item) {
    if (!item) return '<div class="cm-empty">在左侧列表中选择一项即可查看详情与快捷管理</div>';

    if (scope === "catalog" || scope === "custom") {
      const isSdk = item.kind === "sdk";
      const srcTag = item.source === "user" ? "我的自制" : isSdk ? "内置组件包" : "基础组件";
      const skinsHtml = item.skins.length
        ? '<div class="cm-sec"><div class="cm-sec-h"><span>可用皮肤预设（点击直接放上桌面）</span><span>' + item.skins.length + ' 款</span></div><div class="cm-skins">' +
          item.skins
            .map((sk) => '<button type="button" class="cm-skin-chip" data-cm-add-skin="' + esc(item.id) + '" data-cm-skin="' + esc(sk.id) + '">' + icon("Plus", 12) + esc(sk.name || sk.id) + "</button>")
            .join("") +
          "</div></div>"
        : "";
      const instsHtml =
        '<div class="cm-sec"><div class="cm-sec-h"><span>当前桌面上的实例</span><span>' + item.instances.length + " 个</span></div>" +
        (item.instances.length
          ? '<div class="cm-inst-list">' +
            item.instances
              .map(
                (s) =>
                  '<div class="cm-inst-row"><div class="cm-inst-meta"><strong>' + esc(s.title || s.id) + "</strong><small>" +
                  Math.round(s.w) + "×" + Math.round(s.h) + (s.skin ? " · " + esc(s.skin) : "") + (s.locked ? " · 已锁定" : "") +
                  '</small></div><div class="cm-inst-act">' +
                  '<button type="button" class="sw-mini" data-cm-locate="' + esc(s.id) + '">定位</button>' +
                  '<button type="button" class="sw-mini" data-cm-app="' + esc(s.id) + '">外观</button>' +
                  '<button type="button" class="sw-mini" data-cm-cfg="' + esc(s.id) + '">设置</button>' +
                  '<button type="button" class="sw-mini danger" data-cm-rm="' + esc(s.id) + '">移出</button>' +
                  "</div></div>",
              )
              .join("") +
            "</div>"
          : '<p class="sw-inh">此组件尚未放到桌面上，点击上方「添加到桌面」即可放置。</p>') +
        "</div>";

      return (
        '<div class="cm-d-head"><div class="cm-d-id"><div class="cm-d-ico">' + icon(item.iconName, 19) +
        '</div><div class="cm-d-titles"><h4>' + esc(item.name) + '<span class="cm-badge">' + esc(srcTag) + "</span></h4><code>" +
        esc(item.id) + " · " + esc(item.version) + "</code></div></div>" +
        (isSdk
          ? '<label class="pc-switch"><span>' + (item.enabled ? "已启用" : "已停用") + '</span><input type="checkbox" class="sw-toggle" data-sw-pkg-tog="' + esc(item.id) + '"' + (item.enabled ? " checked" : "") + "></label>"
          : "") +
        "</div>" +
        '<p class="cm-d-desc">' + esc(item.desc) + "</p>" +
        '<div class="cm-d-actions">' +
        '<button type="button" class="primary" data-cm-add="' + esc(item.id) + '" data-cm-kind="' + item.kind + '"' + (item.enabled ? "" : " disabled") + ">" + icon("Plus", 14) + "添加到桌面</button>" +
        (isSdk ? '<button type="button" class="sw-mini" data-sw-clone-pkg="' + esc(item.id) + '">' + icon("Sparkles", 13) + "复制为我的组件…</button>" : "") +
        (isSdk && item.source === "user" ? '<button type="button" class="sw-mini" data-sw-edit-pkg="' + esc(item.id) + '">编辑源码…</button>' : "") +
        (isSdk && item.source === "user" ? '<button type="button" class="sw-mini danger" data-cm-del-pkg="' + esc(item.id) + '">卸载组件包</button>' : "") +
        "</div>" +
        skinsHtml +
        instsHtml
      );
    }

    if (scope === "instances") {
      const s = item.surface;
      const hasApp = hasInstAppearance(s);
      return (
        '<div class="cm-d-head"><div class="cm-d-id"><div class="cm-d-ico">' + icon(iconForSurface(s), 19) +
        '</div><div class="cm-d-titles"><h4>' + esc(s.title || s.id) + "</h4><code>" + esc(s.id) + "</code></div></div>" +
        '<label class="pc-switch"><span>锁定位置</span><input type="checkbox" class="sw-toggle" data-cm-lock="' + esc(s.id) + '"' + (s.locked ? " checked" : "") + "></label></div>" +
        '<div class="cm-meta-grid">' +
        '<div class="cm-kv"><span>坐标 (X, Y)</span><strong>' + Math.round(s.x) + ", " + Math.round(s.y) + "</strong></div>" +
        '<div class="cm-kv"><span>尺寸 (宽 × 高)</span><strong>' + Math.round(s.w) + " × " + Math.round(s.h) + " px</strong></div>" +
        '<div class="cm-kv"><span>外观状态</span><strong>' + (hasApp ? "已单独覆盖" : "跟随全局默认") + "</strong></div>" +
        '<div class="cm-kv"><span>来源类型</span><strong>' + esc(s.packageId || s.local || s.pluginCard || "外部卡片") + "</strong></div>" +
        "</div>" +
        '<div class="cm-sec"><div class="cm-sec-h"><span>实例操作</span></div><div class="cm-d-actions">' +
        '<button type="button" class="primary" data-cm-locate="' + esc(s.id) + '">' + icon("Locate", 14) + "在画布上定位</button>" +
        '<button type="button" class="sw-mini" data-cm-app="' + esc(s.id) + '">' + icon("Palette", 13) + "独立外观…</button>" +
        '<button type="button" class="sw-mini" data-cm-cfg="' + esc(s.id) + '">' + icon("SlidersHorizontal", 13) + "功能设置…</button>" +
        '<button type="button" class="sw-mini" data-cm-dup="' + esc(s.id) + '">' + icon("Copy", 13) + "复制一份</button>" +
        (hasApp ? '<button type="button" class="sw-mini" data-cm-rst-app="' + esc(s.id) + '">恢复全局外观</button>' : "") +
        '<button type="button" class="sw-mini danger" data-cm-rm="' + esc(s.id) + '">' + icon("Trash2", 13) + "移出桌面</button>" +
        "</div></div>"
      );
    }

    const p = item.plugin;
    const isSettingsPlug = (p.declaredScopes || []).includes("shell:settings");
    const isActiveSettings = isSettingsPlug && window.SettingsPanel && SettingsPanel.activeProviderId && SettingsPanel.activeProviderId() === p.id;
    const granted = new Set(p.grantedScopes || []);
    const scopeRows = (window.AmbientShell ? AmbientShell.ALL_SCOPES : [])
      .filter(([sid]) => (p.declaredScopes || []).includes(sid) || granted.has(sid))
      .map(([sid, sname, sdesc]) => {
        const on = granted.has(sid);
        return (
          '<div class="cm-scope-row"><div class="cm-scope-meta"><strong>' + esc(sname) + "</strong><small>" + esc(sid + " · " + sdesc) + "</small></div>" +
          '<input type="checkbox" class="sw-toggle" data-sw-sp-pid="' + esc(p.id) + '" data-sw-sp-id="' + esc(sid) + '"' + (on ? " checked" : "") + "></div>"
        );
      })
      .join("");

    const plugActs =
      (isSettingsPlug ? '<button type="button" class="sw-mini" data-fork-settings="' + esc(p.id) + '">' + icon("Sparkles", 13) + "复制并客制化设置…</button>" : "") +
      (p.source === "user" ? '<button type="button" class="sw-mini danger" data-cm-del-plug="' + esc(p.id) + '">卸载插件</button>' : "");

    return (
      '<div class="cm-d-head"><div class="cm-d-id"><div class="cm-d-ico">' + icon(isSettingsPlug ? "SlidersHorizontal" : "Puzzle", 19) +
      '</div><div class="cm-d-titles"><h4>' + esc(p.name) + '<span class="cm-badge">' + (p.source === "user" ? "用户插件" : "内置插件") +
      "</span>" + (isSettingsPlug ? '<span class="cm-badge on">' + (isActiveSettings ? "当前设置面板" : "设置面板") + "</span>" : "") +
      "</h4><code>" + esc(p.id) + " · v" + esc(p.version || "1.0.0") + "</code></div></div>" +
      '<label class="pc-switch"><span>' + AmbientShell.statusLabel(p) + '</span><input type="checkbox" class="sw-toggle" data-sw-ptog="' + esc(p.id) + '"' + (p.enabled ? " checked" : "") + "></label></div>" +
      '<p class="cm-d-desc">' + esc(p.description || "无简介") + "</p>" +
      (plugActs ? '<div class="cm-d-actions">' + plugActs + "</div>" : "") +
      '<div class="cm-sec"><div class="cm-sec-h"><span>权限授权</span><span>即时生效</span></div>' +
      (scopeRows ? '<div class="cm-scope-list">' + scopeRows + "</div>" : '<p class="sw-inh">此插件未声明额外系统权限</p>') +
      "</div>"
    );
  }

  function batchRun(label, fn) {
    const ids = [...selectedInstIds].filter((id) => D.surfaces.has(id));
    if (!ids.length) return;
    const before = BoardHistory.capture();
    fn(ids);
    if (window.AppearanceEngine) AppearanceEngine.applyAll();
    D.manual();
    D.saveNow();
    BoardHistory.commit(before, label);
    D.toast(label + "（" + ids.length + " 项，Ctrl+Z 可撤销）");
    render(hostEl, externalQuery);
  }

  function render(container, extQ = "") {
    if (!container || !container.isConnected) return;
    hostEl = container;
    externalQuery = extQ || "";

    const allCatalog = buildCatalogEntries();
    const customCount = allCatalog.filter((x) => x.source === "user").length;
    const instCount = D.all().length;
    const plugCount = window.AmbientShell ? AmbientShell.listPlugins().length : 0;

    for (const id of [...selectedInstIds]) {
      if (!D.surfaces.has(id)) selectedInstIds.delete(id);
    }

    const items = getFilteredItems();
    if (!items.some((x) => x.key === activeKey)) {
      activeKey = items[0] ? items[0].key : "";
    }
    const activeItem = items.find((x) => x.key === activeKey) || null;

    const scopes = [
      ["catalog", "已装组件", allCatalog.length],
      ["instances", "桌面在用", instCount],
      ["custom", "我的自制", customCount],
      ["plugins", "扩展插件", plugCount],
    ];

    const listRowsHtml = items.length
      ? items
          .map((it) => {
            const isAct = it.key === activeKey;
            if (scope === "instances") {
              const s = it.surface;
              const chk = selectedInstIds.has(s.id);
              return (
                '<div class="cm-item' + (isAct ? " active" : "") + '" data-cm-key="' + esc(it.key) + '">' +
                '<input type="checkbox" data-cm-chk="' + esc(s.id) + '"' + (chk ? " checked" : "") + ">" +
                '<div class="cm-ico">' + icon(iconForSurface(s), 15) + "</div>" +
                '<div class="cm-item-main"><span class="cm-item-title">' + esc(s.title || s.id) + '</span><span class="cm-item-sub">' +
                Math.round(s.w) + "×" + Math.round(s.h) + (s.locked ? " · 锁定" : "") + (hasInstAppearance(s) ? " · 独立外观" : "") +
                "</span></div></div>"
              );
            }
            if (scope === "plugins") {
              const p = it.plugin;
              const isSet = (p.declaredScopes || []).includes("shell:settings");
              return (
                '<div class="cm-item' + (isAct ? " active" : "") + (p.enabled ? "" : " is-off") + '" data-cm-key="' + esc(it.key) + '">' +
                '<div class="cm-ico">' + icon(isSet ? "SlidersHorizontal" : "Puzzle", 15) + "</div>" +
                '<div class="cm-item-main"><span class="cm-item-title">' + esc(p.name) + '</span><span class="cm-item-sub">' +
                (isSet ? '<span class="cm-badge on">设置面板</span>' : '<span class="cm-badge">' + (p.source === "user" ? "用户" : "内置") + "</span>") + esc(p.id) + "</span></div>" +
                '<input type="checkbox" class="sw-toggle" data-sw-ptog="' + esc(p.id) + '"' + (p.enabled ? " checked" : "") + "></div>"
              );
            }
            const onCnt = it.instances.length;
            return (
              '<div class="cm-item' + (isAct ? " active" : "") + (it.enabled ? "" : " is-off") + '" data-cm-key="' + esc(it.key) + '">' +
              '<div class="cm-ico">' + icon(it.iconName, 15) + "</div>" +
              '<div class="cm-item-main"><span class="cm-item-title">' + esc(it.name) + '</span><span class="cm-item-sub">' +
              (onCnt > 0 ? '<span class="cm-badge on">在用 ' + onCnt + "</span>" : '<span class="cm-badge">' + esc(CAT_LABELS[it.cat] || "组件") + "</span>") +
              esc(it.id) + "</span></div>" +
              (it.kind === "sdk" ? '<input type="checkbox" class="sw-toggle" data-sw-pkg-tog="' + esc(it.id) + '"' + (it.enabled ? " checked" : "") + ">" : "") +
              "</div>"
            );
          })
          .join("")
      : '<div class="cm-empty">没有匹配当前筛选条件的项目</div>';

    const allChecked = scope === "instances" && items.length > 0 && items.every((x) => selectedInstIds.has(x.id));
    const someChecked = scope === "instances" && selectedInstIds.size > 0;
    const batchHtml =
      scope === "instances" && someChecked
        ? '<div class="cm-batch"><div class="cm-batch-l">已选 <strong>' + selectedInstIds.size + '</strong> 个桌面实例</div><div class="cm-batch-r">' +
          '<button type="button" class="sw-mini" id="cm-b-lock">批量锁定</button>' +
          '<button type="button" class="sw-mini" id="cm-b-unlock">解除锁定</button>' +
          '<button type="button" class="sw-mini" id="cm-b-rstapp">重置外观</button>' +
          '<button type="button" class="sw-mini danger" id="cm-b-rm">批量移出</button>' +
          "</div></div>"
        : "";

    const listHeadHtml =
      scope === "instances"
        ? '<div class="cm-list-head"><label class="cm-sel-all"><input type="checkbox" id="cm-all-chk"' + (allChecked ? " checked" : "") + "><span>全选当前列表</span></label><span>" + items.length + " 项</span></div>"
        : '<div class="cm-list-head"><span>列表（↑/↓ 可快速浏览）</span><span>' + items.length + " 项</span></div>";

    container.innerHTML =
      '<div class="cm-hub">' +
      '<div class="cm-top"><div class="cm-scopes">' +
      scopes.map(([id, lb, cnt]) => '<button type="button" class="cm-scope-btn' + (scope === id ? " active" : "") + '" data-cm-scope="' + id + '">' + lb + "<em>" + cnt + "</em></button>").join("") +
      '</div><div class="cm-top-act">' +
      '<button type="button" class="sw-mini" id="sw-open-pc">' + icon("Plus", 13) + "编写 / 安装插件…</button>" +
      (D.desktop ? '<button type="button" class="sw-mini" id="sw-open-pdir">' + icon("FolderOpen", 13) + "目录</button>" : "") +
      "</div></div>" +
      '<div class="cm-toolbar">' +
      '<div class="cm-search">' + icon("Search", 14) +
      '<input id="cm-q" type="search" value="' + esc(localQuery) + '" placeholder="筛选名称、ID、用途或权限…" aria-label="筛选组件">' +
      '<button type="button" class="sw-search-clear" id="cm-q-clr" title="清空筛选"' + (localQuery ? "" : " hidden") + ">" + icon("X", 13) + "</button></div>" +
      '<select class="cm-filter" id="cm-filter">' + filterOptionsHtml() + "</select>" +
      "</div>" +
      batchHtml +
      '<div class="cm-split">' +
      '<div class="cm-list-wrap">' + listHeadHtml + '<div class="cm-list" id="cm-list" tabindex="0">' + listRowsHtml + "</div></div>" +
      '<div class="cm-detail" id="cm-detail">' + renderDetailHtml(activeItem) + "</div>" +
      "</div></div>";

    wireEvents(container, items);
  }

  function wireEvents(container, items) {
    const qIn = container.querySelector("#cm-q");
    const qClr = container.querySelector("#cm-q-clr");
    if (qIn) {
      qIn.oninput = () => {
        const pos = qIn.selectionStart;
        localQuery = qIn.value;
        render(container, externalQuery);
        const nextIn = container.querySelector("#cm-q");
        if (nextIn) { nextIn.focus(); try { nextIn.setSelectionRange(pos, pos); } catch {} }
      };
    }
    if (qClr) {
      qClr.onclick = () => {
        localQuery = "";
        render(container, externalQuery);
        container.querySelector("#cm-q")?.focus();
      };
    }
    const fSel = container.querySelector("#cm-filter");
    if (fSel) fSel.onchange = () => { filterVal = fSel.value; render(container, externalQuery); };

    container.querySelectorAll("[data-cm-scope]").forEach((b) => {
      b.onclick = () => { scope = b.dataset.cmScope; filterVal = "all"; render(container, externalQuery); };
    });

    const opPc = container.querySelector("#sw-open-pc");
    if (opPc) opPc.onclick = () => PluginCenter.open("studio");
    const opDir = container.querySelector("#sw-open-pdir");
    if (opDir) opDir.onclick = () => D.openPluginsDir();

    const listEl = container.querySelector("#cm-list");
    if (listEl) {
      listEl.onkeydown = (e) => {
        if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
          e.preventDefault();
          const idx = items.findIndex((x) => x.key === activeKey);
          const next = e.key === "ArrowDown" ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1);
          activeKey = items[next].key;
          render(container, externalQuery);
          container.querySelector("#cm-list")?.focus();
        }
      };
    }

    container.querySelectorAll("[data-cm-key]").forEach((row) => {
      row.onclick = (e) => {
        if (e.target.closest("input,button")) return;
        activeKey = row.dataset.cmKey;
        render(container, externalQuery);
      };
    });

    const allChk = container.querySelector("#cm-all-chk");
    if (allChk) {
      if (selectedInstIds.size > 0 && !allChk.checked) allChk.indeterminate = true;
      allChk.onchange = () => {
        if (allChk.checked) items.forEach((x) => selectedInstIds.add(x.id));
        else items.forEach((x) => selectedInstIds.delete(x.id));
        render(container, externalQuery);
      };
    }
    container.querySelectorAll("[data-cm-chk]").forEach((cb) => {
      cb.onchange = () => {
        if (cb.checked) selectedInstIds.add(cb.dataset.cmChk);
        else selectedInstIds.delete(cb.dataset.cmChk);
        render(container, externalQuery);
      };
    });

    const bLock = container.querySelector("#cm-b-lock");
    if (bLock) bLock.onclick = () => batchRun("批量锁定组件", (ids) => ids.forEach((id) => D.api.update(id, { locked: true })));
    const bUnlock = container.querySelector("#cm-b-unlock");
    if (bUnlock) bUnlock.onclick = () => batchRun("批量解除锁定", (ids) => ids.forEach((id) => D.api.update(id, { locked: false })));
    const bRst = container.querySelector("#cm-b-rstapp");
    if (bRst) bRst.onclick = () => batchRun("批量恢复全局外观", (ids) => ids.forEach((id) => { const s = D.surfaces.get(id); if (s) delete s.appearance; }));
    const bRm = container.querySelector("#cm-b-rm");
    if (bRm) bRm.onclick = () => batchRun("批量移出组件", (ids) => { ids.forEach((id) => { D.api.remove(id); selectedInstIds.delete(id); }); });

    container.querySelectorAll("[data-sw-pkg-tog]").forEach((cb) => {
      cb.onchange = () => {
        if (window.AmbientSDK) AmbientSDK.v1.setPackageEnabled(cb.dataset.swPkgTog, cb.checked);
        render(container, externalQuery);
      };
    });
    container.querySelectorAll("[data-sw-ptog]").forEach((cb) => {
      cb.onchange = () => {
        const p = AmbientShell.listPlugins().find((x) => x.id === cb.dataset.swPtog);
        if (p) AmbientShell.setPluginGrants(p.id, cb.checked, p.grantedScopes);
        render(container, externalQuery);
      };
    });
    container.querySelectorAll("[data-sw-sp-pid]").forEach((cb) => {
      cb.onchange = () => {
        const p = AmbientShell.listPlugins().find((x) => x.id === cb.dataset.swSpPid);
        if (!p) return;
        const next = new Set(p.grantedScopes || []);
        if (cb.checked) next.add(cb.dataset.swSpId);
        else next.delete(cb.dataset.swSpId);
        AmbientShell.setPluginGrants(p.id, p.enabled, [...next]);
        render(container, externalQuery);
      };
    });
    container.querySelectorAll("[data-sw-clone-pkg]").forEach((b) => {
      b.onclick = () => { if (window.WidgetStudio) WidgetStudio.openClone(b.dataset.swClonePkg); };
    });
    container.querySelectorAll("[data-sw-edit-pkg]").forEach((b) => {
      b.onclick = () => { if (window.WidgetStudio) WidgetStudio.openEdit(b.dataset.swEditPkg); };
    });
    container.querySelectorAll("[data-cm-del-pkg]").forEach((b) => {
      b.onclick = async () => {
        if (window.AmbientSDK && AmbientSDK.v1.uninstallUserWidget) {
          await AmbientSDK.v1.uninstallUserWidget(b.dataset.cmDelPkg);
          render(container, externalQuery);
        }
      };
    });
    container.querySelectorAll("[data-cm-del-plug]").forEach((b) => {
      b.onclick = async () => {
        await AmbientShell.uninstallPlugin(b.dataset.cmDelPlug);
        D.toast("已卸载用户插件");
        render(container, externalQuery);
      };
    });
    container.querySelectorAll("[data-fork-settings]").forEach((b) => {
      b.onclick = () => {
        if (window.SettingsPanel && SettingsPanel.forkSettingsPlugin) {
          SettingsPanel.forkSettingsPlugin(b.dataset.forkSettings);
        }
      };
    });
    container.querySelectorAll("[data-cm-add]").forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.cmAdd;
        if (b.dataset.cmKind === "sdk" && window.AmbientSDK) AmbientSDK.v1.addWidgetInstance(id, { focus: true });
        else BoardControls.addCardWithUndo(id, { focus: true });
        render(container, externalQuery);
      };
    });
    container.querySelectorAll("[data-cm-add-skin]").forEach((b) => {
      b.onclick = () => {
        if (window.AmbientSDK) AmbientSDK.v1.addWidgetInstance(b.dataset.cmAddSkin, { skin: b.dataset.cmSkin, focus: true });
        render(container, externalQuery);
      };
    });
    container.querySelectorAll("[data-cm-locate]").forEach((b) => {
      b.onclick = () => locateSurface(D.surfaces.get(b.dataset.cmLocate));
    });
    container.querySelectorAll("[data-cm-app]").forEach((b) => {
      b.onclick = () => window.CardSettingsWindow && CardSettingsWindow.open(b.dataset.cmApp, "appearance");
    });
    container.querySelectorAll("[data-cm-cfg]").forEach((b) => {
      b.onclick = () => window.CardSettingsWindow && CardSettingsWindow.open(b.dataset.cmCfg, "config");
    });
    container.querySelectorAll("[data-cm-dup]").forEach((b) => {
      b.onclick = () => { const s = D.surfaces.get(b.dataset.cmDup); if (s) { BoardControls.duplicateCardWithUndo(s); render(container, externalQuery); } };
    });
    container.querySelectorAll("[data-cm-rst-app]").forEach((b) => {
      b.onclick = () => {
        const s = D.surfaces.get(b.dataset.cmRstApp);
        if (!s) return;
        const before = BoardHistory.capture();
        delete s.appearance;
        if (window.AppearanceEngine) AppearanceEngine.applyAll();
        D.manual();
        D.saveNow();
        BoardHistory.commit(before, "恢复组件全局外观");
        render(container, externalQuery);
      };
    });
    container.querySelectorAll("[data-cm-rm]").forEach((b) => {
      b.onclick = () => {
        const s = D.surfaces.get(b.dataset.cmRm);
        if (!s) return;
        BoardControls.removeWithUndo(s);
        selectedInstIds.delete(s.id);
        render(container, externalQuery);
      };
    });
    container.querySelectorAll("[data-cm-lock]").forEach((cb) => {
      cb.onchange = () => {
        const s = D.surfaces.get(cb.dataset.cmLock);
        if (!s) return;
        const before = BoardHistory.capture();
        D.manual();
        D.api.update(s.id, { locked: cb.checked });
        BoardHistory.commit(before, cb.checked ? "锁定组件" : "解锁组件");
        render(container, externalQuery);
      };
    });
  }

  window.ComponentManager = {
    render,
    setExternalQuery: (q) => {
      if (hostEl) render(hostEl, q);
    },
    resetState: () => {
      scope = "catalog";
      localQuery = "";
      filterVal = "all";
      selectedInstIds.clear();
    },
  };
})();
