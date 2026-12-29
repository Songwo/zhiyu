import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { dashboardStore, fileDashboardStore, validLayout } from "../selfhost/dashboard-store.mjs";
import { postgresDashboardStore } from "../selfhost/dashboard-postgres.mjs";

test("dashboard accepts only unique known panel names and a non-negative revision", () => {
  for (const hidden of [null, {}, ["host", "host"], ["unknown"], [{ id: "secret" }]]) {
    assert.equal(validLayout({ hidden, revision: 0 }), false);
  }
  for (const revision of [-1, 1.5, "0", null]) {
    assert.equal(validLayout({ hidden: [], revision }), false);
  }
  assert.equal(validLayout({ hidden: ["operations", "activity"], revision: 0 }), true);
  assert.equal(validLayout({ hidden: [], revision: 0, extra: "unwanted" }), false);
});

const order = ["activity", "forecast", "operations", "upcoming", "host"];

test("a custom dashboard order includes each panel exactly once", () => {
  const old = { hidden: ["host"], revision: 4 };
  assert.ok(validLayout({ ...old, order }));
  for (const invalid of [
    null,
    false,
    [],
    order.slice(1),
    [...order, "extra"],
    [...order.slice(1), "host"],
    [...order.slice(1), "invalid"],
  ]) {
    assert.equal(validLayout({ ...old, order: invalid }), false);
  }
});

async function exerciseOrder(store) {
  const layout = { hidden: ["forecast"], revision: 2, order };
  assert.deepEqual(await store.put(layout), { ...layout, revision: 3 });
  assert.equal(await store.put(layout), null);
  await store.put({ hidden: [], revision: 3 });
  assert.deepEqual(await store.get(), { hidden: [], order, revision: 4 });
}

async function exercise(store) {
  const first = { hidden: ["activity"], revision: 0 };
  assert.deepEqual(await store.get(), { hidden: [], revision: 0 });
  assert.equal(await store.put({ hidden: [], revision: 1 }), null);
  assert.deepEqual(await store.put(first), { ...first, revision: 1 });
  assert.equal(await store.put(first), null);
  assert.deepEqual(await store.get(), { ...first, revision: 1 });
  assert.deepEqual(await store.put({ hidden: ["forecast"], revision: 1 }), {
    hidden: ["forecast"],
    revision: 2,
  });
  assert.equal(await store.put({ hidden: [], revision: 1 }), null);
}

test("file dashboard layout survives reopening and rejects stale writes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "zhiyu-layout-"));
  try {
    await exercise(fileDashboardStore(dir));
    assert.deepEqual(await fileDashboardStore(dir).get(), { hidden: ["forecast"], revision: 2 });
    await exerciseOrder(fileDashboardStore(dir));
    assert.deepEqual((await fileDashboardStore(dir).get()).order, order);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("cloud configuration requires an explicit workspace before connecting", async () => {
  for (const workspace of [undefined, "", "not valid", "x".repeat(65)]) {
    await assert.rejects(
      dashboardStore("", { url: "postgres://example.invalid", workspace }),
      /ZHIYU_DASHBOARD_ID/,
    );
  }
});

test("Drizzle uses the real SQL migration and isolates workspaces", async () => {
  const pg = new PGlite();
  try {
    const schema = await readFile(
      new URL("../selfhost/sql/dashboard.sql", import.meta.url),
      "utf8",
    );
    await pg.exec(schema);
    await pg.exec(schema);
    const db = drizzle(pg);
    const a = postgresDashboardStore(db, "a");
    const b = postgresDashboardStore(db, "b");
    await exercise(a);
    await exercise(b);
    const writes = await Promise.all([
      a.put({ hidden: [], revision: 2 }),
      a.put({ hidden: ["host"], revision: 2 }),
    ]);
    assert.equal(writes.filter(Boolean).length, 1);
    assert.equal((await a.get()).revision, 3);
    assert.equal((await b.get()).revision, 2);
    await exerciseOrder(b);
    assert.equal((await a.get()).order, undefined);
  } finally {
    await pg.close();
  }
});
