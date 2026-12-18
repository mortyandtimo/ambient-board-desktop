/* Ambient Board v3.2 — Streamlined Flat L1 Right-Click System
 * Empty desktop menu: 添加组件、新建便签、整理桌面 (+ contextual 撤销/重做)、设置.
 * Card menu: 编辑、外观 (direct to instance appearance)、锁定、复制 (+ contextual 编组/对齐)、移出.
 * Zero cascading display/opacity/hotkey submenus — all full settings live in SettingsPanel.
 */
(function () {
  "use strict";

  const D = Desk;
  const P = Plane;
  const { esc, icon } = D;

  const menuEl = document.getElementById("menu");

  function hide() {
    menuEl.hidden = true;
  }

  function buildList(container, items) {
    container.replaceChildren();
    for (let entry of items) {
      if (!entry) {
        container.append(document.createElement("hr"));
        continue;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      if (entry.submenu) {
        btn.title = entry.label;
        entry = { ...entry, hint: "›", run: () => popup(
          menuEl.offsetLeft, menuEl.offsetTop,
          [{ icon: "ChevronLeft", label: "返回", run: () => popup(menuEl.offsetLeft, menuEl.offsetTop, items) }, null,
           ...entry.submenu.filter((item) => !item || item.label)]) };
      }
      if (entry.danger) btn.className = "danger";
      if (entry.disabled) {
        btn.disabled = true;
        if (entry.title) btn.title = entry.title;
      }
      const icoHtml = entry.icon ? icon(entry.icon, 15) : '<span class="m-sp"></span>';
      const hintHtml = entry.hint ? '<span class="m-hint">' + esc(entry.hint) + "</span>" : "";
      btn.innerHTML = icoHtml + '<span class="m-label">' + esc(entry.label) + "</span>" + hintHtml;
      btn.onclick = () => {
        if (btn.disabled) return;
        hide();
        if (typeof entry.run === "function") entry.run();
      };
      container.append(btn);
    }
  }

  function popup(x, y, items) {
    buildList(menuEl, items);
    menuEl.hidden = false;
    menuEl.style.left = P.clamp(x, 8, Math.max(8, innerWidth - menuEl.offsetWidth - 8)) + "px";
    menuEl.style.top = P.clamp(y, 8, Math.max(8, innerHeight - menuEl.offsetHeight - 8)) + "px";
  }

  function openDesktopMenu(x, y) {
    const point = P.point(x, y);
    const items = [
      { icon: "Plus", label: "添加组件", run: () => WidgetLibrary.open(point) },
      {
        icon: "StickyNote",
        label: "新建便签",
        run: () => {
          const id = BoardControls.addCardWithUndo("note", { center: point, focus: true });
          const c = D.surfaces.get(id);
          if (c) D.element(c)?.querySelector("textarea")?.focus();
        },
      },
    ];

    const note = window.AmbientSDK?.v1.getPackage("note");
    if (note ? !note.enabled : !LocalCards.types.note) items.pop();
    const extras = window.AmbientShell?.getDesktopMenuItems(point) || [];
    if (extras.length) items.push(null, ...extras);
    if (window.BoardHistory && (BoardHistory.canUndo() || BoardHistory.canRedo())) {
      items.push(null);
      if (BoardHistory.canUndo()) {
        items.push({ icon: "Undo2", label: "撤销：" + BoardHistory.peekUndo(), hint: "Ctrl+Z", run: BoardHistory.undo });
      }
      if (BoardHistory.canRedo()) {
        items.push({ icon: "Redo2", label: "重做：" + BoardHistory.peekRedo(), hint: "Ctrl+Y", run: BoardHistory.redo });
      }
    }

    items.push(
      null,
      ...(window.ShortcutsWindow ? [{ icon: "Keyboard", label: "快捷键…", hint: InputBindings.get().shortcutShortcuts || "Alt+K", run: () => window.ShortcutsWindow && ShortcutsWindow.open() }] : []),
      { icon: "SlidersHorizontal", label: "设置", hint: InputBindings.get().shortcutSettings || "Ctrl+,", run: () => SettingsPanel.open("window") },
    );
    popup(x, y, items);
  }

  function openCardMenu(s, x, y) {
    const hasConfig = !!(s.packageId || ["rss", "focus", "links"].includes(s.local));
    const items = [
      {
        icon: "SlidersHorizontal",
        label: "组件设置…",
        run: () => (window.CardSettingsWindow ? CardSettingsWindow.open(s.id, hasConfig ? "config" : "appearance") : BoardControls.editCard(s)),
      },
      {
        icon: "Palette",
        label: "外观与材质…",
        run: () => (window.CardSettingsWindow ? CardSettingsWindow.open(s.id, "appearance") : SettingsPanel.openAppearanceForInstance(s.id)),
      },
      {
        icon: s.locked ? "Unlock" : "Lock",
        label: s.locked ? "解锁" : "锁定",
        run: () => {
          const before = BoardHistory.capture();
          D.manual();
          D.api.update(s.id, { locked: !s.locked });
          BoardHistory.commit(before, s.locked ? "解锁组件" : "锁定组件");
        },
      },
      { icon: "Copy", label: "复制", run: () => BoardControls.duplicateCardWithUndo(s) },
    ];

    const extras = window.AmbientShell?.getCardMenuItems(s) || [];
    if (extras.length) items.push(null, ...extras);
    if (s.packageId && window.WidgetStudio) {
      items.push({ icon: "Sparkles", label: "复制为我的组件…", run: () => WidgetStudio.openClone(s.packageId) });
    }

    if (Selection.size() >= 2 && Selection.has(s.id)) {
      const same = Selection.isSameGroup(Selection.list());
      const pL = Selection.planAlign("x");
      const pT = Selection.planAlign("y");
      const pD = Selection.planDistributeH();
      items.push(
        null,
        {
          icon: same ? "Ungroup" : "Group",
          label: same ? "解组" : "编组",
          hint: same ? "Ctrl+Shift+G" : "Ctrl+G",
          run: () => (same ? Selection.ungroupSelected() : Selection.groupSelected()),
        },
        { icon: "AlignStartVertical", label: "左对齐", disabled: !pL.ok, title: pL.reason, run: () => Selection.align("x") },
        { icon: "AlignStartHorizontal", label: "顶对齐", disabled: !pT.ok, title: pT.reason, run: () => Selection.align("y") },
        { icon: "AlignHorizontalSpaceAround", label: "水平等距", disabled: !pD.ok, title: pD.reason, run: () => Selection.distributeH() },
      );
    } else if (s.groupId) {
      items.push(null, { icon: "Ungroup", label: "解组", run: () => Selection.ungroupSelected(s) });
    }

    items.push(null, { icon: "Trash2", label: "移出", danger: true, run: () => BoardControls.removeWithUndo(s) });
    popup(x, y, items);
  }

  document.addEventListener("pointerdown", (e) => {
    if (!menuEl.contains(e.target)) hide();
  });

  document.addEventListener(
    "keydown",
    (e) => {
      if (menuEl.hidden) return;
      const btns = [...menuEl.querySelectorAll(":scope > button:not(:disabled)")];
      const idx = btns.indexOf(document.activeElement);
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        hide();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!btns.length) return;
        e.preventDefault();
        e.stopPropagation();
        const next = e.key === "ArrowDown" ? (idx < 0 ? 0 : (idx + 1) % btns.length) : idx <= 0 ? btns.length - 1 : idx - 1;
        btns[next].focus();
      } else if ((e.key === "Enter" || e.key === " ") && idx >= 0) {
        e.preventDefault();
        e.stopPropagation();
        btns[idx].click();
      }
    },
    true,
  );

  window.DesktopMenu = { openDesktopMenu, openCardMenu, hide };
})();
