/* Ambient Board — User-Subscribable RSS / Atom Feed Widget
 * Claims the sealed native feed fetcher once at boot (never re-exposed globally).
 * Zero hardcoded fake news: starts calm until the user configures a feed URL.
 */
(function () {
  "use strict";

  const D = Desk;
  const FP = FeedParser;
  const { esc, icon } = D;

  const nativeFetch =
    typeof window.__ambientClaimFeedFetcher === "function" ? window.__ambientClaimFeedFetcher() : null;

  const runtime = new Map(); // surfaceId -> { loading, error, lastRotate }
  const ROTATE_MS = 6500;
  const MAX_CACHED_ITEMS = 16;

  // Editable well-known public feed URL suggestions (only filled into input when user clicks).
  const SUGGESTIONS = [
    ["Linux.do 最新", "https://linux.do/latest.rss"],
    ["阮一峰日志", "https://www.ruanyifeng.com/blog/atom.xml"],
    ["Hacker News", "https://news.ycombinator.com/rss"],
  ];

  function initialState() {
    return {
      url: "",
      alias: "",
      feedTitle: "",
      items: [],
      updatedAt: 0,
      index: 0,
      expanded: false,
      intervalMin: 15,
    };
  }

  function getRt(id) {
    if (!runtime.has(id)) runtime.set(id, { loading: false, error: "", lastRotate: Date.now() });
    return runtime.get(id);
  }

  async function fetchRawXml(url) {
    if (nativeFetch) return nativeFetch(url);
    // Browser / headless verification mode fallback (no native vault present).
    try {
      const resp = await fetch(url, { headers: { Accept: "application/rss+xml, application/atom+xml, text/xml" } });
      if (!resp.ok) return { ok: false, status: resp.status, error: "HTTP " + resp.status };
      const body = await resp.text();
      return { ok: true, status: resp.status, body };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : "网络请求失败" };
    }
  }

  async function refresh(s, manual = false) {
    if (!s || !s.state || !s.state.url) return;
    const rt = getRt(s.id);
    if (rt.loading) return;
    rt.loading = true;
    rt.error = "";
    D.render(s);

    const url = s.state.url;
    const raw = await fetchRawXml(url);
    rt.loading = false;

    const live = D.surfaces.get(s.id);
    if (!live || live.state.url !== url) return;

    if (!raw || !raw.ok) {
      rt.error = (raw && raw.error) || "抓取失败，请检查地址或网络";
      D.render(live);
      if (manual) D.toast("订阅刷新失败：" + rt.error);
      return;
    }

    const parsed = FP.parseFeedXml(raw.body, url);
    if (!parsed.ok) {
      rt.error = parsed.error || "解析失败";
      D.render(live);
      if (manual) D.toast("订阅解析失败：" + rt.error);
      return;
    }

    rt.error = "";
    rt.lastRotate = Date.now();
    const cached = parsed.items.slice(0, MAX_CACHED_ITEMS);
    const title = live.state.alias || parsed.feedTitle || "RSS 订阅";
    D.api.update(live.id, {
      title,
      state: {
        feedTitle: parsed.feedTitle,
        items: cached,
        updatedAt: Date.now(),
        index: 0,
      },
    });
    if (manual) D.toast("已更新「" + title + "」(" + cached.length + " 条)");
  }

  function openConfig(s) {
    const st = s.state || initialState();
    const chips = SUGGESTIONS.map(
      ([name, url]) =>
        '<button type="button" class="rss-chip" data-fill-url="' +
        esc(url) +
        '" data-fill-name="' +
        esc(name) +
        '">' +
        esc(name) +
        "</button>",
    ).join("");
    const interval = Number(st.intervalMin) || 15;
    const html =
      '<label>订阅源地址（RSS / Atom XML）<input name="url" type="url" required placeholder="https://example.com/feed.xml" value="' +
      esc(st.url || "") +
      '"></label>' +
      '<div class="rss-suggest"><span>常用公开源（点击填入，可自行修改）</span><div class="rss-chips">' +
      chips +
      "</div></div>" +
      '<label>自定义标题（留空则自动读取源标题）<input name="alias" maxlength="24" placeholder="例如：技术动态" value="' +
      esc(st.alias || "") +
      '"></label>' +
      '<label class="row">自动刷新频率<select name="interval">' +
      [10, 15, 30, 60]
        .map((m) => '<option value="' + m + '"' + (interval === m ? " selected" : "") + ">" + m + " 分钟</option>")
        .join("") +
      "</select></label>";

    BoardControls.form("配置 RSS 订阅", html, "保存并拉取", (data) => {
      const url = FP.isSafeHttpUrl(data.get("url") || "");
      if (!url) throw Error("请输入有效的 http:// 或 https:// 订阅地址");
      const alias = String(data.get("alias") || "").trim();
      const intervalMin = Math.max(5, Math.min(180, Number(data.get("interval")) || 15));
      const changed = url !== s.state.url;
      D.api.update(s.id, {
        title: alias || s.state.feedTitle || "RSS 订阅",
        state: {
          url,
          alias,
          intervalMin,
          ...(changed ? { items: [], updatedAt: 0, index: 0 } : {}),
        },
      });
      const updated = D.surfaces.get(s.id);
      if (updated) refresh(updated, true);
    });

    const fields = document.getElementById("fields");
    fields.querySelectorAll("[data-fill-url]").forEach((btn) => {
      btn.onclick = () => {
        const u = fields.querySelector('input[name="url"]');
        const a = fields.querySelector('input[name="alias"]');
        if (u) u.value = btn.dataset.fillUrl;
        if (a && !a.value.trim()) a.value = btn.dataset.fillName;
      };
    });
  }

  function renderHtml(s) {
    const st = s.state || initialState();
    const rt = getRt(s.id);
    const title = st.alias || st.feedTitle || "RSS 订阅";

    if (!st.url) {
      return (
        '<div class="row"><div class="rss-head"><i class="rss-dot idle"></i><h3>' +
        esc(title) +
        "</h3></div></div>" +
        '<div class="rss-empty">' +
        "<p>订阅你常看的 RSS 或 Atom 信息源</p>" +
        "<small>支持实时轮播头条与点击展开，内容自动本地缓存</small>" +
        '<button class="rss-setup" data-do="rssConfig">' +
        icon("Rss", 15) +
        "配置订阅源</button></div>"
      );
    }

    const items = Array.isArray(st.items) ? st.items : [];
    const safeIdx = items.length ? ((Number(st.index) || 0) % items.length + items.length) % items.length : 0;
    const statusText = rt.loading ? "刷新中…" : st.updatedAt ? FP.formatAgo(st.updatedAt) : "待拉取";
    const expanded = !!st.expanded || s.h >= 270;

    const header =
      '<div class="row">' +
      '<div class="rss-head"><i class="rss-dot' +
      (rt.error ? " err" : rt.loading ? " busy" : "") +
      '"></i><h3 title="' +
      esc(title) +
      '">' +
      esc(title) +
      '</h3><span class="rss-age">' +
      esc(statusText) +
      "</span></div>" +
      '<div class="rss-tools">' +
      '<button title="立即刷新" aria-label="立即刷新" data-do="rssRefresh"' +
      (rt.loading ? " disabled" : "") +
      ">" +
      icon("RefreshCw", 15) +
      "</button>" +
      '<button title="' +
      (st.expanded ? "切换头条轮播" : "展开列表") +
      '" aria-label="' +
      (st.expanded ? "切换头条轮播" : "展开列表") +
      '" data-do="rssExpand">' +
      icon(st.expanded ? "Minimize2" : "List", 15) +
      "</button>" +
      '<button title="订阅设置" aria-label="订阅设置" data-do="rssConfig">' +
      icon("Settings2", 15) +
      "</button></div></div>";

    const errBanner = rt.error
      ? '<div class="rss-err"><span>' +
        esc(rt.error) +
        '</span><button data-do="rssRefresh">重试</button></div>'
      : "";

    if (!items.length) {
      const msg = rt.loading ? "正在获取最新条目…" : "暂无缓存条目，点击刷新重新获取";
      return header + errBanner + '<div class="rss-empty"><small>' + esc(msg) + "</small></div>";
    }

    if (expanded) {
      const rows = items
        .slice(0, 14)
        .map(
          (it, idx) =>
            '<a class="rss-row' +
            (idx === safeIdx ? " cur" : "") +
            '" href="' +
            esc(it.link || st.url) +
            '" target="_blank" rel="noopener noreferrer">' +
            '<span class="rss-row-t">' +
            esc(it.title) +
            "</span>" +
            (it.date ? "<time>" + esc(FP.formatAgo(it.date)) + "</time>" : "") +
            "</a>",
        )
        .join("");
      return header + errBanner + '<div class="scrollable rss-list">' + rows + "</div>";
    }

    const cur = items[safeIdx];
    const summaryHtml = cur.summary ? '<p class="rss-sum">' + esc(cur.summary) + "</p>" : "";
    const metaAge = cur.date ? "<span>" + esc(FP.formatAgo(cur.date)) + "</span>" : "";
    return (
      header +
      errBanner +
      '<div class="rss-stage">' +
      '<a class="rss-headline" href="' +
      esc(cur.link || st.url) +
      '" target="_blank" rel="noopener noreferrer" title="' +
      esc(cur.title) +
      '">' +
      esc(cur.title) +
      "</a>" +
      summaryHtml +
      "</div>" +
      '<div class="rss-foot">' +
      '<div class="rss-meta"><span class="rss-idx">' +
      (safeIdx + 1) +
      " / " +
      items.length +
      "</span>" +
      metaAge +
      "</div>" +
      '<div class="rss-nav">' +
      '<button title="上一条" aria-label="上一条" data-do="rssPrev">' +
      icon("ChevronLeft", 15) +
      "</button>" +
      '<button title="下一条" aria-label="下一条" data-do="rssNext">' +
      icon("ChevronRight", 15) +
      "</button></div></div>"
    );
  }

  function step(s, delta) {
    const items = s.state && s.state.items;
    if (!items || items.length < 2) return;
    const rt = getRt(s.id);
    rt.lastRotate = Date.now();
    const next = ((Number(s.state.index) || 0) + delta + items.length) % items.length;
    s.state.index = next;
    D.render(s);
    D.save();
  }

  function toggleExpand(s) {
    const want = !s.state.expanded;
    const patch = { state: { expanded: want } };
    if (want && s.h < 280) {
      s.state._compactH = s.h;
      patch.h = 300;
    } else if (!want && s.state._compactH) {
      patch.h = s.state._compactH;
    }
    D.api.update(s.id, patch);
  }

  function handleAction(s, act) {
    if (act === "rssConfig") return openConfig(s);
    if (act === "rssRefresh") return refresh(s, true);
    if (act === "rssExpand") return toggleExpand(s);
    if (act === "rssPrev") return step(s, -1);
    if (act === "rssNext") return step(s, 1);
  }

  function tick(s, el, now) {
    const st = s.state;
    if (!st || !st.url || s.capsule) return;
    const rt = getRt(s.id);
    const intervalMs = Math.max(5, Number(st.intervalMin) || 15) * 60000;
    if (!rt.loading && !rt.error && (!st.updatedAt || now - st.updatedAt >= intervalMs)) {
      // Avoid tight retry loop when offline: only auto-refresh when updatedAt is old.
      if (!rt.lastAutoAttempt || now - rt.lastAutoAttempt > 60000) {
        rt.lastAutoAttempt = now;
        refresh(s, false);
      }
    }
    if (el.matches(":hover") || st.expanded || s.h >= 270) return;
    if (Array.isArray(st.items) && st.items.length > 1 && now - rt.lastRotate >= ROTATE_MS) {
      rt.lastRotate = now;
      st.index = ((Number(st.index) || 0) + 1) % st.items.length;
      D.render(s);
    }
  }

  D.api.on("removed", ({ surfaceId }) => runtime.delete(surfaceId));

  window.RssCard = { initialState, renderHtml, handleAction, openConfig, refresh, tick };
})();
