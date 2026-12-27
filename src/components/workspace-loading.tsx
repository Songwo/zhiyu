import { LogoMark } from "./logo";

/** 外壳、语言包和工作区快照交接时保持相同的高度与位置。 */
export function WorkspaceLoading({ message }: { message: string }) {
  return (
    <div
      role="status"
      data-app-ready="false"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas px-5 text-center text-ink"
    >
      <LogoMark className="size-12 motion-safe:animate-pulse" />
      <p className="text-sm text-muted">{message}</p>
    </div>
  );
}
