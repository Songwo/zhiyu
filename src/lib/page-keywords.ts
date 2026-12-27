import type { ViewId } from "./types";

/**
 * 仅索引已知页面。资产内容、密码、检索词均不参与拼音处理。
 * 常用叫法、拼音与首字母共用，同一入口在两种界面语言下都能找到。
 */
const terms: Record<ViewId, string> = {
  overview:
    "首页 主页 总览 仪表盘 看板 工作台 home overview dashboard zonglan zichanzonglan zl zczl shouye sy",
  relations: "关联 关系 依赖 拓扑 图谱 graph relations topology guanxitu gxt zichanguanxitu zcgxt",
  renewals:
    "账单 帐单 付款 到期 支出 续订 日历 预算 开销 费用 续费 bills billing calendar budget renewal renewals cost fees feiyong feiyongyuxufei xufei zhangdan daoqi fyyxf fy xf zd dq",
  docs: "笔记 记录 文档 知识库 手册 docs document notes wiki markdown wendang wendangzichan biji wd wdzc bj",
  agent: "智能助手 对话 聊天 问答 agent assistant chat aizhushou zhushou zhinengzhushou aizs",
  servers:
    "云主机 主机 云服务器 机器 远程 vps ecs server servers host fuwuqi zhuji yunfuwuqi fwq zj",
  nodes: "代理 线路 节点 nodes node proxy jiedian zijianjiedian jd zjjd",
  domains: "网址 解析 域名 dns domain domains yuming ym",
  certs:
    "HTTPS TLS SSL 数字证书 证书 cert certificate certificates zhengshu anquanzhengshu zs aqzs",
  services: "网站 应用 服务 软件 SaaS service services apps fuwu fuwuzichan fw fwzc",
  ai: "订阅 会员 模型订阅 人工智能 ai subscription subscriptions ai订阅 aidingyue dingyue aidy dy",
  usage: "消耗 额度 配额 统计 用量 token tokens usage quota yongliang yongliangjilu yl yljl",
  mail: "邮件 电邮 邮箱 email mail mailbox inbox youxiang youjian yx yj",
  phones:
    "手机 电话 手机号 号码 短信 phone phones mobile sms haoma haomaguanli shouji shoujihao hm hmgl sj sjh",
  cards: "银行卡 信用卡 支付 U卡 卡片 card cards payment uka zhifuka ukayuzhifuka zfk uk ukyzfk",
  esims: "流量卡 虚拟卡 手机卡 SIM esim esimka cellular",
  vault:
    "密码 密码本 密钥 凭证 口令 保险箱 password passwords secret secrets key vault mima mimaben miyao miyaoku miyueku mm mmb myk",
  tags: "分类 分组 标签 整理 tag tags group groups biaoqian fenzu bq fz",
  terminal: "控制台 命令行 终端 terminal shell console ssh zhongduan minglinghang zd mlh",
  host: "监控 系统资源 CPU 内存 磁盘 负载 monitor monitoring metrics zhujijiankong jiankong zjjk jk",
};

export function pageKeywords(id: ViewId, label: string, group?: string) {
  return [label, id, ...terms[id].split(" "), ...(group ? [group] : [])];
}
