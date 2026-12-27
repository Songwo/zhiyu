import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

/** @type {import("next").NextConfig} */
const config = {
  poweredByHeader: false,
  reactStrictMode: false, // 与桌面渲染层一致，避免开发期重复创建有副作用的主机会话。
  outputFileTracingRoot: root,
  turbopack: { root },
};

export default config;
