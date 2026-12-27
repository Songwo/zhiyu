export type Status = "online" | "warning" | "offline";

export type ViewId =
  | "cards"
  | "esims"
  | "phones"
  | "docs"
  | "relations"
  | "renewals"
  | "usage"
  | "overview"
  | "nodes"
  | "servers"
  | "services"
  | "domains"
  | "mail"
  | "ai"
  | "vault"
  | "certs"
  | "tags"
  | "agent"
  | "terminal"
  /** 网页版专用：服务所在主机的 CPU / 内存 / 磁盘 / 网络。 */
  | "host";

export type AssetKind = "server" | "domain" | "mail" | "ai" | "secret" | "cert" | "service";
export type ResourceKind = AssetKind | "phone" | "document" | "node";
export interface ResourceRef {
  kind: ResourceKind;
  id: string;
}

export type BillingCurrency = "CNY" | "USD";
/** 一次性费用（如买断、永久号码）不计入月度和年度支出。 */
export type BillingCycle = "month" | "year" | "once";

/** 用户填写的续费金额。旧记录没有这个字段，视为未填写。 */
export interface Billing {
  amount: number;
  currency: BillingCurrency;
  cycle: BillingCycle;
  /** 短月截断时保留原扣费日，如 1 月 31 日续到 2 月末。 */
  cycleDay?: number;
}

export interface ServiceAsset extends Taggable {
  /** 卡片复用服务资产的关联、文档、费用、备份与同步，只保存可公开的卡片元信息。 */
  card?: ManagedCard;
  integration?: import("./integrations").IntegrationRef;
  id: string;
  name: string;
  category: "worker" | "blog" | "mail" | "custom";
  url: string;
  provider: string;
  status: Status;
  notes: string;
  /** 订阅或托管到期日 YYYY-MM-DD。 */
  expiresAt?: string;
  billing?: Billing;
  /** 自定义资产类型的标识；没有时按内置的 category 显示。 */
  typeId?: string;
  /** 自定义字段的值，键是类型里的字段标识。 */
  fields?: Record<string, string>;
  /** 运行在哪台主机的哪个端口 / 容器，对外用哪个域名；绑定后状态由主机采集决定。 */
  endpoint?: import("./server-services").ServiceEndpoint;
}

export interface ManagedCard {
  kind: "payment" | "esim";
  network?: string;
  funding?: string;
  formFactor?: string;
  last4?: string;
  expiryMonth?: string;
  region?: string;
  regionGroup?: "mainland" | "hmt" | "overseas" | "global" | "unknown";
  phone?: string;
  plan?: string;
  carrier?: string;
  activatedAt?: string;
  validityDays?: number;
  dataGb?: number;
  planExpiresAt?: string;
  keepAliveAt?: string;
}

export type AssetTypeFieldKind = "text" | "url" | "date" | "number";
export interface AssetTypeField {
  id: string;
  label: string;
  kind: AssetTypeFieldKind;
}
/** 备忘提醒：自己写的事项与日期，可重复，到期前 leadDays 天开始提醒。 */
export interface Reminder {
  id: string;
  title: string;
  note: string;
  /** YYYY-MM-DD */
  dueAt: string;
  repeat: "none" | "week" | "month" | "year";
  leadDays: number;
  done?: boolean;
  doneAt?: string;
  asset?: { kind: AssetKind; id: string };
}
/** 用户自定义的资产类型：名称、图标和一组字段。 */
export interface AssetType {
  id: string;
  name: string;
  icon: string;
  fields: AssetTypeField[];
}

/** How the desktop app authenticates to a host. The secret itself is in the vault. */
export type AuthKind = "password" | "key" | "agent";

/** Free-form grouping labels. Every asset kind carries them, so one tag can
 *  span a project's host, its domain and its certificate. */
export interface Taggable {
  imageDataUrl?: string;
  demo?: boolean;
  tags: string[];
}

/** What a live probe filled in, and whether the last one worked. */
export interface ProbeMeta {
  probedAt?: string;
  probeError?: string;
}

export type ProxyProtocol = "vless" | "vmess" | "trojan" | "ss" | "hysteria2";

export interface ProxyNode {
  id: string;
  name: string;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  uuid?: string;
  password?: string;
  network?: "tcp" | "ws" | "grpc" | "h2";
  security?: "none" | "tls" | "reality";
  sni?: string;
  path?: string;
  pbk?: string;
  sid?: string;
  flow?: string;
  latencyMs?: number;
  checkedAt?: string;
  checkError?: string;
  rawUri?: string;
}

export interface BoundSecretItem {
  id: string;
  key: string;
  value: string;
  vaultSecretId?: string;
}

