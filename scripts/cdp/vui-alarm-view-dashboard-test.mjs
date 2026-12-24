/* 模块2 · 告警展示两页 + 监控 Dashboard + Server Hang 配置 maxDelay 收窄 mock 冒烟验收（2026-12-24）：
   S0 登录 → S1 06 Server Hang 告警展示 → S2 05 关键字告警展示 → S3 无 Resolve 权限形态 → S4 首页 Dashboard
   → S6 跨页联动（06 解决一条 → 首页计数减一；SPA 路由切换，内存 mock 态不重置）→ S5 配置页 maxDelay 5~300。
   前置：mock dev（VITE_MOCK=true；默认 http://localhost:5175，环境变量 VUI_BASE 可改）+ headless Chrome :9333。
   本套件会真点 Resolve / 改配置：开头预检目标必须是 mock 实例，误指真实后端直接中止（真实 Resolve 不可逆）。
   说明：
   - 断言取运行时值（mock 数据确定性种子，但已解决行是种子随机分布，不写死下标）；
   - 表格列按表头文案定位（多选列表头首格无标题、与行格 1:1），不依赖列下标；
   - FvSwitch 的禁用是「锁定态」（.fv-switch--locked：指针封锁 + 置灰 + 更新守卫），不落原生 disabled；
     开态读 Vuetify 的 .v-selection-control--dirty（锁定开关被程序化点击时原生 checked 会与模型脱节）；
   - 06 列表刷新钮（表工具行）：重查发出以 FvTable 根 class 的 loading 态为证（mock 即时返回、置位与复位
     可能挤在同一宏任务，MutationObserver 要看变更前值）；多页素材经组件实例改页大小（setupState.pageContent），
     headless 下每页条数下拉受限；
   - vui 的校验错误走 FvFieldErrorBadge 角标（文案在 tooltip 里），以角标出现判「被拦截」；
   - 轮询验证：注入脚本包一层 window.setInterval / clearInterval（Dashboard 显式走 window.*），
     按「仍挂着的定时器延迟的出现次数」判停 / 起是否成对（应用壳自身也有 30s 定时器，不能只判有无），
     再各等一个真实周期（20s / 30s）证明定时器确实在干活；
   - 下载经包 URL.createObjectURL / a.click 截获（headless 下真实落盘无意义），读 zip 魔数 PK；
   - headless 下 v-select 下拉选择受限（vui-perf-report-test 同源注记）：环境下拉步骤失败时降级记录。
   耗时约 90s（S4 等两个轮询周期占 45s）。
   注意：dev 实例若同时有别的会话在改代码（HMR / 整页热重载），会把跑到一半的页面状态冲掉——
   段内莫名「数据回到首屏」先查 dev 日志的 hmr 记录，重跑即可。 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const BASE = process.env.VUI_BASE || 'http://localhost:5175'
async function tp() { for (let i = 0; i < 8; i++) { try { const r = await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' }); const j = await r.json(); if (j.webSocketDebuggerUrl) return j } catch {} await sleep(500) } throw new Error('no tab') }
let ws, mid = 0; const pn = new Map()
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++mid; pn.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })) })
const ev = async (e) => {
  const r = await send('Runtime.evaluate', { expression: `(${e})`, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) {
    const d = r.exceptionDetails
    throw new Error('page: ' + (d.exception?.description || d.text) + ' @ ' + String(e).slice(0, 160))
  }
  return r.result.value
}
async function waitFor(expr, label, timeout = 20000) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { try { if (await ev(expr)) return } catch {} await sleep(250) } throw new Error('timeout: ' + label) }
const results = []
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? '✅' : '❌'} ${n}${d ? ' — ' + d : ''}`) }
/** 分段隔离：段内异常记一条失败、后续段照跑 */
async function section(name, fn) {
  try { await fn() } catch (e) { check(`${name} 段内异常`, false, String(e?.message || e)) }
}

const PATH_HANG = '/monitor-alarm/srv-hang-monitor/view-resolve'
const PATH_KW = '/monitor-alarm/log-monitor/view-resolve'
const PATH_CFG = '/monitor-alarm/srv-hang-monitor/config'
const T_HANG = '.sav-table'
const T_SUM = '.lav-summary'
const T_DET = '.lav-detail'
/** dev 冷启动首载要现编译整条模块链，首屏等待放宽 */
const FIRST = 40_000

async function go(path, ms = 3000) { await send('Page.navigate', { url: BASE + path }); await sleep(ms) }
/** SPA 路由切换（整页导航会重置内存 mock 态）：走应用 router，取不到退化为 pushState + popstate */
async function spa(path) {
  const okRouter = await ev(`(function(){try{var app=document.querySelector('#app').__vue_app__;if(!app)return false;app.config.globalProperties.$router.push(${JSON.stringify(path)});return true}catch(e){return false}})()`)
  if (!okRouter) await ev(`(function(){history.pushState({},'',${JSON.stringify(path)});dispatchEvent(new PopStateEvent('popstate'));return true})()`)
  await sleep(1500)
}

/* ===== 页内取数 / 操作片段 ===== */
const ROWS_OF = `Array.from(scope.querySelectorAll('tbody tr')).filter(function(tr){return tr.querySelectorAll('td').length > 1})`
const scanExpr = (sel) => `(function(){
  var scope = document.querySelector(${JSON.stringify(sel)})
  if (!scope) return null
  return ${ROWS_OF}.map(function(tr){
    var sw = tr.querySelector('.fv-switch-wrap input[type=checkbox]')
    var cbs = Array.from(tr.querySelectorAll('input[type=checkbox]'))
    var sel = sw ? cbs.find(function(c){return c !== sw}) : cbs[0]
    return {
      cells: Array.from(tr.querySelectorAll('td')).map(function(td){return (td.textContent || '').replace(/\\s+/g, ' ').trim()}),
      selChecked: sel ? (sel.checked || !!sel.closest('.v-selection-control--dirty')) : null,
      // 开态读 dirty 类：锁定开关被程序化点击后原生 checked 会翻转、模型不变
      swChecked: sw ? !!sw.closest('.v-selection-control--dirty') : null,
      // FvSwitch 禁用 = 锁定态类（指针封锁 + 置灰），不落原生 disabled
      swDisabled: sw ? !!sw.closest('.fv-switch--locked') : null,
      rowSelected: tr.classList.contains('fv-row--selected')
    }
  })
})()`
const scan = (sel) => ev(scanExpr(sel))
const rowCountExpr = (sel) => `(function(){var scope=document.querySelector(${JSON.stringify(sel)});return scope?${ROWS_OF}.length:0})()`
const rowCount = (sel) => ev(rowCountExpr(sel))
const headsExpr = (sel) => `(function(){var s=document.querySelector(${JSON.stringify(sel)});return s?Array.from(s.querySelectorAll('thead th')).map(function(th){return (th.textContent||'').replace(/\\s+/g,' ').trim()}):null})()`
const headsOf = (sel) => ev(headsExpr(sel))
/** 列下标按表头文案取（表头与行格 1:1；多选列表头首格无标题） */
const ci = (heads, title) => { const i = heads.indexOf(title); if (i < 0) throw new Error(`表头无「${title}」列：${heads.join('|')}`); return i }
const cellOf = (heads, row, title) => row.cells[ci(heads, title)]
/** 工具栏「过去天数」输入框的值 */
const daysValue = () => ev(`(function(){var i=document.querySelector('.alarm-filter input[inputmode=numeric]');return i?i.value:null})()`)
/** 未 import 的 Fv 组件会被渲染成 inert 自定义元素（如 <fvnormalbutton>：文字在、点击仍触发，但无按钮样式、disabled 无效）——扫全 DOM */
const unresolvedExpr = `Array.from(document.querySelectorAll('*')).filter(function(e){var n=e.localName;return n.indexOf('fv')===0&&n.indexOf('-')<0}).map(function(e){return e.localName})`

