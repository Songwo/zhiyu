import type { BackupPreview } from "./backup";

/** 自托管网页版：页面由 selfhost/server.mjs 提供，资料通过同源接口读写。 */
export const hasWebRoutes = () =>
  typeof document !== "undefined" && document.documentElement.dataset.zhiyuWeb === "1";
export const isWeb = () => import.meta.env?.VITE_ZHIYU_WEB === "1" || hasWebRoutes();

export class WebConflictError extends Error {}

/** 同源 JSON 接口。改动类请求带上 x-zhiyu 头；登录过期时回到登录页。 */
export async function webApi<T>(
  path: string,
  {
    method = "GET",
    body,
    onHeaders,
  }: { method?: string; body?: unknown; onHeaders?: (headers: Headers) => void } = {},
): Promise<T> {
  const res = await fetch(`/api/web/${path}`, {
    method,
    credentials: "same-origin",
    headers: method === "GET" ? {} : { "content-type": "application/json", "x-zhiyu": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) {
    const view =
      hasWebRoutes() && /^\/[a-z]{1,20}$/.test(location.pathname)
        ? "#" + location.pathname.slice(1)
        : "";
    location.assign("/login" + view);
    throw new Error("登录已过期，请重新登录");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 409) throw new WebConflictError(data.error ?? "资料已在其他设备更新");
  if (!res.ok) throw new Error(data.error ?? `请求失败（${res.status}）`);
  onHeaders?.(res.headers);
  return data as T;
}

export async function webLogout() {
  await webApi("logout", { method: "POST", body: {} }).catch(() => {});
  location.assign("/login");
}

/** 下载整份资料的加密备份（与桌面版备份格式相同）。 */
export async function webDownloadBackup(password: string) {
  const res = await fetch("/api/web/backup", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-zhiyu": "1" },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "备份失败");
  const name =
    /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ??
    "zhiyu.zhiyu-backup";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface WebRestorePreview {
  ticket: string;
  current: BackupPreview["summary"] | null;
  preview: BackupPreview;
}

/** 读取和确认都上传原始加密文件，服务端无需在两次请求之间保留文件或密码。 */
async function uploadBackup(path: string, file: File, password: string, ticket?: string) {
  const bytes = new TextEncoder().encode(password);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const res = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "content-type": "application/octet-stream",
      "x-zhiyu": "1",
      "x-zhiyu-backup-password": btoa(binary),
      ...(ticket ? { "x-zhiyu-restore-ticket": ticket } : {}),
    },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "恢复失败");
  return data;
}

export async function webPreviewBackup(file: File, password: string): Promise<WebRestorePreview> {
  const data = await uploadBackup("/api/web/restore/preview", file, password);
  if (!data.ticket || !data.preview?.summary) throw new Error("无法读取备份预览。");
  return data;
}

export async function webRestoreBackup(file: File, password: string, ticket: string) {
  const data = await uploadBackup("/api/web/restore", file, password, ticket);
  if (data.ok !== true) throw new Error("未完成恢复，请检查服务器上的资料。");
}
