import { fileURLToPath } from "node:url";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { defineConfig, mergeConfig } from "vite";
import desktop from "./vite.desktop.config.ts";

/**
 * 自托管网页版：与桌面渲染层同一份界面代码，只是没有 Electron 桥，
 * 资料、文档和密钥库密文改由 selfhost/server.mjs 的接口保存。
 */
export default mergeConfig(
  desktop,
  defineConfig({
    base: "/",
    plugins: [
      {
        name: "zhiyu-static-compression",
        apply: "build",
        enforce: "post",
        async writeBundle({ dir }, bundle) {
          if (!dir) return;
          // Vite 在 generateBundle 后还会替换预加载占位符，只压缩最终写入的代码。
          for (const entry of Object.values(bundle)) {
            const { fileName } = entry;
            if (!/^assets\/.*\.(css|js)$/.test(fileName)) continue;
            const file = join(dir, fileName);
            const bytes = await readFile(file);
            if (bytes.length < 1024) continue;
            const br = brotliCompressSync(bytes, {
              params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
            });
            await writeFile(file + ".br", br);
            await writeFile(file + ".gz", gzipSync(bytes));
          }
        },
      },
    ],
    define: { "import.meta.env.VITE_ZHIYU_WEB": JSON.stringify("1") },
    build: {
      outDir: fileURLToPath(new URL("./dist-web", import.meta.url)),
      emptyOutDir: true,
      target: "es2022",
    },
  }),
);