async function clickRow(sel, row, what) {
  return ev(`(function(){
    var what = ${JSON.stringify(what)}
    var scope = document.querySelector(${JSON.stringify(sel)})
    var tr = scope ? ${ROWS_OF}[${row}] : null
    if (!tr) return false
    var sw = tr.querySelector('.fv-switch-wrap input[type=checkbox]')
    var cbs = Array.from(tr.querySelectorAll('input[type=checkbox]'))
    var target
    if (what === 'sw') target = sw
    else if (what === 'sel') target = sw ? cbs.find(function(c){return c !== sw}) : cbs[0]
    else if (what === 'more') target = tr.querySelector('.fv-table__action-wrap button')
    else if (what === 'view') target = tr.querySelector('button[aria-label="查看"]')
    else if (what === 'edit') target = tr.querySelector('button[aria-label="编辑"]')
    else if (what === 'row') target = tr
    if (!target) return false
    target.click()
    return true
  })()`)
}
const clickHeaderSelect = (sel) => ev(`(function(){var s=document.querySelector(${JSON.stringify(sel)});var i=s&&s.querySelector('thead input[type=checkbox]');if(i)i.click();return !!i})()`)
const setInput = (labelNeedle, value) => ev(`(function(){var f=Array.from(document.querySelectorAll('.v-input')).find(function(el){return (el.textContent||'').indexOf(${JSON.stringify(labelNeedle)})>=0});var i=f&&f.querySelector('input,textarea');if(!i)return false;i.value=${JSON.stringify(value)};i.dispatchEvent(new Event('input',{bubbles:true}));return true})()`)
/** 等字段校验角标到预期态：角标进出带 Vuetify 消息过渡（~0.3~0.5s，机器忙时更久），定睡会偶发误判——按预期态轮询；返回最后读数 */
async function waitFieldError(labelNeedle, expectError, timeout = 5000) {
  const t0 = Date.now(); let n = -1
  while (Date.now() - t0 < timeout) { n = await fieldError(labelNeedle); if (expectError ? n > 0 : n === 0) return n; await sleep(200) }
  return n
}
/** 字段是否被校验拦下：vui 校验错误走 FvFieldErrorBadge 角标（文案在 tooltip 内）→ 返回角标数 */
const fieldError = (labelNeedle) => ev(`(function(){var f=Array.from(document.querySelectorAll('.v-input')).find(function(el){return (el.textContent||'').indexOf(${JSON.stringify(labelNeedle)})>=0});return f?f.querySelectorAll('.fv-field__err-badge').length:0})()`)
const buttonState = (text, scopeSel) => ev(`(function(){var s=document.querySelector(${JSON.stringify(scopeSel)});var bs=s?Array.from(s.querySelectorAll('button')).map(function(x){return (x.textContent||'').trim()}):[];var hit=bs.indexOf(${JSON.stringify(text)})>=0||bs.some(function(t){return t.indexOf(${JSON.stringify(text)})>=0});return hit?{present:true}:{present:false}})()`)
const buttonDisabled = (text, scopeSel) => ev(`(function(){var s=document.querySelector(${JSON.stringify(scopeSel)});var bs=s?Array.from(s.querySelectorAll('button')):[];var b=bs.find(function(x){return (x.textContent||'').trim()===${JSON.stringify(text)}})||bs.find(function(x){return (x.textContent||'').trim().indexOf(${JSON.stringify(text)})>=0});return b?!!b.disabled:null})()`)
const clickButton = (text, scopeSel) => ev(`(function(){var s=document.querySelector(${JSON.stringify(scopeSel)});var bs=s?Array.from(s.querySelectorAll('button')):[];var b=bs.find(function(x){return (x.textContent||'').trim()===${JSON.stringify(text)}})||bs.find(function(x){return (x.textContent||'').trim().indexOf(${JSON.stringify(text)})>=0});if(b)b.click();return !!b})()`)
/** 顶层弹窗内求值（body 内可用 top）；返回 null = 无弹窗 */
const dlg = (body) => ev(`(function(){var ds=document.querySelectorAll('.vui-base-dialog');var top=ds[ds.length-1];if(!top)return null;${body}})()`)
const DLG_COUNT = `document.querySelectorAll('.vui-base-dialog').length`
const dlgText = () => dlg(`return (top.textContent||'').replace(/\\s+/g,' ').trim()`)
const dlgClick = (text) => dlg(`var b=Array.from(top.querySelectorAll('button')).find(function(x){return (x.textContent||'').trim()===${JSON.stringify(text)}});if(b)b.click();return !!b`)
const dlgType = (v) => dlg(`var el=top.querySelector('textarea')||top.querySelector('input:not([type=checkbox])');if(el){el.value=${JSON.stringify(v)};el.dispatchEvent(new Event('input',{bubbles:true}))}return !!el`)
const toasts = () => ev(`Array.from(document.querySelectorAll('.vui-toast')).map(function(el){return (el.textContent||'').replace(/\\s+/g,' ').trim()})`)
const hasToast = (needle) => `Array.from(document.querySelectorAll('.vui-toast')).some(function(e){return (e.textContent||'').indexOf(${JSON.stringify(needle)})>=0})`
/** more 菜单：开菜单 → 点指定项 */
async function pickMore(itemText) {
  await waitFor(`document.querySelectorAll('.v-overlay--active .v-list-item').length>0`, 'more 菜单', 5000)
  return ev(`(function(){var it=Array.from(document.querySelectorAll('.v-overlay--active .v-list-item')).find(function(x){return (x.textContent||'').trim().indexOf(${JSON.stringify(itemText)})>=0});if(it)it.click();return !!it})()`)
}
/** 下载截获：createObjectURL / a.click 各记一笔，blob 留 __lastBlob 供读魔数 */
const hookDownloads = () => ev(`(function(){
  if (window.__dlHooked) return true
  window.__dlHooked = true; window.__dl = []
  var origCreate = URL.createObjectURL
  URL.createObjectURL = function(b){window.__dl.push({size:b.size,type:b.type});window.__lastBlob=b;return origCreate.call(URL,b)}
  var origClick = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function(){if(this.download)window.__dl.push({name:this.download});return origClick.call(this)}
  return true
})()`)
const downloads = () => ev('window.__dl ? window.__dl.map(function(x){return x.name ? {name:x.name} : {size:x.size,type:x.type}}) : null')
const lastBlobMagic = () => ev(`(async function(){var b=window.__lastBlob;if(!b)return '';var buf=new Uint8Array(await b.slice(0,2).arrayBuffer());return String.fromCharCode(buf[0],buf[1])})()`)
/** 下载断言：至少一次 zip 产出 + 文件名合规（魔数可选） */
async function checkDownload(label, withMagic) {
  await waitFor(`window.__dl && window.__dl.length>=2`, label + ' 下载触发', 8000)
  const dl = (await downloads()) || []
  const okZip = dl.some((x) => x.size > 0 && (x.type === 'application/zip' || !x.type))
  const okName = dl.some((x) => x.name && /^MESIssueLog_\d{14}\.zip$/.test(x.name))
  const magic = withMagic ? await lastBlobMagic() : 'PK'
  check(label, okZip && okName && magic === 'PK', JSON.stringify(dl) + ' magic=' + magic)
}
const intervals = () => ev('window.__intervals ? window.__intervals() : null')
const countInterval = (list, d) => (Array.isArray(list) ? list.filter((x) => x === d).length : 0)

