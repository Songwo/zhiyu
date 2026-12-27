import test from "node:test";
import assert from "node:assert/strict";
import { pageResource } from "../src/lib/page-resource.ts";

test("预加载不抢跑，悬停和点击共享一个请求，解析后同步可读", async () => {
  let calls = 0;
  const pending = Promise.withResolvers();
  const resource = pageResource(() => {
    calls++;
    return pending.promise;
  });
  assert.equal(calls, 0);
  resource.warm();
  resource.warm();
  const one = resource.load();
  assert.equal(resource.read(), undefined);
  assert.equal(one, resource.load());
  const module = { default: () => "page" };
  pending.resolve(module);
  assert.equal(await one, module);
  assert.equal(resource.read(), module);
  resource.warm();
  assert.equal(calls, 1);
});

test("预加载失败允许点击重试，实际打开失败交给错误边界", async () => {
  let attempts = 0;
  const page = pageResource(async () => {
    if (++attempts < 3) throw Error("retry");
    return "loaded";
  });
  page.warm();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(page.read(), undefined);
  await assert.rejects(page.load(), /retry/);
  assert.equal(page.read(), undefined);
  assert.equal(await page.load(), "loaded");
  assert.equal(page.read(), "loaded");
});
