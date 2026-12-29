import assert from "node:assert/strict";
import test from "node:test";
import { createWebSnapshot } from "../src/lib/web-snapshot.ts";
import { WebConflictError } from "../src/lib/web.ts";

const data = (name) => ({ version: 0, state: { domains: [{ name }] } });
const snapshot = (name) => JSON.stringify(data(name));

function fixture(extra = {}) {
  const writes = [];
  const queue = createWebSnapshot({
    read: async () => ({ revision: "v1", data: data("initial") }),
    save: async (value, revision) => {
      writes.push([value.state.domains[0].name, revision]);
      const next = await extra.write?.(writes.length);
      return next ?? { revision: "v" + (writes.length + 1) };
    },
    onConflict: async () => queue.load(),
    ...extra,
  });
  return { queue, writes };
}

test("Web 资产读取失败时阻止空快照写回，保留旧版未包装的资料", async () => {
  for (const result of [
    {},
    { data: null, revision: "v1" },
    { data: { state: {}, version: 2 }, revision: "v1" },
  ]) {
    const { queue, writes } = fixture({ read: async () => result });
    await assert.rejects(queue.load());
    assert.throws(() => queue.enqueue(snapshot("empty")));
    assert.deepEqual(writes, []);
  }
  const { queue } = fixture({ read: async () => ({ data: data("legacy").state, revision: "v1" }) });
  assert.deepEqual(JSON.parse(await queue.load()), data("legacy"));
});

test("Web 资产首次创建使用空版本，清空草稿和保存前撤销不重复写入", async () => {
  const { queue, writes } = fixture({ read: async () => ({ revision: null, data: null }) });
  assert.equal(await queue.load(), null);
  queue.enqueue(snapshot("first"));
  await queue.flush();
  queue.enqueue(snapshot("unpublished"));
  queue.enqueue(snapshot("first"));
  await queue.flush();
  assert.deepEqual(writes, [["first", null]]);
  assert.equal(queue.busy(), false);
});

test("Web 资产请求进行中撤销，待服务器确认后用新版本提交还原", async () => {
  const latch = Promise.withResolvers();
  const { queue, writes } = fixture({ write: (n) => (n === 1 ? latch.promise : undefined) });
  await queue.load();
  queue.enqueue(snapshot("temp"));
  const saved = queue.flush();
  queue.enqueue(snapshot("initial"));
  const barrier = queue.flush();
  assert.deepEqual(writes, [["temp", "v1"]]);
  latch.resolve();
  await Promise.all([saved, barrier]);
  assert.deepEqual(writes, [
    ["temp", "v1"],
    ["initial", "v2"],
  ]);
  assert.equal(queue.revision(), "v3");
});

test("Web 资产断网时保留最新修改，重试沿用原版本且不循环写入", async () => {
  const latch = Promise.withResolvers();
  const { queue, writes } = fixture({ write: (n) => (n === 1 ? latch.promise : undefined) });
  await queue.load();
  const changes = [];
  const off = queue.subscribe(() => changes.push(queue.problem()));
  queue.enqueue(snapshot("first"));
  const failed = queue.flush();
  queue.enqueue(snapshot("newest"));
  latch.reject(new TypeError("offline"));
  await assert.rejects(failed, /offline/);
  assert.equal(queue.busy(), true);
  assert.equal(writes.length, 1);
  await queue.flush();
  assert.deepEqual(writes, [
    ["first", "v1"],
    ["newest", "v1"],
  ]);
  assert.deepEqual(changes, ["unsaved", null]);
  assert.equal(queue.busy(), false);
  off();
});

test("Web 资产响应丢失时保留单次编辑，只有有效应答才能清除待保存状态", async () => {
  const { queue, writes } = fixture({ write: (n) => (n === 1 ? {} : undefined) });
  await queue.load();
  queue.enqueue(snapshot("unsaved"));
  await assert.rejects(queue.flush(), /revision/);
  assert.equal(queue.problem(), "unsaved");
  await queue.flush();
  assert.deepEqual(writes, [
    ["unsaved", "v1"],
    ["unsaved", "v1"],
  ]);
  assert.equal(queue.problem(), null);
});

test("Web 资产旧写入冲突，排队中的完整快照不能覆盖其他设备刚保存的资料", async () => {
  let reads = 0;
  const latch = Promise.withResolvers();
  const { queue, writes } = fixture({
    read: async () =>
      ++reads === 1
        ? { data: data("initial"), revision: "v1" }
        : { data: data("remote"), revision: "other" },
    write: (n) => (n === 1 ? latch.promise : undefined),
  });
  await queue.load();
  queue.enqueue(snapshot("first"));
  const failed = queue.flush();
  queue.enqueue(snapshot("stale"));
  latch.reject(new WebConflictError("conflict"));
  await assert.rejects(failed, WebConflictError);
  await queue.flush();
  assert.equal(queue.revision(), "other");
  assert.equal(queue.problem(), null);
  assert.deepEqual(writes, [["first", "v1"]]);
  queue.enqueue(snapshot("fresh"));
  await queue.flush();
  assert.deepEqual(writes.at(-1), ["fresh", "other"]);
});

test("Web 资产冲突后重载失败时禁止继续提交，重新读取后允许保存", async () => {
  const { queue, writes } = fixture({
    write(n) {
      if (n === 1) throw new WebConflictError("conflict");
    },
    onConflict: async () => {
      throw new TypeError("offline");
    },
  });
  await queue.load();
  queue.enqueue(snapshot("stale"));
  await assert.rejects(queue.flush(), WebConflictError);
  assert.equal(queue.problem(), "conflict");
  assert.throws(() => queue.enqueue(snapshot("blocked")), WebConflictError);
  await assert.rejects(queue.flush(), WebConflictError);
  assert.equal(writes.length, 1);
  await queue.load();
  queue.enqueue(snapshot("fresh"));
  await queue.flush();
  assert.equal(writes.length, 2);
});

test("Web 资产延迟返回的同步读取不会覆盖等待中的本地编辑", async () => {
  let reads = 0;
  const delayed = Promise.withResolvers();
  const { queue, writes } = fixture({
    read: async () => (++reads === 1 ? { data: data("initial"), revision: "v1" } : delayed.promise),
  });
  await queue.load();
  const reloading = queue.load();
  queue.enqueue(snapshot("local"));
  delayed.resolve({ data: data("remote"), revision: "v2" });
  await assert.rejects(reloading, /Superseded/);
  await queue.flush();
  assert.deepEqual(writes, [["local", "v1"]]);
});

test("失败的最新资产快照以原始版本暂存，撤销和提交后清除", async () => {
  const journal = [];
  let online = false;
  const { queue } = fixture({
    write: async () => {
      if (!online) throw new Error("offline");
    },
    journal: async (value, revision) => journal.push([value, revision]),
  });
  await queue.load();
  queue.enqueue(snapshot("first"));
  await assert.rejects(queue.flush());
  queue.enqueue(snapshot("second"));
  assert.deepEqual(journal.at(-1), [snapshot("second"), "v1"]);
  queue.enqueue(snapshot("initial"));
  assert.deepEqual(journal.at(-1), [null, null]);
  queue.enqueue(snapshot("third"));
  await assert.rejects(queue.flush());
  online = true;
  await queue.flush();
  assert.deepEqual(journal.slice(-2), [
    [snapshot("third"), "v1"],
    [null, null],
  ]);
  assert.equal(queue.busy(), false);
});