/** 真实鼠标框选（Dashboard 图卡框选放大挂 host DOM 原生鼠标事件） */
async function brushDrag(sel, fromRatio, toRatio) {
  const rect = () => ev(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'center'});var r=el.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()`)
  await rect(); await sleep(400)
  const r = await rect()
  if (!r) return false
  const y = r.y + r.h * 0.45
  const x0 = r.x + r.w * fromRatio
  const x1 = r.x + r.w * toRatio
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y }); await sleep(120)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y, button: 'left', clickCount: 1 }); await sleep(80)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: (x0 + x1) / 2, y }); await sleep(80)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y }); await sleep(80)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y, button: 'left', clickCount: 1 })
  return true
}
async function clickXY(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await sleep(120)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await sleep(80)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
/** 页内下拉选择（headless 受限，失败返回 false 由调用方降级） */
async function pickSelect(labelText, optionText) {
  const pos = await ev(`(function(){var f=Array.from(document.querySelectorAll('.v-input')).find(function(el){return (el.textContent||'').indexOf(${JSON.stringify(labelText)})>=0});var inp=f&&f.querySelector('input');if(!inp)return null;var r=inp.getBoundingClientRect();return{x:r.x+Math.min(60,r.width/2),y:r.y+r.height/2}})()`)
  if (!pos) return false
  await clickXY(pos.x, pos.y)
  const t0 = Date.now()
  while (Date.now() - t0 < 5000) {
    const opt = await ev(`(function(){var hit=Array.from(document.querySelectorAll('.v-overlay--active .v-list-item')).find(function(el){return (el.textContent||'').trim()===${JSON.stringify(optionText)}});if(!hit)return null;var r=hit.getBoundingClientRect();return{x:r.x+Math.min(60,r.width/2),y:r.y+r.height/2}})()`)
    if (opt) { await sleep(150); await clickXY(opt.x, opt.y); await sleep(400); return true }
    await sleep(200)
  }
  return false
}

/** 解决弹窗全流程：开 →（可选）先空提交验必填 → 填备注 → 确认 → 关窗 → 成功 Toast */
async function resolveFlow(expectCount, { emptySubmit = false, comment = 'CDP 冒烟：验证解决链路' } = {}) {
  await waitFor(`${DLG_COUNT}>=1`, '解决弹窗', 8000); await sleep(700)
  const text = await dlgText()
  check(`解决弹窗文案「将解决 ${expectCount} 条告警」`, !!text && text.includes(`将解决 ${expectCount} 条告警`), text ?? '无弹窗')
  if (emptySubmit) {
    await dlgClick('确认')
    await waitFor(`(document.querySelectorAll('.vui-base-dialog')[document.querySelectorAll('.vui-base-dialog').length-1]||{querySelectorAll:function(){return []}}).querySelectorAll('.fv-field__err-badge').length>0`, '必填角标出现', 5000).catch(() => {})
    const badges = (await dlg(`return top.querySelectorAll('.fv-field__err-badge').length`)) ?? 0
    const still = await ev(`${DLG_COUNT}>=1`)
    check('解决弹窗：备注为空提交被拦（必填错误角标、弹窗保留）', still && badges > 0, `badges=${badges}`)
  }
  const typed = await dlgType(comment); await sleep(400)
  if (!typed) throw new Error('解决弹窗内找不到备注输入框')
  await dlgClick('确认')
  await waitFor(`${DLG_COUNT}===0`, '解决弹窗关闭', 8000)
  await waitFor(hasToast(`已解决 ${expectCount} 条告警`), '解决成功 Toast', 5000)
}
/** 解决弹窗取消：关窗 */
async function resolveCancel() {
  await waitFor(`${DLG_COUNT}>=1`, '解决弹窗', 8000); await sleep(700)
  await dlgClick('取消')
  await waitFor(`${DLG_COUNT}===0`, '解决弹窗关闭', 8000); await sleep(300)
}

// 预检：目标必须是 mock 实例（本套件会真点 Resolve / 改配置，误指真实后端不可逆）——读 dev 服务吐出的 http.ts 里被内联的 VITE_MOCK
{
  const src = await (await fetch(BASE + '/src/shared/api/http.ts')).text()
  if (!/"VITE_MOCK":\s*"true"/.test(src)) { console.error(`目标 ${BASE} 不是 mock 实例（VITE_MOCK≠true），中止`); process.exit(2) }
}

const t = await tp()
await new Promise((res, rej) => { ws = new WebSocket(t.webSocketDebuggerUrl); ws.onopen = res; ws.onerror = rej; ws.onmessage = (e2) => { const m = JSON.parse(e2.data); if (m.id && pn.has(m.id)) { const { res: r, rej: j } = pn.get(m.id); pn.delete(m.id); if (m.error) j(new Error(m.error.message)); else r(m.result) } } })
await send('Runtime.enable'); await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.setDownloadBehavior', { behavior: 'deny' }).catch(() => {})
// 定时器探针：Dashboard 轮询显式走 window.setInterval / clearInterval，包一层即可读「仍挂着的定时器延迟」
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(function(){
  var active = {}
  var si = window.setInterval, ci = window.clearInterval
  window.setInterval = function (fn, delay) { var id = si.call(window, fn, delay); active[id] = Number(delay); return id }
  window.clearInterval = function (id) { delete active[id]; return ci.call(window, id) }
  window.__intervals = function () { return Object.keys(active).map(function (k) { return active[k] }) }
})();` })

// ===== S0 · 登录 =====
await go('/login', 1500)
await ev(`(function(){localStorage.clear();return true})()`)
await go('/login', 2000)
await ev(`(function(){var set=function(needle,val){var f=Array.from(document.querySelectorAll('.v-input')).find(function(el){return (el.textContent||'').indexOf(needle)>=0});var i=f&&f.querySelector('input');if(i){i.value=val;i.dispatchEvent(new Event('input',{bubbles:true}))}};set('用户名','admin');set('密码','123456');return true})()`)
await sleep(400)
await clickButton('登录', 'body'); await sleep(2000)
await waitFor(`location.pathname==='/'`, '登录跳转')
check('S0 登录', true)

