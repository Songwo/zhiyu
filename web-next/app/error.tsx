"use client";

export default function WorkspaceError() {
  return (
    <div className="grid min-h-dvh place-content-center gap-4 text-center" role="alert">
      <p>知屿工作区加载失败，请检查网络后重试。</p>
      <button className="underline" onClick={() => window.location.reload()}>
        重新加载
      </button>
    </div>
  );
}
