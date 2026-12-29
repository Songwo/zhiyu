import assert from "node:assert/strict";
import test from "node:test";
import { NAV_GROUPS } from "../src/lib/navigation.ts";
import { pageKeywords } from "../src/lib/page-keywords.ts";
import { createCommandSearch } from "../src/lib/command-results.mjs";
import {
  canRestoreWorkspaceFocus,
  trackWorkspaceDialog,
} from "../src/components/workspace-focus.ts";
import {
  SETTINGS_GROUPS,
  settingsLabel,
  settingsAliases,
  appearanceTarget,
} from "../src/lib/settings-directory.ts";

test("快速切换搜索和功能目录，迟到的关闭回调不能把焦点还给旧按钮", () => {
  function open(parent) {
    const node = new EventTarget();
    node.addEventListener("open", (event) => trackWorkspaceDialog(event, parent), { once: true });
    node.dispatchEvent(new Event("open"));
    return node;
  }
  function close(node) {
    let allowed;
    node.addEventListener(
      "close",
      (event) => {
        allowed = canRestoreWorkspaceFocus(event);
      },
      { once: true },
    );
    const event = new Event("close", { cancelable: true });
    node.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    return allowed;
  }
  for (const oldFirst of [true, false]) {
    const search = open();
    const directory = open();
    if (oldFirst) assert.equal(close(search), false);
    assert.equal(close(directory), true);
    if (!oldFirst) assert.equal(close(search), false);
  }
  const drawer = open();
  const directory = open(drawer);
  assert.equal(close(directory), true);
  assert.equal(close(drawer), true);
  const secondDrawer = open();
  const child = open(secondDrawer);
  const nextSearch = open();
  assert.equal(close(secondDrawer), false);
  assert.equal(close(child), false);
  assert.equal(close(nextSearch), true);
});

test("外观检索可定位六种控件，通用或无关的查询不移动焦点", () => {
  for (const [query, target] of Object.entries({
    字号: "zoom",
    "zi ti": "zoom",
    底栏: "bottom",
    "Ｑｕｉｃｋ ＮＡＶ": "bottom",
    主题设置: "theme",
    外观配色: "accent",
    "accent color": "accent",
    石墨: "accent",
    "pei se": "accent",
    语言: "language",
    动画: "motion",
    新手: "guide",
    "quick start": "guide",
  }))
    assert.equal(appearanceTarget(query)?.id, target);
  for (const query of ["外观", "设置", "终端字体", " ", "主机", "profile"]) {
    assert.equal(appearanceTarget(query), undefined);
  }
});

const pages = [
  ...NAV_GROUPS.flatMap(({ items, title }) =>
    items.map(({ id, label }) => ({
      id,
      label,
      search: title,
      aliases: pageKeywords(id, label, title),
    })),
  ),
  { id: "host", label: "主机监控", search: "", aliases: pageKeywords("host", "主机监控") },
];
const indexed = createCommandSearch([{ scope: "page", heading: "页面", entries: pages }]);

test("设置导航和命令面板共用分类，完整关键词优先于其他分组中的模糊结果", () => {
  const tabs = SETTINGS_GROUPS.flatMap((group) => group.tabs);
  const settings = tabs.map((entry) => ({
    id: "setting:" + entry.id,
    label: settingsLabel(entry, true),
    search: "系统设置",
    aliases: settingsAliases(entry.id),
  }));
  const search = createCommandSearch([
    { scope: "page", heading: "页面", entries: pages },
    { scope: "action", heading: "设置", entries: settings },
  ]);
  assert.equal(new Set(settings.map((item) => item.id)).size, 14);
  for (const [term, tab] of Object.entries({
    模型: "agent",
    模型设置: "agent",
    bf: "data",
    "bei fen": "data",
    备份: "data",
    backup: "data",
    字号: "appearance",
    语言: "appearance",
    终端设置: "terminal",
    主密码: "vault",
    推送: "mail-push",
    更新日志: "changelog",
    检查更新: "about",
    WebDAV: "sync",
    存储空间: "storage",
  })) {
    assert.equal(search(term).sections[0].entries[0].id, "setting:" + tab, term);
  }
  assert.equal(search("终端").sections[0].entries[0].id, "terminal");
  assert.equal(search("提醒推送", "action").sections[0].entries[0].label, "提醒推送");
});

test("搜索词精确匹配 SSH 也不会将其提前到普通资产之前", () => {
  const search = createCommandSearch([
    {
      scope: "asset",
      heading: "资产",
      entries: [{ id: "server", label: "星河", search: "连接 星河" }],
    },
    {
      scope: "ssh",
      heading: "ssh",
      entries: [{ id: "connect", label: "连接 星河", search: "ssh" }],
    },
  ]);
  assert.equal(search("连接 星河").sections[0].entries[0].id, "server");
});

