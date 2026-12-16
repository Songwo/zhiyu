// 使用临时工作区验证桌面版和自托管 Web 的同一条 VPS 提醒流程。
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, _electron as electron } from "playwright";
import { createWebServer } from "../selfhost/server.mjs";
import { completeOnboarding } from "./onboarding-helper.mjs";
import { navigateDesktop } from "./navigation-helper.mjs";

const name = "VPS 提醒验收";
const now = new Date();
const month = String(now.getMonth() + 1).padStart(2, "0");
const date = `${now.getFullYear()}-${month}-20`;
const revised = `${now.getFullYear()}-${month}-21`;
const nextYear = `${now.getFullYear() + 1}-${month}-21`;

async function checkFlow(page, navigate, reopen) {
  const errors = [];
  const observe = (p) => p.on("pageerror", (error) => errors.push(error.message));
  observe(page);
  await navigate(page, "服务器");
  await page.getByRole("button", { name: "添加服务器", exact: true }).first().click();
  const dialog = () => page.getByRole("dialog").last();
  const field = (label) => dialog().getByLabel(label, { exact: true });
  const submit = async (label) => {
    const form = page.getByRole("dialog").last();
    await form.getByRole("button", { name: label, exact: true }).click();
    await form.waitFor({ state: "hidden" });
  };
  await field("主机名").fill(name);
  await field("IP / Host").fill("192.0.2.10");
  await field("VPS 到期日").fill(date);
  await field("续费金额").fill("45");
  assert.equal(await field("开启到期提醒").isChecked(), true);
  assert.match(await field("提前几天提醒").innerText(), /提前 3 天/);
  const viewport = page.viewportSize();
  if (viewport) {
    await page.setViewportSize({ width: 390, height: 844 });
    const billing = dialog().getByRole("group", { name: "费用与续费（可选）", exact: true });
    await field("提前几天提醒").scrollIntoViewIfNeeded();
    const bounds = await field("提前几天提醒").boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
    await billing.screenshot({ path: "screenshots/issue10-vps-form-mobile.png" });
    await page.setViewportSize(viewport);
    await billing.screenshot({ path: "screenshots/issue10-vps-form.png" });
  }
  await submit("添加");
  page = await reopen();
  observe(page);
  await navigate(page, "费用与续费");
  const card = page.getByRole("article", { name: "资产到期：" + name, exact: true });
  const edit = () => card.getByRole("button", { name: "编辑 " + name }).click();
  await card.waitFor();
  assert.match(await card.innerText(), /提前 3 天提醒/);
  assert.ok((await card.innerText()).includes(date));
  await edit();
  await field("VPS 到期日").fill(revised);
  await field("提前几天提醒").click();
  await page.getByRole("option", { name: "提前 7 天", exact: true }).click();
  await submit("保存");
  assert.match(await card.innerText(), /提前 7 天提醒/);
  assert.ok((await card.innerText()).includes(revised));
  await page
    .getByRole("button", { name: "标记 " + name + " 已续费", exact: true })
    .first()
    .click();
  await card.getByText(nextYear, { exact: false }).waitFor();
  await edit();
  await field("VPS 到期日").fill(revised);
  await field("开启到期提醒").uncheck();
  await submit("保存");
  await card.waitFor({ state: "detached" });
  await page.getByRole("button", { name: new RegExp("^" + revised + "，") }).click();
  const row = page.locator(".calendar-agenda-list .asset-summary-row").filter({ hasText: name });
  assert.match(await row.innerText(), /到期提醒已关闭/);
  assert.match(await row.innerText(), /45/);
  await row.click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  await field("开启到期提醒").check();
  await submit("保存");
  await navigate(page, "费用与续费");
  await card.getByRole("button", { name: "查看资产" }).click();
  await page.getByRole("button", { name: "删除", exact: true }).first().click();
  await dialog().getByText("此服务器的到期提醒也会一并移除。").waitFor();
  await field("请输入完整名称以确认删除").fill(name);
  await submit("永久删除");
  await navigate(page, "费用与续费");
  await page.getByRole("button", { name: "新建提醒" }).waitFor();
  assert.equal(await card.count(), 0);
  assert.equal(await page.locator(".calendar-event").filter({ hasText: name }).count(), 0);
  assert.deepEqual(errors, []);
}

async function checkDesktop(root) {
  const env = { ...process.env, NANPAD_TEST_DATA_DIR: root };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.SINAN_DEV_URL;
  const launch = () =>
    electron.launch({ args: [resolve("electron/main.mjs")], env, locale: "zh-CN" });
  let app = await launch();
  const readyWindow = async () => {
    const page = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window.webContents.setBackgroundThrottling(false);
      window.showInactive();
    });
    await page.locator('[data-app-ready="true"]').waitFor();
    return page;
  };
  try {
    assert.equal(await app.evaluate(({ app }) => app.getPath("userData")), root);
    const page = await readyWindow();
    await completeOnboarding(page);
    await checkFlow(page, navigateDesktop, async () => {
      await app.close();
      app = await launch();
      return readyWindow();
    });
  } finally {
    await app.close();
  }
}

async function checkWeb(root) {
  const web = await createWebServer({
    root,
    staticDir: resolve("dist-web"),
    schedulePush: false,
    log: { log: () => undefined, error: console.error },
  });
  await new Promise((ready) => web.server.listen(0, "127.0.0.1", ready));
  const browser = await chromium.launch({ channel: process.env.BROWSER_SMOKE_CHANNEL || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "zh-CN" });
    await page.goto(`http://127.0.0.1:${web.server.address().port}`);
    await page.getByLabel("设置口令").fill(web.setupToken);
    await page.getByLabel("用户名").fill("qa");
    await page.getByLabel("登录密码").fill("vps-expiry-integration");
    await page.getByLabel("再次输入密码").fill("vps-expiry-integration");
    await page.getByRole("button", { name: "创建并登录" }).click();
    const navigate = (p, name) =>
      p
        .getByRole("navigation", { name: "主导航" })
        .getByRole("button", { name: name === "费用与续费" ? "续费" : name, exact: true })
        .click();
    await checkFlow(page, navigate, async () => {
      await page.reload();
      return page;
    });
  } finally {
    await browser.close();
    await new Promise((done) => web.server.close(done));
  }
}

for (const [platform, check] of [
  ["desktop", checkDesktop],
  ["web", checkWeb],
]) {
  if (process.argv.includes("--web-only") && platform !== "web") continue;
  const root = await mkdtemp(join(tmpdir(), "zhiyu-expiry-" + platform + "-"));
  try {
    await check(root);
    console.log(platform + " VPS reminder lifecycle passed");
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 4 });
  }
}
