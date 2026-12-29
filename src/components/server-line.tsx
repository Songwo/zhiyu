import { ChevronRight, Server as ServerIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useLive } from "@/lib/live";
import { operationalStatus } from "@/lib/ops-health";
import { barTone } from "@/lib/status";
import { getLocale, t } from "@/lib/i18n";
import { openFromEvent } from "@/lib/open-asset";
import { canShowReadings, readPercent, regionFlag, type HostState } from "@/lib/server-line";
import type { Server } from "@/lib/types";
import { countdown } from "@/lib/reminder-labels";
import "./server-line.css";

export function StateDot({ status, label }: { status: HostState; label: string }) {
  return (
    <span
      className="reading-state"
      data-state={status}
      role="img"
      aria-label={label}
      title={label}
    />
  );
}

function Utilization({
  label,
  value,
  short,
}: {
  label: string;
  value: number | null;
  short?: string;
}) {
  return (
    <span className="reading-cell utilization">
      <span className="reading-key" title={label}>
        {short && short !== label ? (
          <>
            <span className="long-unit">{label}</span>
            <span className="short-unit">{short}</span>
          </>
        ) : (
          label
        )}
      </span>
      <b>{value === null ? "—" : Math.round(value * 100) / 100 + "%"}</b>
      <span
        className="reading-track"
        data-tone={value === null ? "missing" : barTone(value)}
        role={value === null ? undefined : "meter"}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value ?? undefined}
      >
        {value !== null && <i style={{ transform: "scaleX(" + value / 100 + ")" }} />}
      </span>
    </span>
  );
}

export function RenewalCell({ date, days }: { date?: string; days: number | null }) {
  return (
    <span className="reading-cell reading-expiry">
      <span className="reading-key">{t("到期")}</span>
      {days === null ? (
        <b>—</b>
      ) : (
        <time dateTime={date} title={date} data-urgent={days <= 7}>
          {countdown(days)}
        </time>
      )}
    </span>
  );
}

export function ServerLine({
  server,
  days,
  actions,
}: {
  server: Server;
  days: number | null;
  actions?: ReactNode;
}) {
  const cpu = useLive((s) => s.cpu[server.id]);
  const memory = useLive((s) => s.memory[server.id]);
  const status = operationalStatus(server);
  const label = {
    online: t("在线"),
    warning: t("注意"),
    offline: t("离线"),
    paused: t("已暂停采集"),
    pending: t("未采集"),
  }[status];
  const region = typeof server.region === "string" ? server.region.trim() : "";
  const flag = regionFlag(region);
  const place = region.split("·").at(-1)?.trim() || region;
  const observed = canShowReadings(server);
  return (
    <article
      className="reading-row server-line"
      data-asset-id={server.id}
      data-state={status}
      aria-label={server.name}
    >
      <div className="reading-identity">
        <StateDot label={label} status={status} />
        {flag ? (
          <img
            className="region-flag"
            width={20}
            height={14}
            src={"./brand/regions/" + flag + ".svg"}
            alt=""
            title={region}
          />
        ) : (
          <ServerIcon className="reading-icon" aria-hidden="true" />
        )}
        <div className="reading-name">
          <button
            className="reading-open"
            type="button"
            onClick={(e) => openFromEvent(e, "server", server.id)}
            aria-label={t("查看资产「{0}」", server.name)}
            title={server.name}
          >
            {server.name}
          </button>
          {region && (
            <span title={region}>
              {place !== region && (
                <span className="region-code">
                  {region.slice(0, region.lastIndexOf("·")).trim()} ·{" "}
                </span>
              )}
              {place}
            </span>
          )}
        </div>
      </div>
      {observed ? (
        <div className="server-readings">
          <Utilization label="CPU" value={readPercent(server, "cpu", cpu)} />
          <Utilization
            label={t("内存")}
            short={getLocale() === "en" ? "MEM" : undefined}
            value={readPercent(server, "memory", memory)}
          />
          <Utilization label={t("磁盘")} value={readPercent(server, "disk")} />
          <span className="reading-cell reading-uptime">
            <span className="reading-key">{t("运行时间")}</span>
            <b title={server.uptime}>{server.uptime || "—"}</b>
          </span>
          <RenewalCell date={server.expiresAt} days={days} />
        </div>
      ) : (
        <span className="reading-unavailable">
          <span>{server.probeError && status === "offline" ? t("采集失败") : label}</span>
          {days !== null && <RenewalCell date={server.expiresAt} days={days} />}
        </span>
      )}
      {actions ?? <ChevronRight className="reading-arrow" aria-hidden="true" />}
    </article>
  );
}