test("目录与全局搜索共享别名，涵盖每一个页面、全角字母、拼音、首字母和常见英文", () => {
  const examples = {
    overview: ["首页", "ZCZL"],
    relations: ["拓扑", "gxt"],
    renewals: ["账单", "xufei", "ＸＦ", "fei yong", "bills"],
    docs: ["笔记", "wiki"],
    agent: ["聊天", "ai zhu shou"],
    servers: ["f w q", "vps", "主机", "fu wu qi", "ＦＷＱ"],
    nodes: ["节点", "jd"],
    domains: ["域名", "ym", "yu ming", "dns"],
    certs: ["证书", "zs", "ssl", "TLS"],
    services: ["应用", "fwzc"],
    ai: ["AI", "ai dy", "会员"],
    usage: ["额度", "yl", "tokens"],
    mail: ["邮箱", "yx", "you xiang"],
    phones: ["手机", "hmgl"],
    cards: ["信用卡", "u卡", "zfk"],
    esims: ["SIM", "esimka"],
    vault: ["密码", "密码本", "myk"],
    tags: ["分组", "bq"],
    terminal: ["命令行", "zhong duan", "ssh"],
    host: ["监控", "zjjk", "cpu"],
  };
  assert.equal(Object.keys(examples).length, pages.length);
  for (const [id, terms] of Object.entries(examples))
    for (const term of terms) {
      assert.equal(indexed(term).sections[0]?.entries[0]?.id, id, term);
    }
  assert.equal(indexed("基础设施").total, 5);
  assert.equal(indexed("___missing-page").total, 0);
  assert.equal(indexed("   ").total, pages.length);
});

test("一万条同类结果中优先显示精确名称，并给最后分组保留入口", () => {
  const assets = Array.from({ length: 10000 }, (_, i) => ({
    id: "id-" + i,
    label: "prefix-edge00-" + i,
    search: "edge00",
  }));
  assets[9998].label = "edge00-west";
  assets[9999].label = "EDGE00";
  const search = createCommandSearch([
    { scope: "asset", heading: "资产", entries: assets },
    { scope: "tag", heading: "标签", entries: [{ id: "tag", label: "edge00", search: "" }] },
    { scope: "action", heading: "操作", entries: [{ id: "add", label: "Add edge00", search: "" }] },
  ]);
  const matches = search("ＥＤＧＥ００");
  assert.equal(matches.total, 10002);
  assert.equal(matches.shown, 60);
  assert.deepEqual(
    matches.sections.map((s) => s.entries.length),
    [58, 1, 1],
  );
  assert.deepEqual(
    matches.sections[0].entries.slice(0, 3).map((item) => item.id),
    ["id-9999", "id-9998", "id-0"],
  );
  assert.equal(search("edge00", "asset").shown, 60);
  assert.equal(search("edge00", "tag").total, 1);
  assert.equal(search("edge00", "page").total, 0);
  assert.equal(search("", "action").sections[0].entries[0].id, "add");
  assert.equal(assets[0].id, "id-0");
});

test("全角别名、标签和备注可单独匹配或跨字段组合，连续输入保留精确排序", () => {
  const entries = [
    { id: "other", label: "其它", search: "域名", meta: "ＥＤＧＥ" },
    { id: "name", label: "EDGE-测试", search: "华东 域名", meta: "测试商", aliases: ["beta"] },
    { id: "alias", label: "代理", search: "服务", aliases: ["ＥＤＧＥ"] },
    { id: "phone", label: "公司电话", search: "号码", meta: "+86 (010) 555-1212" },
  ];
  const find = createCommandSearch([{ heading: "资产", entries }]);
  const ids = (term) => find(term).sections.flatMap((group) => group.entries.map((e) => e.id));
  assert.deepEqual(ids("Edge"), ["alias", "name", "other"]);
  assert.deepEqual(ids("ｅｄｇｅ 华东 测试商 be"), ["name"]);
  assert.deepEqual(ids("域名"), ["other", "name"]);
  assert.deepEqual(ids("测试商"), ["name"]);
  assert.deepEqual(ids("０１０５５５１２１２"), ["phone"]);
  assert.deepEqual(ids("ed ge"), ["alias", "other", "name"]);
  assert.deepEqual(ids("域名 不存在"), []);
});

test("限制在页面时，不读取、也不提前规范化其他范围的数据", () => {
  const search = createCommandSearch([
    { scope: "page", heading: "页面", entries: pages },
    {
      scope: "asset",
      heading: "资产",
      entries: [
        {
          id: "secret",
          label: "unknown",
          get search() {
            throw Error("unexpected access");
          },
        },
      ],
    },
  ]);
  assert.equal(search("mima", "page").sections[0].entries[0].id, "vault");
  assert.equal(search("").total, pages.length + 1);
});
