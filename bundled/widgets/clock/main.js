AmbientSDK.v1.defineWidget("clock", {
  mount(el, ctx) {
    const DIGITS = [
      "01110100011000110001100011000101110",
      "00100011000010000100001000010001110",
      "01110100010000100010001000100011111",
      "11110000010000101110000010000111110",
      "00010001100101010010111110001000010",
      "11111100001000011110000010000111110",
      "01110100001000011110100011000101110",
      "11111000010001000010001000100001000",
      "01110100011000101110100011000101110",
      "01110100011000101111000010000101110"
    ];
    const WEEK_CN = "日一二三四五六";
    const WEEK_EN = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const pad = (n) => String(n).padStart(2, "0");

    const buildMatrix = (str) =>
      [...str]
        .map((ch) => {
          if (ch === ":") return '<span class="clk-colon">:</span>';
          const bits = DIGITS[Number(ch)] || DIGITS[0];
          return (
            '<span class="clk-digit">' +
            bits
              .split("")
              .map((b) => '<i class="d' + b + '"></i>')
              .join("") +
            "</span>"
          );
        })
        .join("");

    const paint = () => {
      const cfg = ctx.getConfig();
      const skin = ctx.getSkin();
      const now = new Date();
      const rawH = now.getHours();
      const h = cfg.format24 ? rawH : rawH % 12 || 12;
      const hm = pad(h) + ":" + pad(now.getMinutes());
      const sec = ":" + pad(now.getSeconds());
      const ampm = cfg.format24 ? "" : rawH >= 12 ? "PM" : "AM";
      const dateCn = now.getMonth() + 1 + "月" + now.getDate() + "日　星期" + WEEK_CN[now.getDay()];
      const pct = Math.round(((rawH * 60 + now.getMinutes()) / 1440) * 100);
      const tag = cfg.tagline ? '<span class="clk-tag">' + ctx.ui.esc(cfg.tagline) + "</span>" : "";

      el.style.setProperty("--clk-dot-accent", cfg.dotColor || "#ed402e");

      if (skin === "matrix") {
        const topLeft = WEEK_EN[now.getDay()] + "  " + pad(now.getMonth() + 1) + " / " + pad(now.getDate());
        el.innerHTML =
          '<div class="clk-root clk-matrix">' +
          '<div class="clk-led-head"><b>' + ctx.ui.esc(topLeft) + "</b>" +
          (cfg.showDate ? "<span>" + ctx.ui.esc(dateCn) + "</span>" : tag) +
          "</div>" +
          '<div class="clk-matrix-row" aria-label="' + ctx.ui.esc(hm) + '">' + buildMatrix(hm) + "</div>" +
          '<div class="clk-led-foot">' +
          (cfg.showSeconds ? "<em>" + sec + "</em>" : "<span></span>") +
          (ampm ? "<em>" + ampm + "</em>" : tag) +
          "</div></div>";
      } else {
        el.innerHTML =
          '<div class="clk-root clk-native">' +
          tag +
          '<div class="clk-main"><strong>' + hm + "</strong>" +
          (cfg.showSeconds ? '<em class="clk-sec">' + sec + "</em>" : "") +
          (ampm ? '<em class="clk-ampm">' + ampm + "</em>" : "") +
          "</div>" +
          (cfg.showDate ? '<div class="clk-date">' + ctx.ui.esc(dateCn) + "</div>" : "") +
          '<div class="clk-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></div>' +
          "</div>";
      }
    };

    paint();
    const timer = setInterval(paint, 1000);
    return {
      update: paint,
      unmount: () => clearInterval(timer)
    };
  }
});
