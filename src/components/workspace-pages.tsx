import { useEffect, useState, type ComponentType } from "react";
import { pageResource } from "@/lib/page-resource";
import { t } from "@/lib/i18n";

export function PagePlaceholder() {
  return (
    <div className="workspace-pending" role="status">
      <span className="sr-only">{t("正在加载…")}</span>
      <div aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

/** 入口按需挂载，快速切换只提交最后一个页面。已加载的模块直接使用。 */
function workspacePage<P extends object>(
  importer: () => Promise<{ default: ComponentType<P> }>,
  showPlaceholder = true,
) {
  const resource = pageResource(importer);
  function WorkspacePage(props: P) {
    const [module, setModule] = useState(resource.read);
    const [error, setError] = useState<Error | null>(null);
    useEffect(() => {
      if (module) return;
      let mounted = true;
      void resource.load().then(
        (next) => {
          if (mounted) setModule(next);
        },
        (reason: unknown) => {
          if (mounted) setError(reason instanceof Error ? reason : new Error(String(reason)));
        },
      );
      return () => {
        mounted = false;
      };
    }, [module]);
    if (error) throw error;
    if (!module) return showPlaceholder ? <PagePlaceholder /> : null;
    const View = module.default;
    return <View {...props} />;
  }
  return Object.assign(WorkspacePage, { warm: resource.warm });
}

export const DocumentsWorkspace = workspacePage(async () => ({
  default: (await import("./documents-workspace")).DocumentsWorkspace,
}));

export const PhoneWorkspace = workspacePage(async () => ({
  default: (await import("./phone-workspace")).PhoneWorkspace,
}));

export const RenewalsWorkspace = workspacePage(async () => ({
  default: (await import("./renewals-workspace")).RenewalsWorkspace,
}));

export const HostMonitorView = workspacePage(async () => ({
  default: (await import("./host-monitor")).HostMonitorView,
}));

export const UsageWorkspace = workspacePage(async () => ({
  default: (await import("./usage-workspace")).UsageWorkspace,
}));

export const AssetListCards = workspacePage(() => import("./asset-list-cards"));

export const AssetWorkspace = workspacePage(async () => ({
  default: (await import("./asset-workspace")).AssetWorkspace,
}));

export const DomainsCloudflareEntry = workspacePage(
  async () => ({
    default: (await import("./integrations/domain-cloudflare")).DomainsCloudflareEntry,
  }),
  false,
);

export const MailWorkspace = workspacePage(async () => ({
  default: (await import("./mail-workspace")).MailWorkspace,
}));

export const VaultWorkspace = workspacePage(async () => ({
  default: (await import("./vault-workspace")).VaultWorkspace,
}));

export const AgentView = workspacePage(async () => ({
  default: (await import("./agent-view")).AgentView,
}));

export const GlobalNodesHub = workspacePage(async () => ({
  default: (await import("./ui/global-nodes-hub")).GlobalNodesHub,
}));

export const ManagedCardsWorkspace = workspacePage(async () => ({
  default: (await import("./managed-cards")).ManagedCardsWorkspace,
}));
