import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createWebServer } from "../selfhost/server.mjs";
import { createNextRenderer } from "../selfhost/next-renderer.mjs";

async function exercise(browser, next, name, sample, run, staticDir) {
  const root = await mkdtemp(join(tmpdir(), "zhiyu-" + name + "-"));
  const web = await createWebServer({
    root,
    staticDir,
    renderer: next ? await createNextRenderer() : undefined,
    log: { log() {}, error: console.error },
    schedulePush: false,
    fetchImpl: async () => {
      throw new Error("Network disabled for QA");
    },
  });
  await new Promise((resolve) => web.server.listen(0, "127.0.0.1", resolve));
  const baseURL = "http://127.0.0.1:" + web.server.address().port;
  const context = await browser.newContext({
    baseURL,
    locale: "zh-CN",
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 960 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  const which = next ? "next" : staticDir ? "before" : "vite";
  let stage = "seed";
  try {
    const headers = { "x-zhiyu": "1" };
    const setup = await context.request.post("/api/web/setup", {
      headers,
      data: { token: web.setupToken, username: "qa", password: randomUUID() },
    });
    assert.equal(setup.status(), 200);
    const seed = await context.request.put("/api/web/store", {
      headers,
      data: { revision: null, data: { version: 0, state: sample() } },
    });
    assert.equal(seed.status(), 200);
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort(),
    );
    page.on("pageerror", (error) => errors.push(error.message));
    await mkdir("screenshots", { recursive: true });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.locator('[data-app-ready="true"]').waitFor();
    await run({
      page,
      context,
      which,
      next,
      headers,
      baseURL,
      stage: (step) => {
        stage = step;
      },
    });
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(which, stage, errors);
    await page
      .screenshot({ path: "screenshots/" + which + "-" + name + "-error.png" })
      .catch(() => {});
    throw error;
  } finally {
    await context.close();
    web.server.closeAllConnections();
    await new Promise((resolve) => web.server.close(resolve));
    await rm(root, { recursive: true, force: true, maxRetries: 4 });
  }
}

export async function runIsolatedWorkspaces(name, sample, run, { compareStaticDir } = {}) {
  const browser = await chromium.launch({ channel: process.env.ZHIYU_QA_CHANNEL || undefined });
  try {
    if (compareStaticDir) {
      // 同一个浏览器进程内做两轮相反顺序的对照。临时账号、缓存和资料彼此隔离。
      for (const dir of [compareStaticDir, undefined, undefined, compareStaticDir]) {
        await exercise(browser, false, name, sample, run, dir);
      }
      return;
    }
    await exercise(browser, false, name, sample, run);
    await exercise(browser, true, name, sample, run);
  } catch (error) {
    process.exitCode = 1;
    throw error;
  } finally {
    await browser.close();
  }
}
