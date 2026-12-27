import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyPendingRestore,
  createBackup,
  openBackup,
  stageRestore,
} from "../electron/services/backup.mjs";
import { DocumentsStore } from "../electron/services/documents.mjs";
import { renewableAssets } from "../electron/services/renewals.mjs";
import { Vault } from "../electron/services/vault.mjs";
import { recordRenewal, undoRenewal } from "../src/lib/renewal-record.ts";
import { EMPTY_SNAPSHOT } from "../src/lib/seed.ts";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

const password = "合成备份-" + randomUUID();
const master = randomUUID();
const secret = randomUUID();
const domain = {
  id: "qa-domain",
  name: "restore.example.test",
  expiresAt: "2027-01-31",
  probedAt: new Date().toISOString(),
  billing: { amount: 123.4, currency: "CNY", cycle: "month" },
  autoRenew: true,
  status: "warning",
  registrar: "Demo",
  dns: "Demo",
  nameservers: [],
  tags: ["synthetic"],
  notes: "合成记录",
  demo: true,
};
const docId = "doc-restore-check";
const binding = { kind: "domain", id: domain.id };
const docRef = { kind: "document", id: docId };
const initial = {
  ...EMPTY_SNAPSHOT,
  domains: [domain],
  activity: [],
  links: [{ from: binding, to: docRef }],
};
const patch = recordRenewal(initial, renewableAssets(initial)[0], "qa-payment");
assert.equal(patch.domains[0].billing.cycleDay, 31);
const desktop = { version: 0, state: { ...initial, ...patch } };
const root = await mkdtemp(join(tmpdir(), "zhiyu-backup-loop-"));

