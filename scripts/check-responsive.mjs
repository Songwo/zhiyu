import { preview } from "vite";

// Use the local production build so a test cannot write fixtures to an existing workspace.
process.env.NEXT_TELEMETRY_DISABLED = "1";
delete process.env.WORKSPACE_LAYOUT_MODE;
delete process.env.WORKSPACE_LAYOUT_PREPARE_ONLY;
process.env.WORKSPACE_LAYOUT_NEXT = "1";

const app = await preview({
  configFile: "vite.desktop.config.ts",
  preview: { host: "127.0.0.1", port: 0, strictPort: true },
  logLevel: "error",
});
try {
  process.env.NANPAD_QA_URL = "http://127.0.0.1:" + app.httpServer.address().port;
  await import("./workspace-layout-integration.mjs");
  await import("./compact-pages-integration.mjs");
} finally {
  await app.close();
}
