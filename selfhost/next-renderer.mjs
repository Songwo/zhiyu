import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import next from "next";

/** 仅在自托管的登录与来源检查之后调用，所有业务 API 仍由同一个进程接管。 */
export async function createNextRenderer() {
  const app = next({ dev: false, dir: fileURLToPath(new URL("../web-next", import.meta.url)) });
  await app.prepare();
  const handle = app.getRequestHandler();
  return {
    close: () => app.close(),
    async render(req, res, policy) {
      const nonce = randomBytes(18).toString("base64");
      const csp = policy.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`);
      req.headers["content-security-policy"] = csp;
      res.setHeader("Content-Security-Policy", csp);
      return handle(req, res);
    },
  };
}
