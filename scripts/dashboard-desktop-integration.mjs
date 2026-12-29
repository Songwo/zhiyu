import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { demoSnapshot } from "../electron/services/demo.mjs";
import { completeOnboarding } from "./onboarding-helper.mjs";
import { navigateDesktop, openDesktopDirectory } from "./navigation-helper.mjs";

const dir = await mkdtemp(join(tmpdir(), "zhiyu-dashboard-"));
const env = { ...process.env, NANPAD_TEST_DATA_DIR: dir };
delete env.ELECTRON_RUN_AS_NODE;
delete env.SINAN_DEV_URL;
let instance;
try {
  const state = demoSnapshot();
  state.domains[1].billing = { amount: 12.34, currency: "CNY", cycle: "month" };
  await writeFile(join(dir, "assets.json"), JSON.stringify({ version: 0, state }));
  await writeFile(
    join(dir, "preferences.json"),
    JSON.stringify({
      notifications: false,
      backgroundUpdateDownload: false,
      closeToTray: false,
    }),
  );
  await mkdir("screenshots", { recursive: true });
  instance = await electron.launch({
    args: [resolve("electron/main.mjs"), "--user-data-dir=" + dir],
    env,
    locale: "zh-CN",
    timeout: 30000,
  });
  assert.equal(await instance.evaluate(({ app }) => app.getPath("userData")), dir);
  const page = await instance.firstWindow();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(15000);
  await instance.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.webContents.setBackgroundThrottling(false);
    // Xvfb needs a mapped window to deliver animation frames for pointer input.
    if (process.env.ZHIYU_QA_VIRTUAL_DISPLAY === "1") win.showInactive();
    win.setSize(1440, 950);
  });
  await completeOnboarding(page);
  await page.locator("[data-app-ready=true]").waitFor();
  const ops = page.getByRole("region", { name: "运维中心" });
  await ops.waitFor();
  await page.screenshot({ path: "screenshots/desktop-overview.png", animations: "disabled" });
  const attention = page.getByRole("button", { name: "查看全部待处理事项" });
  await attention.press("Enter");
  const pending = page.getByRole("dialog", { name: "待处理事项" });
  const needle = pending.getByRole("searchbox");
  await needle.fill("api.starbridge.example");
  await pending.getByText("共 2 项").waitFor();
  await needle.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  assert.ok(
    await pending
      .locator("li>button")
      .last()
      .evaluate((el) => el === document.activeElement),
  );
  await page.keyboard.press("Enter");
  await page.locator(".detail-body").filter({ hasText: "api.starbridge.example" }).waitFor();
  await page.keyboard.press("Escape");
  await attention.waitFor();
  const catalog = await openDesktopDirectory(page);
  await page.keyboard.press("Control+k");
  await catalog.waitFor({ state: "detached" });
  const search = page.getByRole("combobox", { name: "搜索资产与操作" });
  await search.waitFor();
  await search.fill("域名");
  await page.keyboard.press("Tab");
  assert.ok(
    await page
      .getByRole("button", { name: "关闭搜索" })
      .evaluate((node) => node === document.activeElement),
  );
  await page.keyboard.press("Enter");
  await search.waitFor({ state: "detached" });
  await ops.waitFor();
  const configure = page.getByRole("button", { name: "自定义总览" });
  const save = page.getByRole("button", { name: "保存", exact: true });
  await configure.click();
  assert.equal(await page.getByRole("checkbox", { name: "主机监控" }).count(), 0);
  const handle = page.getByRole("button", { name: "调整「每日活动」的位置" });
  await handle.dragTo(page.getByRole("button", { name: "调整「运维中心」的位置" }), { steps: 12 });
  assert.equal(
    await page.locator("[data-panel-id]").first().getAttribute("data-panel-id"),
    "activity",
  );
  await page.getByRole("checkbox", { name: "运维中心" }).uncheck();
  await save.click();
  await ops.waitFor({ state: "detached" });
  await page.reload();
  await page.locator("[data-app-ready=true]").waitFor();
  await configure.click();
  await page.getByRole("checkbox", { name: "运维中心" }).waitFor();
  assert.equal(await ops.count(), 0);
  assert.equal(
    await page.locator("[data-overview-panel]").nth(1).getAttribute("data-overview-panel"),
    "activity",
  );
  await page.getByRole("button", { name: "恢复默认" }).click();
  await save.click();
  await ops.waitFor();
  await ops.locator(".reading-grid .reading-open").first().click();
  await page.locator('[data-workspace-view="detail"]').waitFor();
  await page.keyboard.press("Alt+ArrowLeft");
  await ops.waitFor();
  await navigateDesktop(page, "域名");
  const query = page.getByRole("textbox", { name: "筛选当前列表" });
  await query.fill("PRODUCTION ns2");
  await page.keyboard.press("Control+k");
  await search.waitFor();
  await page.keyboard.press("Escape");
  await search.waitFor({ state: "detached" });
  await page.waitForFunction(
    (node) => node === document.activeElement,
    await query.elementHandle(),
    { timeout: 3000 },
  );
  assert.equal(await query.inputValue(), "PRODUCTION ns2");
  await page.getByRole("combobox", { name: "按到期时间筛选" }).click();
  await page.getByRole("option", { name: "30 天内", exact: true }).click();
  const card = page.locator(".asset-lines article");
  await card.first().waitFor();
  assert.equal(await card.count(), 1);
  assert.match(await card.innerText(), /api\.starbridge\.example/);
  await page.getByRole("button", { name: "表格视图", exact: true }).click();
  const row = page.locator(".asset-table tbody tr");
  await row.first().waitFor();
  assert.equal(await row.count(), 1);
  await row.locator(".asset-name").click();
  await page.locator('[data-workspace-view="detail"]').waitFor();
  await page.keyboard.press("Escape");
  await row.waitFor();
  assert.equal(await query.inputValue(), "PRODUCTION ns2");
  await page.getByRole("button", { name: "重置筛选", exact: true }).click();
  await row.nth(3).waitFor();
  assert.equal(await row.count(), 4);
  await navigateDesktop(page, "费用与续费");
  const renew = page.getByRole("region", { name: "到期时间线" }).getByRole("button", {
    name: "标记 api.starbridge.example 已续费",
    exact: true,
  });
  await renew.click();
  await page.getByText(/^已标记续费：下次到期/).waitFor();
  await page.reload();
  await page.locator('[data-app-ready="true"]').waitFor();
  await navigateDesktop(page, "费用与续费");
  const records = page.getByRole("region", { name: "续费明细" });
  await records.getByRole("button", { name: /已标记续费 .*12\.34，共 1 项/ }).click();
  await records.getByRole("button", { name: /^撤销标记/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "确认撤销" }).click();
  await page.getByText("已撤销续费标记", { exact: true }).waitFor();
  await renew.waitFor();
  assert.deepEqual(errors, []);
  console.log("Desktop dashboard, asset filters and renewal undo after reload passed");
} finally {
  if (instance) await instance.close().catch(() => {});
  await rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
}