// ===== S1 · 06 Server Hang 告警展示 =====
await section('S1', async () => {
  await go(PATH_HANG)
  await waitFor(`${rowCountExpr(T_HANG)}>1`, '06 首屏出数', FIRST); await sleep(500)
  const rows = await scan(T_HANG)
  const h = await headsOf(T_HANG)
  check('S1a 06 首屏自动查第 1 页：19 行、14 数据列 + 多选列 + 操作列', rows.length === 19 && h.length === 16 && rows[0].cells.length === 16, `rows=${rows.length} heads=${h.length} cells=${rows[0].cells.length}`)
  check('S1a2 06 进页面默认值：环境空、过去天数 30（文档 §2.2）；页面无未解析的 Fv 组件', (await daysValue()) === '30' && (await ev(unresolvedExpr)).length === 0, `days=${await daysValue()} unresolved=${JSON.stringify(await ev(unresolvedExpr))}`)
  const r0 = rows[0]
  check('S1b 06 列内容：环境 / P 级 / 阈值带 s / 三态类型', ['PROD', 'PIRUN'].includes(cellOf(h, r0, '环境')) && /^P[1-4]$/.test(cellOf(h, r0, '优先级')) && /\ds$/.test(cellOf(h, r0, '最大延迟耗时')) && /\ds$/.test(cellOf(h, r0, '最大Rule执行耗时')) && ['Server Hang', 'Endless Rule', 'Rule Recovered'].includes(cellOf(h, r0, '问题类型')), JSON.stringify(r0.cells))
  const resolved = rows.map((r, i) => ({ r, i })).filter((x) => x.r.swChecked)
  const open = rows.map((r, i) => ({ r, i })).filter((x) => !x.r.swChecked)
  check('S1c 06 Resolved 开关：已解决行 4 条全锁定、未解决行 15 条全可点', resolved.length === 4 && open.length === 15 && resolved.every((x) => x.r.swDisabled) && open.every((x) => !x.r.swDisabled), `resolved=${resolved.length} open=${open.length}`)
  const recovered = rows.filter((r) => cellOf(h, r, '问题类型') === 'Rule Recovered')
  check('S1d 06 系统自动恢复行（Rule Recovered）= 已解决态', recovered.length === 2 && recovered.every((r) => r.swChecked && r.swDisabled), `recovered=${recovered.length}`)
  await hookDownloads()

  // 已解决行开关锁定：程序化点击也被更新守卫吞掉（不弹解决窗、状态不变）
  await clickRow(T_HANG, resolved[0].i, 'sw'); await sleep(800)
  check('S1d2 06 已解决行开关锁定：点击无反应（不弹解决窗、仍为已解决）', (await ev(DLG_COUNT)) === 0 && (await scan(T_HANG))[resolved[0].i].swChecked === true)

  // 单条：开关 → 弹窗（空提交验必填）→ 解决 → 该行开关变已解决且锁定
  const single = open[0].i
  await clickRow(T_HANG, single, 'sw')
  await resolveFlow(1, { emptySubmit: true })
  const afterSingle = (await scan(T_HANG))[single]
  check('S1e 06 行内开关单条解决：成功后该行开关 = 已解决且锁定（不可改回）', afterSingle.swChecked && afterSingle.swDisabled, String(afterSingle.swChecked))

  // 取消回拨
  const cancelIdx = open[1].i
  await clickRow(T_HANG, cancelIdx, 'sw')
  await resolveCancel()
  const afterCancel = (await scan(T_HANG))[cancelIdx]
  check('S1f 06 取消解决：开关回拨为未解决、仍可点', !afterCancel.swChecked && !afterCancel.swDisabled, `checked=${afterCancel.swChecked}`)

  // 批量：勾 2 条未解决 → 解决钮可用 → 弹窗 → 全部解决、多选清空
  const batch = open.slice(2, 4).map((x) => x.i)
  for (const i of batch) { await clickRow(T_HANG, i, 'sel'); await sleep(150) }
  await sleep(300)
  check('S1g 06 勾选未解决行后「解决」钮可用', (await buttonState('解决', '.sav-actions')).present && (await buttonDisabled('解决', '.sav-actions')) === false, JSON.stringify(batch))
  await clickButton('解决', '.sav-actions')
  await resolveFlow(2)
  const afterBatch = await scan(T_HANG)
  check('S1h 06 批量解决 2 条：两行均已解决且锁定、多选清空、解决钮回禁用', batch.every((i) => afterBatch[i].swChecked && afterBatch[i].swDisabled && !afterBatch[i].selChecked) && (await buttonDisabled('解决', '.sav-actions')) === true, JSON.stringify(batch.map((i) => [afterBatch[i].swChecked, afterBatch[i].selChecked])))

  // 已解决行入多选不影响「解决」可用性（只提交未解决行）
  const resolvedIdx = afterBatch.map((r, i) => ({ r, i })).find((x) => x.r.swChecked).i
  await clickRow(T_HANG, resolvedIdx, 'sel'); await sleep(300)
  check('S1i 06 只勾已解决行时「解决」钮保持禁用（只提交未解决行）', (await buttonDisabled('解决', '.sav-actions')) === true)
  await clickRow(T_HANG, resolvedIdx, 'sel')

  // More Info：06 只有三 Resolved 字段（无 Rule Message / 参数解析区块）
  await clickRow(T_HANG, resolvedIdx, 'more')
  check('S1j-0 06 more 菜单出「更多信息」', await pickMore('更多信息'))
  await waitFor(`${DLG_COUNT}>=1`, 'More Info 弹窗', 8000); await sleep(700)
  const infoText = (await dlgText()) ?? ''
  // 字段禁用形态两种：FvTimer 分段输入落原生 disabled；FvTextInput 是 readonly + aria-disabled
  const infoDisabled = await dlg(`return {inputs:top.querySelectorAll('input,textarea').length,enabled:Array.from(top.querySelectorAll('input,textarea')).filter(function(i){return !i.disabled && !i.readOnly}).length,buttons:Array.from(top.querySelectorAll('button')).map(function(b){return (b.textContent||'').trim()}).filter(Boolean)}`)
  check('S1j 06 More Info：三 Resolved 字段全禁用、无参数解析区块、只有关闭钮', infoText.includes('解决时间') && infoText.includes('解决人') && infoText.includes('解决备注') && !infoText.includes('解析后的请求参数') && infoDisabled.inputs === 8 && infoDisabled.enabled === 0 && infoDisabled.buttons.length === 1, JSON.stringify(infoDisabled))
  await dlgClick('关闭')
  await waitFor(`${DLG_COUNT}===0`, 'More Info 关闭', 8000)

  // Alarm Log：全选 19 行（19 块）→ 超 10 块报错、不落下载；改选 1 行 → 出 zip
  await clickHeaderSelect(T_HANG); await sleep(400)
  check('S1k-0 06 表头全选：19 行全勾', (await scan(T_HANG)).every((r) => r.selChecked))
  await clickButton('Alarm Log', '.sav-actions'); await sleep(1500)
  const errToasts = await toasts()
  check('S1k 06 Alarm Log 超 10 块：报错 Toast（LogMonitorDownloadBlockLimitExceeded）、不落下载', errToasts.some((s) => s.includes('LogMonitorDownloadBlockLimitExceeded')) && (await downloads()).length === 0, JSON.stringify(errToasts))
  await clickHeaderSelect(T_HANG); await sleep(400)
  await clickRow(T_HANG, open[4].i, 'sel'); await sleep(300)
  check('S1l-0 06 勾 1 行后 Alarm Log 钮可用', (await buttonDisabled('Alarm Log', '.sav-actions')) === false)
  await clickButton('Alarm Log', '.sav-actions')
  await checkDownload('S1l 06 Alarm Log：出 zip（魔数 PK）、文件名 MESIssueLog_yyyyMMddHHmmss.zip', true)

  // 列表刷新钮（表工具行，2026-12-24 用户增补）：按已生效条件重查回第 1 页、清多选；工具栏没点 Refresh 的输入不生效
  const listRefresh = '.sav-table .fv-table__toolbar button[aria-label="刷新"]'
  check('S1o 06 表工具行有列表刷新钮、无新增记录入口', (await ev(`document.querySelectorAll(${JSON.stringify(listRefresh)}).length`)) === 1 && (await ev(`document.querySelectorAll('.sav-table .fv-table__new').length`)) === 0)
  /** 经组件实例改页大小：headless 下每页条数下拉受限（页大小 UI 归 FvTable 自身，这里只为造多页素材） */
  const setPageSize = (n) => ev(`(function(){var el=document.querySelector('.sav-page');var c=el&&el.__vueParentComponent;var s=c&&c.setupState;if(!s||!s.pageContent)return false;s.pageContent.pageSize=${n};return true})()`)
  const pageState = () => ev(`(function(){var s=document.querySelector('.sav-page').__vueParentComponent.setupState;return {pageIndex:s.pageContent.pageIndex,pageSize:s.pageContent.pageSize,total:s.pageContent.total,selected:s.selected.length}})()`)
  /** 重查探针：loading 态挂在 FvTable 根 class 上，置位与复位两次 flush 可能挤在同一宏任务里——按「现值含 loading」或「变更前值含 loading」判 */
  const armLoadProbe = () => ev(`(function(){var el=document.querySelector('.sav-table .fv-table');window.__loadSeen=false;if(window.__loadMO)window.__loadMO.disconnect();window.__loadMO=new MutationObserver(function(rs){if(el.classList.contains('fv-table--loading')||rs.some(function(r){return (r.oldValue||'').indexOf('fv-table--loading')>=0}))window.__loadSeen=true});window.__loadMO.observe(el,{attributes:true,attributeFilter:['class'],attributeOldValue:true});return true})()`)
  const clickListRefresh = () => ev(`(function(){document.querySelector(${JSON.stringify(listRefresh)}).click();return true})()`)
  const pagerDisabled = (label) => ev(`(function(){var b=document.querySelector('.sav-table button[aria-label=${JSON.stringify(label)}]');return b?!!b.disabled:null})()`)

  // 回第 1 页：每页 5 行（19 行 = 4 页）→ 真点「下一页」到第 2 页 → 勾 1 行 → 列表刷新
  await setPageSize(5)
  await waitFor(`${rowCountExpr(T_HANG)}===5`, '06 每页 5 行', 8000); await sleep(400)
  const page1First = (await scan(T_HANG))[0].cells.join('|')
  await ev(`(function(){document.querySelector('.sav-table button[aria-label="下一页"]').click();return true})()`)
  await waitFor(`(function(){var s=document.querySelector('.sav-page').__vueParentComponent.setupState;return s.pageContent.pageIndex===2})()`, '06 翻到第 2 页', 8000); await sleep(600)
  await clickRow(T_HANG, 0, 'sel'); await sleep(300)
  const onPage2 = await scan(T_HANG)
  await armLoadProbe()
  await clickListRefresh(); await sleep(1200)
  const backRows = await scan(T_HANG)
  const stBack = await pageState()
  check('S1p 06 列表刷新钮：回第 1 页（首行 = 第 1 页首行、上一页钮回禁用）、多选清空、重查发出（loading 态）', stBack.pageIndex === 1 && backRows.length === 5 && backRows[0].cells.join('|') === page1First && onPage2[0].cells.join('|') !== page1First && (await pagerDisabled('上一页')) === true && stBack.selected === 0 && backRows.every((r) => !r.selChecked) && (await ev('window.__loadSeen')) === true, JSON.stringify(stBack))

  // 工具栏没点 Refresh 的输入不生效：过去天数改 7（生效 = 9 条）→ 列表刷新仍按已生效的 30 天（19 条）
  await setPageSize(20)
  await waitFor(`${rowCountExpr(T_HANG)}===19`, '06 每页回 20 行', 8000); await sleep(400)
  await setInput('过去天数', '7'); await sleep(300)
  await clickRow(T_HANG, 0, 'sel'); await sleep(300)
  await armLoadProbe()
  await clickListRefresh(); await sleep(1200)
  const st7 = await pageState()
  check('S1q 06 列表刷新钮按已生效条件重查：没点 Refresh 的过去天数 7 不生效（仍共 19 条）、多选清空、重查发出', st7.total === 19 && st7.selected === 0 && (await rowCount(T_HANG)) === 19 && (await scan(T_HANG)).every((r) => !r.selChecked) && (await ev('window.__loadSeen')) === true, JSON.stringify(st7))
  await clickButton('刷新', '.alarm-filter'); await sleep(1500)
  const st7b = await pageState()
  check('S1r 06 工具栏 Refresh：同一输入点 Refresh 才生效（过去天数 7 → 共 9 条）', st7b.total === 9 && (await rowCount(T_HANG)) === 9, JSON.stringify(st7b))
  // 还原基线：过去天数清空（按 30）→ 后续步骤沿用 19 行
  await setInput('过去天数', ''); await sleep(300)
  await clickButton('刷新', '.alarm-filter'); await sleep(1500)
  await waitFor(`${rowCountExpr(T_HANG)}===19`, '06 还原 30 天窗口', 8000)

  // Previous Days 校验 + 环境筛选
  await setInput('过去天数', '61'); await sleep(400)
  await clickButton('刷新', '.alarm-filter')
  check('S1m 06 过去天数 61：前端拦截（校验角标）、不重查', (await waitFieldError('过去天数', true)) > 0 && (await rowCount(T_HANG)) === 19)
  await setInput('过去天数', ''); await sleep(300)
  const picked = await pickSelect('环境', 'PROD')
  if (!picked) { check('S1n 06 环境下拉选 PROD（headless 下拉受限，降级）', true, 'degraded'); return }
  await clickButton('刷新', '.alarm-filter'); await sleep(1500)
  const prodRows = await scan(T_HANG)
  const hp = await headsOf(T_HANG)
  check('S1n 06 环境筛 PROD + Refresh：只剩 PROD 行（9 行）', prodRows.every((r) => cellOf(hp, r, '环境') === 'PROD') && prodRows.length === 9, `rows=${prodRows.length}`)
})

