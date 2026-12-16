# vui 项目规则

项目背景、架构与交接状态见 `docs/HANDOVER.md`（事实状态以该文档为准）。

> 本文件是 ZCode 工作区指令文件（每会话自动加载）。2026-10-27 由 Claude Code 迁入 ZCode：前身 `CLAUDE.md`、`.claude/` 已删；危险命令本地守卫在 `.zcode/hooks/vui-guard.mjs`（PreToolUse，经 `.zcode/config.json` 注册，deny=退出码 2）。

## Dialog 体系（2026-10-16 用户定稿）

层级三分：

```
FvBaseDialog（全局基座：三区布局/拖动/开合动画/尺寸上限）
  ├─ FvModalDialogHost   语义弹窗基类/宿主（成功/错误/警告/信息/确认，useModalDialog 消费）
  └─ FvInteractiveDialog 业务弹窗基类 ← 普通业务弹窗一律继承它
```

命名约定（2026-10-16 定稿）：项目自定义的 Dialog/Toast **组件**一律 Fv 前缀，与 FvTable/FvSwitch 同族——`shared/dialog/` 的 `FvBaseDialog` / `FvInteractiveDialog` / `FvModalDialogHost` / `FvInteractiveDialogHost`，`shared/toast/` 的 `FvAlertToastHost` / `FvAlertToastItem`；**API 函数名不加前缀**（`openInteractiveDialog`、`useModalDialog`、`useAlertToast`、`useInteractiveDialogLauncher`）。

- **`shared/dialog/FvBaseDialog.vue` 是基座基类**：只有「派生其他 Dialog 基类」时才可以直接继承它（现状仅两处：`FvModalDialogHost`、`FvInteractiveDialog`）。FvBaseDialog 不可作为成品弹窗直接使用，**业务弹窗不得直接导入 FvBaseDialog**。
- **普通业务 Dialog 两个侧面，缺一不成体系**：
  - **实现时（写组件）**：继承 `shared/dialog/FvInteractiveDialog.vue`（FvInteractiveDialogHost 体系业务基类，纯透传基座能力）——业务弹窗**不得**直接导入 FvBaseDialog；
  - **打开时（用组件）**：调 `openInteractiveDialog(组件, props)`，由 `FvInteractiveDialogHost`（App.vue 单例宿主）装载渲染：props 进 / resolve 出 / **层叠**（已有弹窗展示中再开=叠于其上，支持弹窗内开子弹窗，2026-10-20 由排队改层叠；Esc 多层让位见 FvBaseDialog）——**禁止**业务弹窗在页面里 v-model 自挂载，**禁止**裸 `v-dialog`。
  - 注意区分：**继承的是 FvInteractiveDialog（基类）**，**经 Host 打开的是 FvInteractiveDialogHost（宿主）**——两者不是一回事、不可合并（语义弹窗的 FvModalDialogHost 之所以宿主自带基座，是因为其内容是同构纯数据；业务弹窗是异构有状态组件，宿主只调度、不套壳）。
- **`openInteractiveDialog` 只允许打开 FvInteractiveDialogHost 体系的弹窗**：运行时守卫已内置——打开后在组件 DOM 子树检测不到 `.vui-base-dialog` 即报错并自动关闭。
- 语义弹窗（成功/错误/警告/信息/确认）一律 `useModalDialog()` 五件套；非关键提示一律 `useAlertToast()`。禁止各页面自建 `v-snackbar` / 裸 `v-dialog` / alert。
- **Dialog 组件一律放在 `dialogs/` 文件夹下**：应用级放 `src/app/dialogs/`，模块级放 `src/modules/<模块>/dialogs/`；不得散落在 `components/`、`views/` 等其他目录。

## 按钮体系（2026-11-10 用户定稿）

全局**禁止裸 `v-btn`**（仅三基座组件内部允许），按钮一律走三基座：

```
FvIconButton      纯图标钮（预设 icon + variant=text + size=small；icon/iconSize 内置渲染，label→aria-label，复杂内容走默认插槽）
FvPrimaryButton   主操作钮（预设 color=primary 实底；语义弹窗 ok 钮经 color 覆盖为 success/error/warning/info）
FvNormalButton    普通文字钮（不指定颜色 → tokens.css 透明底+主色边框档；取消/关闭/重置/次按钮）
```

专用钮基于三件套换基、对外 API 不变：`FvNewButton`（FvIconButton 芯）、`FvSearchButton`（FvPrimaryButton 芯）、`FvRefreshButton`（FvIconButton 芯）。

- 语义色（error/success/warning/info）不另立组件，一律 `color` prop 透传；variant/size/block 同可覆盖。
- 三基座为单根薄包装：未声明 attrs（tooltip/menu activator 的 v-bind、`type="submit"`、`to`、class 等）自动落到 v-btn；**包装组件自身不得挂含 `bg-`/`text-` 子串的 class**——tokens.css 普通钮守卫按类名子串匹配，误中会丢透明底+主色边框档。
- 全局按钮视觉（6px 圆角 !important、涟漪令牌、普通钮描边档）都挂在 tokens.css 的 `.v-btn` 规则上，基座包装后像素不变；改按钮视觉一律改 tokens.css，不改基座。
- **原生 `<button>` 仅限非按钮语义控件**（色块/轮播圆点/列表行/tab/拖拽浮球等「视觉可点击但不是按钮」者）：它们是正确的无障碍原语，套三件套反会被 tokens.css 的 `.v-btn` 全局规则（普通钮描边档/6px 圆角/悬停不变底基线）误伤、与各自定稿设计冲突；必须带 `type="button"` + aria-label（或 title）。现状十处属此类定稿形态——FvSupportBot 拖拽浮球、LoginView 轮播圆点、ChangeUserAvatarDialog 色块×5、FvStringListEditor 添加条、FvSideList 行、FvTab 项、performance-report Top 500 的 Hang Info 数字格（数据指示器，>0 可点开 Hang 明细弹窗；2026-12-16 用户定稿维持原生，不抽组件、不套 FvIconButton——数字非图标且 `data` 格语义非操作列）——**禁止为收敛而改套三件套**。

## 后端交互对象命名（2026-10-17 定稿，2026-10-20 晚目录化补注）

与后端交互的对象：**请求体以 `Ro` 结尾**（Request Object，如 `RoleRo` / `SrvHangCfgRo` / `RuleSearchRo`），
**返回对象以 `Dto` 结尾**（如 `RoleDto` / `PageDto` / `LoginDto` / `RuleInfoDto`）。
类型定义落在各服务 `src/api/<服务>/types/<域>Types.ts`（2026-10-20 晚目录化：各服务下 requests/types/mocks 三目录按域分文件、文件名不变；服务公共壳在 `types/types.ts`，`config.ts` 与 `rolePolicyNameCollection.ts` 等服务级公共件留服务外层）；
UI 层复用同一套类型、不另建视图模型；
i18n 展示文案与传输基础设施（`ApiError` 等）不受此约束。