async function makeDesktopBackup() {
  const source = join(root, "source");
  await mkdir(source);
  await writeFile(join(source, "assets.json"), JSON.stringify(desktop));
  const timestamp = new Date().toISOString();
  await new DocumentsStore(join(source, "documents")).save({
    id: docId,
    title: "合成记录",
    bindings: [binding],
    markdown: "# 合成资料",
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const vault = new Vault(join(source, "vault.enc"));
  await vault.create(master);
  await vault.set("account:fixture", { password: secret });
  vault.lock();
  const backup = await createBackup({
    root: source,
    password,
    platform: "win32",
    appVersion: "1.18.1",
  });
  return {
    name: "desktop.zhiyu-backup",
    mimeType: "application/octet-stream",
    buffer: backup.data,
  };
}

async function checkOnDesktop(download, which) {
  assert.match(download.suggestedFilename(), /^zhiyu-web-.*\.zhiyu-backup$/);
  const data = await readFile(await download.path());
  for (const value of [secret, master, password, domain.name, "合成资料"])
    assert.ok(!data.includes(value));
  const backup = await openBackup(data, password);
  assert.equal(backup.preview.platform, "web");
  assert.equal(backup.preview.summary.vaultRecords, 1);
  assert.equal(backup.preview.summary.documents, 1);
  const target = join(root, which);
  await stageRestore({ root: target, backup });
  assert.equal((await applyPendingRestore(target)).status, "applied");
  const { state } = JSON.parse(await readFile(join(target, "assets.json"), "utf8"));
  assert.deepEqual(state.links, initial.links);
  assert.deepEqual(state.activity, desktop.state.activity);
  assert.equal(state.domains[0].billing.cycleDay, 31);
  assert.equal(undoRenewal(state, "qa-payment").domains[0].expiresAt, "2027-01-31");
  const doc = await new DocumentsStore(join(target, "documents")).get(docId);
  assert.equal(doc.markdown, "# 合成资料");
  assert.deepEqual(doc.bindings, [binding]);
  const vault = new Vault(join(target, "vault.enc"));
  await vault.unlock(master);
  assert.equal((await vault.get("account:fixture")).password, secret);
  vault.lock();
}

try {
  const file = await makeDesktopBackup();
  await runIsolatedWorkspaces(
    "restore",
    () => EMPTY_SNAPSHOT,
    async ({ page, context, headers, which, stage }) => {
      const read = async () => (await context.request.get("/api/web/store")).json();
      const before = await read();
      const emptyBackup = await context.request.post("/api/web/backup", {
        headers,
        data: { password },
      });
      assert.equal(emptyBackup.status(), 200);
      const settings = page.getByRole("dialog", { name: "设置", exact: true });
      const button = (where, name) => where.getByRole("button", { name, exact: true });
      async function openSettings() {
        await page.keyboard.press("Control+,");
        await button(settings, "数据").click();
      }
      stage("选择合成备份，错误密码不替换");
      await openSettings();
      const section = settings.getByRole("region", { name: "从备份恢复", exact: true });
      const input = section.getByLabel("备份文件");
      const key = section.getByLabel("恢复用的备份密码");
      const preview = button(section, "读取备份");
      const table = section.getByRole("table", { name: "恢复前后对比" });
      const confirm = section.getByRole("checkbox");
      const restore = button(section, "恢复这个备份");
      const picker = page.waitForEvent("filechooser");
      await section.getByText("选择备份文件…", { exact: true }).click();
      await (await picker).setFiles(file);
      await key.fill("wrong-password");
      await preview.click();
      await section.getByRole("alert").filter({ hasText: "备份密码不正确" }).waitFor();
      assert.equal(await restore.count(), 0);
      const review = async () => {
        await key.fill(password);
        await preview.click();
        await table.waitFor();
        for (const label of ["资源关联", "续费记录"]) {
          assert.deepEqual(
            await table.getByRole("row").filter({ hasText: label }).locator("td").allTextContents(),
            ["0", "1"],
          );
        }
        assert.ok(await restore.isDisabled());
        assert.equal(await confirm.isChecked(), false);
        assert.deepEqual(await table.locator("tbody tr").first().locator("td").allTextContents(), [
          "0",
          "1",
        ]);
        assert.deepEqual(await table.locator("tbody tr").last().locator("td").allTextContents(), [
          "无密钥库",
          "1",
        ]);
        const visible = await section.innerText();
        for (const value of [secret, domain.name, "合成资料", "account:fixture"])
          assert.ok(!visible.includes(value));
      };
      stage("预览只读，改密、改文件及取消清除确认");
      await review();
      await confirm.check();
      await key.fill(password + "new");
      assert.equal(await restore.count(), 0);
      await review();
      await input.setInputFiles({ ...file, name: "second.zhiyu-backup" });
      assert.equal(await key.inputValue(), "");
      assert.equal(await restore.count(), 0);
      await review();
      await button(section, "取消").click();
      assert.equal(await input.inputValue(), "");
      assert.equal(await key.inputValue(), "");
      assert.deepEqual(await read(), before);

      stage("另一设备在预览后修改，保护远端资料");
      await input.setInputFiles(file);
      await review();
      const remote = {
        ...before.data,
        state: { ...before.data.state, activity: [], links: [] },
        version: 1,
      };
      const change = await context.request.put("/api/web/store", {
        headers,
        data: { revision: before.revision, data: remote },
      });
      assert.equal(change.status(), 200);
      await confirm.check();
      await restore.click();
      await section.getByRole("alert").filter({ hasText: "资料已更新" }).waitFor();
      assert.equal(await restore.count(), 0);
      assert.deepEqual((await read()).data, remote);

      stage("窄屏确认与恢复，登录会话保留");
      await review();
      await table.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await page.screenshot({
        path: "screenshots/" + which + "-restore-preview.png",
        animations: "disabled",
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await table.evaluate((node) => node.scrollIntoView({ block: "start" }));
      const nav = settings.locator(".settings-mobile-nav");
      assert.ok((await nav.boundingBox()).height < 100);
      assert.ok((await settings.locator(".settings-content").boundingBox()).height >= 600);
      const close = await button(settings, "关闭").boundingBox();
      assert.ok((await table.boundingBox()).y >= close.y + close.height);
      assert.ok(await section.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
      assert.ok(await settings.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
      await confirm.focus();
      await page.keyboard.press("Space");
      assert.equal(await confirm.isChecked(), true);
      await page.keyboard.press("Tab");
      assert.ok(await restore.evaluate((node) => node === document.activeElement));
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      const position = await settings.evaluate((node) => {
        const y = (selector) => node.querySelector(selector).getBoundingClientRect().y;
        return {
          panel: node.getBoundingClientRect().y,
          nav: y(".settings-mobile-nav"),
          close: y(".settings-content .sticky"),
          comparison: y("table"),
          scroll: node.scrollTop,
        };
      });
      assert.ok(
        position.nav >= position.panel && position.comparison >= position.close + 44,
        JSON.stringify(position),
      );
      await page.screenshot({
        path: "screenshots/" + which + "-restore-mobile.png",
        animations: "disabled",
      });
      const navigation = page.waitForEvent("framenavigated", {
        predicate: (frame) => frame === page.mainFrame(),
      });
      await page.keyboard.press("Enter");
      await navigation;
      await page.locator('[data-app-ready="true"]').waitFor();
      assert.equal((await context.request.get("/api/web/session")).status(), 200);
      assert.deepEqual((await read()).data, desktop);
      assert.equal(
        (await (await context.request.get("/api/web/documents/" + docId)).json()).markdown,
        "# 合成资料",
      );

      stage("从网页下载备份，在独立的桌面资料目录恢复并核对");
      await page.setViewportSize({ width: 1440, height: 960 });
      await openSettings();
      const downloadSection = settings.getByRole("region", { name: "加密备份", exact: true });
      await downloadSection.getByLabel("备份密码", { exact: true }).fill(password);
      const download = page.waitForEvent("download");
      await button(downloadSection, "下载加密备份").click();
      await checkOnDesktop(await download, which);
      stage("密钥库缺失时给予明确提示，取消后保留原资料");
      await input.setInputFiles({
        ...file,
        name: "empty.zhiyu-backup",
        buffer: await emptyBackup.body(),
      });
      await key.fill(password);
      await preview.click();
      await section.getByRole("alert").filter({ hasText: "备份没有密钥库" }).waitFor();
      assert.ok(await restore.isDisabled());
      await button(section, "取消").click();
      assert.equal(
        Object.keys((await (await context.request.get("/api/web/vault")).json()).doc.records)
          .length,
        1,
      );
      assert.deepEqual((await read()).data, desktop);
      console.log(
        which,
        "desktop -> web -> desktop passed: preview, stale update, vault, documents, links, renewal undo, 390px and keyboard",
      );
    },
  );
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 4 });
}
