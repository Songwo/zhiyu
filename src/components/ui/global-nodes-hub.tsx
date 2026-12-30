import { t } from "@/lib/i18n";
import { useState } from "react";
import { useAppStore } from "@/lib/store";
import { ServerNodesPanel } from "../server-nodes-panel";
import { Button } from "./button";
import { Select } from "./select";
import { Plus, Activity } from "lucide-react";
export function GlobalNodesHub() {
  const servers = useAppStore((s) => s.servers);
  const [selected, setSelected] = useState("");
  const server = servers.find((s) => s.id === selected) ?? servers[0];
  const count = servers.reduce((n, s) => n + (s.nodes?.length ?? 0), 0);
  return (
    <div className="nodes-workspace">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted">
          {t("{0} 个已录入节点 · {1} 台服务器", count, servers.length)}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => useAppStore.getState().setView("usage")}>
            <Activity />
            {t("流量记录")}
          </Button>
          <Button variant="outline" onClick={() => useAppStore.getState().openComposer("server")}>
            <Plus />
            {t("添加服务器")}
          </Button>
        </div>
      </div>
      <div className="nodes-workspace-note">
        {t(
          "先导入节点，再点「连接流量统计」。3x-ui 可按入站或客户端统计，机场订阅统计整个订阅的用量。",
        )}
      </div>
      {server ? (
        <div className="nodes-workspace-list">
          <label className="flex flex-wrap items-center gap-3 border-b border-line py-3 text-sm">
            {t("所属服务器")}
            <Select
              aria-label={t("所属服务器")}
              className="w-full sm:w-80"
              value={server.id}
              onValueChange={setSelected}
              options={servers.map((s) => ({
                value: s.id,
                label: t("{0}（{1} 个节点）", s.name, s.nodes?.length ?? 0),
              }))}
            />
          </label>
          <ServerNodesPanel key={server.id} server={server} />
        </div>
      ) : (
        <div className="border-y border-line py-12 text-center">
          <h3 className="font-semibold">{t("先添加节点所属服务器")}</h3>
          <p className="my-3 text-sm text-muted">
            {t("填写服务器名称与地址后，即可录入真实节点。")}
          </p>
          <Button onClick={() => useAppStore.getState().openComposer("server")}>
            {t("添加服务器")}
          </Button>
        </div>
      )}
    </div>
  );
}
