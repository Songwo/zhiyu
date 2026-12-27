// 使用临时工作区和编译后的前端，测量操作至下一次渲染机会的时间。
// 只作同机对照，不设与 CPU 或刷新率绑定的 CI 时限。
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";
import { largeWorkspace } from "./large-workspace-fixture.mjs";
import { runIsolatedWorkspaces } from "./isolated-workspaces.mjs";

const compareStaticDir = process.argv[2] ? resolve(process.argv[2]) : undefined;
const report = [];
await runIsolatedWorkspaces(
  "response",
  largeWorkspace,
  async ({ page, which, stage }) => {
    stage("一万条模拟数据，重复打开搜索、查末尾记录、回到总览");
    await page.getByRole("region", { name: "运维中心" }).waitFor();
    const results = await page.evaluate(async () => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      async function measure(action, ready, label) {
        await frame();
        const start = performance.now();
        action();
        while (!ready()) {
          if (performance.now() - start > 8000) throw Error(label + " timed out");
          await frame();
        }
        // 下一帧只代表浏览器有机会绘制，不能代替实际显示器的绘制时间。
        await frame();
        return Math.round((performance.now() - start) * 10) / 10;
      }
      const search = () => document.querySelector("[cmdk-input]");
      const domain = () =>
        [...document.querySelectorAll(".web-nav-item")].find((el) =>
          el.textContent.startsWith("域名"),
        );
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const rounds = [];
      for (let i = 0; i < 8; i++) {
        const open = await measure(
          () => document.querySelector(".web-search").click(),
          () =>
            search() &&
            document.activeElement === search() &&
            document.querySelector("[cmdk-item]"),
          "open",
        );
        const lookup = await measure(
          () => {
            set.call(search(), "edge-4999.example.test");
            search().dispatchEvent(new Event("input", { bubbles: true }));
          },
          () =>
            document.querySelector("[cmdk-item]")?.textContent.includes("edge-4999.example.test"),
          "lookup",
        );
        await measure(
          () => document.querySelector(".workspace-command-close").click(),
          () => !search(),
          "close",
        );
        const domains = await measure(
          () => domain().click(),
          () => document.querySelectorAll(".asset-card-grid article").length === 48,
          "domains",
        );
        const overview = await measure(
          () => document.querySelector(".web-brand").click(),
          () => document.querySelector('[aria-label="运维中心"]'),
          "overview",
        );
        rounds.push({ open, lookup, domains, overview });
      }
      return rounds;
    });
    const median = {};
    for (const key of Object.keys(results[0])) {
      const values = results
        .slice(1)
        .map((round) => round[key])
        .sort((a, b) => a - b);
      assert.ok(values.every(Number.isFinite));
      median[key] = values[3];
    }
    const summary = { which, unit: "ms", first: results[0], median };
    console.log(JSON.stringify(summary));
    report.push({ ...summary, samples: results });
  },
  { compareStaticDir },
);
await writeFile(
  "screenshots/" + (compareStaticDir ? "response-ab" : "response-web") + ".json",
  JSON.stringify(report, null, 2),
);
