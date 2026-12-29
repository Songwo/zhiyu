import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { sessionKey, sealDraft, readDraft } from "../src/lib/web-drafts.ts";

test("离线草稿仅能由同一会话读取，密文绑定记录编号、保存时间和原始版本", async () => {
  const encoded = randomBytes(32).toString("base64");
  const key = await sessionKey(encoded);
  const id = key.scope + ":a";
  const data = { state: { reminders: [{ title: "autumn-renewal" }] }, version: 0 };
  const row = await sealDraft(key, id, "base", JSON.stringify(data));
  const again = await sealDraft(key, id, "base", JSON.stringify(data));
  assert.notDeepEqual(again.iv, row.iv);
  assert.equal(key.key.extractable, false);
  assert.equal(Buffer.from(row.sealed).includes("autumn-renewal"), false);
  assert.deepEqual(await readDraft(await sessionKey(encoded), row), {
    id,
    data,
    revision: "base",
    saved: row.saved,
  });
  const other = await sessionKey(randomBytes(32).toString("base64"));
  await assert.rejects(readDraft(other, row));
  await assert.rejects(readDraft(key, { ...row, id: key.scope + ":b" }));
  await assert.rejects(readDraft(key, { ...row, saved: row.saved + 1 }));
  await assert.rejects(readDraft(key, { ...row, saved: 0 }));
  await assert.rejects(readDraft(key, { ...row, sealed: row.sealed.slice(0, -1) }));
});
