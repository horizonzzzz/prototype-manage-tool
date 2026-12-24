# DESIGN.md

本文件定义 Prototype Manage Tool 的视觉设计系统与页面结构规范，作为所有人类开发者和 AI coding agent 新增、修改 UI 页面时的单一事实来源。

设计风格参考 [VoltAgent/awesome-design-md](https://github.com/VoltAgent/awesome-design-md) 中的 **Vercel / Geist** 极简黑白精密体系，结合本项目「shadcn/ui `new-york` + 低饱和度语义状态色 + 细边框优先」原则落地。

与 [AGENTS.md](./AGENTS.md) 的分工：`AGENTS.md` 约束**如何实现与组织架构**，`DESIGN.md` 约束**页面长什么样以及必须复用哪些视觉原语和骨架组件**。

## 1. 核心原则

- **黑白为主、克制留白**：主体界面严格使用黑白灰语义 Token，不引入装饰性渐变或高饱和品牌色。
- **细边框区分层级（Hairline Border-First）**：卡片、面板、表格容器通过 `1px solid var(--border)` 与底色对比建立层次，不使用 `shadow-sm` 等柔和投影堆叠卡片（仅悬浮层如 Popover、Dropdown、Dialog 保留轻阴影）。
- **锐利硬朗几何**：基础圆角 `--radius: 0.375rem`（6px），控件统一 `rounded-lg`（6px），卡片/面板/弹窗统一 `rounded-xl`（8px），禁用 `rounded-[16px]` 等任意像素圆角。
- **低饱和度状态色**：仅在状态徽章（`Badge`）与系统提示（`Alert`）中使用 `success`、`warning`、`info`、`destructive` 四个语义 Token，亮色与暗色主题必须成对生效。
- **结构复用优先于复制粘贴**：页面标题、返回按钮、筛选栏、表格卡片、分页条必须复用 `components/patterns/*`，禁止每个页面各写一套 JSX 结构。

## 2. 语义 Token（`app/globals.css`）

所有颜色与圆角定义在 [app/globals.css](./app/globals.css)，业务组件禁止直接写 `bg-white`、`bg-slate-*`、`text-slate-*`、`border-slate-*`、`bg-sky-*`、`bg-green-50`、`text-red-600` 等硬编码调色板类名。

### 2.1 基础中性色

| Token | Tailwind 类名 | 用途 |
| --- | --- | --- |
| `--background` | `bg-background` | 页面主画布底色 |
| `--foreground` | `text-foreground` | 主文本与一级标题 |
| `--card` / `--card-foreground` | `bg-card` `text-card-foreground` | 卡片、面板、侧边栏、表单区块 |
| `--popover` / `--popover-foreground` | `bg-popover` `text-popover-foreground` | 下拉菜单、弹窗、抽屉 |
| `--primary` / `--primary-foreground` | `bg-primary` `text-primary-foreground` | 主操作按钮、强调状态徽章 |
| `--secondary` / `--secondary-foreground` | `bg-secondary` `text-secondary-foreground` | 次要按钮、中性标签 |
| `--muted` / `--muted-foreground` | `bg-muted` `text-muted-foreground` | 弱化表面、表头、辅助说明文字 |
| `--accent` / `--accent-foreground` | `bg-accent` `text-accent-foreground` | 菜单 hover / focus 高亮 |
| `--border` | `border-border` | 所有 `1px` 分割线与卡片外框 |
| `--input` | `border-input` | 输入框与选择器边框 |
| `--ring` | `outline-ring` / `ring-ring` | 键盘焦点环 |

### 2.2 低饱和度语义状态色

| 语义 | Tailwind 组合 | 典型场景 |
| --- | --- | --- |
| 成功（`success`） | `border-success-border bg-success-muted text-success` | 已发布版本、成功提示 |
| 信息（`info`） | `border-info-border bg-info-muted text-info` | 构建中、进行中步骤、信息提示 |
| 警告（`warning`） | `border-warning-border bg-warning-muted text-warning` | 需注意状态、环境托管提醒 |
| 危险（`destructive`） | `border-destructive-border bg-destructive-muted text-destructive` | 构建失败、错误提示、删除动作 |

`Badge` 与 `Alert` 已内置以上变体，业务页面优先使用 `<Badge variant="success | info | warning | destructive | secondary | outline | default">` 与 `<Alert variant="default | info | success | warning | destructive">`。

### 2.3 字体与数字

- **正文与标题**：`--font-sans`（`Geist Variable`）。
- **等宽字体**：`--font-mono`（用于 product `key`、版本号、MCP token、日志和代码片段）。
- **数字对齐**：统计数值、计数、分页页码、日期列使用 `tabular-nums`。

### 2.4 圆角刻度

| CSS 变量 | Tailwind 类名 | 计算值 | 适用对象 |
| --- | --- | --- | --- |
| `--radius-sm` | `rounded-sm` | `4px` | 迷你标签、小图标背景 |
| `--radius-md` | `rounded-md` | `5px` | 菜单项、下拉选项 |
| `--radius-lg` | `rounded-lg` | `6px` | Button、Input、Select、内层表格框 |
| `--radius-xl` | `rounded-xl` | `8px` | Card、DataTableCard、Alert、Dialog |
| — | `rounded-full` | `9999px` | 仅限 `Avatar`、状态徽章（`Badge`）、状态圆点 |

## 3. 页面排版层级

- **页面主标题**：`<h1>`，`text-2xl font-semibold tracking-tight text-foreground`（通过 `PageHeader` 渲染）。
- **页面副标题**：`text-sm text-muted-foreground`。
- **卡片/区块标题**：`<h2>`，`text-base font-semibold leading-none tracking-tight`（通过 `DataTableCard` 或设置区块渲染）。
- **卡片说明/表格辅助文案**：`text-sm text-muted-foreground`。
- **表头**：`text-xs font-medium text-muted-foreground`，由 `components/ui/table.tsx` 统一提供。
- **元数据/时间戳/标识**：`text-xs text-muted-foreground` 或 `font-mono text-xs`。

## 4. 页面骨架标准（`components/patterns/*`）

所有工作区页面与预览列表页必须优先使用 [components/patterns/index.ts](./components/patterns/index.ts) 导出的骨架组件：

| 组件 | 职责 | 固定约定 |
| --- | --- | --- |
| `PageShell` | 页面最外层容器 | 统一 `space-y-6` 纵向间距 |
| `PageHeader` | 标题区 | 返回按钮**永远固定在标题左侧**（`backHref` 或 `onBack`）；可选 `leading`（如头像）与 `meta`（如角色徽章）；右侧 `actions` 放主按钮 |
| `FilterToolbar` | 筛选栏 | 左侧放置搜索框与过滤控件，右侧放置「查询 / 重置」等操作按钮；移动端自动折行 |
| `SearchInput` | 搜索输入框 | 固定左侧放大镜图标，默认宽度 `w-full sm:max-w-xs` |
| `DataTableCard` | 表格卡片容器 | 统一 `rounded-xl border border-border bg-card`（无投影），可选 `title`/`description`/`action`、`toolbar`、`footer` |
| `DataTableFrame` | 内层表格边框 | 统一 `rounded-lg border border-border`；定宽表格（`table-fixed`）可传 `scrollable={false}` |
| `DataTableStatusRow` | 空态 / 加载行 | 表格内统一 `h-24 text-center text-sm text-muted-foreground` |
| `DataTableErrorState` | 错误重试占位 | 虚线边框 + `bg-muted/30` + `retry` 按钮 |
| `DataTablePagination` | 分页条 | 左侧总数（`tabular-nums`），右侧「上一页 / `page / totalPages` / 下一页」 |

### 4.1 典型页面模板映射

- **列表管理页**（产品列表、用户列表、审计日志、MCP 密钥）：`PageShell` → `PageHeader` → `DataTableCard`（内嵌 `FilterToolbar` / `SearchInput` + `DataTableFrame` + `Table` + `DataTablePagination`）。
- **详情页**（产品版本详情、用户详情）：`PageShell` → `PageHeader`（带 `backHref` 或 `onBack`）→ 可选统计卡片行 → Tab / 面板（嵌入复用列表组件时传 `embedded` 避免重复渲染 `<h1>`）。
- **设置页**（个人设置）：`PageShell` → `PageHeader` → 多个 `rounded-xl border border-border bg-card p-5` 分区 `section`。
- **卡片浏览页**（预览列表）：`PageShell` → `PageHeader` → `FilterToolbar`（`SearchInput`）→ 响应式卡片网格 `grid gap-5 sm:grid-cols-2 lg:grid-cols-3`。

## 5. 表格与操作规范

- **查询交互**：单关键字检索统一使用 `SearchInput` + `useDeferredValue` 即时过滤；多条件服务端检索统一放入 `FilterToolbar`，右侧提供「应用筛选 / 重置」按钮。
- **操作列**：
  - 优先右对齐（`text-right`）或保持紧凑按钮组 `flex items-center gap-1.5`。
  - 行内最多保留 1–2 个高频直接动作，其余次要动作收进 `DropdownMenu`。
  - 危险操作（删除）统一使用 `destructive` 语义并配合 `ConfirmDialog` 二次确认。
- **代码与标识列**：product `key`、版本号、token、审计动作名统一使用 `font-mono` + `<Badge variant="outline">` 或 `bg-muted` 代码胶囊，不手写 `bg-slate-50 text-slate-600`。

## 6. Do's and Don'ts

### Do

- 新增页面前先检查 `components/patterns/*` 和 `components/ui/*` 是否已有对应组件。
- 所有表面、文字、边框、状态色都使用 CSS 变量 Token，并保证 `.dark` 主题下可读。
- 页面级主标题统一使用 `PageHeader`（`<h1>`），详情页返回按钮统一使用 `backHref` / `onBack`。
- 数字列、总数、页码统一加 `tabular-nums`。
- `embedded` 模式下复用的列表组件降级为 `DataTableCard` 头部（`<h2>`），不要在同一页输出两个 `<h1>`。

### Don't

- 不要在业务组件里使用 `bg-white`、`bg-slate-*`、`text-slate-*`、`border-slate-*`、`bg-sky-*`、`text-sky-*`、`bg-green-*`、`bg-blue-*`、`text-red-*` 等硬编码调色板类名（终端外壳 `terminal-shell.tsx` 等明确深色专有区域除外）。
- 不要手写 `rounded-[16px]`、`rounded-[12px]` 等任意圆角值。
- 不要在常规卡片和表格容器上叠加 `shadow-sm`、`shadow-md` 等柔和阴影。
- 不要在每个列表页重新复制粘贴分页条、搜索图标输入框或返回按钮布局。
- 不要为统一外观而引入 TanStack Table / React Query 等重型新依赖，除非业务复杂度明确需要。