export interface Server extends ProbeMeta, Taggable {
  integration?: import("./integrations").IntegrationRef;
  sshConfigured?: boolean;
  /** false：关闭自动采集，不探测也不告警（本机连不上这台主机时）。 */
  collect?: boolean;
  id: string;
  name: string;
  label: string;
  host: string;
  port: number;
  username: string;
  os: string;
  region: string;
  tags: string[];
  status: Status;
  cpu: number;
  memory: number;
  disk: number;
  uptime: string;
  lastSeen: string;
  notes: string;
  authKind?: AuthKind;
  kernel?: string;
  loadavg?: string;
  memTotalKb?: number;
  diskTotalKb?: number;
  docs?: string;
  nodes?: ProxyNode[];
  customSecrets?: BoundSecretItem[];
  /** VPS 到期日 YYYY-MM-DD。 */
  expiresAt?: string;
  /** 缺省沿用全局提醒窗口；0 表示到期当天。 */
  expiryReminderDays?: number | "off";
  billing?: Billing;
  /** 最近一次采集到的监听端口与 Docker 容器。 */
  serviceScan?: import("./server-services").ServerServices;
  /** 容器告警规则和当前事件确认随工作区同步，不修改真实容器状态。 */
  containerAlerts?: import("./server-services").ContainerAlertConfig;
  hostProbeStatus?: Status;
}

export interface Domain extends ProbeMeta, Taggable {
  integration?: import("./integrations").IntegrationRef;
  id: string;
  name: string;
  registrar: string;
  expiresAt: string;
  dns: string;
  nameservers: string[];
  autoRenew: boolean;
  status: Status;
  notes: string;
  statuses?: string[];
  createdAt?: string;
  billing?: Billing;
}

export interface Mailbox extends Taggable {
  senderAvatars?: { address: string; imageDataUrl: string }[];
  folderId?: string;
  smtp?: import("./mailbox").SmtpConnection;
  imap?: import("./mailbox").MailboxConnection;
  mailStatus?: import("./mailbox").MailboxStatus;
  id: string;
  address: string;
  domain: string;
  kind: "mailbox" | "alias" | "forward";
  usedMb: number;
  quotaMb: number;
  forwardTo?: string;
  status: Status;
  notes: string;
}

export interface AiAsset extends Taggable {
  oauthAccountId?: string;
  oauthProvider?: import("./ai-accounts").AiProvider;
  oauthDisconnected?: boolean;
  accountEmail?: string;
  usageCheckedAt?: string;
  usageAvailable?: boolean;
  usageSummary?: string;
  usageStale?: boolean;
  usageScope?: string;
  monthlyUsdKnown?: boolean;
  subscriptionExpiresAt?: string | null;
  id: string;
  name: string;
  provider: string;
  plan: string;
  keyHint: string;
  monthlyUsd: number;
  cycleDay?: number;
  usagePct: number;
  renewsAt: string;
  status: Status;
  notes: string;
}

export interface Secret extends Taggable {
  id: string;
  name: string;
  identityProvider?: "linuxdo";
  /** 密钥分组归属（0.10.0）；空或指向已删除分组时视为未分组。 */
  folderId?: string;
  kind: "api" | "ssh" | "password" | "token" | "account";
  hint: string;
  value: string;
  lastRotated: string;
  status: Status;
  notes: string;
}

export interface Certificate extends ProbeMeta, Taggable {
  id: string;
  cn: string;
  issuer: string;
  expiresAt: string;
  sans: string[];
  status: Status;
  notes: string;
  /** What to open a TLS connection to. Defaults to `cn` with any wildcard stripped. */
  host?: string;
  port?: number;
  trusted?: boolean;
  untrustedReason?: string;
  protocol?: string;
}

export interface RenewalChange {
  kind: "server" | "service" | "domain" | "ai" | "phone";
  assetId: string;
  previous: string;
  next: string;
  cycleDay?: number;
  cycle: "month" | "year";
  domainStatus?: { before: Status; after: Status; probedAt?: string };
}

export interface ActivityItem {
  renewal?: { id: string; amount: number; currency: BillingCurrency; change?: RenewalChange };
  incident?: "warning" | "offline" | "recovered";
  /** Older activity records only have the message. Do not infer identity from that text. */
  incidentAssetId?: string;
  id: string;
  at: string;
  text: string;
  kind: AssetKind | "system";
}

export type AnyAsset =
  | { kind: "service"; data: ServiceAsset }
  | { kind: "server"; data: Server }
  | { kind: "domain"; data: Domain }
  | { kind: "mail"; data: Mailbox }
  | { kind: "ai"; data: AiAsset }
  | { kind: "secret"; data: Secret }
  | { kind: "cert"; data: Certificate };

export interface PhoneNumber {
  id: string;
  number: string;
  label: string;
  provider: string;
  expiresAt: string;
  notes: string;
  subscriptionIds: string[];
  createdAt: string;
  updatedAt: string;
  billing?: Billing;
}

export interface Snapshot {
  services?: ServiceAsset[];
  assetTypes?: AssetType[];
  reminders?: Reminder[];
  phoneNumbers?: PhoneNumber[];
  mailFolders?: import("./mail-folders").MailFolder[];
  secretFolders?: import("./secret-folders").SecretFolder[];
  links?: import("./operations").AssetLink[];
  servers: Server[];
  domains: Domain[];
  mailboxes: Mailbox[];
  aiAssets: AiAsset[];
  secrets: Secret[];
  certs: Certificate[];
}