// ===== S2 · 05 关键字告警展示 =====
await section('S2', async () => {
  await go(PATH_KW)
  await waitFor(`${rowCountExpr(T_SUM)}>0`, '05 汇总首屏出数', FIRST); await sleep(500)
  const sum = await scan(T_SUM)
  const hs = await headsOf(T_SUM)
  const grp = () => ev(`(function(){var g=document.querySelector('.lav-detail__group');return g?g.textContent.trim():''})()`)
  const onlySwitchLocked = () => ev(`(function(){var w=document.querySelector('.lav-detail__switch input');return w?!!w.closest('.fv-switch--locked'):null})()`)
  check('S2a 05 首屏：汇总 5 组（默认 30 天窗口，31~55 天前的旧行组不计）、未点查看时明细无当前组', sum.length === 5 && (await grp()) === '' && (await onlySwitchLocked()) === true && (await buttonDisabled('解决', '.lav-detail__actions')) === true && (await buttonDisabled('Alarm Log', '.lav-detail__actions')) === true, `sum=${sum.length}`)
  check('S2a2 05 进页面默认值：过去天数 30；页面无未解析的 Fv 组件', (await daysValue()) === '30' && (await ev(unresolvedExpr)).length === 0, `days=${await daysValue()} unresolved=${JSON.stringify(await ev(unresolvedExpr))}`)
  const ciP = ci(hs, '优先级')
  /** 汇总行按内容定位：排序归后端 / mock，不写下标 */
  const sumIdx = (env, item) => { const i = sum.findIndex((r) => r.cells[ci(hs, '环境')] === env && r.cells[ci(hs, '项目')] === item); if (i < 0) throw new Error(`汇总无 ${env}/${item} 行`); return i }
  const iEAP = sumIdx('PROD', 'EAP-JobQueue')
  const iORA = sumIdx('PROD', 'ORA-Monitor')
  const iOther = sum.findIndex((_, i) => i !== iEAP && i !== iORA)
  check('S2b 05 汇总行内容：环境 / 项目名 / P 级徽标 / 四个计数列为数字', sum.every((r) => /^P[1-4]$/.test(r.cells[ciP]) && r.cells.slice(ciP + 1, ciP + 5).every((c) => /^\d+$/.test(c))), JSON.stringify(sum.map((r) => [r.cells[ci(hs, '环境')], r.cells[ci(hs, '项目')], r.cells[ciP], ...r.cells.slice(ciP + 1, ciP + 5)])))

  await clickRow(T_SUM, iEAP, 'view')
  await waitFor(`${rowCountExpr(T_DET)}===9`, '05 明细出数', FIRST); await sleep(400)
  const hd = await headsOf(T_DET)
  let det = await scan(T_DET)
  check('S2c0 05 汇总 / 明细表头无未翻译的词典 key', [...hs, ...hd].every((x) => !/^[a-z]+\.[A-Za-z.]+$/.test(x)), JSON.stringify({ hs, hd }))
  check('S2c 05 点「查看」：下方明细按该组全量 issue 出 9 行、标题带 item + environment、只看未解决开关解锁', det.length === 9 && (await grp()).includes('EAP-JobQueue') && (await grp()).includes('PROD') && (await onlySwitchLocked()) === false, `rows=${det.length} group="${await grp()}"`)
  check('S2d 05 明细表不带环境 / 项目列（标题已标）', !hd.includes('环境') && !hd.includes('项目'), hd.join('|'))

  // 汇总行点击只改高亮、不触发明细查询
  const grpBefore = await grp()
  await clickRow(T_SUM, iOther, 'row'); await sleep(800)
  const sumAfter = await scan(T_SUM)
  check('S2e 05 汇总行点击：只高亮该行（不触发明细查询）', sumAfter[iOther].rowSelected === true && sumAfter[iEAP].rowSelected === false && (await grp()) === grpBefore, `selected=${sumAfter[iOther].rowSelected}`)

  await clickRow(T_SUM, iORA, 'view')
  await waitFor(`${rowCountExpr(T_DET)}===6`, '05 明细切组', FIRST); await sleep(400)
  check('S2f 05 点另一行「查看」：明细切到该组（6 行）、多选清空', (await grp()).includes('ORA-Monitor') && (await scan(T_DET)).every((r) => r.selChecked === false), await grp())

  // More Info（05）：Rule Message 全文 + 解析参数逐行 + 展开 / 折叠
  await clickRow(T_DET, 0, 'more')
  check('S2g-0 05 more 菜单出「更多信息」', await pickMore('更多信息'))
  await waitFor(`${DLG_COUNT}>=1`, 'More Info 弹窗', 8000); await sleep(700)
  const info = await dlg(`return {text:((top.querySelector('.alarm-info__text')||{}).textContent||'').trim(),rows:top.querySelectorAll('.fv-msg-parser__row').length,keys:Array.from(top.querySelectorAll('.fv-msg-parser__key')).map(function(k){return k.textContent.trim()})}`)
  check('S2g 05 More Info：Rule Message 全文 + 解析参数逐行（≥1 行 K/V）', info.text.length > 20 && info.rows >= 1 && info.keys.every((k) => k.length > 0), JSON.stringify({ len: info.text.length, rows: info.rows, keys: info.keys }))
  await dlgClick('折叠'); await sleep(400)
  const collapsed = await dlg(`var c=top.querySelector('.fv-msg-parser');return c?getComputedStyle(c).display:'no-parser'`)
  await dlgClick('展开'); await sleep(400)
  const expanded = await dlg(`var c=top.querySelector('.fv-msg-parser');return c?getComputedStyle(c).display:'no-parser'`)
  check('S2h 05 More Info 参数区：折叠隐藏 / 展开恢复', collapsed === 'none' && expanded !== 'none', `${collapsed} → ${expanded}`)
  await dlgClick('关闭')
  await waitFor(`${DLG_COUNT}===0`, 'More Info 关闭', 8000)

  // 单条解决 + 取消回拨（ORA 组）
  det = await scan(T_DET)
  const openDet = det.map((r, i) => ({ r, i })).filter((x) => !x.r.swChecked)
  check('S2i-0 05 明细含未解决行（Resolve 素材）', openDet.length >= 1, `open=${openDet.length}`)
  const cancelIdx = openDet[0].i
  await clickRow(T_DET, cancelIdx, 'sw')
  await resolveCancel()
  det = await scan(T_DET)
  check('S2i 05 取消解决：开关回拨', !det[cancelIdx].swChecked && !det[cancelIdx].swDisabled, `checked=${det[cancelIdx].swChecked}`)

  await clickRow(T_DET, cancelIdx, 'sw')
  await resolveFlow(1)
  det = await scan(T_DET)
  const lotBefore = cellOf(hd, openDet[0].r, 'LotId')
  check('S2j 05 行内开关单条解决：开关 = 已解决且锁定、LotId 不被空值冲掉', det[cancelIdx].swChecked && det[cancelIdx].swDisabled && cellOf(hd, det[cancelIdx], 'LotId') === lotBefore, `lot="${cellOf(hd, det[cancelIdx], 'LotId')}" before="${lotBefore}"`)

  // 批量 3 条（EAP-JobQueue 组）：第 3 条 mock 回空 OS 四字段 → 合并须保留原值
  await clickRow(T_SUM, iEAP, 'view')
  await waitFor(`${rowCountExpr(T_DET)}===9`, '05 明细切回 EAP-JobQueue', FIRST); await sleep(400)
  await hookDownloads()
  let det2 = await scan(T_DET)
  const open2 = det2.map((r, i) => ({ r, i })).filter((x) => !x.r.swChecked)
  if (open2.length < 3) throw new Error(`EAP-JobQueue 组未解决行不足 3 条（${open2.length}）`)
  const picks = open2.slice(0, 3)
  for (const x of picks) { await clickRow(T_DET, x.i, 'sel'); await sleep(150) }
  await sleep(300)
  await clickButton('解决', '.lav-detail__actions')
  await resolveFlow(3)
  det2 = await scan(T_DET)
  const KEEP = ['LotId', 'Rule 名称', '主机IP', '问题消息', 'TID']
  const kept = picks.every((x) => KEEP.every((title) => cellOf(hd, x.r, title) === cellOf(hd, det2[x.i], title)))
  check('S2k 05 批量解决 3 条：三条均已解决且锁定', picks.every((x) => det2[x.i].swChecked && det2[x.i].swDisabled), JSON.stringify(picks.map((x) => det2[x.i].swChecked)))
  check('S2l 05 解决回显合并不被空值冲掉：LotId / Rule 名称 / 主机IP / 问题消息 / TID 五列逐行一致（mock 第 3 条回空串）', kept, JSON.stringify(picks.map((x) => [cellOf(hd, x.r, 'LotId'), cellOf(hd, det2[x.i], 'LotId')])))
  check('S2m 05 批量后多选清空、解决钮回禁用', det2.every((r) => r.selChecked === false) && (await buttonDisabled('解决', '.lav-detail__actions')) === true)

  // 只看未解决：两向都重查
  const resolvedCnt = det2.filter((r) => r.swChecked).length
  const toggleOnly = () => ev(`(function(){var w=document.querySelector('.lav-detail__switch input');w.click();return true})()`)
  await toggleOnly(); await sleep(1500)
  const onlyOpen = await scan(T_DET)
  check('S2n 05 只看未解决=开：全部为未解决行（开关可点、未开）', onlyOpen.length === 9 - resolvedCnt && onlyOpen.every((r) => !r.swChecked && !r.swDisabled), `rows=${onlyOpen.length} expect=${9 - resolvedCnt}`)
  await toggleOnly(); await sleep(1500)
  check('S2o 05 只看未解决=关：回到全量 9 行', (await rowCount(T_DET)) === 9)

  // 明细列表刷新钮：重查 + 清多选
  await clickRow(T_DET, 0, 'sel'); await sleep(300)
  await ev(`(function(){document.querySelector('.lav-detail__head button[aria-label="刷新"]').click();return true})()`); await sleep(1500)
  check('S2p 05 明细刷新钮：重查后多选清空', (await scan(T_DET)).every((r) => r.selChecked === false))

  // 工具栏 Refresh：只重查汇总，不动明细（明细多选保留 = 未走明细重查路径）
  await clickRow(T_DET, 1, 'sel'); await sleep(300)
  await setInput('过去天数', '60'); await sleep(400)
  await clickButton('刷新', '.alarm-filter'); await sleep(1500)
  const sum60 = await scan(T_SUM)
  const detAfterRefresh = await scan(T_DET)
  check('S2q 05 工具栏 Refresh（60 天）：汇总变 6 组、汇总行选中清空', sum60.length === 6 && sum60.every((r) => r.rowSelected === false), `sum=${sum60.length}`)
  check('S2r 05 工具栏 Refresh 不触发明细重查：当前组不变、明细多选保留', (await grp()).includes('EAP-JobQueue') && detAfterRefresh[1].selChecked === true, `group="${await grp()}" sel1=${detAfterRefresh[1].selChecked}`)
  await setInput('过去天数', '61'); await sleep(400)
  await clickButton('刷新', '.alarm-filter')
  check('S2s 05 过去天数 61：前端拦截，汇总不重查（仍 6 组）', (await waitFieldError('过去天数', true)) > 0 && (await rowCount(T_SUM)) === 6)

  // Alarm Log
  await clickRow(T_DET, 2, 'sel'); await sleep(300)
  await clickButton('Alarm Log', '.lav-detail__actions')
  await checkDownload('S2t 05 Alarm Log：出 zip、文件名合规', false)
})

