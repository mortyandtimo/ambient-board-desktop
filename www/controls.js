(function () {
  "use strict";
  const D = Desk,
    P = Plane,
    api = D.api,
    { esc, icon } = D;
  const $ = (id) => document.getElementById(id);
  const panel = $("panel"),
    fields = $("fields"),
    file = $("file");
  lucide.createIcons();
  document.querySelectorAll("button[title]").forEach((b) => b.setAttribute("aria-label", b.title));
  const close = () => panel.close();
  $("close").onclick = close;
  panel.addEventListener("click", (e) => {
    if (e.target === panel) {
      const r = panel.getBoundingClientRect();
      if (e.clientX < r.x || e.clientX > r.right || e.clientY < r.y || e.clientY > r.bottom) close();
    }
  });

  function modal(title, html, setup = () => {}, opts = {}) {
    DesktopMenu.hide();
    panel.classList.toggle("wide-modal", !!opts.wide);
    $("panel-title").textContent = title;
    fields.innerHTML = html;
    setup();
    if (!panel.open) panel.showModal();
  }

  function addCardWithUndo(type, opts) {
    const before = BoardHistory.capture();
    const id = LocalCards.add(type, opts);
    BoardHistory.commit(before, "添加" + (LocalCards.types[type]?.[0] || "组件"));
    return id;
  }

  function removeWithUndo(s) {
    const before = BoardHistory.capture();
    api.remove(s.id);
    D.manual();
    BoardHistory.commit(before, "移出" + s.title);
    D.toast("已移出，按 Ctrl+Z 可撤销");
  }

  function duplicateCardWithUndo(s) {
    if (!s) return null;
    const before = BoardHistory.capture();
    const spec = D.cloneSpec(s);
    delete spec.id;
    delete spec.groupId;
    spec.locked = false;
    const center = { x: s.x + s.w / 2 + 28, y: s.y + s.h / 2 + 28 };
    delete spec.x;
    delete spec.y;
    const id = D.create(spec, { local: spec.local || null, center, focus: true });
    BoardHistory.commit(before, "复制" + s.title);
    D.toast("已复制：" + s.title);
    return id;
  }

  function editCard(s) {
    if (!s) return;
    if (window.CardSettingsWindow) {
      const hasConfig = !!(s.packageId || ["rss", "focus", "links"].includes(s.local));
      CardSettingsWindow.open(s.id, hasConfig ? "config" : "appearance");
      return;
    }
    if (s.packageId && window.AmbientSDK) {
      AmbientSDK.v1.openInstanceEditor(s.id);
      return;
    }
    if (s.local === "rss") return RssCard.openConfig(s);
    if (s.local === "focus") return duration(s);
    if (s.local === "links") return editLinks(s);
    if (s.local === "note") {
      D.element(s)?.querySelector("textarea")?.focus();
      return;
    }
    SettingsPanel.openAppearanceForInstance(s.id);
  }

  function context(s, x, y) {
    if (s) DesktopMenu.openCardMenu(s, x, y);
    else DesktopMenu.openDesktopMenu(x, y);
  }

  function info(s) {
    const srcLabel = s.local ? "本地组件" : s.pluginCard ? "插件组件 (" + s.pluginCard + ")" : s.source;
    const values = [
      ["名称", s.title],
      ["来源", srcLabel],
      ["位置", Math.round(s.x) + ", " + Math.round(s.y)],
      ["尺寸", Math.round(s.w) + " × " + Math.round(s.h)],
      ["编组", s.groupId ? "已编组 (" + s.groupId + ")" : "未编组"],
      ["保留", s.pinned ? "常驻" : Math.ceil(s.remainingMs / 1000) + " 秒"],
    ];
    modal(
      "组件属性",
      values.map(([k, v]) => '<div class="row"><span>' + k + "</span><b>" + esc(v) + "</b></div>").join(""),
    );
  }

  $("viewport").addEventListener("contextmenu", (e) => {
    if (e.target.matches("input,textarea")) return;
    e.preventDefault();
    context(D.surfaces.get(e.target.closest("article")?.dataset.surfaceId), e.clientX, e.clientY);
  });

  // Double-click empty desktop surface to hide/reveal widgets over wallpaper
  $("viewport").addEventListener("dblclick", (e) => {
    if (e.target.closest(".surface-card,#sel-bar,#hud-pill,#menu,#settings-win,[data-settings-win],#studio-win,#shortcuts-win,#card-settings-win,dialog")) return;
    D.toggleCardsHidden();
  });

  function form(title, html, button, submit) {
    modal(
      title,
      "<form>" + html + '<div class="end"><button class="primary">' + button + "</button></div></form>",
      () => {
        fields.querySelector("form").onsubmit = (e) => {
          e.preventDefault();
          try {
            if (submit(new FormData(e.target)) !== false) close();
          } catch (err) {
            showError(err.message);
          }
        };
      },
    );
  }
  function showError(text) {
    const msg = fields.querySelector(".error") || fields.appendChild(document.createElement("p"));
    msg.className = "error danger";
    msg.textContent = text;
  }
  function duration(s) {
    form(
      "专注时长",
      '<label>分钟<input name="time" type="number" min="1" max="180" required value="' +
        s.state.duration / 60 +
        '"></label>',
      "应用",
      (data) => {
        const seconds = Number(data.get("time")) * 60;
        api.update(s.id, { state: { duration: seconds, left: seconds, end: 0 } });
      },
    );
  }
  function editLinks(s) {
    const list = s.state.links
      .map(([text], i) => '<button class="wide" data-edit="' + i + '">' + icon("Link", 16) + esc(text) + "</button>")
      .join("");
    modal("快捷访问", list + '<button class="wide" data-edit="-1">' + icon("Plus") + "新建快捷方式</button>", () => {
      fields.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => editLink(s, Number(b.dataset.edit))));
    });
  }
  function editLink(s, index) {
    const [text = "", url = "https://", logo] = s.state.links[index] || [];
    form(
      "编辑快捷方式",
      '<label>名称<input required maxlength="18" name="text" value="' +
        esc(text) +
        '"></label>' +
        '<label>地址<input type="url" required name="url" value="' +
        esc(url) +
        '"></label>' +
        (index < 0 ? "" : '<button type="button" class="danger" id="remove-link">移除</button>'),
      "保存",
      (data) => {
        const dest = new URL(data.get("url"));
        if (!["https:", "http:"].includes(dest.protocol)) throw Error("请输入网页地址");
        const name = data.get("text").trim();
        if (!name) throw Error("请填写名称");
        s.state.links[index < 0 ? s.state.links.length : index] = [
          name,
          dest.href,
          url === data.get("url") ? logo : null,
        ];
        api.update(s.id, {});
      },
    );
    if (index >= 0)
      $("remove-link").onclick = () => {
        s.state.links.splice(index, 1);
        api.update(s.id, {});
        close();
      };
  }

  const COMPASS_CELLS = [
    ["NW", "↖", "左上"],
    ["N", "↑", "正上"],
    ["NE", "↗", "右上"],
    ["W", "←", "左侧"],
    ["C", "·", "居中"],
    ["E", "→", "右侧"],
    ["SW", "↙", "左下"],
    ["S", "↓", "正下"],
    ["SE", "↘", "右下"],
  ];

  function settings(initialTab = "window") {
    if (window.SettingsPanel) {
      SettingsPanel.open(initialTab === "sources" ? "sources" : initialTab === "appearance" ? "appearance" : "window");
      return;
    }
  }

  let dropPoint;
  function choose(point) {
    dropPoint = point;
    file.value = "";
    file.click();
  }
  function mount(text, center) {
    const result = api.loadJsonSpec(text, { center, focus: true });
    if (!result.ok) throw Error(result.error);
    if (!center) P.focus(D.surfaces.get(result.id));
    close();
  }
  async function readFile(f, point, explicit = false) {
    try {
      if (f.name.toLowerCase().endsWith(".json")) return mount(await f.text(), point);
      if (!explicit || !f.name.toLowerCase().endsWith(".js")) throw Error("请拖入 JSON 组件或通过插件中心安装 JS 插件");
      const jsCode = await f.text();
      const baseId = f.name.replace(/\.js$/i, "").toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "local-plugin";
      const res = await AmbientShell.installPlugin({
        id: baseId,
        name: f.name,
        description: "从本地导入的插件脚本",
        scopes: ["card:dom", "style:theme", "style:global", "board:cards", "shell:menu", "storage:kv"],
        jsCode,
        cssCode: "",
      });
      if (!res.ok) throw Error(res.error || "导入失败");
      D.toast("已作为插件安装：" + f.name);
      PluginCenter.open("installed");
    } catch (e) {
      if (panel.open) showError(e.message);
      else D.toast(e.message);
    }
  }
  file.onchange = () => {
    if (file.files.length) readFile(file.files[0], dropPoint, true);
  };
  $("viewport").addEventListener("dragover", (e) => e.preventDefault());
  $("viewport").addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) readFile(e.dataTransfer.files[0], P.point(e.clientX, e.clientY));
  });

  window.BoardControls = {
    context,
    info,
    editLinks,
    duration,
    modal,
    form,
    close,
    choose,
    mount,
    removeWithUndo,
    addCardWithUndo,
    duplicateCardWithUndo,
    editCard,
    settings,
  };
  D.init();
})();
