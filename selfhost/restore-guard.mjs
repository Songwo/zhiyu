import { createHash, randomBytes } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { collectFiles } from "../electron/services/backup.mjs";

const TTL = 10 * 60_000;
const LIMIT = 64;

// 使用与恢复相同的文件清单。原子替换会改变文件标识，即使两次保存的长度完全相同。
// 分批读取元信息，避免为预览把所有文档、附件和历史记录再装入内存。
export async function workspaceVersion(root) {
  const paths = await collectFiles(root);
  const hash = createHash("sha256");
  let documents = 0;
  for (let start = 0; start < paths.length; start += 32) {
    const chunk = paths.slice(start, start + 32);
    const stats = await Promise.all(chunk.map((path) => stat(join(root, path), { bigint: true })));
    for (const [index, path] of chunk.entries()) {
      const { ino, size, mtimeNs, ctimeNs } = stats[index];
      hash.update([path, ino, size, mtimeNs, ctimeNs].join("|") + "\n");
      if (path.startsWith("documents/") && path.endsWith(".json")) documents++;
    }
  }
  return { version: hash.digest("hex"), documents };
}

// 每个会话只保留最近一次预览的标识，不缓存密码、上传文件或解密结果。
export function createRestoreGuard(now = Date.now) {
  const previews = new Map();
  function issue(session, digest, version) {
    const ticket = randomBytes(24).toString("hex");
    const expires = now() + TTL;
    previews.delete(session);
    for (const [key, item] of previews) if (item.expires <= now()) previews.delete(key);
    if (previews.size >= LIMIT) previews.delete(previews.keys().next().value);
    previews.set(session, { ticket, digest, version, expires });
    return ticket;
  }
  function consume(session, ticket, digest) {
    const item = previews.get(session);
    if (!item || item.ticket !== ticket) return null;
    previews.delete(session);
    if (item.expires <= now() || item.digest !== digest) return null;
    return item;
  }
  return { issue, consume, clear: () => previews.clear() };
}
