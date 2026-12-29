export type SettingsTab =
  | "profile"
  | "appearance"
  | "terminal"
  | "monitoring"
  | "integrations"
  | "vault"
  | "data"
  | "sync"
  | "agent"
  | "mail-push"
  | "extension"
  | "storage"
  | "about"
  | "changelog";

// 十余个设置项按用途分组，避免平铺列表难以定位。
export const SETTINGS_GROUPS: Array<{
  title: string;
  tabs: Array<{ id: SettingsTab; label: string }>;
}> = [
  {
    title: "个人",
    tabs: [
      { id: "profile", label: "个人资料" },
      { id: "appearance", label: "外观" },
    ],
  },
  {
    title: "连接与服务",
    tabs: [
      { id: "agent", label: "模型与知识库" },
      { id: "integrations", label: "云服务与探针" },
      { id: "monitoring", label: "监控采集" },
      { id: "terminal", label: "终端" },
      { id: "mail-push", label: "邮件推送" },
      { id: "extension", label: "浏览器插件" },
    ],
  },
  {
    title: "数据与安全",
    tabs: [
      { id: "vault", label: "密钥库" },
      { id: "data", label: "数据" },
      { id: "sync", label: "同步" },
      { id: "storage", label: "存储" },
    ],
  },
  {
    title: "关于",
    tabs: [
      { id: "about", label: "关于知屿" },
      { id: "changelog", label: "更新日志" },
    ],
  },
];

const appearanceControls = [
  { id: "language", label: "语言", terms: "语言 英文 中文 language yuyan" },
  { id: "motion", label: "界面动效", terms: "界面动效 动效 动画 motion animation dongxiao" },
  {
    id: "zoom",
    label: "界面大小",
    terms: "字号 字体 界面大小 缩放 size font zoom scale zihao ziti suofang",
  },
  {
    id: "theme",
    label: "界面主题",
    terms: "界面主题 主题 主题设置 深色 浅色 theme dark light zhuti",
  },
  {
    id: "accent",
    label: "界面配色",
    terms:
      "界面配色 配色 主题色 强调色 颜色 色彩 松绿 石墨 陶土 peise yanse accent accentcolor color colour palette pine graphite clay",
  },
  {
    id: "guide",
    label: "快速开始",
    terms: "快速开始 新手 引导 quick start quickstart onboarding xinshou",
  },
  {
    id: "bottom",
    label: "底部导航",
    terms:
      "底部导航 底栏 快捷导航 手机导航 底部菜单 工具栏 底部栏 dibu dilan dibulan shortcut shortcuts quicknav bottom navigation tabs",
  },
] as const;

export type AppearanceControl = (typeof appearanceControls)[number]["id"];
const controlsByTerm = new Map(
  appearanceControls.flatMap((control) =>
    control.terms.split(" ").map((term) => [term, control] as const),
  ),
);

/** 只传递具体控件的标识。搜索原文不进入设置或本地偏好。 */
export function appearanceTarget(query: string) {
  const key = query.normalize("NFKC").toLowerCase().replace(/\s/g, "");
  if (!key) return undefined;
  return controlsByTerm.get(key) ?? controlsByTerm.get(key.replace(/^外观|设置$/g, ""));
}

const terms: Record<SettingsTab, string> = {
  profile:
    "用户 个人 账号 帐号 昵称 头像 个人资料 身份 口令 修改密码 account profile avatar username password zhanghao grzl touxiang",
  appearance: ["外观 appearance waiguan wg", ...appearanceControls.map(({ terms }) => terms)].join(
    " ",
  ),
  agent:
    "模型 模型设置 AI设置 模型与知识库 知识库 接口 LLM APIKEY OpenAI Agent设置 对话设置 model models moxing moxingshezhi zhishiku mxsz",
  integrations:
    "集成 云服务 探针 云服务与探针 Cloudflare 云平台 integrations cloud probe tanzhen yunfuwu",
  monitoring: "监控采集 采集 采集频率 刷新间隔 monitoring interval caiji jiankongcaiji",
  terminal:
    "终端设置 终端字体 终端外观 光标 回滚 terminalsettings cursor fontfamily zhongduanshezhi zdsz",
  "mail-push":
    "消息 提醒推送 邮件推送 通知 推送 邮件通知 邮件提醒 push smtp notify notifications tongzhi tixing tuisong",
  extension: "插件 扩展 浏览器插件 浏览器扩展 chrome browser extension chajian kuozhan",
  vault:
    "主密码 主口令 密钥库设置 解锁 自动锁定 保险箱设置 masterpassword lock vaultsettings zhumima jiesuo",
  data: "备份 恢复 还原 迁移 快照 加密备份 数据 数据与备份 导入 导出 备份恢复 自动备份 JSON S3 备份设置 清空 数据目录 backup backups restore export import snapshot snapshots data beifen bf huifu daoru daochu shuju",
  sync: "同步 跨设备 同步设置 多端 WebDAV sync tongbu tb",
  storage: "存储 存储空间 容量 空间 文件占用 storage space disk cunchu kongjian",
  about: "关于 关于知屿 检查更新 版本 更新 升级 version updates update about guanyu gengxin banben",
  changelog: "发布说明 更新日志 新功能 changes release releases changelog gengxinrizhi gxrz",
};

export function settingsLabel(entry: { id: SettingsTab; label: string }, web: boolean) {
  return web && entry.id === "mail-push" ? "提醒推送" : entry.label;
}

export function settingsAliases(tab: SettingsTab) {
  return terms[tab].split(" ");
}
