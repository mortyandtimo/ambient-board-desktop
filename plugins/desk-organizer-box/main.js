AmbientShell.definePlugin("desk-organizer-box", (ctx) => {
  if (ctx.hasScope("card:dom")) {
    ctx.cards.define("organizer", {
      title: "桌面收纳格",
      icon: "FolderOpen",
      desc: "桌面快捷收纳格，支持网格/清单切换与胶囊收起",
      defaultW: 320,
      defaultH: 228,
      minW: 220,
      minH: 140,
      defaultState: () => ({
        label: "常用收纳格",
        view: "grid",
        items: [
          { name: "GitHub", url: "https://github.com", tag: "代码" },
          { name: "Rust 文档", url: "https://doc.rust-lang.org", tag: "文档" },
          { name: "Linux.do", url: "https://linux.do", tag: "社区" }
        ]
      }),
      mount(el, cardCtx) {
        const render = () => {
          const st = cardCtx.getState();
          const items = Array.isArray(st.items) ? st.items : [];
          const view = st.view === "list" ? "list" : "grid";
          const rows = items.length
            ? items
                .map(
                  (it, i) =>
                    '<div class="org-item" data-idx="' +
                    i +
                    '"><a href="' +
                    cardCtx.esc(it.url || "#") +
                    '" target="_blank" rel="noopener noreferrer"><i>' +
                    cardCtx.esc((it.name || "?").slice(0, 1).toUpperCase()) +
                    "</i><span>" +
                    cardCtx.esc(it.name || "未命名") +
                    "</span>" +
                    (it.tag ? "<em>" + cardCtx.esc(it.tag) + "</em>" : "") +
                    '</a><button type="button" class="org-del" data-org-del="' +
                    i +
                    '" title="移除">×</button></div>'
                )
                .join("")
            : '<div class="org-empty">收纳格为空，在下方输入名称添加</div>';

          el.innerHTML =
            '<div class="org-box ' +
            view +
            '">' +
            '<div class="org-head">' +
            '<input class="org-title" value="' +
            cardCtx.esc(st.label || "桌面收纳格") +
            '" aria-label="收纳格名称" maxlength="20">' +
            '<div class="org-actions">' +
            '<button type="button" data-org-act="view" title="切换网格/清单">' +
            cardCtx.icon(view === "grid" ? "List" : "Grid2x2", 15) +
            "</button></div></div>" +
            '<div class="scrollable org-items">' +
            rows +
            "</div>" +
            '<form class="org-add">' +
            '<input name="name" placeholder="条目名称…" required maxlength="22">' +
            '<input name="url" placeholder="https://…" maxlength="200">' +
            '<button type="submit" title="添加">' +
            cardCtx.icon("Plus", 15) +
            "</button></form></div>";

          const titleInput = el.querySelector(".org-title");
          titleInput.oninput = () => {
            cardCtx.surface.title = titleInput.value.trim() || "桌面收纳格";
            cardCtx.setState({ label: titleInput.value });
          };
          el.querySelector('[data-org-act="view"]').onclick = () => {
            cardCtx.setState({ view: view === "grid" ? "list" : "grid" });
          };
          el.querySelectorAll("[data-org-del]").forEach((b) => {
            b.onclick = (ev) => {
              ev.stopPropagation();
              const next = items.slice();
              next.splice(Number(b.dataset.orgDel), 1);
              cardCtx.setState({ items: next });
            };
          });
          el.querySelector(".org-add").onsubmit = (ev) => {
            ev.preventDefault();
            const fd = new FormData(ev.target);
            const name = String(fd.get("name") || "").trim();
            let url = String(fd.get("url") || "").trim();
            if (!name) return;
            if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
            cardCtx.setState({ items: [...items, { name, url: url || "https://example.com" }] });
          };
        };
        render();
        this._render = render;
      },
      update(el, cardCtx) {
        this.mount(el, cardCtx);
      },
      contextMenu(cardCtx) {
        const st = cardCtx.getState();
        const isGrid = st.view !== "list";
        return [
          {
            icon: isGrid ? "List" : "Grid2x2",
            label: isGrid ? "切换为清单视图" : "切换为图标网格视图",
            run: () => cardCtx.setState({ view: isGrid ? "list" : "grid" })
          }
        ];
      }
    });
  }

  if (ctx.hasScope("shell:menu")) {
    ctx.menu.addDesktopItem(({ point }) => ({
      icon: "FolderOpen",
      label: "新建收纳格",
      run: () => AmbientShell.addPluginCard("desk-organizer-box:organizer", { center: point, focus: true })
    }));
  }
});
