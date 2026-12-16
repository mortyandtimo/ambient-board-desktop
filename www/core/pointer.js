/* Ambient Board v3.2 — Card Drag, Resize & Click Module
 * Driven exclusively by window.InputDispatcher so card drag NEVER competes with
 * canvas pan or marquee selection. Supports customizable group-single & snap-bypass modifiers.
 */
(function () {
  "use strict";

  const D = Desk;
  const P = Plane;
  const guide = document.querySelector("#guides");

  function card(el) {
    return D.surfaces.get(el.closest(".surface-card")?.dataset.surfaceId);
  }

  function showGuides(lines) {
    const p = P.point(0, 0),
      k = P.scale();
    guide.replaceChildren();
    for (const item of lines) {
      if (item.kind === "gap") {
        const div = document.createElement("div");
        const horiz = item.axis === "x";
        div.className = "g-gap " + (horiz ? "h" : "v");
        const len = Math.max(2, (item.to - item.from) * k);
        const sx = ((horiz ? item.from : item.cross) - p.x) * k;
        const sy = ((horiz ? item.cross : item.from) - p.y) * k;
        div.style.left = (horiz ? sx : sx - 5) + "px";
        div.style.top = (horiz ? sy - 5 : sy) + "px";
        div.style.width = (horiz ? len : 10) + "px";
        div.style.height = (horiz ? 10 : len) + "px";
        div.innerHTML = "<span>" + item.dist + "</span>";
        guide.append(div);
        continue;
      }
      const { axis, edge, start, length } = item;
      const el = document.createElement("i");
      const vertical = axis === "x";
      const rect = [
        ((vertical ? edge : start) - p.x) * k,
        ((vertical ? start : edge) - p.y) * k,
        vertical ? 1 : length * k,
        vertical ? length * k : 1,
      ];
      ["left", "top", "width", "height"].forEach((key, i) => (el.style[key] = rect[i] + "px"));
      guide.append(el);
    }
  }

  function unionBounds(list) {
    const x1 = Math.min(...list.map((c) => c.x));
    const y1 = Math.min(...list.map((c) => c.y));
    const x2 = Math.max(...list.map((c) => c.x + c.w));
    const y2 = Math.max(...list.map((c) => c.y + c.h));
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  function dropTarget(e, s) {
    if (!s.dragPayload) return null;
    const pt = P.point(e.clientX, e.clientY);
    return D.peers(s).find(
      (b) => pt.x > b.x && pt.y > b.y && pt.x < b.x + b.w && pt.y < b.y + b.h && D.contract(s, b),
    );
  }

  function beginGesture(e, s, resize, isToggle, bindings) {
    const S = window.Selection;
    const singleMod = window.InputBindings ? InputBindings.matchesModKey(e, bindings.groupSingleModifier) : false;

    if (!resize && S) {
      if (e.shiftKey) {
        S.toggleCard(s, singleMod);
        if (window.InputDispatcher) InputDispatcher.suppressNextClicks(120);
        return null;
      }
      if (isToggle) {
        if (!S.has(s.id) && S.size()) S.clear();
      } else if (!S.has(s.id)) {
        S.selectCard(s, singleMod);
      } else if (singleMod) {
        S.selectCard(s, true);
      }
    }

    if (s.locked && e.pointerType !== "touch") return null;

    const activeCards =
      !resize && S && S.has(s.id) && S.size() > 1
        ? S.list().filter((c) => !c.locked)
        : !resize && s.groupId && !singleMod
          ? D.all().filter((c) => c.groupId === s.groupId && !c.locked)
          : [s];
    const moving = (activeCards.length ? activeCards : [s]).map((m) => ({
      s: m,
      x: m.x,
      y: m.y,
      w: m.w,
      h: m.h,
    }));

    const state = {
      s,
      resize,
      isToggle: !!isToggle,
      moving,
      movingIds: new Set(moving.map((m) => m.s.id)),
      bounds: unionBounds(moving),
      beforeSnap: window.BoardHistory ? BoardHistory.capture() : null,
      pointer: e.pointerId,
      px: e.clientX,
      py: e.clientY,
      original: { x: s.x, y: s.y, w: s.w, h: s.h },
      active: false,
      target: null,
      hold: null,
      touchTime: e.pointerType === "touch" ? e.timeStamp : 0,
    };

    if (e.pointerType === "touch" && !resize) {
      state.hold = setTimeout(() => {
        if (!state.active) {
          state.cancelledByHold = true;
          if (window.InputDispatcher) InputDispatcher.suppressNextClicks(200);
          BoardControls.context(s, e.clientX, e.clientY);
        }
      }, 540);
    }
    return state;
  }

  function moveGesture(d, e, bindings) {
    if (!d || d.cancelledByHold) return;
    const { s, original: o, resize, moving, movingIds, bounds } = d;
    const dx = (e.clientX - d.px) / P.scale();
    const dy = (e.clientY - d.py) / P.scale();

    if (!d.active) {
      if (Math.hypot(dx, dy) * P.scale() < 6) return;
      clearTimeout(d.hold);
      if (d.touchTime && s.locked) return;
      d.active = true;
      for (const m of moving) D.element(m.s)?.classList.add("moving");
      try {
        D.element(s)?.setPointerCapture(e.pointerId);
      } catch {}
    }

    if (d.target) D.element(d.target)?.classList.remove("drop-target");
    const bypassSnap = window.InputBindings ? InputBindings.matchesModKey(e, bindings.snapBypassModifier) : false;

    if (resize) {
      const r = { ...o };
      if (resize.includes("e")) r.w = o.w + dx;
      if (resize.includes("s")) r.h = o.h + dy;
      showGuides(bypassSnap ? [] : P.snap(r, D.peers(s), D.prefs.gap, D.prefs.snapThreshold, resize));
      r.w = P.clamp(r.w, s.minW || 128, s.maxW || 1200);
      r.h = P.clamp(r.h, s.minH || 60, s.maxH || 1200);
      const effectiveShape = window.AppearanceEngine ? AppearanceEngine.resolveForCard(s).shapeMode : null;
      if (s.sizing === "aspect") {
        r.h = r.w / (s.ratio || 1);
      } else if (effectiveShape === "circle") {
        const side = P.clamp(Math.max(r.w, r.h), Math.max(s.minW || 100, s.minH || 100), Math.min(s.maxW || 900, s.maxH || 900));
        r.w = side;
        r.h = side;
      }
      Object.assign(s, r);
      D.paint(s);
      return;
    }

    if (moving.length === 1) {
      const r = { ...o, x: o.x + dx, y: o.y + dy };
      d.target = dropTarget(e, s);
      if (d.target) D.element(d.target)?.classList.add("drop-target");
      showGuides(bypassSnap || d.target ? [] : P.snap(r, D.peers(s), D.prefs.gap, D.prefs.snapThreshold, null));
      Object.assign(s, r);
      D.paint(s);
      return;
    }

    const stationary = D.all().filter((b) => !movingIds.has(b.id));
    const groupRect = { x: bounds.x + dx, y: bounds.y + dy, w: bounds.w, h: bounds.h };
    showGuides(bypassSnap ? [] : P.snap(groupRect, stationary, D.prefs.gap, D.prefs.snapThreshold, null));
    const adx = groupRect.x - bounds.x;
    const ady = groupRect.y - bounds.y;
    for (const m of moving) {
      m.s.x = m.x + adx;
      m.s.y = m.y + ady;
      D.paint(m.s);
    }
  }

  function endGesture(d, e, cancel = false) {
    if (!d) return false;
    clearTimeout(d.hold);
    const { s, target, moving, beforeSnap } = d;
    if (!d.active) {
      if (!d.isToggle && !d.cancelledByHold && !cancel && !e.shiftKey && !d.resize && window.Selection && Selection.size() > 1 && !s.groupId) {
        Selection.selectCard(s, false);
      }
      return false;
    }

    showGuides([]);
    for (const m of moving) D.element(m.s)?.classList.remove("moving");
    if (target) D.element(target)?.classList.remove("drop-target");
    try {
      if (e && e.pointerId != null) D.element(s)?.releasePointerCapture(e.pointerId);
    } catch {}
    if (!D.element(s)) return true;

    if (cancel || target) {
      for (const m of moving) {
        m.s.x = m.x;
        m.s.y = m.y;
        m.s.w = m.w;
        m.s.h = m.h;
        D.paint(m.s);
      }
      if (!cancel && target) D.api.performDrop(s.id, target.id);
      return true;
    }

    if (moving.length === 1) {
      if (d.resize) {
        if (d.resize.includes("s") && s.sizing === "free") s.customH = s.h;
        D.measure(s);
      }
      D.settleUser([s]);
      D.manual();
      if (window.BoardHistory) BoardHistory.commit(beforeSnap, d.resize ? "调整尺寸" : "移动组件");
    } else {
      D.settleUser(moving.map((m) => m.s));
      D.manual();
      if (window.BoardHistory) BoardHistory.commit(beforeSnap, "移动 " + moving.length + " 个组件");
    }
    return true;
  }

  P.world.addEventListener("dragstart", (e) => e.preventDefault());
  P.world.addEventListener("click", (e) => {
    const s = card(e.target);
    if (!s) return;
    if (s.capsule) {
      D.api.update(s.id, { capsule: false });
      return;
    }
    if (s.local) {
      LocalCards.click(s, e);
      return;
    }
    const control = e.target.closest("[data-ui-action]");
    if (control) D.api.dispatchAction(s.id, control.dataset.uiAction, JSON.parse(control.dataset.uiPayload || "{}"));
  });

  for (const name of ["change", "keydown"]) {
    P.world.addEventListener(name, (e) => {
      if (name === "keydown" && (e.key !== "Enter" || e.isComposing)) return;
      const s = card(e.target);
      if (!s || s.local) return;
      const field = e.target.dataset;
      const act = name === "change" ? field.uiChange : field.uiSubmit;
      if (act) D.api.dispatchAction(s.id, act, { field: field.uiField }, { value: e.target.value });
    });
  }

  window.CardPointer = { beginGesture, moveGesture, endGesture };
})();
