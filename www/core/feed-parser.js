/* Ambient Board — Pure RSS 2.0 & Atom 1.0 Feed Parser
 * Zero network side effects; parses XML text into sanitized headline items.
 */
(function () {
  "use strict";

  function isSafeHttpUrl(raw, base) {
    if (!raw || typeof raw !== "string") return "";
    const trimmed = raw.trim();
    if (!trimmed) return "";
    try {
      const u = base ? new URL(trimmed, base) : new URL(trimmed);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      return u.href;
    } catch {
      return "";
    }
  }

  function stripHtml(raw, maxLen = 140) {
    if (!raw || typeof raw !== "string") return "";
    let text = raw
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ");
    const el = document.createElement("textarea");
    el.innerHTML = text;
    text = el.value.replace(/\s+/g, " ").trim();
    if (text.length > maxLen) return text.slice(0, maxLen - 1).trimEnd() + "…";
    return text;
  }

  function parseDate(raw) {
    if (!raw || typeof raw !== "string") return 0;
    const ms = Date.parse(raw.trim());
    return Number.isFinite(ms) ? ms : 0;
  }

  function childText(parent, names) {
    for (const node of parent.children) {
      const local = (node.localName || node.nodeName || "").toLowerCase();
      if (names.includes(local)) {
        const val = (node.textContent || "").trim();
        if (val) return val;
      }
    }
    return "";
  }

  function atomLink(entry, baseUrl) {
    let fallback = "";
    for (const node of entry.children) {
      const local = (node.localName || node.nodeName || "").toLowerCase();
      if (local !== "link") continue;
      const href = node.getAttribute("href") || node.textContent || "";
      const safe = isSafeHttpUrl(href, baseUrl);
      if (!safe) continue;
      const rel = (node.getAttribute("rel") || "alternate").toLowerCase();
      if (rel === "alternate") return safe;
      if (!fallback) fallback = safe;
    }
    return fallback;
  }

  function parseFeedXml(xmlText, fallbackUrl = "") {
    if (!xmlText || typeof xmlText !== "string") {
      return { ok: false, error: "订阅内容为空" };
    }
    const clean = xmlText.replace(/^\uFEFF/, "").trim();
    if (!clean) return { ok: false, error: "订阅内容为空" };

    const doc = new DOMParser().parseFromString(clean, "text/xml");
    if (doc.querySelector("parsererror")) {
      return { ok: false, error: "不是有效的 RSS 或 Atom XML 格式" };
    }

    const root = doc.documentElement;
    if (!root) return { ok: false, error: "无法识别订阅根节点" };
    const rootName = (root.localName || root.nodeName || "").toLowerCase();
    const items = [];
    let feedTitle = "";
    let format = "rss";

    if (rootName === "feed") {
      format = "atom";
      feedTitle = stripHtml(childText(root, ["title"]), 48);
      const entries = [...root.children].filter((n) => (n.localName || n.nodeName || "").toLowerCase() === "entry");
      for (const entry of entries) {
        const title = stripHtml(childText(entry, ["title"]), 120);
        const link = atomLink(entry, fallbackUrl);
        if (!title) continue;
        items.push({
          title,
          link: link || isSafeHttpUrl(fallbackUrl),
          summary: stripHtml(childText(entry, ["summary", "content"]), 140),
          date: parseDate(childText(entry, ["published", "updated", "date"])),
        });
        if (items.length >= 24) break;
      }
    } else {
      const channel =
        [...root.children].find((n) => (n.localName || n.nodeName || "").toLowerCase() === "channel") || root;
      feedTitle = stripHtml(childText(channel, ["title"]), 48);
      const rawItems = [
        ...[...channel.children].filter((n) => (n.localName || n.nodeName || "").toLowerCase() === "item"),
        ...(channel !== root
          ? [...root.children].filter((n) => (n.localName || n.nodeName || "").toLowerCase() === "item")
          : []),
      ];
      for (const item of rawItems) {
        const title = stripHtml(childText(item, ["title"]), 120);
        const rawLink = childText(item, ["link", "guid"]);
        if (!title) continue;
        items.push({
          title,
          link: isSafeHttpUrl(rawLink, fallbackUrl) || isSafeHttpUrl(fallbackUrl),
          summary: stripHtml(childText(item, ["description", "encoded", "summary"]), 140),
          date: parseDate(childText(item, ["pubdate", "date", "updated", "published"])),
        });
        if (items.length >= 24) break;
      }
    }

    if (!items.length) {
      return { ok: false, error: "订阅源中未解析到条目" };
    }
    if (!feedTitle && fallbackUrl) {
      try {
        feedTitle = new URL(fallbackUrl).hostname.replace(/^www\./, "");
      } catch {
        feedTitle = "RSS 订阅";
      }
    }
    return { ok: true, format, feedTitle: feedTitle || "RSS 订阅", items };
  }

  function formatAgo(ms, now = Date.now()) {
    if (!ms || !Number.isFinite(ms)) return "";
    const diff = Math.max(0, now - ms);
    const min = Math.floor(diff / 60000);
    if (min < 1) return "刚刚";
    if (min < 60) return min + " 分钟前";
    const hr = Math.floor(min / 60);
    if (hr < 24) return hr + " 小时前";
    const days = Math.floor(hr / 24);
    if (days < 7) return days + " 天前";
    const d = new Date(ms);
    return d.getMonth() + 1 + "/" + d.getDate();
  }

  window.FeedParser = { isSafeHttpUrl, stripHtml, parseDate, parseFeedXml, formatAgo };
})();
