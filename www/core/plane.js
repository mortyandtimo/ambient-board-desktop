(function () {
  "use strict";
  const viewport = document.getElementById("viewport");
  const world = document.getElementById("world");
  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  const camera = Panzoom(world, {
    noBind: true,
    maxScale: 2.5,
    minScale: 0.1,
    cursor: "default",
  });
  const scale = () => camera.getScale();
  function panByScreen(dxScreen, dyScreen) {
    const k = scale();
    camera.pan(dxScreen / k, dyScreen / k, { relative: true, animate: false });
  }
  // Panzoom translates in world units, with the viewport centre as transform origin.
  function point(x, y) {
    const pan = camera.getPan();
    return {
      x: (x - innerWidth / 2) / scale() + innerWidth / 2 - pan.x,
      y: (y - innerHeight / 2) / scale() + innerHeight / 2 - pan.y,
    };
  }
  function visible(pad = 12) {
    const a = point(pad, pad);
    const b = point(innerWidth - pad, innerHeight - pad);
    return { ...a, w: b.x - a.x, h: b.y - a.y };
  }
  function fitsIn(rect, box) {
    return (
      rect.x >= box.x - 0.5 &&
      rect.y >= box.y - 0.5 &&
      rect.x + rect.w <= box.x + box.w + 0.5 &&
      rect.y + rect.h <= box.y + box.h + 0.5
    );
  }
  function go(x, y, k) {
    camera.zoom(clamp(k, 0.1, 2.5), { animate: false });
    camera.pan(x, y, { animate: false });
  }
  function focus(s) {
    const screen = visible();
    if (fitsIn(s, screen)) return;
    go(
      innerWidth / 2 - s.x - s.w / 2,
      innerHeight / 2 - s.y - s.h / 2,
      Math.min(scale(), (innerWidth - 36) / s.w, (innerHeight - 72) / s.h),
    );
  }
  // Minimal camera nudge: keeps zero pan whenever card already fits on screen, and otherwise
  // shifts only the overflow amount instead of teleporting the card to viewport center.
  function reveal(s) {
    if (fitsIn(s, visible(4))) return;
    const box = visible(12);
    const k = scale();
    if (s.w > box.w || s.h > box.h) {
      focus(s);
      return;
    }
    const pan = camera.getPan();
    let dx = 0, dy = 0;
    if (s.x < box.x) dx = box.x - s.x;
    else if (s.x + s.w > box.x + box.w) dx = box.x + box.w - (s.x + s.w);
    if (s.y < box.y) dy = box.y - s.y;
    else if (s.y + s.h > box.y + box.h) dy = box.y + box.h - (s.y + s.h);
    if (Math.abs(dx) > 0.2 || Math.abs(dy) > 0.2) {
      go(pan.x + dx, pan.y + dy, k);
    }
  }
  function fit(list) {
    if (!list.length) return go(0, 0, 1);
    const left = Math.min(...list.map((c) => c.x)),
      top = Math.min(...list.map((c) => c.y));
    const right = Math.max(...list.map((c) => c.x + c.w)),
      bottom = Math.max(...list.map((c) => c.y + c.h));
    const k = Math.min(1, (innerWidth - 36) / (right - left), (innerHeight - 72) / (bottom - top));
    go((innerWidth - left - right) / 2, (innerHeight - top - bottom) / 2, k);
  }
  function zoom(s, x = innerWidth / 2, y = innerHeight / 2) {
    camera.zoomToPoint(clamp(s, 0.1, 2.5), { clientX: x, clientY: y }, { animate: false });
  }
  world.addEventListener("panzoomchange", () => {
    const pan = camera.getPan(),
      k = scale(),
      grid = 24 * k * (k < 0.45 ? 4 : 1);
    viewport.style.backgroundSize = grid + "px " + grid + "px";
    viewport.style.backgroundPosition =
      pan.x * k + (innerWidth * (1 - k)) / 2 + "px " + (pan.y * k + (innerHeight * (1 - k)) / 2) + "px";
    if (window.Desk && typeof window.Desk.refreshHud === "function") window.Desk.refreshHud();
  });

  // gap === 0 checks true physical overlap (allowing tight 0-15px free placement); gap > 0 enforces breathing clearance.
  function collide(a, b, gap = 0) {
    const pad = gap > 0 ? gap - 0.01 : -0.5;
    return (
      a.x < b.x + b.w + pad &&
      b.x < a.x + a.w + pad &&
      a.y < b.y + b.h + pad &&
      b.y < a.y + a.h + pad
    );
  }

  function edgeDist(a, b) {
    const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), 0);
    const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h), 0);
    return Math.hypot(dx, dy);
  }

  function unionRect(list) {
    const x1 = Math.min(...list.map((c) => c.x));
    const y1 = Math.min(...list.map((c) => c.y));
    const x2 = Math.max(...list.map((c) => c.x + c.w));
    const y2 = Math.max(...list.map((c) => c.y + c.h));
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  // Anchor-preserving placement for automatic background spawns & Arrange (existing peers never drift).
  function place(s, others, gap, screen) {
    const r = { ...s };
    const xs = new Set([s.x]),
      ys = new Set([s.y]);
    if (screen) {
      xs.add(screen.x).add(screen.x + screen.w - s.w);
      ys.add(screen.y).add(screen.y + screen.h - s.h);
    }
    const near = others.filter(
      (b) => collide(s, b, Math.max(s.w, s.h) * 2 + gap) || (screen && collide(screen, b, gap)),
    );
    if (!screen && !near.some((b) => collide(s, b, gap))) return s;
    for (const b of near) {
      xs.add(b.x - s.w - gap)
        .add(b.x + b.w + gap)
        .add(b.x)
        .add(b.x + b.w - s.w);
      ys.add(b.y - s.h - gap)
        .add(b.y + b.h + gap)
        .add(b.y)
        .add(b.y + b.h - s.h);
    }
    if (screen && screen.w > s.w && screen.h > s.h) {
      const stepX = Math.max(48, Math.round((screen.w - s.w) / 8));
      const stepY = Math.max(48, Math.round((screen.h - s.h) / 8));
      for (let gx = screen.x; gx <= screen.x + screen.w - s.w; gx += stepX) xs.add(gx);
      for (let gy = screen.y; gy <= screen.y + screen.h - s.h; gy += stepY) ys.add(gy);
    }
    let best = Infinity,
      nextX,
      nextY;
    for (const x of xs)
      for (const y of ys) {
        let score = (x - s.x) ** 2 + (y - s.y) ** 2;
        if (
          screen &&
          (x < screen.x - 0.1 ||
            x + s.w > screen.x + screen.w + 0.1 ||
            y < screen.y - 0.1 ||
            y + s.h > screen.y + screen.h + 0.1)
        )
          score += 100000000;
        if (score >= best) continue;
        r.x = x;
        r.y = y;
        if (others.some((b) => collide(r, b, gap))) continue;
        best = score;
        nextX = x;
        nextY = y;
      }
    if (isFinite(best)) {
      s.x = nextX;
      s.y = nextY;
    } else if (others.length) {
      s.y = Math.max(...others.map((b) => b.y + b.h + gap));
    }
    return s;
  }

  function spawn(s, others, gap) {
    const box = visible(),
      d = s.preferredDir || "C";
    s.x = box.x + (box.w - s.w) * (d.includes("E") ? 1 : d.includes("W") ? 0 : 0.5);
    s.y = box.y + (box.h - s.h) * (d.includes("N") ? 0 : d.includes("S") ? 1 : 0.5);
    return place(s, others, gap, box);
  }

  // Viewport-clamped local insertion around a right-click / library point:
  // clamps inward inside the visible screen, finds the closest non-overlapping slot inside
  // the viewport without pushing peers or panning the camera, and falls back smoothly if packed.
  function placeNear(s, anchorPt, others, gap) {
    const searchIn = (box, pad) => {
      if (box.w < s.w - 0.1 || box.h < s.h - 0.1) return null;
      const maxX = box.x + box.w - s.w;
      const maxY = box.y + box.h - s.h;
      const wantX = clamp(anchorPt.x - s.w / 2, box.x, maxX);
      const wantY = clamp(anchorPt.y - s.h / 2, box.y, maxY);
      const r = { x: wantX, y: wantY, w: s.w, h: s.h };
      if (!others.some((b) => collide(r, b, pad))) return { x: wantX, y: wantY };

      const xs = new Set([wantX, box.x, maxX]);
      const ys = new Set([wantY, box.y, maxY]);
      for (const b of others) {
        xs.add(clamp(b.x - s.w - pad, box.x, maxX))
          .add(clamp(b.x + b.w + pad, box.x, maxX))
          .add(clamp(b.x, box.x, maxX))
          .add(clamp(b.x + b.w - s.w, box.x, maxX));
        ys.add(clamp(b.y - s.h - pad, box.y, maxY))
          .add(clamp(b.y + b.h + pad, box.y, maxY))
          .add(clamp(b.y, box.y, maxY))
          .add(clamp(b.y + b.h - s.h, box.y, maxY));
      }
      for (let i = 0; i <= 12; i++) {
        xs.add(box.x + ((maxX - box.x) * i) / 12);
        ys.add(box.y + ((maxY - box.y) * i) / 12);
      }
      let best = Infinity, bx = null, by = null;
      for (const x of xs) {
        if (x < box.x - 0.1 || x + s.w > box.x + box.w + 0.1) continue;
        for (const y of ys) {
          if (y < box.y - 0.1 || y + s.h > box.y + box.h + 0.1) continue;
          const d2 = (x - wantX) ** 2 + (y - wantY) ** 2;
          if (d2 >= best) continue;
          r.x = x;
          r.y = y;
          if (others.some((b) => collide(r, b, pad))) continue;
          best = d2;
          bx = x;
          by = y;
        }
      }
      return bx !== null ? { x: bx, y: by } : null;
    };

    const stdBox = visible(12);
    const tightBox = visible(2);
    const hit =
      searchIn(stdBox, gap) ||
      searchIn(stdBox, 4) ||
      searchIn(stdBox, 0) ||
      searchIn(tightBox, 2) ||
      searchIn(tightBox, 0);
    if (hit) {
      s.x = Math.round(hit.x * 10) / 10;
      s.y = Math.round(hit.y * 10) / 10;
      return { placedInView: true };
    }
    s.x = clamp(anchorPt.x - s.w / 2, stdBox.x, stdBox.x + Math.max(0, stdBox.w - s.w));
    s.y = clamp(anchorPt.y - s.h / 2, stdBox.y, stdBox.y + Math.max(0, stdBox.h - s.h));
    place(s, others, gap, stdBox);
    return { placedInView: fitsIn(s, tightBox) };
  }

  // Packs a grouped set of cards into one rigid layout unit for arrange():
  // preserves exact relative offsets when already a cohesive cluster, or flows members tightly
  // side-by-side when previously dispersed across the desktop.
  function packGroup(members, allCards, gap, maxW) {
    const box = unionRect(members);
    const mSet = new Set(members);
    const hasIntruder = allCards.some((c) => !mSet.has(c) && collide(box, c, 0));
    const areaSum = members.reduce((acc, m) => acc + m.w * m.h, 0);
    const fillRatio = box.w * box.h > 0 ? areaSum / (box.w * box.h) : 1;
    if (!hasIntruder && fillRatio >= 0.45) {
      return {
        members: members.map((m) => ({ card: m, ox: m.x - box.x, oy: m.y - box.y })),
        w: box.w,
        h: box.h,
      };
    }
    const sorted = [...members].sort((a, b) => a.y - b.y || a.x - b.x);
    const limit = Math.max(maxW, Math.max(...sorted.map((m) => m.w)));
    let cx = 0, cy = 0, rowH = 0, maxRight = 0;
    const placed = [];
    for (const m of sorted) {
      if (cx > 0 && cx + m.w > limit + 0.5) {
        cx = 0;
        cy += rowH + gap;
        rowH = 0;
      }
      placed.push({ card: m, ox: cx, oy: cy });
      maxRight = Math.max(maxRight, cx + m.w);
      cx += m.w + gap;
      rowH = Math.max(rowH, m.h);
    }
    return { members: placed, w: maxRight, h: cy + rowH };
  }

  // User-priority release solver:
  // 1. If user drop/resize has ZERO physical overlap, nothing moves (0.00px forced repulsion!).
  // 2. If user drop/resize overlaps a locked card, only the user card nudges minimally off the locked card.
  // 3. If user drop/resize overlaps unlocked neighbors, the user card STAYS PUT and overlapped neighbors slide aside locally.
  function resolveUserDrop(anchors, allCards, gap = 14) {
    if (!anchors || !anchors.length) return [];
    const anchorSet = new Set(anchors);
    const locked = allCards.filter((c) => c.locked && !anchorSet.has(c));
    const pushGap = Math.max(8, Math.min(Number(gap) || 14, 16));

    // Step A: Keep locked cards immovable; minimally nudge anchors only if physically overlapping a locked card.
    if (locked.length && anchors.some((a) => locked.some((l) => collide(a, l, 0)))) {
      const ub = unionRect(anchors);
      const offsets = [];
      const seen = new Set();
      const addOff = (dx, dy) => {
        const k = Math.round(dx * 2) + "|" + Math.round(dy * 2);
        if (seen.has(k)) return;
        seen.add(k);
        offsets.push([dx, dy]);
      };
      for (const l of locked) {
        if (!anchors.some((a) => collide(a, l, 0))) continue;
        for (const pad of [6, 1]) {
          addOff(l.x + l.w + pad - ub.x, 0);
          addOff(l.x - pad - ub.w - ub.x, 0);
          addOff(0, l.y + l.h + pad - ub.y);
          addOff(0, l.y - pad - ub.h - ub.y);
        }
      }
      // 2-axis fallback combinations
      const xs = [0], ys = [0];
      for (const l of locked) {
        xs.push(l.x + l.w + 6 - ub.x, l.x - 6 - ub.w - ub.x);
        ys.push(l.y + l.h + 6 - ub.y, l.y - 6 - ub.h - ub.y);
      }
      for (const dx of xs) for (const dy of ys) addOff(dx, dy);

      let bestOff = null, bestScore = Infinity;
      for (const [dx, dy] of offsets) {
        const sc = Math.hypot(dx, dy);
        if (sc >= bestScore) continue;
        const hit = anchors.some((a) => {
          const moved = { x: a.x + dx, y: a.y + dy, w: a.w, h: a.h };
          return locked.some((l) => collide(moved, l, 0));
        });
        if (!hit) {
          bestScore = sc;
          bestOff = [dx, dy];
        }
      }
      if (bestOff) {
        for (const a of anchors) {
          a.x += bestOff[0];
          a.y += bestOff[1];
        }
      }
    }

    // Step B: Fast exit when ZERO physical overlap exists with any unlocked neighbor.
    const fixed = [...locked, ...anchors];
    const remaining = allCards.filter((c) => !c.locked && !anchorSet.has(c));
    const hasOverlap = (u) => fixed.some((f) => collide(u, f, 0));
    if (!remaining.some(hasOverlap)) return [];

    // Step C: Local push-aside wave — move ONLY physically overlapped unlocked neighbors.
    const ub = unionRect(anchors);
    const acx = ub.x + ub.w / 2;
    const acy = ub.y + ub.h / 2;
    const pushed = [];

    let guard = remaining.length + 2;
    while (guard-- > 0) {
      let pickIdx = -1;
      let pickDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const u = remaining[i];
        if (!hasOverlap(u)) continue;
        const d = Math.hypot(u.x + u.w / 2 - acx, u.y + u.h / 2 - acy);
        if (d < pickDist) {
          pickDist = d;
          pickIdx = i;
        }
      }
      if (pickIdx < 0) break;

      const u = remaining.splice(pickIdx, 1)[0];
      const nearFixed = fixed.filter((f) => edgeDist(u, f) <= Math.max(u.w, u.h) + pushGap * 2 + 80);
      const cands = [];
      const seen = new Set();
      const pushCand = (cx, cy) => {
        const rx = Math.round(cx * 10) / 10;
        const ry = Math.round(cy * 10) / 10;
        const k = rx + "|" + ry;
        if (seen.has(k)) return;
        seen.add(k);
        const test = { x: rx, y: ry, w: u.w, h: u.h };
        if (fixed.some((f) => collide(test, f, 0))) return;
        cands.push({ x: rx, y: ry });
      };

      // 1. Pure 1-axis slides first (keeps freeform cross coordinate untouched!)
      for (const f of nearFixed) {
        for (const pad of [pushGap, 4]) {
          pushCand(f.x + f.w + pad, u.y);
          pushCand(f.x - u.w - pad, u.y);
          pushCand(u.x, f.y + f.h + pad);
          pushCand(u.x, f.y - u.h - pad);
        }
      }
      // 2. 2-axis local fallback around nearby fixed cards
      const xs = new Set([u.x]);
      const ys = new Set([u.y]);
      for (const f of nearFixed) {
        xs.add(f.x + f.w + pushGap).add(f.x - u.w - pushGap).add(f.x).add(f.x + f.w - u.w);
        ys.add(f.y + f.h + pushGap).add(f.y - u.h - pushGap).add(f.y).add(f.y + f.h - u.h);
      }
      for (const cx of xs) for (const cy of ys) pushCand(cx, cy);

      let best = null;
      let bestCost = Infinity;
      const tightPad = Math.min(6, pushGap);
      for (const cd of cands) {
        const test = { x: cd.x, y: cd.y, w: u.w, h: u.h };
        let bumps = 0;
        for (const r of remaining) if (collide(test, r, 0)) bumps++;
        const tooTight = fixed.some((f) => collide(test, f, tightPad)) ? 18 : 0;
        const cost = Math.hypot(cd.x - u.x, cd.y - u.y) + bumps * 160 + tooTight;
        if (cost < bestCost) {
          bestCost = cost;
          best = cd;
        }
      }
      if (best) {
        u.x = best.x;
        u.y = best.y;
      } else {
        u.y = Math.max(...fixed.map((f) => f.y + f.h + pushGap));
      }
      pushed.push(u);
      fixed.push(u);
    }

    return pushed;
  }

  function crossMid(a, b, otherAxis, otherSize) {
    const lo = Math.max(a[otherAxis], b[otherAxis]);
    const hi = Math.min(a[otherAxis] + a[otherSize], b[otherAxis] + b[otherSize]);
    return (lo + hi) / 2;
  }

  function findEqualGap(rect, others, axis, size, otherAxis, otherSize, thresh) {
    const maxReach = 120 / scale();
    const band = others.filter((b) => {
      const ov =
        Math.min(rect[otherAxis] + rect[otherSize], b[otherAxis] + b[otherSize]) -
        Math.max(rect[otherAxis], b[otherAxis]);
      return ov > 12;
    });
    if (band.length < 2) return null;

    const lefts = band
      .filter((b) => b[axis] + b[size] <= rect[axis] + thresh)
      .sort((a, b) => b[axis] + b[size] - (a[axis] + a[size]));
    const rights = band
      .filter((b) => b[axis] >= rect[axis] + rect[size] - thresh)
      .sort((a, b) => a[axis] - b[axis]);

    let best = null;
    const consider = (delta, dist, spans) => {
      if (Math.abs(delta) >= thresh || dist < 4 || dist > 140) return;
      if (!best || Math.abs(delta) < Math.abs(best.delta)) best = { delta, dist, spans };
    };

    if (lefts.length && rights.length) {
      const L = lefts[0],
        R = rights[0];
      const free = R[axis] - (L[axis] + L[size]) - rect[size];
      if (free >= 8 && free / 2 <= maxReach) {
        const g = free / 2;
        const target = L[axis] + L[size] + g;
        consider(target - rect[axis], g, [
          { from: L[axis] + L[size], to: target, cross: crossMid(rect, L, otherAxis, otherSize) },
          { from: target + rect[size], to: R[axis], cross: crossMid(rect, R, otherAxis, otherSize) },
        ]);
      }
    }

    if (lefts.length >= 2) {
      const B = lefts[0],
        A = lefts[1];
      const gapAB = B[axis] - (A[axis] + A[size]);
      if (gapAB >= 4 && gapAB <= 140 && rect[axis] - (B[axis] + B[size]) <= maxReach + thresh) {
        const target = B[axis] + B[size] + gapAB;
        consider(target - rect[axis], gapAB, [
          { from: A[axis] + A[size], to: B[axis], cross: crossMid(A, B, otherAxis, otherSize) },
          { from: B[axis] + B[size], to: target, cross: crossMid(rect, B, otherAxis, otherSize) },
        ]);
      }
    }

    if (rights.length >= 2) {
      const A = rights[0],
        B = rights[1];
      const gapAB = B[axis] - (A[axis] + A[size]);
      if (gapAB >= 4 && gapAB <= 140 && A[axis] - (rect[axis] + rect[size]) <= maxReach + thresh) {
        const target = A[axis] - gapAB - rect[size];
        consider(target - rect[axis], gapAB, [
          { from: target + rect[size], to: A[axis], cross: crossMid(rect, A, otherAxis, otherSize) },
          { from: A[axis] + A[size], to: B[axis], cross: crossMid(A, B, otherAxis, otherSize) },
        ]);
      }
    }
    return best;
  }

  // Gentle, local-only snap: 96px radius, gap rails only for side-by-side cards, zero phantom grid corridors.
  function snap(rect, others, gap, threshold, resize) {
    const guides = [];
    if (!threshold) return guides;
    const thresh = threshold / scale();
    const radius = 96 / scale();
    const centerThresh = Math.min(thresh * 0.7, 3 / scale());

    for (const [axis, size, otherAxis, otherSize] of [
      ["x", "w", "y", "h"],
      ["y", "h", "x", "w"],
    ]) {
      if (resize && !resize.includes(axis === "x" ? "e" : "s")) continue;
      let best = thresh,
        match = null;
      for (const b of others) {
        if (edgeDist(rect, b) > radius) continue;
        const a = b[axis],
          z = a + b[size],
          len = rect[size],
          end = rect[axis] + len;
        const crossOv =
          Math.min(rect[otherAxis] + rect[otherSize], b[otherAxis] + b[otherSize]) -
          Math.max(rect[otherAxis], b[otherAxis]);
        const crossDist = Math.max(
          b[otherAxis] - (rect[otherAxis] + rect[otherSize]),
          rect[otherAxis] - (b[otherAxis] + b[otherSize]),
          0,
        );

        const pairs = [[z - end, z, thresh]];
        if (crossOv > 12) pairs.push([a - gap - end, a - gap, thresh]);
        if (!resize) {
          pairs.push([a - rect[axis], a, thresh]);
          if (crossOv > 12) pairs.push([z + gap - rect[axis], z + gap, thresh]);
          if (crossDist < 48 / scale()) {
            pairs.push([(a + z - end - rect[axis]) / 2, (a + z) / 2, centerThresh]);
          }
        }
        for (const [delta, edge, lim] of pairs) {
          if (Math.abs(delta) >= Math.min(best, lim)) continue;
          best = Math.abs(delta);
          match = { delta, edge, b };
        }
      }

      const eqGap = !resize ? findEqualGap(rect, others, axis, size, otherAxis, otherSize, thresh * 0.85) : null;
      if (eqGap && (!match || Math.abs(eqGap.delta) < Math.abs(match.delta))) {
        rect[axis] += eqGap.delta;
        const dist = Math.round(eqGap.dist);
        for (const sp of eqGap.spans) {
          guides.push({ kind: "gap", axis, from: sp.from, to: sp.to, cross: sp.cross, dist });
        }
      } else if (match) {
        rect[resize ? size : axis] += match.delta;
        const start = Math.min(rect[otherAxis], match.b[otherAxis]);
        const length = Math.max(rect[otherAxis] + rect[otherSize], match.b[otherAxis] + match.b[otherSize]) - start;
        guides.push({ kind: "line", axis, edge: match.edge, start, length });
      }
    }
    return guides;
  }

  window.Plane = {
    world,
    camera,
    point,
    visible,
    scale,
    go,
    panByScreen,
    zoom,
    fit,
    focus,
    reveal,
    clamp,
    place,
    placeNear,
    packGroup,
    spawn,
    resolveUserDrop,
    snap,
    collide,
  };
})();
