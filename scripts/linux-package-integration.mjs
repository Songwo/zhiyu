import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";
import { completeOnboarding } from "./onboarding-helper.mjs";
import { navigateDesktop } from "./navigation-helper.mjs";

assert.equal(process.platform, "linux");
const executablePath = resolve(process.argv[2]);
const directory = await mkdtemp(join(tmpdir(), "zhiyu-linux-package-"));
const version = JSON.parse(await readFile("package.json", "utf8")).version;
const errors = [];
let instance;
try {
  const env = { ...process.env };
  delete env.SINAN_DEV_URL;
  delete env.NANPAD_TEST_DATA_DIR;
  delete env.ELECTRON_RUN_AS_NODE;
  await writeFile(
    join(directory, "local-usage.json"),
    JSON.stringify({ version: 1, enabled: false, checkpoints: [], events: [], records: [] }),
  );
  await writeFile(
    join(directory, "preferences.json"),
    JSON.stringify({
      locale: "zh",
      notifications: false,
      closeToTray: false,
      serverMonitorMinutes: 0,
    }),
  );
  instance = await electron.launch({
    executablePath,
    args: [`--user-data-dir=${directory}`, "--no-sandbox"],
    locale: "zh-CN",
    env,
    timeout: 60000,
  });
  const page = await instance.firstWindow();
  page.on("pageerror", (error) => errors.push(error.message));
  await instance.evaluate(({ BrowserWindow, session }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.webContents.setBackgroundThrottling(false);
    win.showInactive();
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ["http://*/*", "https://*/*"] },
      (_details, done) => done({ cancel: true }),
    );
  });
  const actual = await instance.evaluate(({ app }) => ({
    version: app.getVersion(),
    packaged: app.isPackaged,
    directory: app.getPath("userData"),
    arch: process.arch,
  }));
  assert.deepEqual(actual, { version, packaged: true, directory, arch: "x64" });
  await completeOnboarding(page);
  await page.getByRole("heading", { name: "资产总览", exact: true }).waitFor();
  await navigateDesktop(page, "服务器");
  await page.getByRole("button", { name: "添加服务器", exact: true }).click();
  const composer = page.getByRole("dialog", { name: "服务器", exact: true });
  await composer.getByRole("textbox", { name: "主机名", exact: true }).fill("Linux 打包验证主机");
  await composer.getByRole("textbox", { name: "IP / Host", exact: true }).fill("192.0.2.10");
  await composer.getByRole("button", { name: "添加", exact: true }).click();
  await composer.waitFor({ state: "detached" });
  const saved = await page.evaluate(() => window.sinan.store.load());
  assert.equal(saved.state.servers.length, 1);
  assert.equal(saved.state.servers[0].name, "Linux 打包验证主机");
  await page.reload();
  await page.locator('[data-app-ready="true"]').waitFor();
  await navigateDesktop(page, "服务器");
  await page.getByText("Linux 打包验证主机", { exact: true }).waitFor();
  await navigateDesktop(page, "文档资产");
  await page.getByRole("button", { name: "添加文档", exact: true }).waitFor();
  await navigateDesktop(page, "密钥库");
  await page.getByRole("button", { name: "添加密钥", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ ok: true, ...actual, persisted: true, pageErrors: errors }));
} finally {
  await instance?.close();
  await rm(directory, { recursive: true, force: true });
}