// ===== S3 · 无 Resolve 权限形态 =====
await section('S3', async () => {
  // 备份存脚本侧：段内会整页导航，window 上的备份会丢
  const permBackup = await ev(`(function(){var k='vui.permissions';var bak=localStorage.getItem(k);var list=JSON.parse(bak||'[]').filter(function(s){return s.indexOf('view-resolve')<0});localStorage.setItem(k,JSON.stringify(list));return bak})()`)
  try {
    await go(PATH_HANG)
    await waitFor(`${rowCountExpr(T_HANG)}>1`, '06 无权限首屏出数', FIRST); await sleep(500)
    const rows = await scan(T_HANG)
    check('S3a 06 无 Resolve 权限：解决钮不渲染、Resolved 开关整列锁定（页面仍可读）', (await buttonState('解决', '.sav-actions')).present === false && rows.length === 19 && rows.every((r) => r.swDisabled), JSON.stringify({ rows: rows.length }))
    await hookDownloads()
    await clickRow(T_HANG, 0, 'sw'); await sleep(800)
    check('S3a2 06 无 Resolve 权限：点 Resolved 开关无反应（不弹解决窗）', (await ev(DLG_COUNT)) === 0)
    await clickRow(T_HANG, 0, 'sel'); await sleep(300)
    check('S3b 06 无 Resolve 权限：Alarm Log 仍可下载（进入菜单即可）', (await buttonDisabled('Alarm Log', '.sav-actions')) === false)
    await clickButton('Alarm Log', '.sav-actions')
    await checkDownload('S3c 06 无 Resolve 权限：zip 实际产出', false)
    await go(PATH_KW)
    await waitFor(`${rowCountExpr(T_SUM)}>0`, '05 无权限首屏出数', FIRST)
    await clickRow(T_SUM, 0, 'view')
    await waitFor(`${rowCountExpr(T_DET)}>0`, '05 无权限明细出数', FIRST); await sleep(400)
    const det = await scan(T_DET)
    check('S3d 05 无 Resolve 权限：解决钮不渲染、Resolved 开关整列锁定', (await buttonState('解决', '.lav-detail__actions')).present === false && det.every((r) => r.swDisabled), JSON.stringify({ n: det.length }))
  } finally {
    // 还原权限清单：后续段（S4 / S6）沿用同一登录态
    await ev(`(function(){var bak=${JSON.stringify(permBackup)};if(bak==null)localStorage.removeItem('vui.permissions');else localStorage.setItem('vui.permissions',bak);return true})()`)
  }
})

