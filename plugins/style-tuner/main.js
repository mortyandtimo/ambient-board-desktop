AmbientShell.definePlugin("style-tuner", (ctx) => {
  let radius = "18px";
  let borderStyle = "hairline";

  const apply = () => {
    if (ctx.hasScope("style:theme")) {
      ctx.styles.setTokens({ "--radius": radius });
    }
    if (ctx.hasScope("style:global")) {
      if (borderStyle === "none") {
        ctx.styles.injectCss("border", ".surface-card:not(.selected):not(.moving){outline-color:transparent}");
      } else if (borderStyle === "crisp") {
        ctx.styles.injectCss("border", ".surface-card:not(.selected):not(.moving){outline:1.5px solid var(--card-border)}");
      } else {
        ctx.styles.removeCss("border");
      }
    }
  };

  if (ctx.hasScope("storage:kv")) {
    ctx.storage.loadAll().then((saved) => {
      if (saved && saved.radius) radius = saved.radius;
      if (saved && saved.borderStyle) borderStyle = saved.borderStyle;
      apply();
    });
  } else {
    apply();
  }

  const setRadius = (val) => {
    radius = val;
    apply();
    if (ctx.hasScope("storage:kv")) ctx.storage.set("radius", val);
  };
  const setBorder = (val) => {
    borderStyle = val;
    apply();
    if (ctx.hasScope("storage:kv")) ctx.storage.set("borderStyle", val);
  };

  if (ctx.hasScope("shell:menu")) {
    ctx.menu.addDesktopItem(() => {
      const acrylic = AmbientShell.listPlugins().find((p) => p.id === "theme-frosted-acrylic");
      return {
        icon: "Palette",
        label: "卡片外观微调",
        submenu: [
          { icon: "Square", label: "圆角：利落 8px", checked: radius === "8px", run: () => setRadius("8px") },
          { icon: "Square", label: "圆角：标准 18px", checked: radius === "18px", run: () => setRadius("18px") },
          { icon: "Square", label: "圆角：圆润 26px", checked: radius === "26px", run: () => setRadius("26px") },
          null,
          { icon: "Layers", label: "描边：无框", checked: borderStyle === "none", run: () => setBorder("none") },
          { icon: "Layers", label: "描边：细线", checked: borderStyle === "hairline", run: () => setBorder("hairline") },
          { icon: "Layers", label: "描边：清晰", checked: borderStyle === "crisp", run: () => setBorder("crisp") },
          ...(acrylic
            ? [
                null,
                {
                  icon: "Sparkles",
                  label: "亚克力毛玻璃",
                  checked: acrylic.enabled,
                  run: () => AmbientShell.setPluginGrants(acrylic.id, !acrylic.enabled, acrylic.grantedScopes)
                }
              ]
            : [])
        ]
      };
    });
  }
});
