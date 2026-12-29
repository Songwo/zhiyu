import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWebServer } from "../selfhost/server.mjs";
import { createBackup } from "../electron/services/backup.mjs";
import { createRestoreGuard } from "../selfhost/restore-guard.mjs";

const quiet = { log() {}, error() {} };

async function rig(t, options = {}) {
  const root = await mkdtemp(join(tmpdir(), "zhiyu-web-"));
  const staticDir = await mkdtemp(join(tmpdir(), "zhiyu-web-static-"));
  await writeFile(join(staticDir, "index.html"), "<!doctype html><title>知屿</title>");
  const web = await createWebServer({
    root,
    staticDir,
    log: quiet,
    schedulePush: false,
    ...options,
  });
  await new Promise((r) => web.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${web.server.address().port}`;
  t.after(async () => {
    web.server.close();
    await rm(root, { recursive: true, force: true });
    await rm(staticDir, { recursive: true, force: true });
  });
  let cookie = "";
  const call = async (path, { method = "GET", body, headers = {}, raw = false } = {}) => {
    const res = await fetch(base + path, {
      method,
      redirect: "manual",
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(method === "GET" ? {} : { "content-type": "application/json", "x-zhiyu": "1" }),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return res;
  };
  return {
    web,
    root,
    base,
    staticDir,
    call,
    setCookie: (v) => (cookie = v),
    getCookie: () => cookie,
  };
}

const account = { username: "song", password: "home-and-office-2026" };

test("仅登录后的工作区预加载快照，固定路径可更新，业务响应不使用静态资源缓存", async (t) => {
  const { web, call } = await rig(t);
  for (const path of ["/", "/login", "/login.js", "/login.css", "/favicon.svg"]) {
    const response = await call(path);
    assert.equal(response.headers.get("link"), null);
    assert.doesNotMatch(response.headers.get("cache-control") ?? "", /immutable/);
  }
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  const page = await call("/");
  assert.equal(page.headers.get("cache-control"), "no-cache");
  assert.match(page.headers.get("link"), /^<\/api\/web\/store>; rel=preload; as=fetch/);
  const data = await call("/api/web/store", { headers: { "accept-encoding": "br, gzip" } });
  assert.equal(data.headers.get("cache-control"), "no-store");
  assert.equal(data.headers.get("content-encoding"), null);
  assert.equal(data.headers.get("link"), null);
});

test("静态资源协商 Brotli 和 gzip，兼容旧构建、HEAD 和未压缩内容", async (t) => {
  const { web, call, staticDir } = await rig(t);
  const asset = "/assets/app-Aa_b1234.js";
  const file = join(staticDir, asset);
  const script = "/* 知屿 */\n".repeat(500);
  const br = brotliCompressSync(script);
  await mkdir(join(staticDir, "assets"));
  await writeFile(file, script);
  assert.equal((await call(asset)).status, 302);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  const fetchCode = (encoding, method = "GET") =>
    call(asset, { method, headers: { "accept-encoding": encoding } });
  assert.equal(await (await fetchCode("gzip, br")).text(), script);
  await writeFile(file + ".gz", gzipSync(script));
  assert.equal((await fetchCode("br, gzip")).headers.get("content-encoding"), "gzip");
  await writeFile(file + ".br", br);
  for (const [accept, expected] of [
    ["gzip, br", "br"],
    ["br;q=0.4, GZIP;q=0.8", "gzip"],
    ["br;q=0, *;q=1", "gzip"],
    ["gzip;q=0, br;q=0", null],
    ["identity", null],
    ["deflate", null],
  ]) {
    const response = await fetchCode(accept);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-encoding"), expected);
    assert.equal(response.headers.get("vary"), "Accept-Encoding");
    assert.match(response.headers.get("content-type"), /javascript/);
    assert.match(response.headers.get("cache-control"), /immutable/);
    assert.equal(await response.text(), script);
  }
  const head = await fetchCode("br", "HEAD");
  assert.equal(head.headers.get("content-length"), String(br.length));
  assert.equal(await head.text(), "");
  assert.equal((await fetchCode("*;q=0")).status, 406);
  assert.equal((await call(asset + ".gz")).status, 404);
});

test("总览布局沿用登录与同源检查，拒绝无效字段和过期版本", async (t) => {
  const { web, call, root } = await rig(t);
  const route = "/api/web/dashboard";
  assert.equal((await call(route)).status, 401);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  assert.deepEqual(await (await call(route)).json(), { hidden: [], revision: 0 });
  const put = { method: "PUT", body: { hidden: ["host"], revision: 0 } };
  assert.equal((await call(route, { ...put, headers: { "x-zhiyu": "" } })).status, 403);
  assert.equal(
    (await call(route, { ...put, body: { hidden: ["unknown"], revision: 0 } })).status,
    400,
  );
  const replies = await Promise.all([call(route, put), call(route, put)]);
  assert.deepEqual(replies.map((res) => res.status).sort(), [200, 409]);
  assert.deepEqual(await (await call(route)).json(), { hidden: ["host"], revision: 1 });
  await assert.rejects(readFile(join(root, "workspace", "assets.json")), { code: "ENOENT" });
});

test("首次设置：需要服务器日志里的设置口令，创建后口令失效", async (t) => {
  const { web, call } = await rig(t);
  assert.equal((await (await call("/api/web/state")).json()).setup, true);
  const token = web.setupToken;
  assert.match(token, /^[a-f0-9]{24}$/);
  assert.equal(
    (await call("/api/web/setup", { method: "POST", body: { ...account, token: "wrong" } })).status,
    403,
  );
  assert.equal(
    (
      await call("/api/web/setup", {
        method: "POST",
        body: { ...account, token, password: "short" },
      })
    ).status,
    400,
  );
  const ok = await call("/api/web/setup", { method: "POST", body: { ...account, token } });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  assert.equal(
    (await call("/api/web/setup", { method: "POST", body: { ...account, token } })).status,
    409,
  );
  assert.equal(web.setupToken, undefined);
});

test("整站需要登录；改动类请求必须带自定义头且同源", async (t) => {
  const { web, call, setCookie } = await rig(t);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  const signedIn = (await call("/api/web/session")).status;
  assert.equal(signedIn, 200);
  assert.equal((await call("/", {})).status, 200);
  assert.match((await call("/")).headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(
    (
      await call("/api/web/store", {
        method: "PUT",
        body: { revision: null, data: {} },
        headers: { "x-zhiyu": "" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call("/api/web/store", {
        method: "PUT",
        body: { revision: null, data: {} },
        headers: { origin: "https://evil.example" },
      })
    ).status,
    403,
  );
  setCookie("");
  assert.equal((await call("/api/web/session")).status, 401);
  const page = await call("/");
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("location"), "/login");
  assert.equal((await call("/api/web/documents")).status, 401);
});

test("登录：密码错误计数，超过次数后限制 15 分钟", async (t) => {
  const { web, call, setCookie } = await rig(t);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  setCookie("");
  for (let i = 0; i < 8; i++)
    assert.equal(
      (
        await call("/api/web/login", {
          method: "POST",
          body: { ...account, password: "wrong-password-x" },
        })
      ).status,
      401,
    );
  assert.equal((await call("/api/web/login", { method: "POST", body: account })).status, 429);
});

test("资料：带版本号保存，别的设备先写过时返回冲突", async (t) => {
  const { web, call } = await rig(t);
  assert.equal((await call("/api/web/store/revision")).status, 401);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  assert.deepEqual(await (await call("/api/web/store/revision")).json(), { revision: null });
  const empty = await (await call("/api/web/store")).json();
  assert.deepEqual(empty, { revision: null, data: null });
  const data = {
    state: {
      servers: [],
      domains: [],
      mailboxes: [],
      aiAssets: [],
      secrets: [],
      certs: [],
      reminders: [
        { id: "r1", title: "宽带续费", note: "", dueAt: "2026-11-01", repeat: "year", leadDays: 7 },
      ],
    },
    version: 0,
  };
  const first = await (
    await call("/api/web/store", { method: "PUT", body: { revision: null, data } })
  ).json();
  assert.match(first.revision, /^[a-f0-9]{64}$/);
  assert.equal(
    (await call("/api/web/store", { method: "PUT", body: { revision: null, data } })).status,
    409,
  );
  const loaded = await (await call("/api/web/store")).json();
  assert.equal(loaded.revision, first.revision);
  const version = await call("/api/web/store/revision");
  assert.equal(version.headers.get("cache-control"), "no-store");
  assert.deepEqual(await version.json(), { revision: first.revision });
  assert.equal(loaded.data.state.reminders[0].title, "宽带续费");
  const bad = await call("/api/web/store", {
    method: "PUT",
    body: { revision: first.revision, data: { state: { reminders: [{ id: "x" }] } } },
  });
  assert.equal(bad.status, 400);
});

test("文档与密钥库密文：文档增删改查，密钥库只校验格式", async (t) => {
  const { web, call } = await rig(t);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  const now = new Date().toISOString();
  const doc = {
    id: "doc-web-1",
    title: "部署记录",
    markdown: "# 部署\n\n步骤",
    bindings: [],
    createdAt: now,
    updatedAt: now,
  };
  const saved = await (
    await call("/api/web/documents/doc-web-1", { method: "PUT", body: doc })
  ).json();
  assert.equal(saved.title, "部署记录");
  assert.equal((await (await call("/api/web/documents")).json()).length, 1);
  assert.equal((await (await call("/api/web/documents/doc-web-1")).json()).id, "doc-web-1");
  assert.equal(
    (await call("/api/web/documents/doc-web-1", { method: "DELETE", body: {} })).status,
    200,
  );
  assert.equal((await (await call("/api/web/documents")).json()).length, 0);
  assert.equal((await call("/api/web/documents/..%2Fescape", {})).status, 400);
  assert.equal((await call("/api/web/documents/qa-doc")).status, 400);
  assert.equal(
    (await call("/api/web/documents/qa-doc", { method: "PUT", body: { ...doc, id: "qa-doc" } }))
      .status,
    400,
  );

  const sealed = { iv: "AAAA", tag: "AAAA", data: "AAAA" };
  const vault = {
    v: 2,
    salt: "c2FsdA==",
    kdf: { N: 2 ** 17, r: 8, p: 1 },
    check: sealed,
    records: { "account:x": sealed },
  };
  assert.equal(
    (
      await call("/api/web/vault", {
        method: "PUT",
        body: { revision: null, doc: { ...vault, records: [] } },
      })
    ).status,
    400,
  );
  const put = await (
    await call("/api/web/vault", { method: "PUT", body: { revision: null, doc: vault } })
  ).json();
  assert.equal(
    (await call("/api/web/vault", { method: "PUT", body: { revision: null, doc: vault } })).status,
    409,
  );
  const got = await (await call("/api/web/vault")).json();
  assert.equal(got.revision, put.revision);
  assert.deepEqual(got.doc.records["account:x"], sealed);
});

test("恢复确认仅当前会话可用，过期、替换预览、重复使用和更换文件均失效", () => {
  let now = 100;
  const guard = createRestoreGuard(() => now);
  const issue = () => guard.issue("A", "file", "version");
  const first = issue();
  const second = issue();
  assert.equal(guard.consume("A", first, "file"), null);
  assert.equal(guard.consume("B", second, "file"), null);
  assert.equal(guard.consume("A", second, "file").version, "version");
  assert.equal(guard.consume("A", second, "file"), null);
  const third = issue();
  assert.equal(guard.consume("A", third, "different"), null);
  assert.equal(guard.consume("A", third, "file"), null);
  const expired = issue();
  now += 600_000;
  assert.equal(guard.consume("A", expired, "file"), null);
  const evicted = issue();
  for (let i = 0; i < 64; i++) guard.issue(String(i), "file", "version");
  assert.equal(guard.consume("A", evicted, "file"), null);
});

function restoreRequest(call, backup, password, ticket, extra = {}) {
  return call(ticket === undefined ? "/api/web/restore/preview" : "/api/web/restore", {
    method: "POST",
    raw: true,
    body: backup,
    headers: {
      "content-type": "application/octet-stream",
      "x-zhiyu-backup-password": Buffer.from(password).toString("base64"),
      ...(ticket ? { "x-zhiyu-restore-ticket": ticket } : {}),
      ...extra,
    },
  });
}

test("桌面备份先预览再恢复，原资料进入快照，登录账号不受影响", async (t) => {
  const { web, root, call } = await rig(t);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  const data = {
    state: {
      servers: [],
      domains: [],
      mailboxes: [],
      aiAssets: [],
      secrets: [],
      certs: [],
      reminders: [],
    },
    version: 0,
  };
  await call("/api/web/store", { method: "PUT", body: { revision: null, data } });
  const download = await call("/api/web/backup", {
    method: "POST",
    body: { password: "backup-pass-123" },
  });
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-disposition"), /zhiyu-web-\d{8}-\d{6}\.zhiyu-backup/);
  assert.ok((await download.arrayBuffer()).byteLength > 100);

  // 模拟桌面版：另一个资料目录做出的备份
  const desktopRoot = await mkdtemp(join(tmpdir(), "zhiyu-desktop-"));
  t.after(() => rm(desktopRoot, { recursive: true, force: true }));
  await writeFile(
    join(desktopRoot, "assets.json"),
    JSON.stringify({
      state: {
        ...data.state,
        reminders: [
          {
            id: "r9",
            title: "车险续保",
            note: "",
            dueAt: "2026-12-01",
            repeat: "year",
            leadDays: 14,
          },
        ],
      },
      version: 0,
    }),
  );
  const { data: backup } = await createBackup({ root: desktopRoot, password: "desktop-pass-123" });
  const password = "desktop-pass-123";
  const workspace = join(root, "workspace");
  assert.equal((await restoreRequest(call, backup, "wrong-pass-123")).status, 400);
  assert.equal((await restoreRequest(call, backup, password, null)).status, 409);
  const response = await restoreRequest(call, backup, password);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const review = await response.json();
  assert.equal(review.preview.fileCount, 1);
  assert.equal(review.preview.summary.reminders, 1);
  assert.equal(review.current.assetTotal, 0);
  assert.doesNotMatch(JSON.stringify(review), /车险续保|desktop-pass-123/);
  assert.deepEqual(await readdir(workspace), ["assets.json"]);
  assert.deepEqual((await (await call("/api/web/store")).json()).data, data);
  const restored = await restoreRequest(call, backup, password, review.ticket);
  assert.equal(restored.status, 200);
  assert.equal((await restoreRequest(call, backup, password, review.ticket)).status, 409);
  const snapshots = join(workspace, "restore-snapshots");
  const [stamp] = await readdir(snapshots);
  assert.deepEqual(JSON.parse(await readFile(join(snapshots, stamp, "assets.json"), "utf8")), data);
  const after = await (await call("/api/web/store")).json();
  assert.equal(after.data.state.reminders[0].title, "车险续保");
  assert.ok(
    JSON.parse(await readFile(join(root, "server", "account.json"), "utf8")).username === "song",
  );
  assert.equal((await call("/api/web/session")).status, 200);
});

test("预览与确认沿用同源登录规则，预览后资产、文档或密钥库有变化则拒绝覆盖", async (t) => {
  const { web, call, root, getCookie, setCookie } = await rig(t);
  const password = "合成备份-password-123";
  const source = await mkdtemp(join(tmpdir(), "zhiyu-test-backup-"));
  t.after(() => rm(source, { recursive: true, force: true }));
  await writeFile(
    join(source, "assets.json"),
    JSON.stringify({ state: { domains: [{ name: "example.test" }] } }),
  );
  const { data } = await createBackup({ root: source, password });
  const request = (ticket, extra) => restoreRequest(call, data, password, ticket, extra);
  const inspect = async () => (await request()).json();
  assert.equal((await request()).status, 401);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  assert.equal((await request(undefined, { "x-zhiyu": "" })).status, 403);
  const firstSession = getCookie();
  const { ticket, preview } = await inspect();
  assert.equal(preview.summary.assetTotal, 1);
  await call("/api/web/login", { method: "POST", body: account });
  assert.equal((await request(ticket)).status, 409);
  setCookie(firstSession);
  assert.equal((await request(ticket, { "x-zhiyu": "" })).status, 403);
  assert.equal(
    (await restoreRequest(call, Buffer.from("different"), password, ticket)).status,
    409,
  );
  assert.equal((await request(ticket)).status, 409);
  const put = async (path, body) => {
    const before = await inspect();
    assert.equal((await call(path, { method: "PUT", body })).status, 200);
    const res = await request(before.ticket);
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /资料已更新/);
  };
  await put("/api/web/store", { revision: null, data: { state: { domains: [] } } });
  const now = new Date().toISOString();
  const doc = {
    id: "doc-check",
    title: "保存 A",
    bindings: [],
    markdown: "A",
    updatedAt: now,
    createdAt: now,
  };
  await put("/api/web/documents/doc-check", doc);
  await put("/api/web/documents/doc-check", { ...doc, title: "保存 B", markdown: "B" });
  const sealed = { iv: "AAAA", tag: "AAAA", data: "AAAA" };
  const vault = { v: 1, salt: "AAAA", check: sealed, records: { synthetic: sealed } };
  await put("/api/web/vault", { revision: null, doc: vault });
  const summary = (await inspect()).current;
  assert.deepEqual(summary, {
    assets: { domains: 0 },
    assetTotal: 0,
    reminders: 0,
    links: 0,
    renewals: 0,
    documents: 1,
    vaultRecords: 1,
  });
  const beforeRemove = await inspect();
  assert.equal((await call("/api/web/documents/doc-check", { method: "DELETE" })).status, 200);
  assert.equal((await request(beforeRemove.ticket)).status, 409);
  for (const name of ["vault.enc", "assets.json"]) {
    await writeFile(join(source, name), "invalid");
    const broken = await createBackup({ root: source, password });
    const res = await restoreRequest(call, broken.data, password);
    assert.equal(res.status, 400);
    assert.ok((await res.json()).error.includes(name));
  }
  assert.deepEqual((await (await call("/api/web/vault")).json()).doc, vault);
  assert.deepEqual((await (await call("/api/web/store")).json()).data.state.domains, []);
  assert.ok(!(await readdir(join(root, "workspace"))).includes("restore-snapshots"));
});

test("改登录密码：旧会话全部失效，只保留当前这一个", async (t) => {
  const { web, call, setCookie, getCookie } = await rig(t);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  const first = getCookie();
  await call("/api/web/login", { method: "POST", body: account });
  const second = getCookie();
  assert.notEqual(first, second);
  assert.equal(
    (
      await call("/api/web/password", {
        method: "POST",
        body: { current: "nope-nope-nope", next: "x".repeat(12) },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call("/api/web/password", {
        method: "POST",
        body: { current: account.password, next: "a-brand-new-pass" },
      })
    ).status,
    200,
  );
  setCookie(first);
  assert.equal((await call("/api/web/session")).status, 401);
  setCookie(second);
  assert.equal((await call("/api/web/session")).status, 200);
});

test("提醒推送：服务器端保存渠道（不回传凭据），按天去重推送续费与备忘提醒", async (t) => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const { web, root, call } = await rig(t, { fetchImpl, schedulePush: false });
  assert.equal((await call("/api/web/push")).status, 401);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  const empty = await (await call("/api/web/push")).json();
  assert.deepEqual(empty, {
    enabled: false,
    provider: "telegram",
    destination: "",
    hasToken: false,
    leadDays: 21,
  });
  const token = "123456789:" + "A".repeat(35);
  const bad = await call("/api/web/push", {
    method: "PUT",
    body: { enabled: true, provider: "telegram", destination: "", token, leadDays: 7 },
  });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /接收目标/);
  const saved = await (
    await call("/api/web/push", {
      method: "PUT",
      body: { enabled: true, provider: "telegram", destination: "42", token, leadDays: 7 },
    })
  ).json();
  assert.equal(saved.hasToken, true);
  assert.equal(JSON.stringify(saved).includes(token), false);
  const kept = await (
    await call("/api/web/push", {
      method: "PUT",
      body: { enabled: true, provider: "telegram", destination: "42", leadDays: 7 },
    })
  ).json();
  assert.equal(kept.hasToken, true);

  assert.equal((await call("/api/web/push/test", { method: "POST", body: {} })).status, 200);
  assert.match(sent.at(-1).url, /api\.telegram\.org\/bot123456789:/);
  assert.match(sent.at(-1).body.text, /测试/);

  const now = Date.parse("2026-10-20T09:00:00Z");
  const day = (offset) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
  await writeFile(
    join(root, "workspace", "assets.json"),
    JSON.stringify({
      state: {
        domains: [
          { id: "d1", name: "example.com", expiresAt: day(5) },
          { id: "d2", name: "later.com", expiresAt: day(40) },
        ],
        servers: [{ id: "s", name: "down", status: "offline", probeError: "timeout" }],
        reminders: [{ id: "r", title: "宽带续费", dueAt: day(2), repeat: "none", leadDays: 3 }],
      },
      version: 0,
    }),
  );
  sent.length = 0;
  assert.deepEqual(await web.push.tick(now), { sent: 2 });
  assert.equal(sent.length, 1);
  assert.match(sent[0].body.text, /example\.com: 5 天后到期/);
  assert.match(sent[0].body.text, /宽带续费/);
  assert.doesNotMatch(sent[0].body.text, /later\.com|down/);
  assert.deepEqual(await web.push.tick(now + 3_600_000), { sent: 0 });
  assert.equal(sent.length, 1);
  assert.equal((await web.push.tick(now + 86_400_000)).sent, 2);
  const stored = await readFile(join(root, "server", "push.json"), "utf8");
  assert.match(stored, /123456789:/);
});

test("桌面版同名频道：只放行白名单，凭据随请求带来，服务器端改资料会推送事件", async (t) => {
  const { web, root, call, setCookie, getCookie, base } = await rig(t);
  const rpc = (channel, ...args) =>
    call("/api/web/rpc", { method: "POST", body: { channel, args } });
  assert.equal((await rpc("app:info")).status, 401);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });

  const info = await (await rpc("app:info")).json();
  assert.equal(info.data.web, true);
  const unknown = await rpc("vault:get", "ssh:x");
  assert.equal(unknown.status, 400);
  assert.match((await unknown.json()).error, /不支持/);
  assert.equal((await rpc("constructor")).status, 400);

  assert.equal((await (await rpc("profile:get")).json()).data.name, "");
  const saved = await (await rpc("profile:save", { name: "  宋  " })).json();
  assert.equal(saved.data.name, "宋");
  assert.equal(JSON.parse(await readFile(join(root, "workspace/profile.json"), "utf8")).name, "宋");
  assert.equal((await rpc("profile:save", { name: "" })).status, 400);

  // 资料里没有这台主机、凭据是 ssh-agent 时都直接拒绝，不会发起连接。
  assert.match((await (await rpc("ssh:open", { id: "nope" }, {}, null)).json()).error, /不存在/);
  await call("/api/web/store", {
    method: "PUT",
    body: {
      revision: null,
      data: { state: { servers: [{ id: "s1", host: "127.0.0.1", port: 1, username: "u" }] } },
    },
  });
  assert.match(
    (await (await rpc("ssh:open", { id: "s1" }, {}, { kind: "agent" })).json()).error,
    /ssh-agent/,
  );
  assert.match(
    (
      await (
        await rpc("ssh:probe", { id: "s1" }, { kind: "key", privateKeyPath: "/etc/shadow" })
      ).json()
    ).error,
    /私钥文件/,
  );

  const host = await (await rpc("host:stats")).json();
  assert.equal(typeof host.data.supported, "boolean");

  // 事件流：需要登录；服务器端改动资料后推送 assets:changed。
  const controller = new AbortController();
  t.after(() => controller.abort());
  const events = await fetch(base + "/api/web/events", {
    headers: { cookie: getCookie() },
    signal: controller.signal,
  });
  assert.equal(events.headers.get("content-type"), "text/event-stream; charset=utf-8");
  const reader = events.body.getReader();
  await reader.read();
  const integration = await rpc("integrations:list");
  assert.equal(integration.status, 200);
  const usage = await (await rpc("usage:list")).json();
  assert.deepEqual(usage.data.records, []);
  await rpc("usage:refresh-all");
  const chunk = new TextDecoder().decode((await reader.read()).value);
  assert.match(chunk, /"channel":"usage:changed"/);

  setCookie("");
  assert.equal((await fetch(base + "/api/web/events")).status, 401);
});

test("离线暂存密钥只随登录后的快照返回，重新登录后更换", async (t) => {
  const { call, web } = await rig(t);
  const key = async () => (await call("/api/web/store")).headers.get("x-zhiyu-draft-key");
  assert.equal(await key(), null);
  await call("/api/web/setup", { method: "POST", body: { ...account, token: web.setupToken } });
  const first = await key();
  assert.equal(Buffer.from(first, "base64").length, 32);
  assert.equal(await key(), first);
  await call("/api/web/logout", { method: "POST", body: {} });
  assert.equal(await key(), null);
  await call("/api/web/login", { method: "POST", body: account });
  assert.notEqual(await key(), first);
  assert.ok(await key());
  const { createHash } = await import("node:crypto");
  const scope = createHash("sha256")
    .update(Buffer.from(first, "base64"))
    .digest("hex")
    .slice(0, 32);
  const rejected = await call("/api/web/store", {
    method: "PUT",
    body: { data: { state: {}, version: 0 }, revision: null, draftScope: scope },
  });
  assert.equal(rejected.status, 409);
  assert.equal((await (await call("/api/web/store")).json()).data, null);
});
