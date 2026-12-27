/** 跟随调用方的依赖周期。首次读取才计算，失败时允许下一次读取重试。 */
export function lazyValue<T>(build: () => T) {
  let result: T;
  let ready = false;
  return () => {
    if (!ready) {
      result = build();
      ready = true;
    }
    return result;
  };
}
