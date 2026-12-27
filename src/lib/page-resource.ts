/**
 * 合并同一页面的并发加载。只缓存模块，不存工作区数据。
 * 悬停时加载失败允许点击重试，真正导航时的错误仍交由页面边界处理。
 */
export function pageResource<T>(importPage: () => Promise<T>) {
  let loaded: T | undefined;
  let pending: Promise<T> | undefined;
  function load() {
    pending ??= importPage().then(
      (module) => (loaded = module),
      (error: unknown) => {
        pending = undefined;
        throw error;
      },
    );
    return pending;
  }
  return {
    read: () => loaded,
    load,
    warm() {
      if (!pending) void load().catch(() => {});
    },
  };
}
