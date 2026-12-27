"use client";

import dynamic from "next/dynamic";
import { WorkspaceLoading } from "@/components/workspace-loading";

// 共享工作区依赖浏览器中的密钥库、终端与持久化状态，服务端只渲染文档外壳。
const Workspace = dynamic(() => import("./workspace-client"), {
  ssr: false,
  loading: () => <WorkspaceLoading message="正在打开知屿…" />,
});

export default Workspace;
