AmbientShell.definePlugin("auto-layout", (ctx) => {
  const { all, prefs, paint, manual, toast } = Desk;
  const P = Plane;
  function arrange() {
    const before = window.BoardHistory ? BoardHistory.capture() : null;
    const list = all();
    const gap = prefs.gap;
    const max = Math.max(300, (innerWidth - 50) / P.scale());
    const seenGroups = new Set();
    const fixed = [];
    const movableUnits = [];
    let pinnedGroupCount = 0;

    for (const s of list) {
      if (s.groupId) {
        if (seenGroups.has(s.groupId)) continue;
        seenGroups.add(s.groupId);
        const members = list.filter((c) => c.groupId === s.groupId);
        if (members.some((m) => m.locked)) {
          pinnedGroupCount++;
          fixed.push(...members);
        } else {
          movableUnits.push(P.packGroup(members, list, gap, max));
        }
      } else if (s.locked) {
        fixed.push(s);
      } else {
        movableUnits.push({ members: [{ card: s, ox: 0, oy: 0 }], w: s.w, h: s.h });
      }
    }

    const start = P.point(innerWidth / 2, innerHeight / 2);
    const maxUnitW = movableUnits.length ? Math.max(...movableUnits.map((u) => u.w)) : 300;
    const width = Math.max(
      maxUnitW,
      Math.min(max, Math.sqrt(list.reduce((sum, s) => sum + s.w * s.h, 0) * 2)),
    );
    const rowLeft = start.x - width / 2;
    let x = rowLeft, y = start.y - 220, height = 0;
    for (const u of movableUnits) {
      if (x > rowLeft + 0.5 && x + u.w > rowLeft + width + 0.5) {
        x = rowLeft;
        y += height + gap;
        height = 0;
      }
      const box = { x, y, w: u.w, h: u.h };
      P.place(box, fixed, gap);
      for (const m of u.members) {
        m.card.x = Math.round((box.x + m.ox) * 10) / 10;
        m.card.y = Math.round((box.y + m.oy) * 10) / 10;
        paint(m.card);
      }
      fixed.push(box);
      x += u.w + gap;
      height = Math.max(height, u.h);
    }
    P.fit(list);
    manual();
    if (pinnedGroupCount > 0) toast("含锁定成员的编组已保持原位");
    if (before) BoardHistory.commit(before, "自动排列");
  }

  ctx.services.provide("desktop.layout", { arrange });
  ctx.commands.register("arrange", { label: "整理桌面", execute: arrange });
  ctx.menu.addDesktopItem({ icon: "Grid2x2", label: "整理桌面", run: arrange });
});
