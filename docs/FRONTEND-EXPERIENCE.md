# 知屿前端体验改进

本轮修改位于开发分支。Windows 的 Electron 桌面版、Next.js 自托管入口和原 Vite Web 入口共用界面组件。桌面专属的窗口按钮、键盘和剪贴板操作仍通过现有能力接入。无需开通新的云服务，也无需转换资产文件。技术选型和可选的 PostgreSQL 布局存储见 [Next 工作区](NEXT-WORKSPACE.md)。

## 紧凑工作区

总览的关键数字沿同一行排布。运维中心在宽屏上可并排查看两台主机，在窄屏上收起搜索和待办分类。常用资产页增加列表视图，邮箱与密钥库的分组使用窄行，费用、主机监控和详情页通过分隔线区分区域。具体用法见[使用手册](USER-GUIDE.md#紧凑列表)。

## 三个适合先试的操作

1. 在桌面按 `Ctrl+K`，输入 `fwq`。想打开服务器就回车，想留在当前页就点搜索框下方的星标。按 `Esc` 退出搜索，按住 `Ctrl` 看侧栏里的数字。下次用这个组合键就能打开服务器。也可以在「全部功能 → 调整顺序」拖动手柄，给最常用的页面换一个顺手的数字。macOS 使用 `⌘`。
2. 在「域名」选择「7 天内」、状态和项目标签。用「常用筛选」保存为「本周生产域名」。以后直接搜这个名字。切到表格，点「列设置 → 只看重点列」，再勾上注册商。其他类别的列设置独立保留。
3. 在任一工作区按 `Ctrl K` 搜「备份」「字号」或「新手」。首次使用可以选择具体的录入类型。选择导入 JSON 时先看替换前后的数量，按 `Esc` 取消。正式迁移请参照[安全与备份](SECURITY.md)。

窄屏保留搜索、状态、日期和标签。视图切换、批量整理等收在「工具」内。搜「底栏」可直接选择底部入口，选中已有功能时两项交换位置。在桌面版可以一键套用侧栏顺序。保存过的筛选可点铅笔改名，误删时能就地撤销。详细步骤见[使用手册](USER-GUIDE.md#自定义桌面侧栏)。

## 推荐阅读的 GitHub 项目

### 如果只看三个

| 项目和源码入口 | 可以学到什么 | 知屿中的对应设计 |
| --- | --- | --- |
| [Beszel · 服务器表格](https://github.com/henrygd/beszel/blob/main/internal/site/src/components/systems-table/systems-table.tsx) | 把主机状态、资源读数和筛选放到同一个比较视图 | 服务器卡片对齐 CPU、内存和磁盘。表格选择关注字段，保留名称与操作 |
| [Actual Budget · 已存筛选菜单](https://github.com/actualbudget/actual/blob/master/packages/desktop-client/src/components/filters/SavedFilterMenuButton.tsx) | 让重复的查询拥有可复用的名字 | 五类资产各自保存筛选条件，既可从列表点击，也可从全局搜索直达 |
| [Plane · 收藏栏](https://github.com/makeplane/plane/blob/preview/apps/web/components/workspace/sidebar/favorites/favorites-menu.tsx) | 常用入口放在固定位置，允许用户决定排列顺序 | 标题旁直接固定，拖到列表边缘自动滚动，键盘也可移动。长按修饰键显示前九项编号 |

### 按具体问题查阅

| 场景 | 源码 | 在知屿中的取舍 |
| --- | --- | --- |
| 在搜索时整理常用入口 | [Microsoft PowerToys 的命令面板](https://github.com/microsoft/PowerToys/blob/bc4e1883ba70751c937d0da3dc10166436ded72b/src/modules/cmdpal/Microsoft.CmdPal.UI/CommandPaletteContextMenuFactory.cs) | 桌面搜索的首组仅命中一个页面时，在结果列表外单独提供星标。固定和打开各有一个按钮，键盘从输入框按 `Shift+Tab` 即可到达星标 |
| 大量功能怎么找 | [Homepage](https://github.com/gethomepage/homepage/blob/dev/src/components/quicklaunch.jsx)、[Memos](https://github.com/usememos/memos/blob/main/web/src/components/AppSidebar/QuickFindDialog.tsx)、[Flow Launcher](https://github.com/Flow-Launcher/Flow.Launcher/blob/dev/Flow.Launcher.Infrastructure/PinyinAlphabet.cs) | 同一入口搜页面、资产、操作、标签与 SSH。为内置页面维护中文别名、拼音和首字母，不对用户资料自动转写 |
| 深层设置怎么到达 | [Supabase Studio](https://github.com/supabase/supabase/blob/master/apps/studio/components/layouts/ProjectSettingsLayout/ProjectSettings.Commands.tsx)、[shadcn-admin](https://github.com/satnaing/shadcn-admin/blob/main/src/components/command-menu.tsx) | 全局搜索可进入设置分类。命中语言、动效、字号、主题、快速开始或底栏时，直接定位到相应控件 |
| 手机与窄屏下快速切换 | [Material UI 底栏](https://github.com/mui/material-ui/blob/master/packages/mui-material/src/BottomNavigationAction/BottomNavigationAction.js)、[ClintBrowser 1.2.7 的菜单设置](https://github.com/jhaiian/ClintBrowser/releases/tag/v1.2.7) | 点击底栏预览换位，极窄时保留图标和无障碍名称。网页版固定「全部」，桌面版可复制前五个常用入口 |
| 从哪一列开始精简 | [shadcn-admin 的列选择](https://github.com/satnaing/shadcn-admin/blob/main/src/components/data-table/view-options.tsx)、[shadcn/ui 的表格示例](https://github.com/shadcn-ui/ui/blob/main/apps/v4/content/docs/components/radix/data-table.mdx) | 复用项目已有的 TanStack Table，增加重点列预设、按类别记忆、固定表头和左右翻列。隐藏排序列时同时移除该排序 |
| 如何减少无用步骤 | [Midday](https://github.com/midday-ai/midday/blob/main/apps/dashboard/src/components/vault/vault-get-started.tsx)、[OpenStatus](https://github.com/openstatusHQ/openstatus/blob/main/docs/DESIGN.md) | 空工作区给出可执行的录入和导入入口。有记录时优先展示待办与续费 |
| 主题及可读性 | [Supabase 主题选择](https://github.com/supabase/supabase/blob/master/apps/studio/components/interfaces/Account/Preferences/ThemeSettings.tsx)、[GitHub Primer](https://github.com/primer/primitives/blob/main/scripts/colorContrast.config.ts) | 用知屿本身的布局画出明暗预览。提醒数字和图形分别选色，检查不同背景下的实际对比度 |
| 如何处理延迟 | [Docmost](https://github.com/docmost/docmost/blob/main/apps/client/src/features/search/components/search-spotlight.tsx)、[Twenty](https://github.com/twentyhq/twenty/blob/main/packages/twenty-front/src/modules/command-menu/hooks/useCommandMenuHotKeys.ts) | 只处理当前有效结果，输入法选字不误触打开。等待模块加载时仍可离开，返回不重复下载已载入模块 |

这里借鉴的是交互和信息组织方式。实现沿用知屿的 React、Radix、Tailwind、cmdk、TanStack Table 和 Motion 组件，没有整包引入其他项目的界面、图标或登录系统。链接指向各自仓库，分支路径可能随上游变化。

## 数据边界

| 内容 | 存放范围 |
| --- | --- |
| 常用入口和排序、窄屏底栏、每类资产的列与排序、每页条数、是否隐藏快速开始 | 当前桌面用户配置或浏览器当前站点的本地偏好 |
| 已保存筛选 | 本机的名称、分类、状态、相对日期、所选标签和服务类型标识。每类最多 8 组 |
| 最近页面 | 当前窗口的内存，只记页面标识。重载后重新开始 |
| 全局搜索词、临时列表搜索词、已勾选的行、当前表格页码 | 这些操作不会被写入上述偏好 |
| Web 总览的显示模块 | 仍由现有的 Web 工作区布局接口保存，见 [Next 工作区](NEXT-WORKSPACE.md#可选的-postgresql-布局存储) |

相对日期会按当前日期重新判断。已保存条件可能包含敏感的项目名称和标签，特别是在共享浏览器环境中应谨慎命名。清空资产和恢复资产快照都不等同于清除界面偏好。资产导入会替换当前资产，程序先显示影响范围，默认聚焦「取消」。独立加密凭据和文档不在资产 JSON 的替换范围内。

## 关键实现与性能

- `page-intent.ts` 在鼠标停留或键盘焦点稳定 85 毫秒后预取目标页面代码，鼠标按下会立即预取。触摸滑动、节省流量模式和终端不预取。预取阶段不连接主机，也不调用模型。
- `renewal-model.ts` 让总览、日历和预测复用本次资产快照的计算结果。界面按页渲染，汇总和日历导出仍使用完整清单。
- `command-results.mjs` 按需创建搜索范围和数字索引，优先显示精确命中，最多显示 60 个候选。首屏只显示常用入口、最近页面和少量操作。关闭搜索就丢弃输入、匹配结果和规范化索引。相同资料下复用资产的展示条目和标签计数。来源数组被替换、切换语言或退出工作区时重新创建。号码备注和 SSH 命令不进入这份复用的目录。
- `use-asset-listing.ts` 在单类卡片没有筛选条件时直接读取原始数组，跳过全量表格行转换。启动筛选、切到表格或打开批量整理时，才按快照创建并复用对应行。
- `asset-list-cards.tsx` 将普通列表首批限制在 48 张，按标签分组时对分组本身分页。标签选择器打开时才计数，每页最多 36 项。表格按当前页挂载，切换筛选会重置勾选。
- 设置中的完整、轻量和关闭动效覆盖了新交互。完整档会遵循系统减少动态效果的偏好。细节见 [界面动效](UI-MOTION.md)。
- `workspace-focus.ts` 记录最近一次打开搜索、功能目录或抽屉的顺序。快速切换时忽略较早弹窗的延迟回调，退出子弹窗时保留父抽屉的键盘位置。

### 一万条模拟资产的同机对照

在同一台 Windows 电脑上，用 Playwright Chromium 分别打开本轮开始时和本轮完成后的 Vite 生产构建。每个临时工作区包含相同的 5,000 个域名、4,000 项服务和 1,000 个号码。

单位为毫秒，数值越小，等待越短。按旧、新、新、旧的顺序测试三遍。每个版本共启动六次，首次操作取六次启动的中位数，重复操作汇总另外 42 次取中位数。搜索末尾记录使用完整域名 edge-4999.example.test。

| 操作 | 首次 · 本轮前 | 首次 · 本轮后 | 重复 · 本轮前 | 重复 · 本轮后 |
| --- | ---: | ---: | ---: | ---: |
| 打开全局搜索 | 323.5 | 242.4 | 201.2 | 149.3 |
| 搜索末尾记录 | 51.7 | 64.3 | 51.9 | 58.5 |
| 打开域名列表 | 438.1 | 263.9 | 164.7 | 128.9 |
| 返回资产总览 | 413.7 | 130.8 | 387.9 | 114.3 |
| 打开搜索与查找两段合计 | 371.0 | 298.9 | 248.4 | 206.6 |

返回总览和浏览域名的等待明显缩短。搜索框出现更早，但输入完整域名后查找第一条匹配记录的单段耗时有所上升。最后一行先将每次打开与查找的两段耗时相加，再取中位数，不包含人输入文字的时间或两段测量间的等待。

测量从触发动作到目标内容就绪后的下一帧，包含浏览器调度时间。帧间隔和系统负载会影响结果，几毫秒的差距不宜解读为稳定提升。结果用于比较本地前端，不能推算生产服务器或 Electron 原生窗口的耗时。

## 复测

按要验证的操作选择脚本。先完成对应入口的构建。

| 场景 | 验收动作 | 脚本 |
| --- | --- | --- |
| 桌面常用入口 | 在搜索中直接收藏，关闭后继续使用键盘，拖动排序，刷新后再检查空列表和全部 19 项 | [桌面侧栏](../scripts/sidebar-groups-integration.mjs) |
| 搜索结果是否及时更新 | 用同一编号改名，删除旧资产，清空后重新导入。每一步在刷新前查询 | [数据替换](../scripts/asset-data-integration.mjs) |
| 卡片和表格是否一致 | 用 612 个域名检查筛选、第二页、列设置、固定表头、批量操作和返回焦点 | [资产筛选](../scripts/asset-filters-integration.mjs) |
| 分页有没有漏数据 | 全选 5,000 个域名，跨页重新选择，最后只写入指定的两项。核对 2,001 个日历事件导出 | [大工作区](../scripts/large-workspace-integration.mjs)、[续费清单](../scripts/renewal-scale-integration.mjs) |
| 窄屏和放大 | 检查按键能否触达、焦点能否返回、提示是否被截断，切换系统减少动态效果选项 | [交互](../scripts/desktop-renderer-integration.mjs)、[浏览器键盘导航](../scripts/web-keyboard-integration.mjs) |

按仓库说明安装依赖和 Playwright Chromium 后，在项目根目录运行。浏览器用例使用临时服务和合成资料，桌面用例使用临时 Electron 资料目录。

```powershell
npm run typecheck
npm run lint
npm run i18n:check
npm test
npm run desktop:build
npm run web:build
npm run web:next:build
npm run ui:interactions:test
npm run ui:layout:test
npm run desktop:sidebar:test
npm run desktop:dashboard:test
npm run web:keyboard:test
npm run assets:data:test
npm run assets:filters:test
npm run renewals:scale:test
npm run web:large:test
npm run perf:workspace
npm run perf:browser
```

`ui:layout:test` 会启动仅本机可用的临时预览，依次执行桌面、Next.js 和窄屏布局用例。它会自动选择空闲端口，并在完成或失败时关闭预览。

`perf:browser` 默认分别测试两个 Web 入口。用 `npm run perf:browser -- <旧版-dist-web-目录>` 可按旧版、新版、新版、旧版交替测试 Vite 生产构建。每次用 10,000 条模拟记录，首轮单列，其余七轮取中位数。脚本记录从触发操作直到目标内容就绪后下一次动画帧的时间，不包含实际显示器扫描时间，也不能代表用户设备上的网络、SSH 或云端接口延迟。

`ui:interactions:test` 还会检查桌面渲染层 19 个页面的亮暗主题。纯色文本按 [W3C 对比度说明](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) 检查，普通文字至少 4.5 比 1，大字至少 3 比 1。透明层、图片、非文本图形和辅助技术的实际朗读效果仍需要独立验证。
