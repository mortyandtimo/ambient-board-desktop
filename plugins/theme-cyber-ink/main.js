AmbientShell.definePlugin("theme-cyber-ink", (ctx) => {
  if (ctx.hasScope("style:theme")) {
    ctx.styles.setTokens({
      "--radius": "6px",
      "--accent": "#0ea5e9",
      "--edge": "#94a3b8"
    });
  }
});
