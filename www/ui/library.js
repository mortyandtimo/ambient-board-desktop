/* Ambient Board — Categorized & Searchable Visual Widget Library
 * Preview-first categorized gallery + live board overview.
 * Zero shadows, crisp hairline borders, pure light/dark token integration.
 */
(function () {
  "use strict";

  const D = Desk;
  const P = Plane;
  const { esc, icon } = D;

  const CATALOG = [
    { id: "clock", cat: "productivity", desc: "实景时钟与日期，拉大可显示秒数与日进度" },
    { id: "calendar", cat: "productivity", desc: "月历视图，联动高亮有待办事项的日期" },
    { id: "tasks", cat: "productivity", desc: "按日期记录待办清单，带完成进度条" },
    { id: "note", cat: "productivity", desc: "暖色纸面便签，支持字数统计与一键复制" },
    { id: "focus", cat: "productivity", desc: "番茄专注计时器，拉高展开快捷时长预设" },
    { id: "rss", cat: "info", desc: "真实 RSS / Atom 订阅，轮播头条或展开列表" },
    { id: "links", cat: "info", desc: "常用网页快捷入口，压缩高度自动切为图标条" },
    { id: "device", cat: "info", desc: "本机网络在线状态、分辨率与当前时区" },
    { id: "quiet", cat: "toggles", desc: "一键静音暂停临时浮窗计时与弹窗提醒" },
    { id: "sound", cat: "toggles", desc: "本地实时合成柔和白噪音，离线可用" },
    { id: "night", cat: "toggles", desc: "日光与深色画布模式即时切换" },
  ];

  const TABS = [
    ["all", "全部"],
    ["widgets", "组件包 / 我的组件"],
    ["productivity", "效率"],
    ["info", "信息与导航"],
    ["toggles", "快捷开关"],
    ["plugins", "插件卡片"],
    ["placed", "已添加"],
    ["external", "导入 / 外部"],
  ];

  function previewHtml(id, pkg) {
    switch (id) {
      case "clock":
        return '<div class="pv pv-clock"><strong>09:42</strong><span>原生 · 点阵双皮肤</span></div>';
      case "photo":
        return '<div class="pv pv-photo"><i>' + icon("Image", 20) + "</i><span>画框 · 拍立得</span></div>";
      case "calendar":
        return (
          '<div class="pv pv-cal"><div class="pv-cal-h"><span>4月</span><i></i></div><div class="pv-cal-g">' +
          "<i></i><i></i><i class='on'></i><i></i><i class='dot'></i><i></i><i></i>" +
          "<i></i><i class='dot'></i><i></i><i></i><i></i><i></i><i></i></div></div>"
        );
      case "tasks":
        return (
          '<div class="pv pv-tasks"><div class="pv-bar"><i style="width:62%"></i></div>' +
          '<div class="pv-t done"><i></i><span></span></div>' +
          '<div class="pv-t"><i></i><span></span></div>' +
          '<div class="pv-t"><i></i><span style="width:55%"></span></div></div>'
        );
      case "note":
        return '<div class="pv pv-note"><span style="width:76%"></span><span style="width:92%"></span><span style="width:48%"></span></div>';
      case "focus":
        return '<div class="pv pv-focus"><div class="pv-ring"></div><div><strong>25:00</strong><span>15 · 25 · 45m</span></div></div>';
      case "rss":
        return (
          '<div class="pv pv-rss"><div class="pv-rss-h"><i></i><span>RSS / Atom</span><em>1/12</em></div>' +
          '<strong>动态头条实时轮播…</strong><span class="pv-rss-l"></span></div>'
        );
      case "links":
        return (
          '<div class="pv pv-links">' +
          '<i style="background:#222938"></i><i style="background:#ed7498"></i>' +
          '<i style="background:#2581f5"></i><i style="background:#24ac6c"></i></div>'
        );
      case "device":
        return (
          '<div class="pv pv-dev">' +
          '<div><span>网络</span><em class="ok">在线</em></div>' +
          '<div><span>画布</span><em>100%</em></div></div>'
        );
      case "quiet":
        return '<div class="pv pv-tog purple"><i>' + icon("Moon", 16) + "</i><span>勿扰</span></div>";
      case "sound":
        return '<div class="pv pv-tog green"><i>' + icon("AudioLines", 16) + "</i><span>白噪音</span></div>";
      case "night":
        return '<div class="pv pv-tog blue"><i>' + icon("SunMoon", 16) + "</i><span>深色</span></div>";
      default:
        return (
          '<div class="pv pv-pkg">' +
          icon("Sparkles", 20) +
          "<span>" +
          esc((pkg && pkg.id) || id) +
          "</span></div>"
        );
    }
  }

  function countOnBoard(localType) {
    return D.all().filter((s) => s.local === localType || s.packageId === localType).length;
  }

  function open(center) {
    let activeTab = "all";
    let query = "";

    const renderBody = () => {
      const counts = D.all().length;
      const tabsHtml = TABS.map(([id, label]) => {
        const text = id === "placed" ? label + " (" + counts + ")" : label;
        return (
          '<button type="button" class="lib-tab' +
          (activeTab === id ? " active" : "") +
          '" data-lib-tab="' +
          id +
          '">' +
          esc(text) +
          "</button>"
        );
      }).join("");

      const q = query.trim().toLowerCase();
      let contentHtml = "";

      if (activeTab === "placed") {
        const cards = D.all().filter(
          (s) => !q || (s.title || "").toLowerCase().includes(q) || (s.packageId || s.local || s.source || "").toLowerCase().includes(q),
        );
        if (!cards.length) {
          contentHtml = '<div class="lib-empty">没有找到匹配画布上的组件</div>';
        } else {
          contentHtml =
            '<div class="lib-placed">' +
            cards
              .map((s) => {
                const pkg = s.packageId && window.AmbientSDK ? AmbientSDK.v1.getPackage(s.packageId) : null;
                const badge = pkg ? (pkg.source === "user" ? "我的组件" : "组件包") : s.local ? "本地" : s.source || "外部";
                const meta = Math.round(s.w) + "×" + Math.round(s.h) + (s.locked ? " · 已锁定" : "");
                return (
                  '<div class="lib-placed-row">' +
                  '<div class="lib-placed-info"><strong>' +
                  esc(s.title) +
                  '</strong><small><span class="lib-pill">' +
                  esc(badge) +
                  "</span>" +
                  esc(meta) +
                  "</small></div>" +
                  '<div class="lib-placed-act">' +
                  '<button type="button" data-lib-locate="' +
                  esc(s.id) +
                  '">' +
                  icon("Locate", 14) +
                  "定位</button>" +
                  '<button type="button" class="danger" data-lib-remove="' +
                  esc(s.id) +
                  '">' +
                  icon("Trash2", 14) +
                  "移出</button></div></div>"
                );
              })
              .join("") +
            "</div>";
        }
      } else if (activeTab === "external") {
        const cmds = D.api.listCommands();
        const cmdHtml = cmds.length
          ? '<div class="lib-sec-title">已注册插件命令</div><div class="lib-ext-list">' +
            cmds
              .map(
                (c) =>
                  '<button type="button" class="wide" data-run="' +
                  esc(c.id) +
                  '">' +
                  icon("Puzzle", 16) +
                  "<span>" +
                  esc(c.label || c.id) +
                  "</span></button>",
              )
              .join("") +
            "</div>"
          : "";
        contentHtml =
          '<div class="lib-ext">' +
          '<div class="lib-ext-actions">' +
          '<button type="button" class="lib-ext-card" id="lib-pcenter">' +
          icon("Puzzle", 20) +
          "<strong>插件与样式中心</strong><small>管理样式插件、权限与在线编写</small></button>" +
          '<button type="button" class="lib-ext-card" id="lib-import">' +
          icon("FolderOpen", 20) +
          "<strong>导入 .json / .js</strong><small>挂载卡片定义或安装本地插件</small></button>" +
          '<button type="button" class="lib-ext-card" id="lib-paste">' +
          icon("ClipboardPaste", 20) +
          "<strong>粘贴 JSON 卡片</strong><small>粘贴外部卡片结构并添加到桌面</small></button>" +
          "</div>" +
          cmdHtml +
          "</div>";
      } else {
        const sdkPkgs = window.AmbientSDK ? AmbientSDK.v1.listPackages() : [];
        const sdkIds = new Set(sdkPkgs.map((p) => p.id));
        const pluginDefs = window.AmbientShell ? AmbientShell.getCardDefs() : [];
        const visiblePkgs = sdkPkgs.filter((p) => {
          const matchTab =
            activeTab === "all" ||
            activeTab === "widgets" ||
            (activeTab === "productivity" && (p.id === "clock" || p.id === "note"));
          if (!matchTab) return false;
          if (!q) return true;
          return (p.name + " " + p.description + " " + p.id).toLowerCase().includes(q);
        });
        const localCards =
          activeTab === "plugins" || activeTab === "widgets"
            ? []
            : CATALOG.filter((item) => {
                if (sdkIds.has(item.id) || !LocalCards.types[item.id]) return false;
                if (activeTab !== "all" && item.cat !== activeTab) return false;
                if (!q) return true;
                const title = (LocalCards.types[item.id]?.[0] || item.id).toLowerCase();
                return title.includes(q) || item.desc.toLowerCase().includes(q) || item.id.includes(q);
              });
        const plugCards =
          activeTab !== "all" && activeTab !== "plugins"
            ? []
            : pluginDefs.filter((p) => {
                if (!q) return true;
                const t = (p.def.title || p.typeId).toLowerCase();
                const d = (p.def.desc || "").toLowerCase();
                return t.includes(q) || d.includes(q) || p.fullKey.toLowerCase().includes(q);
              });
        if (!visiblePkgs.length && !localCards.length && !plugCards.length) {
          contentHtml = '<div class="lib-empty">未找到包含「' + esc(query) + '」的组件</div>';
        } else {
          const pkgHtml = visiblePkgs
            .map((pkg) => {
              const onBoard = countOnBoard(pkg.id);
              const pill = !pkg.enabled
                ? '<span class="lib-pill">已停用</span>'
                : onBoard > 0
                  ? '<span class="lib-count">已放 ' + onBoard + "</span>"
                  : '<span class="lib-pill">' + (pkg.source === "user" ? "我的组件" : "组件包") + "</span>";
              const editBtn =
                pkg.source === "user"
                  ? '<button type="button" class="lib-clone-btn" data-edit-pkg="' + esc(pkg.id) + '">编辑</button>'
                  : "";
              return (
                '<div class="lib-card-wrap">' +
                '<button type="button" class="lib-card" data-add-pkg="' +
                esc(pkg.id) +
                '"' +
                (pkg.enabled ? "" : " disabled") +
                ">" +
                previewHtml(pkg.id, pkg) +
                '<div class="lib-meta"><div class="lib-title"><strong>' +
                esc(pkg.name) +
                "</strong>" +
                pill +
                "</div><small>" +
                esc(pkg.description || "公开 SDK v1 组件包") +
                "</small></div></button>" +
                '<div class="lib-card-actions">' +
                '<button type="button" class="lib-clone-btn" data-clone-pkg="' +
                esc(pkg.id) +
                '">' +
                icon("Sparkles", 13) +
                "复制为我的组件</button>" +
                editBtn +
                "</div></div>"
              );
            })
            .join("");
          const localHtml = localCards
            .map((item) => {
              const title = LocalCards.types[item.id]?.[0] || item.id;
              const onBoard = countOnBoard(item.id);
              const badge = onBoard > 0 ? '<span class="lib-count">已放 ' + onBoard + "</span>" : "";
              return (
                '<button type="button" class="lib-card" data-add="' +
                item.id +
                '">' +
                previewHtml(item.id) +
                '<div class="lib-meta"><div class="lib-title"><strong>' +
                esc(title) +
                "</strong>" +
                badge +
                "</div><small>" +
                esc(item.desc) +
                "</small></div></button>"
              );
            })
            .join("");
          const plugHtml = plugCards
            .map((p) => {
              const onBoard = D.all().filter((s) => s.pluginCard === p.fullKey).length;
              const badge =
                onBoard > 0
                  ? '<span class="lib-count">已放 ' + onBoard + "</span>"
                  : '<span class="lib-pill">插件</span>';
              return (
                '<button type="button" class="lib-card" data-add-plugin="' +
                esc(p.fullKey) +
                '">' +
                '<div class="pv pv-plugin">' +
                icon(p.def.icon || "Puzzle", 24) +
                "<span>" +
                esc(p.pluginId) +
                "</span></div>" +
                '<div class="lib-meta"><div class="lib-title"><strong>' +
                esc(p.def.title || p.typeId) +
                "</strong>" +
                badge +
                "</div><small>" +
                esc(p.def.desc || "由插件提供的自定义 DOM 卡片") +
                "</small></div></button>"
              );
            })
            .join("");
          contentHtml = '<div class="lib-grid">' + pkgHtml + plugHtml + localHtml + "</div>";
        }
      }

      const root = document.getElementById("lib-root");
      if (!root) return;
      root.querySelector(".lib-tabs").innerHTML = tabsHtml;
      root.querySelector(".lib-body").innerHTML = contentHtml;

      root.querySelectorAll("[data-lib-tab]").forEach((b) => {
        b.onclick = () => {
          activeTab = b.dataset.libTab;
          renderBody();
        };
      });
      root.querySelectorAll("[data-add-pkg]").forEach((b) => {
        b.onclick = () => {
          const pkgId = b.dataset.addPkg;
          BoardControls.close();
          if (!window.AmbientSDK) return;
          const id = AmbientSDK.v1.addWidgetInstance(pkgId, { center, focus: true });
          const created = id && D.surfaces.get(id);
          if (pkgId === "note" && created) D.element(created)?.querySelector("textarea")?.focus();
        };
      });
      root.querySelectorAll("[data-clone-pkg]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const pkgId = b.dataset.clonePkg;
          BoardControls.close();
          if (window.WidgetStudio) WidgetStudio.openClone(pkgId);
        };
      });
      root.querySelectorAll("[data-edit-pkg]").forEach((b) => {
        b.onclick = (e) => {
          e.stopPropagation();
          const pkgId = b.dataset.editPkg;
          BoardControls.close();
          if (window.WidgetStudio) WidgetStudio.openEdit(pkgId);
        };
      });
      root.querySelectorAll("[data-add]").forEach((b) => {
        b.onclick = () => {
          const type = b.dataset.add;
          BoardControls.close();
          const id = BoardControls.addCardWithUndo(type, { center, focus: true });
          const created = D.surfaces.get(id);
          if (type === "note" && created) D.element(created)?.querySelector("textarea")?.focus();
          if (type === "rss" && created) RssCard.openConfig(created);
        };
      });
      root.querySelectorAll("[data-add-plugin]").forEach((b) => {
        b.onclick = () => {
          const key = b.dataset.addPlugin;
          BoardControls.close();
          AmbientShell.addPluginCard(key, { center, focus: true });
        };
      });
      const pcBtn = root.querySelector("#lib-pcenter");
      if (pcBtn) pcBtn.onclick = () => PluginCenter.open("installed");
      root.querySelectorAll("[data-lib-locate]").forEach((b) => {
        b.onclick = () => {
          const s = D.surfaces.get(b.dataset.libLocate);
          if (!s) return;
          BoardControls.close();
          P.focus(s);
          D.element(s)?.animate([{ outlineColor: "var(--accent)", outlineWidth: "3px" }, { outlineWidth: "1px" }], {
            duration: 700,
          });
        };
      });
      root.querySelectorAll("[data-lib-remove]").forEach((b) => {
        b.onclick = () => {
          const s = D.surfaces.get(b.dataset.libRemove);
          if (!s) return;
          BoardControls.removeWithUndo(s);
          renderBody();
        };
      });
      root.querySelectorAll("[data-run]").forEach((b) => {
        b.onclick = () => {
          BoardControls.close();
          D.api.runCommand(b.dataset.run);
        };
      });
      const imp = root.querySelector("#lib-import");
      if (imp) imp.onclick = () => BoardControls.choose(center);
      const paste = root.querySelector("#lib-paste");
      if (paste) {
        paste.onclick = () =>
          BoardControls.form(
            "粘贴组件 JSON",
            '<textarea name="json" aria-label="JSON" spellcheck="false" required placeholder=\'{"id":"demo","title":"示例","view":{"type":"text","value":"你好"}}\'></textarea>',
            "添加到画布",
            (data) => BoardControls.mount(data.get("json"), center),
          );
      }
    };

    const shell =
      '<div id="lib-root" class="lib-root">' +
      '<div class="lib-search">' +
      icon("Search", 15) +
      '<input id="lib-q" type="search" placeholder="搜索组件名称或用途（如 RSS、时钟、便签）" aria-label="搜索组件">' +
      '<button type="button" class="sw-search-clear" id="lib-q-clr" title="清空搜索" hidden>' + icon("X", 13) + "</button></div>" +
      '<div class="lib-tabs" role="tablist"></div>' +
      '<div class="lib-body"></div>' +
      "</div>";

    BoardControls.modal(
      "组件库",
      shell,
      () => {
        const input = document.getElementById("lib-q");
        const clr = document.getElementById("lib-q-clr");
        if (input) {
          input.oninput = () => {
            query = input.value;
            if (clr) clr.hidden = !query.trim();
            renderBody();
          };
        }
        if (clr) {
          clr.onclick = () => {
            query = "";
            if (input) { input.value = ""; input.focus(); }
            clr.hidden = true;
            renderBody();
          };
        }
        renderBody();
      },
      { wide: true },
    );
  }

  window.WidgetLibrary = { open, CATALOG };
})();
