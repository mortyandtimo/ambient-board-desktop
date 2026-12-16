AmbientShell.definePlugin("theme-frosted-acrylic", (ctx) => {
  if (ctx.hasScope("style:theme")) {
    ctx.styles.setTokens({
      "--card-border": "rgba(180, 200, 224, 0.62)",
      "--edge": "rgba(255, 255, 255, 0.56)"
    });
  }
  if (ctx.hasScope("shell:menu")) {
    ctx.menu.addDesktopItem({
      icon: "Sparkles",
      label: "关闭亚克力毛玻璃样式",
      checked: true,
      run: () => {
        const self = AmbientShell.listPlugins().find((p) => p.id === ctx.id);
        if (self) AmbientShell.setPluginGrants(ctx.id, false, self.grantedScopes);
        ctx.toast("已关闭亚克力毛玻璃，恢复纯净纸面样式");
      }
    });
  }
});
