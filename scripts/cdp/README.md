# CDP 验证脚本集（十三套）

无头 Chrome + Chrome DevTools Protocol 驱动真实浏览器验证 UI 行为（项目验收口径：
点击/悬停类交互一律 `Input.dispatchMouseEvent` 真实事件，合成 click 不算数）。
每套脚本自带登录态清理（`localStorage.clear()`），互不依赖状态。

## 前置

```bash
npm run dev   # :5173，VITE_MOCK=true
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
  --remote-debugging-port=9333 --no-first-run --disable-gpu \
  --user-data-dir=/tmp/vui-chrome-profile about:blank >/dev/null 2>&1 &
```

## 运行

```bash
node scripts/cdp/run-all.mjs          # 全量十三套（套件间 2.5s 缓冲）
node scripts/cdp/vui-policy-test.mjs  # 单套
```

> 注：单套各自稳定全绿；run-all 背靠背跑批偶发时序抖动（上一套 Toast/动效未落定即开测下一套），
> 已在 run-all 加 2.5s 套件间隙兜底——批内失败先单跑复核再判定回归。

## 清单

| 脚本 | 覆盖面 | 检查数 |
|---|---|---|
| vui-policy-test.mjs | 登录策略页全链（表列/搜索/单选样式/校验负例/气球徽标/白名单多选下拉与同行布局/增删改/字段规范） | 44 |
| vui-names-test.mjs | 名称字典制（用户表 ID→Name 显名、弹窗回显、下拉字典、天数「不限」渲染、内置 ADMIN 用户菜单置灰） | 11 |
| vui-timer-test.mjs | FvTimer 字段规范（msg 行废止、问号 tooltip、错误徽标、图标右距、盒高） | 7 |
| vui-policy-link-test.mjs | LoginDto 嵌套登录链 + 策略联动改密（hint/负例/红字 tooltip） | 7 |
| vui-profile-edit-test.mjs | 用户信息弹窗 → EditUserAttributeDialog 层叠编辑（回显/规则/取消/持久化） | 8 |
| vui-checkbox-test.mjs | FvCheckbox（主题色选中、悬停 ::before 透明，登录页+权限树） | 5 |
| vui-perf-report-test.mjs | 模块3 性能报告五页 mock 冒烟（P3 IP 柱图/P4 折线+ALL/P5 RCV Only 重查/P2 Multi 图表/P1 三图+Top500+Hang 弹窗+动态列记忆；**headless 下拉选择受限部分断言自动降级，功能本体以 :5175 IAB 真实浏览器验收为准**） | 18 |
| vui-alarm-view-dashboard-test.mjs | 模块2 告警展示两页 + 首页 Dashboard mock 冒烟（06 单条/取消回拨/批量解决/锁定开关/More Info/Alarm Log 含超 10 块报错/列表刷新钮（回第 1 页·清多选·未点 Refresh 的输入不生效）、05 查看触发/合并不被空值冲掉/只看未解决两向/Refresh 不动明细/参数解析展开折叠、两页进页面默认值（过去天数 30）、三页全 DOM 无未解析 Fv 组件（未 import 的 Fv 组件会渲染成 inert `<fvxxx>` 元素）、无 Resolve 权限形态、Dashboard 数字块=明细合计/关注环境/Auto Refresh 成对停起（定时器探针 + 真实 20s·30s tick）/框选·回退·重置、跨页联动、配置页 maxDelay 5~300；**开头预检目标必须是 mock 实例，默认 :5175、`VUI_BASE` 可改；环境下拉一步 headless 降级；dev 实例被别的会话热更新会冲掉跑到一半的页面状态，重跑即可**） | 82 |
| vui-expiry-test.mjs | 新增用户到期策略驱动（+180/-1 清空/切换重算）+ 手动双约束徽标 + 段清空失焦回填 | 17 |
| vui-rp-dialog-test.mjs | 角色和策略弹窗（下拉红星必填拦截、天数移除、激活/到期只读、仅 Hint 随策略） | 11 |
| vui-search-align.mjs | 角色/用户/策略三页搜索框与钮底边对齐（Δ≤1px） | 3 |
| vui-expire-account-test.mjs | 账户延期弹窗（起点计算 当前到期/今天、策略 -1 永不过期提交、无策略 Confirm 禁用、到期列回显） | 9 |
| vui-idle-logout-test.mjs | 未活动登出（策略 idleLogoutMinutes 下发/配置、0 值拦截、过期账户守卫登出、1 分钟静置真机自动登出） | 6 |
| vui-bars-test.mjs | FvTable 浮动双轨（横轨贴底/止于操作列/4·6px 悬浮·滑动加宽停 3s 回落/纵轨贴右起于表头下底缘恒贴/停滚 3s 淡出复显/末行边框静态/操作格底色随横滚重叠联动/滚动同步/拇指拖拽） | 17 |
| vui-esc-stack.mjs | 弹窗 Esc 逐层关闭（单层/两层栈顶先关/下拉不误伤弹窗/四层连按全出栈/菜单复开——B、C 段 headless 残留见 HANDOVER §六.11） | 11 |
| vui-pwd-policy-user-test.mjs | 未登录改密策略查询联调（真实后端）：S1 匿名进卡拉策略→提示逐行（**后端匿名 401 放行前红属预期**）/ S2 报错清空口径（blur 触发、401 与 UserNotFound 两态都过）/ S3 登录态顶栏弹窗 hint 真实策略 + pre-line + 登出。坑：原生 setter 填值不产生焦点，blur 断言须先 focus 再填值再移焦 | 7 |

## 已知坑（详见 docs/HANDOVER.md §六.2）

- 同步填值后 `requestSubmit`/点击需延迟 ≥300ms；菜单/弹层动画后等 ≥1s 再量几何
- select 浮层列表虚拟化——DOM 行数≠数据量，勿以行数为断言
- 复用 profile 会带上登录态，/login 被守卫重定向——脚本开头必须清 localStorage 再导航
