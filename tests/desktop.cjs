/* Run with Node + playwright and installed Edge. No external pages are opened. */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(__dirname, "..");
async function run() {
  const browser = await chromium.launch({ channel: process.env.BROWSER || "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", (e) => { errors.push(e.message); console.error(e); });
    page.on("console", (e) => {
      if (e.type() === "error") { console.error(e.text()); errors.push(e.text()); }
    });
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.host !== "board.test") return route.abort();
      const file = path.join(root, /^\/(bundled|plugins)\//.test(url.pathname) ? "" : "www", url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404 });
      await route.fulfill({ path: file });
    });
    const boot = () => page.waitForFunction(() => window.Desk?.surfaces.has("home-tasks"));
    await page.goto("https://board.test/index.html");
    await boot();
    const result = await page.evaluate(() => AmbientShell.listPlugins().map(({id, status}) => [id, status]));
    console.log(result);
    assert.ok(result.every(([,status]) => ["active","disabled"].includes(status)));
    const count = (id) => page.evaluate((key) => Desk.api.get(key).state.count, id);
    const [first, second] = await page.evaluate(() => {
      const ids = [AmbientShell.addPluginCard("ambient-flow:counter"), AmbientShell.addPluginCard("ambient-flow:counter")];
      Desk.saveNow();
      return ids;
    });
    await page.mouse.click(15, 15, { button: "right" });
    await page.getByText("接线台", {exact:true}).click();
    await page.locator('[data-from$="/done"]').click();
    await page.locator('[data-to$="/increment"]').first().click();
    await page.locator('[data-act="test"]').click();
    assert.equal(await count(first), 1);
    assert.equal(await count(second), 0);
    await page.locator('[data-act="undo"]').click();
    assert.equal(await page.locator(".af-row").count(), 0);
    await page.locator('[data-act="redo"]').click();
    assert.equal(await page.locator("svg.af-lines path").count(), 1);
    if (process.env.SCREENSHOT_DIR) {
      await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR, "wiring.png")});
      await page.setViewportSize({width:420,height:720});
      await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR, "small.png")});
      await page.setViewportSize({width:1440,height:950});
    }
    await page.locator('[data-act="close"]').click();
    const done = () => page.evaluate(() => {
      const box = document.querySelector('[data-surface-id="home-tasks"] [data-do="check"]');
      box.click();
      Desk.saveNow();
    });
    await done();
    assert.equal(await count(first), 2);
    await page.reload();
    await boot();
    await page.waitForFunction(() => AmbientExtensions.resolve("ambient.flow")?.list().length === 1);
    await done();
    await done();
    assert.equal(await count(first), 3);
    const toggle = (id, enabled) => page.evaluate(([id, enabled]) =>
      AmbientShell.setPluginGrants(id, enabled), [id, enabled]);
    await toggle("ambient-flow", false);
    await done();
    await done();
    assert.equal(await count(first), 3);
    await toggle("ambient-flow", true);
    await page.waitForFunction(() => AmbientExtensions.resolve("ambient.flow")?.list().length === 1);
    await done();
    await done();
    assert.equal(await count(first), 4);
    assert.equal(await count(second), 0);
    await toggle("desktop-essentials", false);
    await toggle("desktop-essentials", true);
    await done();
    await done();
    assert.equal(await count(first), 5);
    await page.mouse.click(14, 14, { button: "right" });
    await page.getByText("新建 AI 面板", {exact:true}).click();
    await page.getByText("ChatGPT", {exact:true}).click();
    await page.locator(".ap-view").waitFor();
    await page.evaluate(() => AmbientShell.addPluginCard("web-panels:panel", {focus:true}));
    await page.getByText("Claude", {exact:true}).click();
    assert.deepEqual((await page.locator(".ap-view strong").allTextContents()).sort(), ["ChatGPT","Claude"]);
    await toggle("web-panels", false);
    assert.equal(await page.locator(".ap-view").count(), 0);
    await toggle("web-panels", true);
    assert.equal(await page.locator(".ap-view").count(), 2);
    const statuses = await page.evaluate(async () => {
      const shell = AmbientShell;
      const states = [];
      const status = () => states.push(shell.listPlugins().find((p) => p.id === "consumer").status);
      await shell.installPlugin({
        id: "consumer", scopes: ["runtime:connect"], requires: { provider: 1 },
        jsCode: 'AmbientShell.definePlugin("consumer", ctx => { ctx.services.get("port-test").ping(); });',
      });
      status();
      await shell.installPlugin({
        id: "provider", scopes: ["runtime:connect"],
        jsCode: 'AmbientShell.definePlugin("provider", ctx => { ctx.services.provide("port-test", { ping() {} }); });',
      });
      status();
      shell.setPluginGrants("provider", false);
      status();
      shell.setPluginGrants("provider", true);
      status();
      await shell.uninstallPlugin("provider");
      status();
      await shell.uninstallPlugin("consumer");
      return states;
    });
    assert.deepEqual(statuses, ["blocked","active","blocked","active","blocked"]);
    await page.evaluate(async () => {
      ShortcutsWindow.open();
      ShortcutsWindow.close();
      WidgetStudio.openClone("clock");
      WidgetStudio.close();
      for (const p of AmbientShell.listPlugins()) AmbientShell.setPluginGrants(p.id, false);
      for (const pkg of AmbientSDK.v1.listPackages()) await AmbientSDK.v1.setPackageEnabled(pkg.id, false);
      Desk.saveNow();
    });
    assert.equal(await page.locator(".surface-card:visible").count(), 0);
    await page.reload();
    await boot();
    assert.equal(await page.locator(".surface-card:visible").count(), 0);
    await page.evaluate(() => SettingsPanel.open());
    await page.locator("#sr-reenable-default").click();
    await page.locator("#settings-win").waitFor();
    await toggle("desktop-essentials", true);
    assert.equal(await page.locator('[data-surface-id="home-tasks"]:visible').count(), 1);
    assert.deepEqual(errors, []);
    console.log("PASS: wiring, undo/redo, tasks, restart, hot reload, multiple AI panels, dependencies, empty board & recovery");
  } finally { await browser.close(); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