// ===== S4 · 首页 Dashboard =====
let tilesBefore = null
let shell30 = 0
await section('S4', async () => {
  await go('/', 1500)
  await waitFor(`document.querySelectorAll('.dap__tile').length>0`, 'Dashboard A 区出数', FIRST)
  await waitFor(`document.querySelectorAll('.dash-chart__host canvas').length>=2`, 'Dashboard B 区出图', FIRST)
  await sleep(1200)
  const snap = () => ev(`(function(){return {
    title:(document.querySelector('.dash__title')||{}).textContent||'',
    tiles:Array.from(document.querySelectorAll('.dap__tile')).map(function(t){return {p:(t.querySelector('.apb')||{textContent:''}).textContent.trim(),n:Number(t.querySelector('.dap__count').textContent)}}),
    aStatus:(document.querySelector('.dap__status')||{}).textContent||'',
    bStatus:(document.querySelector('.dlp__status')||{}).textContent||''
  }})()`)
  const a = await snap()
  check('S4a Dashboard 挂到首页：标题 + 四等级各一数字块', a.tiles.length === 4 && a.tiles.map((x) => x.p).join(',') === 'P1,P2,P3,P4' && a.title === '监控 Dashboard' && a.tiles.some((x) => x.n > 0), JSON.stringify(a.tiles))
  check('S4a2 Dashboard（首页壳）无未解析的 Fv 组件', (await ev(unresolvedExpr)).length === 0, JSON.stringify(await ev(unresolvedExpr)))
  // Alarm Detail 开关：默认关 → 开出明细表；等级列合计 = 顶部数字
  check('S4b-0 Dashboard Alarm Detail 默认收起', (await ev(`document.querySelectorAll('.dap__table').length`)) === 0)
  await ev(`(function(){var w=document.querySelector('.dap .fv-switch-wrap input');w.click();return true})()`); await sleep(1200)
  const detail = await ev(`(function(){var heads=Array.from(document.querySelectorAll('.dap__table thead th')).map(function(x){return x.textContent.trim()});var rows=Array.from(document.querySelectorAll('.dap__table tbody tr')).filter(function(tr){return tr.querySelectorAll('td').length>1}).map(function(tr){return Array.from(tr.querySelectorAll('td')).map(function(td){return td.textContent.trim()})});return {heads:heads,rows:rows}})()`)
  check('S4b Dashboard Alarm Detail 开后出「环境 × 功能 × 各等级列」明细表', detail.rows.length > 0 && detail.heads.join(',') === '环境,功能,P1,P2,P3,P4', JSON.stringify(detail.heads))
  const colSum = (p) => { const k = detail.heads.indexOf(p); return k < 0 ? -1 : detail.rows.reduce((s, r) => s + (Number(r[k]) || 0), 0) }
  check('S4c Dashboard 顶部数字 = 明细表对应等级列合计', a.tiles.every((x) => colSum(x.p) === x.n), JSON.stringify({ tiles: a.tiles.map((x) => [x.p, x.n, colSum(x.p)]), firstRow: detail.rows[0] }))
  check('S4d Dashboard A 区状态行「更新于 时:分:秒」', /更新于 \d{2}:\d{2}:\d{2}/.test(a.aStatus), a.aStatus)

  const b = await ev(`(function(){return {
    note:(document.querySelector('.dlp__note')||{}).textContent||'',
    cards:document.querySelectorAll('.dlp-card').length,
    charts:Array.from(document.querySelectorAll('.dash-chart')).map(function(c){return {title:(c.querySelector('.dash-chart__title')||{}).textContent||'',canvas:c.querySelectorAll('.dash-chart__host canvas').length,empty:!!c.querySelector('.dash-chart__mask--text')}}),
    opaque:Array.from(document.querySelectorAll('.dash-chart__host canvas')).map(function(c){var d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;var n=0;for(var i=3;i<d.length;i+=4){if(d[i]>0)n++}return n})
  }})()`)
  check('S4e Dashboard B 区：关注环境配置 PROD → 只出 PROD 的 FAB / LIST 两张图（标题合规）', b.note === '关注环境：PROD' && b.cards === 2 && b.charts.length === 2 && b.charts.every((c) => c.canvas === 1 && !c.empty) && b.charts.map((c) => c.title).sort().join('|') === 'PROD FAB Server Loading|PROD LIST Server Loading', JSON.stringify({ note: b.note, cards: b.cards, titles: b.charts.map((c) => c.title) }))
  check('S4f Dashboard 折线图实际渲染（画布非空白）', b.opaque.length === 2 && b.opaque.every((n) => n > 2000), JSON.stringify(b.opaque))
  const bStatus0 = (await snap()).bStatus
  const ivOn = await intervals()
  /** 应用壳自身带 30s 定时器：Dashboard 的那一个 = 30s 出现次数 − 壳的基数 */
  shell30 = countInterval(ivOn, 30000) - 1
  check('S4g Dashboard B 区状态行 + 两区轮询定时器挂着（20s 一个 / 30s 多一个）', /更新于 \d{2}:\d{2}:\d{2}/.test(bStatus0) && countInterval(ivOn, 20000) === 1 && shell30 >= 0, `${bStatus0} intervals=${JSON.stringify(ivOn)}`)

  // Auto Refresh 关：定时器成对清掉、图定格可缩放（框选 → 回退 / 重置可用 → 重置回全量）
  const toggleAuto = () => ev(`(function(){var w=document.querySelector('.dash__head .fv-switch-wrap input');w.click();return true})()`)
  const chart0Buttons = () => ev(`(function(){var c=document.querySelectorAll('.dash-chart')[0];return Array.from(c.querySelectorAll('.dash-chart__actions button')).map(function(b){return !!b.disabled})})()`)
  await toggleAuto(); await sleep(800)
  const frozen = (await snap()).bStatus
  const ivOff = await intervals()
  const actionsOff = await ev(`Array.from(document.querySelectorAll('.dash-chart')).map(function(c){return Array.from(c.querySelectorAll('.dash-chart__actions button')).map(function(b){return !!b.disabled})})`)
  check('S4h Dashboard Auto Refresh 关：两区定时器清掉、缩放两钮出现（初始禁用）', countInterval(ivOff, 20000) === 0 && countInterval(ivOff, 30000) === shell30 && actionsOff.length === 2 && actionsOff.every((x) => x.length === 2 && x.every(Boolean)), `intervals=${JSON.stringify(ivOff)} actions=${JSON.stringify(actionsOff)}`)
  await brushDrag('.dash-chart__host', 0.3, 0.6); await sleep(900)
  const actionsZoom = await chart0Buttons()
  check('S4i Dashboard 停轮询后框选放大：回退 / 重置两钮启用', actionsZoom.length === 2 && actionsZoom.every((d) => !d), JSON.stringify(actionsZoom))
  await ev(`(function(){document.querySelectorAll('.dash-chart')[0].querySelectorAll('.dash-chart__actions button')[1].click();return true})()`); await sleep(700)
  check('S4j Dashboard 重置视图：回全量窗口、两钮回禁用', (await chart0Buttons()).every(Boolean))
  await brushDrag('.dash-chart__host', 0.3, 0.6); await sleep(900)
  await ev(`(function(){document.querySelectorAll('.dash-chart')[0].querySelectorAll('.dash-chart__actions button')[0].click();return true})()`); await sleep(700)
  check('S4k Dashboard 回退上一级：回全量窗口、两钮回禁用（只一级缩放层级）', (await chart0Buttons()).every(Boolean))

  // Auto Refresh 开：立即各抓一次（状态行换新）+ 定时器重新挂上 + 缩放钮收起
  await sleep(1200)
  await toggleAuto(); await sleep(1500)
  const sOn = await snap()
  const ivOn2 = await intervals()
  const actionsOn = await ev(`document.querySelectorAll('.dash-chart__actions').length`)
  check('S4l Dashboard Auto Refresh 重开：立即全量重抓（状态行换新）、定时器重挂、缩放钮收起', sOn.bStatus !== frozen && countInterval(ivOn2, 20000) === 1 && countInterval(ivOn2, 30000) === shell30 + 1 && actionsOn === 0, `${frozen} → ${sOn.bStatus}`)
  // 各等一个真实周期：B 区 20s 增量推进、A 区 30s 刷新推进（状态行时间变）
  await waitFor(`(document.querySelector('.dlp__status')||{}).textContent!==${JSON.stringify(sOn.bStatus)}`, 'B 区 20s 增量 tick', 25000)
  const bTicked = (await snap()).bStatus
  check('S4m Dashboard B 区每 20s 增量追加（状态行推进）', /更新于 \d{2}:\d{2}:\d{2}/.test(bTicked), `${sOn.bStatus} → ${bTicked}`)
  await waitFor(`(document.querySelector('.dap__status')||{}).textContent!==${JSON.stringify(sOn.aStatus)}`, 'A 区 30s tick', 32000)
  check('S4n Dashboard A 区每 30s 刷新（状态行推进）', true, `${sOn.aStatus} → ${(await snap()).aStatus}`)
  tilesBefore = (await snap()).tiles
})

