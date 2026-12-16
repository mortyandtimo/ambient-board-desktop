/* Ambient Board — Multi-Select, Marquee Box-Select, Grouping & Contextual Alignment Bar
 * Inspired by modern canvas multi-select and grouping workflows.
 * Flat hairline styling (zero shadows); respects locked cards across all batch actions.
 */
(function () {
  "use strict";

  const D = Desk;
  const P = Plane;
  const { icon } = D;

  const viewport = document.getElementById("viewport");
  const marqueeEl = document.getElementById("marquee");
  const barEl = document.getElementById("sel-bar");

  const selected = new Set();
  let selectMode = false;
  let marquee = null;
  let emptyTap = null;

  function ids() {
    return selected;
  }

  function has(id) {
    return selected.has(id);
  }

  function size() {
    return selected.size;
  }

  function list() {
    const out = [];
    for (const id of selected) {
      const s = D.surfaces.get(id);
      if (s) out.push(s);
    }
    return out;
  }

  function groupMembers(groupId) {
    if (!groupId) return [];
    return D.all().filter((c) => c.groupId === groupId);
  }

  function expandIds(s, singleOnly = false) {
    if (!s) return [];
    if (s.groupId && !singleOnly) return groupMembers(s.groupId).map((c) => c.id);
    return [s.id];
  }

  function isSameGroup(cards) {
    return cards.length >= 2 && !!cards[0].groupId && cards.every((c) => c.groupId === cards[0].groupId);
  }

  function sync() {
    for (const id of [...selected]) {
      if (!D.surfaces.has(id)) selected.delete(id);
    }
    for (const s of D.all()) {
      const el = D.element(s);
      if (!el) continue;
      el.classList.toggle("selected", selected.has(s.id));
      if (s.groupId) el.dataset.groupId = s.groupId;
      else delete el.dataset.groupId;
    }
    viewport.dataset.mode = selectMode ? "select" : "pan";
    const toggleBtn = document.querySelector('[data-action="select"]');
    if (toggleBtn) toggleBtn.classList.toggle("active", selectMode);
    renderBar();
  }

  function renderBar() {
    if (!barEl) return;
    const cards = list();
    if (cards.length < 2) {
      barEl.hidden = true;
      return;
    }
    const unlocked = cards.filter((c) => !c.locked);
    const sameGrp = isSameGroup(cards);
    const allLocked = unlocked.length === 0;
    const disMove = unlocked.length === 0 ? " disabled" : "";
    const pAlignL = planAlign("x");
    const pAlignT = planAlign("y");
    const pDistH = planDistributeH();
    barEl.innerHTML =
      '<span class="sel-count">已选 ' +
      cards.length +
      " 项</span>" +
      '<span class="sel-sep"></span>' +
      '<button type="button" data-sel="' +
      (sameGrp ? "ungroup" : "group") +
      '" title="' +
      (sameGrp ? "解组 (Ctrl+Shift+G)" : "成组 (Ctrl+G)") +
      '">' +
      icon(sameGrp ? "Ungroup" : "Group", 15) +
      "<span>" +
      (sameGrp ? "解组" : "成组") +
      "</span></button>" +
      '<button type="button" data-sel="alignL" title="' +
      D.esc(pAlignL.ok ? "左对齐" : pAlignL.reason) +
      '"' +
      (pAlignL.ok ? "" : " disabled") +
      ">" +
      icon("AlignStartVertical", 15) +
      "<span>左对齐</span></button>" +
      '<button type="button" data-sel="alignT" title="' +
      D.esc(pAlignT.ok ? "顶对齐" : pAlignT.reason) +
      '"' +
      (pAlignT.ok ? "" : " disabled") +
      ">" +
      icon("AlignStartHorizontal", 15) +
      "<span>顶对齐</span></button>" +
      '<button type="button" data-sel="distH" title="' +
      D.esc(pDistH.ok ? "水平等距分布" : pDistH.reason) +
      '"' +
      (pDistH.ok ? "" : " disabled") +
      ">" +
      icon("AlignHorizontalSpaceAround", 15) +
      "<span>水平等距</span></button>" +
      '<span class="sel-sep"></span>' +
      '<button type="button" data-sel="lock" title="' +
      (allLocked ? "解锁所选" : "锁定所选") +
      '">' +
      icon(allLocked ? "Unlock" : "Lock", 15) +
      "<span>" +
      (allLocked ? "解锁" : "锁定") +
      "</span></button>" +
      '<button type="button" class="danger" data-sel="remove" title="移出所选未锁定组件"' +
      disMove +
      ">" +
      icon("Trash2", 15) +
      "<span>移出</span></button>";
    barEl.hidden = false;
  }

  function set(idList) {
    selected.clear();
    for (const id of idList || []) {
      if (D.surfaces.has(id)) selected.add(id);
    }
    sync();
  }

  function clear() {
    if (!selected.size) return;
    selected.clear();
    sync();
  }

  function selectCard(s, singleOnly = false) {
    selected.clear();
    for (const id of expandIds(s, singleOnly)) selected.add(id);
    sync();
  }

  function toggleCard(s, singleOnly = false) {
    const group = expandIds(s, singleOnly);
    const allIn = group.every((id) => selected.has(id));
    for (const id of group) {
      if (allIn) selected.delete(id);
      else selected.add(id);
    }
    sync();
  }

  function setSelectMode(on) {
    selectMode = !!on;
    sync();
  }

  function toggleSelectMode() {
    selectMode = !selectMode;
    sync();
    D.toast(selectMode ? "框选模式已开启（拖拽画布空白处框选，Esc 退出）" : "已切回画布平移模式");
  }

  function groupSelected() {
    const cards = list();
    if (cards.length < 2) return false;
    const before = BoardHistory.capture();
    const gid = "grp-" + Math.random().toString(36).slice(2, 8);
    for (const c of cards) {
      c.groupId = gid;
      D.paint(c);
    }
    D.manual();
    BoardHistory.commit(before, "成组 (" + cards.length + " 项)");
    sync();
    D.toast("已将 " + cards.length + " 个组件编为一组");
    return true;
  }

  function ungroupSelected(targetCard = null) {
    const cards = targetCard ? expandIds(targetCard, false).map((id) => D.surfaces.get(id)).filter(Boolean) : list();
    const gids = new Set(cards.map((c) => c.groupId).filter(Boolean));
    if (!gids.size) return false;
    const before = BoardHistory.capture();
    for (const c of D.all()) {
      if (gids.has(c.groupId)) {
        c.groupId = null;
        D.paint(c);
      }
    }
    D.manual();
    BoardHistory.commit(before, "解组");
    sync();
    D.toast("已解除组件编组");
    return true;
  }

  function hasAnyCollision(rects, fixedList) {
    for (let i = 0; i < rects.length; i++) {
      const a = rects[i];
      for (let j = i + 1; j < rects.length; j++) {
        if (P.collide(a, rects[j], 0)) return true;
      }
      for (const f of fixedList) {
        if (P.collide(a, f, 0)) return true;
      }
    }
    return false;
  }

  function hasMeaningfulMove(moves) {
    return moves.some((m) => Math.abs(m.x - m.card.x) > 0.05 || Math.abs(m.y - m.card.y) > 0.05);
  }

  function planAlign(axis) {
    const label = axis === "x" ? "左对齐" : "顶对齐";
    const cards = list();
    const unlocked = cards.filter((c) => !c.locked);
    if (cards.length < 2) return { ok: false, reason: "至少选择 2 个组件" };
    if (!unlocked.length) return { ok: false, reason: "所选组件均已锁定" };

    const locked = cards.filter((c) => c.locked);
    let anchor;
    if (locked.length) {
      anchor = locked[0][axis];
      if (locked.some((c) => Math.abs(c[axis] - anchor) > 0.5)) {
        return { ok: false, reason: "包含不同位置的锁定组件，无法" + label };
      }
    } else {
      anchor = Math.min(...cards.map((c) => c[axis]));
    }

    const others = D.all().filter((c) => !selected.has(c.id));
    const direct = cards.map((c) => ({
      card: c,
      x: axis === "x" ? (c.locked ? c.x : anchor) : c.x,
      y: axis === "y" ? (c.locked ? c.y : anchor) : c.y,
      w: c.w,
      h: c.h,
    }));
    if (!hasAnyCollision(direct, others)) {
      if (!hasMeaningfulMove(direct)) return { ok: false, already: true, reason: "所选组件已" + label };
      return { ok: true, moves: direct };
    }

    // Fallback: orderly cross-axis stagger along anchor, only if strictly clear of locked & unrelated cards.
    const cross = axis === "x" ? "y" : "x";
    const crossSize = axis === "x" ? "h" : "w";
    const gap = Math.max(8, Number(D.prefs.gap) || 16);
    const ordered = [...cards].sort((a, b) => a[cross] - b[cross] || a[axis] - b[axis]);
    let cursor = Math.min(...ordered.map((c) => c[cross]));
    const staggered = [];
    for (const c of ordered) {
      const rect = { card: c, x: c.x, y: c.y, w: c.w, h: c.h };
      if (!c.locked) {
        rect[axis] = anchor;
        let pos = cursor;
        for (const prev of staggered) {
          if (P.collide(rect, prev, 0) || pos < prev[cross] + prev[crossSize] + gap) {
            if (Math.min(rect[axis] + rect[axis === "x" ? "w" : "h"], prev[axis] + prev[axis === "x" ? "w" : "h"]) > Math.max(rect[axis], prev[axis])) {
              pos = Math.max(pos, prev[cross] + prev[crossSize] + gap);
            }
          }
        }
        rect[cross] = Math.round(pos * 10) / 10;
      }
      staggered.push(rect);
      cursor = Math.max(cursor, rect[cross] + rect[crossSize] + gap);
    }
    if (!hasAnyCollision(staggered, others)) {
      if (!hasMeaningfulMove(staggered)) return { ok: false, already: true, reason: "所选组件已" + label };
      return { ok: true, moves: staggered };
    }

    return { ok: false, reason: label + "会与其他组件重叠，已阻止" };
  }

  function planDistributeH() {
    const cards = list();
    const unlocked = cards.filter((c) => !c.locked);
    if (cards.length < 3) return { ok: false, reason: "至少选择 3 个组件才能水平等距" };
    if (!unlocked.length) return { ok: false, reason: "所选组件均已锁定" };

    const sorted = [...cards].sort((a, b) => a.x - b.x || a.y - b.y);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const sumW = sorted.reduce((acc, c) => acc + c.w, 0);
    const rawGap = (last.x + last.w - first.x - sumW) / (sorted.length - 1);
    const gap = rawGap >= 4 ? rawGap : D.prefs.gap;
    let cursor = first.x + first.w + gap;
    const proposed = sorted.map((c, i) => {
      if (i === 0) return { card: c, x: c.x, y: c.y, w: c.w, h: c.h };
      if (i === sorted.length - 1 && rawGap >= 4) {
        return { card: c, x: c.x, y: c.y, w: c.w, h: c.h };
      }
      const nx = c.locked ? c.x : Math.round(cursor * 10) / 10;
      cursor = nx + c.w + gap;
      return { card: c, x: nx, y: c.y, w: c.w, h: c.h };
    });

    const others = D.all().filter((c) => !selected.has(c.id));
    if (hasAnyCollision(proposed, others)) {
      return { ok: false, reason: "水平等距会与现有或锁定组件重叠，已阻止" };
    }
    if (!hasMeaningfulMove(proposed)) {
      return { ok: false, already: true, reason: "所选组件已水平等距" };
    }
    return { ok: true, moves: proposed };
  }

  function align(axis) {
    const plan = planAlign(axis);
    if (!plan.ok) {
      D.toast(plan.reason);
      return false;
    }
    const before = BoardHistory.capture();
    for (const m of plan.moves) {
      if (!m.card.locked) {
        m.card.x = m.x;
        m.card.y = m.y;
        D.paint(m.card);
      }
    }
    D.manual();
    BoardHistory.commit(before, axis === "x" ? "左对齐" : "顶对齐");
    sync();
    return true;
  }

  function distributeH() {
    const plan = planDistributeH();
    if (!plan.ok) {
      D.toast(plan.reason);
      return false;
    }
    const before = BoardHistory.capture();
    for (const m of plan.moves) {
      if (!m.card.locked) {
        m.card.x = m.x;
        m.card.y = m.y;
        D.paint(m.card);
      }
    }
    D.manual();
    BoardHistory.commit(before, "水平等距分布");
    sync();
    return true;
  }

  function toggleLockSelected() {
    const cards = list();
    if (!cards.length) return false;
    const before = BoardHistory.capture();
    const wantLock = cards.some((c) => !c.locked);
    for (const c of cards) {
      c.locked = wantLock;
      D.render(c);
    }
    D.manual();
    BoardHistory.commit(before, wantLock ? "批量锁定" : "批量解锁");
    sync();
    D.toast(wantLock ? "已锁定所选组件" : "已解锁所选组件");
    return true;
  }

  function removeSelected() {
    const cards = list();
    const unlocked = cards.filter((c) => !c.locked);
    if (!unlocked.length) {
      if (cards.length) D.toast("所选组件均已锁定，请先解锁");
      return false;
    }
    const before = BoardHistory.capture();
    for (const c of unlocked) {
      D.api.remove(c.id);
      selected.delete(c.id);
    }
    D.manual();
    BoardHistory.commit(before, "移出 " + unlocked.length + " 个组件");
    sync();
    D.toast("已移出 " + unlocked.length + " 个组件（Ctrl+Z 可撤销）");
    return true;
  }

  if (barEl) {
    barEl.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-sel]");
      if (!btn || btn.disabled) return;
      const act = btn.dataset.sel;
      if (act === "group") groupSelected();
      else if (act === "ungroup") ungroupSelected();
      else if (act === "alignL") align("x");
      else if (act === "alignT") align("y");
      else if (act === "distH") distributeH();
      else if (act === "lock") toggleLockSelected();
      else if (act === "remove") removeSelected();
    });
  }

  function updateMarquee(sx, sy, cx, cy, baseSet) {
    const x1 = Math.min(sx, cx);
    const y1 = Math.min(sy, cy);
    const x2 = Math.max(sx, cx);
    const y2 = Math.max(sy, cy);
    marqueeEl.hidden = false;
    marqueeEl.style.left = x1 + "px";
    marqueeEl.style.top = y1 + "px";
    marqueeEl.style.width = x2 - x1 + "px";
    marqueeEl.style.height = y2 - y1 + "px";

    const w1 = P.point(x1, y1);
    const w2 = P.point(x2, y2);
    const hit = new Set(baseSet || []);
    for (const s of D.all()) {
      if (s.x < w2.x && s.x + s.w > w1.x && s.y < w2.y && s.y + s.h > w1.y) {
        for (const id of expandIds(s, false)) hit.add(id);
      }
    }
    selected.clear();
    for (const id of hit) selected.add(id);
    sync();
  }

  function hideMarquee() {
    marqueeEl.hidden = true;
  }

  D.api.on("removed", ({ surfaceId }) => {
    if (selected.delete(surfaceId)) sync();
  });

  window.Selection = {
    ids,
    has,
    size,
    list,
    set,
    clear,
    sync,
    selectCard,
    toggleCard,
    expandIds,
    isSameGroup,
    isSelectMode: () => (window.InputBindings ? InputBindings.get().emptyLeftDrag === "select" : true),
    setSelectMode: (on) => {
      if (window.InputBindings) InputBindings.set({ emptyLeftDrag: on ? "select" : "pan" });
    },
    toggleSelectMode: () => {
      const cur = window.InputBindings ? InputBindings.get().emptyLeftDrag === "select" : true;
      if (window.InputBindings) InputBindings.set({ emptyLeftDrag: cur ? "pan" : "select" });
      D.toast(cur ? "已切换为空白左键平移" : "已切换为空白左键框选");
    },
    updateMarquee,
    hideMarquee,
    groupSelected,
    ungroupSelected,
    planAlign,
    planDistributeH,
    align,
    distributeH,
    toggleLockSelected,
    removeSelected,
  };
})();
