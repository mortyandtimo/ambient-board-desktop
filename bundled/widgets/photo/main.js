AmbientSDK.v1.defineWidget("photo", {
  mount(el, ctx) {
    const render = () => {
      const cfg = ctx.getConfig();
      const rawUrl = String(cfg.imageUrl || "").trim();
      const safeUrl = /^https?:\/\/|^data:image\//i.test(rawUrl) ? rawUrl : ctx.ui.assetUrl("assets/lake.jpg");
      const fit = cfg.fitMode === "contain" ? "contain" : "cover";
      const gray = cfg.grayscale ? "grayscale(1)" : "none";
      const cap = cfg.caption ? '<figcaption class="pkg-photo-cap">' + ctx.ui.esc(cfg.caption) + "</figcaption>" : "";
      el.innerHTML =
        '<figure class="pkg-photo">' +
        '<img src="' + ctx.ui.esc(safeUrl) + '" alt="' + ctx.ui.esc(cfg.caption || "照片") + '" style="object-fit:' + fit + ";filter:" + gray + '">' +
        cap +
        "</figure>";
    };
    render();
    return { update: render };
  }
});
