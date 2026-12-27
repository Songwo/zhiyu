import { stat } from "node:fs/promises";
import { sep } from "node:path";

/** 只有构建器生成的带内容哈希的文件适合长期缓存。登录脚本和图标使用固定路径。 */
export function hashedAsset(relative) {
  return /^assets\/[^/]+-[\w-]{8,}\.[\w]+$/.test(relative.split(sep).join("/"));
}

/** 返回浏览器允许的编码，优先考虑 q 值，同权时优先 Brotli。 */
export function acceptedEncodings(header = "") {
  const weights = new Map();
  for (const token of header.toLowerCase().split(",")) {
    const [name, ...params] = token.trim().split(/\s*;\s*/);
    const attribute = params.find((p) => /^q\s*=/.test(p));
    const q = attribute ? Number(attribute.split("=")[1]) : 1;
    weights.set(name, q >= 0 && q <= 1 ? q : 0);
  }
  const weight = (name) =>
    weights.get(name) ??
    (name === "identity" ? (weights.get("*") === 0 ? 0 : 0.001) : (weights.get("*") ?? 0));
  return ["br", "gzip", "identity"]
    .filter((name) => weight(name) > 0)
    .sort((a, b) => weight(b) - weight(a));
}

/** 仅检查静态脚本和样式的构建产物。兼容没有预压缩文件的旧版 dist-web。 */
export async function assetVariant(file, info, header) {
  for (const encoding of acceptedEncodings(header)) {
    if (encoding === "identity") return { file, info };
    const variant = file + (encoding === "br" ? ".br" : ".gz");
    const compressed = await stat(variant).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (compressed?.isFile()) return { file: variant, info: compressed, encoding };
  }
  return null;
}