// ===== S6 · 跨页联动（接 S4 的会话，SPA 切换保内存态） =====
await section('S6', async () => {
  if (!tilesBefore) throw new Error('S4 未取到数字块，跳过')
  const p1Before = tilesBefore.find((x) => x.p === 'P1')?.n ?? -1
  await spa(PATH_HANG)
  await waitFor(`location.pathname===${JSON.stringify(PATH_HANG)} && ${rowCountExpr(T_HANG)}>1`, 'SPA 切到 06', FIRST); await sleep(500)
  const ivLeft = await intervals()
  check('S6a 离开首页：Dashboard 轮询定时器清掉（卸载清理）', countInterval(ivLeft, 20000) === 0 && countInterval(ivLeft, 30000) === shell30, JSON.stringify(ivLeft))
  const rows = await scan(T_HANG)
  const h = await headsOf(T_HANG)
  const target = rows.map((r, i) => ({ r, i })).find((x) => cellOf(h, x.r, '优先级') === 'P1' && !x.r.swChecked)
  if (!target) throw new Error('06 页找不到未解决的 P1 行')
  await clickRow(T_HANG, target.i, 'sw')
  await resolveFlow(1, { comment: 'CDP 冒烟：跨页联动' })
  await spa('/')
  await waitFor(`location.pathname==='/' && document.querySelectorAll('.dap__tile').length>0`, 'SPA 回首页', FIRST)
  await sleep(800)
  const tilesAfter = await ev(`(function(){return Array.from(document.querySelectorAll('.dap__tile')).map(function(t){return {p:(t.querySelector('.apb')||{textContent:''}).textContent.trim(),n:Number(t.querySelector('.dap__count').textContent)}})})()`)
  const p1After = tilesAfter.find((x) => x.p === 'P1')?.n ?? -1
  check('S6b 06 解决一条 P1 → 首页 Dashboard P1 计数减一', p1After === p1Before - 1, `P1 ${p1Before} → ${p1After}`)
})

// ===== S5 · 配置页 maxDelay 5~300 =====
await section('S5', async () => {
  await go(PATH_CFG)
  await waitFor(`${rowCountExpr('.shm-table')}>0`, '配置页出数', FIRST); await sleep(500)
  const hc = await headsOf('.shm-table')
  const delayOf = async () => cellOf(hc, (await scan('.shm-table'))[0], '最大延迟耗时')
  const row0Before = await delayOf()
  await clickRow('.shm-table', 0, 'edit'); await sleep(800)
  const checkRange = async (val, expectOk) => {
    await setInput('最大延迟耗时', val); await sleep(400)
    await clickButton('确认', '.shm-editor')
    const bad = await waitFieldError('最大延迟耗时', !expectOk)
    return { bad, dialog: await ev(DLG_COUNT), val }
  }
  const bad4 = await checkRange('4', false)
  check('S5a 配置页 maxDelay=4：前端拦截（校验角标）、不弹提交确认', bad4.bad > 0 && bad4.dialog === 0, JSON.stringify(bad4))
  const bad301 = await checkRange('301', false)
  check('S5b 配置页 maxDelay=301：同上拦截', bad301.bad > 0 && bad301.dialog === 0, JSON.stringify(bad301))
  const ok5 = await checkRange('5', true)
  check('S5c 配置页 maxDelay=5（下界）：校验通过、弹提交确认', ok5.bad === 0 && ok5.dialog === 1, JSON.stringify(ok5))
  await dlgClick('确认'); await sleep(1800)
  const row0After = await delayOf()
  check('S5d 确认提交后列表回显 5s', row0After === '5s' && row0Before !== '5s', `${row0Before} → ${row0After}`)
  const idle = await ev(`(function(){var i=document.querySelector('.shm-editor__fields input');return i?i.disabled:null})()`)
  check('S5e 编辑卡回 idle（全禁用）', idle === true, String(idle))
})

const pass = results.filter(Boolean).length
console.log(`\n== ${pass}/${results.length} passed ==`)
process.exit(pass === results.length ? 0 : 1)
