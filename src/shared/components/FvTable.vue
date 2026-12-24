<script setup lang="ts" generic="Row">
import {
  computed,
  defineComponent,
  Fragment,
  getCurrentInstance,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  toRaw,
  useSlots,
  watch,
  type VNode,
} from 'vue'
import { useI18n } from 'vue-i18n'

import FvTableHeader, { type FvTableMenuItem } from './FvTableHeader.vue'
import FvTableSelectCell, { type FvTableSelection } from './FvTableSelectCell.vue'
import FvSwitch from './FvSwitch.vue'
import FvNewButton from './FvNewButton.vue'
import FvRefreshButton from './FvRefreshButton.vue'
import FvMultiValueCell from './FvMultiValueCell.vue'
import FvIconButton from './FvIconButton.vue'
import FvNormalButton from './FvNormalButton.vue'
import FvMenuList, { type FvMenuListItem } from './FvMenuList.vue'

/**
 * 全局表格（shared，2026-10-15 声明式版）：组件库表格 + 定制分页条。
 * - 列声明：默认插槽内放 FvTableHeader（text/switch/multiValue/custom/action 五型）
 *   · text = 文本（headerClass 调样式）/ switch = FvSwitch（headerClass 调样式）
 *   · multiValue = FvMultiValueCell（首值主题色标签 + [总数]，悬停多行全部值；用户定稿 2026-10-19）
 *   · custom = 客制化（FvTableHeader default 插槽填充单元格）
 *   · action = 固定最后一列的操作列；actions 设 edit/delete/view/more（图标：修改=主题色 pen、
 *     删除=危险红 trash、查看=信息蓝 eye、more=次要色 ellipsis 下拉菜单），各自经 @edit/@delete/@view 回调；
 *     more 点击菜单项经 @more-select 回流 { item, key }；不声明则无该列
 * - 数据：`data` = 当前页数据；`pageContent` = 服务端分页信息（不传则隐藏分页区）
 * - 新增：`insert` 传回调则表格右上角显示 FvNewButton；回调返回新行 → 回显到第一行
 *   并触发 @inserted（data 变更会重置本地回显）
 * - 刷新（2026-10-27）：`refresh=true` 工具行左上角显示 FvRefreshButton（loading 随表 loading 态）；
 *   点击抛 @refresh，取数与回显逻辑全由调用方定义；缺省不显示。
 *   与 insert 共存同一工具行（刷新左 / New 右）
 * - 空数据：仅显示表头（2026-10-16 改，原恒显 5 空白行；Vuetify no-data 行一并隐藏）
 * - 选择：`selectMode` = 'single'（点击行选中：整行淡主题色底 + 文字随明暗主题联动 +
 *   首格左侧 5px 主题色竖条，操作列底色不变；不显示复选框列）/ 'multiple'（第一列勾选框、
 *   表头全选，表头与行同款 FvCheckbox；2026-12-24 用户定稿另有**单行选中高亮**：点击行 =
 *   选中该行并高亮，配色同单选、全表至多一行——该行未勾选则勾上、已勾选不取消；再点已高亮行
 *   = 取消选中，已勾选的保持不动）。
 *   选中结果经 v-model:selected 回流（single 为 Row | null，multiple 为 Row[] = 已勾选行；
 *   multiple 的单行选中高亮另经 **v-model:active** 回流（Row | null，2026-12-24 加——页面按钮可跟随
 *   「当前选中行」启用/禁用，如模块 1 Rule Log；不绑则为组件内视觉态））。
 *   **multiple 模式表格内左下角恒显「已选 N 行」**（2026-12-24 用户定稿：行数提示归表格自管，
 *   页面不要再各自写一句）——分页表落在分页条左端，不分页 / 触底续拉表单独一条细底栏
 * - 渲染性能（2026-12-24）：大数据量（5000 行实测）下滚动卡顿根因是「自绘滚动条逐帧写响应式
 *   状态 → 本组件重渲染 → 动态插槽强制 v-data-table 整体更新 → 全部单元格重 patch」（约 3s/次）。
 *   现：① 表格子树挂 v-memo，本组件自身重渲染时只有真正影响表格的量变了才更新；
 *   ② 勾选与行高亮各自是每格/每行独立的响应式作用域（FvTableSelectCell / RowActiveMark），
 *   选择变化不整表重渲染。**选择相关的读取一律不得回到本组件模板或 rowProps 里**——
 *   那会让全表重新依赖选中态
 * - 翻页/改每页大小经 v-model:page-index / v-model:page-size 回流，由调用方重新取数
 * - 触底无限滚动（2026-12-15 定稿）：`infinite=true` 分页条整体隐藏（与分页互斥），
 *   表格区滚到底（阈值 48px）自动回写 `page-index +1`——调用方 watch([pageIndex,pageSize]) 取数不变；
 *   `data` 契约不变 = 「刚加载的那一页」，组件内部把各页累积进 display（append 非数据刷新，
 *   单选高亮/多选勾选天然保持，仅新查询/刷新清除）；内容不足一屏自动续拉直至铺满或拉尽；
 *   取数失败（loading 降沿/离底）解锁可再触；`pageContent` 仍必传（拉尽判定唯一源）；
 *   `rowKey` = 行唯一键字段名，infinite 必传：累积按 key 对齐（同页重算/编辑重拉就地刷新），
 *   勾选/高亮身份也走 key（Vuetify itemValue 显式化，修默认 'value' 字段缺失致勾一全勾的存量 bug）
 * - 加载指示（2026-12-24 用户定稿统一）：各选择模式与触底续拉一律是表头上缘的一条线形进度
 *   （自绘 v-progress-linear，见「加载进度」段；不把 loading 传给 v-data-table——那会让每次
 *   loading 切换整表重渲染），加载中单元格压暗沿用 Vuetify 口径，拉尽后静默
 */
interface ColDef {
  title: string
  key: string
  headerType: 'text' | 'switch' | 'multiValue' | 'custom' | 'action'
  headerClass?: string
  align?: 'start' | 'center' | 'end'
  sortable?: boolean
  /** 列级/行级禁用（禁用态而非隐藏；switch 单元格禁用时不写回、不抛 switch-change） */
  headerDisabled?: boolean | ((row: unknown) => boolean)
  /** 操作列逐行禁用谓词 + 禁用态悬停提示 */
  actionDisabled?: (row: unknown, action: FvTableAction) => boolean
  actionDisabledHint?: string
  actions: FvTableAction[]
  /** more 动作的下拉菜单项（actions 含 more 时必填，守卫见 collectColumns） */
  moreMenu?: FvTableMenuItem[]
  customSlot?: (args: { item: unknown }) => VNode[]
}

const ACTION_META = {
  edit: { icon: 'fas fa-pen', color: 'primary', label: 'common.edit' },
  delete: { icon: 'fas fa-trash', color: 'error', label: 'common.delete' },
  view: { icon: 'fas fa-eye', color: 'info', label: 'common.view' },
  // more：「…」下拉菜单入口，无主题色——图标走全局同款次要图标色（.fv-table__more-icon，--vui-text-secondary）
  more: { icon: 'fas fa-ellipsis-h', label: 'common.more' },
} as const
type FvTableAction = keyof typeof ACTION_META

const props = withDefaults(
  defineProps<{
    data: Row[]
    loading?: boolean
    /** 服务端分页信息；不传 = 无分页（隐藏分页区） */
    pageContent?: { total: number; totalPage: number; pageIndex: number; pageSize: number } | null
    pageSizeOptions?: number[]
    /** 新增回调：返回新行则回显首行；提供即显示右上角 FvNewButton */
    insert?: () => Promise<Row | null | undefined> | Row | null | undefined
    /** 刷新钮开关（2026-10-27）：true = 工具行左上角显示刷新图标钮，点击抛 @refresh；缺省不显示 */
    refresh?: boolean
    /** 选择模式：single = 行选中高亮；multiple = 第一列复选框 */
    selectMode?: 'single' | 'multiple'
    /** 触底自动加载下一页（2026-12-15 定稿）：与分页条互斥；pageContent 必传（拉尽判定源） */
    infinite?: boolean
    /** 拉尽尾行开关（2026-12-16）：infinite 且有行且无下一页时，tbody 末尾渲染浅灰文字条「搜索完毕」
        （一行文字 24px；横向溢出时文字吸滚动区左缘、底部留 12px 滚动条通道，2026-12-24 用户定稿重做）。
        默认关——性能报告两游标视图已有页面级同款文本（并行会话未提交改动），开启方显式传 true，
        届时页面级文本应摘除保单一事实源 */
    endHint?: boolean
    /** 行唯一键字段名（2026-12-15 定稿）：infinite 模式必传——累积/勾选/高亮按 key 对齐，
        消费方 computed 重算产出的同内容新引用不再冲掉选中与分页；非 infinite 可选（勾选按 key） */
    rowKey?: string
  }>(),
  {
    loading: false,
    pageContent: null,
    pageSizeOptions: () => [10, 20, 50, 100],
    insert: undefined,
    refresh: false,
    selectMode: 'single', // 默认单选（用户定稿 2026-10-15）
    infinite: false,
    endHint: false,
  },
)

const pageIndex = defineModel<number>('pageIndex', { default: 1 })
const pageSize = defineModel<number>('pageSize', { default: 10 })
/** 选中结果：single → Row | null；multiple → Row[] */
const selected = defineModel<Row | Row[] | null>('selected', { default: null })

const emit = defineEmits<{
  edit: [item: Row]
  delete: [item: Row]
  view: [item: Row]
  inserted: [item: Row]
  /** 刷新钮点击（refresh=true 时）：取数/回显由调用方定义 */
  refresh: []
  'switch-change': [payload: { item: Row; key: string; value: boolean }]
  /** more 下拉菜单项点击：key = FvTableHeader moreMenu 项的 key */
  'more-select': [payload: { item: Row; key: string }]
}>()

const { t } = useI18n()
const slots = useSlots()

/** 插槽 vnode 的 props 保留模板原名（kebab-case），组件挂载才会驼峰化——两种拼写都要读 */
function rawProp(p: Record<string, unknown>, camel: string): unknown {
  if (p[camel] !== undefined) return p[camel]
  const kebab = camel.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
  return p[kebab]
}

/** 运行时守卫（同 openInteractiveDialog 口径）：含 more 的操作列必须设置下拉菜单，
    未配 moreMenu 报错并摘除 more 按钮（只报一次，防列重算刷屏） */
let moreGuardFired = false
function guardActions(actions: FvTableAction[], moreMenu: FvTableMenuItem[] | undefined): FvTableAction[] {
  if (!actions.includes('more') || moreMenu?.length) return actions
  if (!moreGuardFired) {
    moreGuardFired = true
    console.error('[FvTable] actions 含 "more" 的操作列必须配置 moreMenu 下拉菜单——more 按钮已摘除')
  }
  return actions.filter((a) => a !== 'more')
}

/** 收集 FvTableHeader 声明 → 列定义（2026-12-15：展开 v-for Fragment——动态列 FvTableHeader 支持；
    2026-12-16 递归展开——`<template v-for>` 内再挂 v-if/v-else-if 链时编译产物是嵌套 Fragment，
    单层 flatMap 漏收全部条件列，模块 1 结果表实爆） */
function flattenHeaderVnodes(vnodes: VNode[]): VNode[] {
  return vnodes.flatMap((v) =>
    v.type === Fragment && Array.isArray(v.children) ? flattenHeaderVnodes(v.children as VNode[]) : [v],
  )
}

const columns = computed<ColDef[]>(() => {
  const vnodes = flattenHeaderVnodes(slots.default?.() ?? [])
  return vnodes
    .filter((v): v is VNode & { props: Record<string, unknown> } => v.type === FvTableHeader && !!v.props)
    .map((v) => {
      const p = v.props
      const headerType = (rawProp(p, 'headerType') as ColDef['headerType']) ?? 'text'
      const children = v.children as { default?: (args: { item: unknown }) => VNode[] } | undefined
      return {
        title: (rawProp(p, 'title') as string) ?? (headerType === 'action' ? t('common.operation') : ''),
        key: headerType === 'action' ? '__actions' : ((rawProp(p, 'dataKey') as string) ?? ''),
        headerType,
        headerClass: rawProp(p, 'headerClass') as string | undefined,
        align: (rawProp(p, 'align') as ColDef['align']) ?? (headerType === 'action' ? 'end' : undefined),
        // sort 参数（仅 text 列）：点击表头 正序 → 倒序 → 恢复原始顺序（v-data-table 原生三态，箭头自带）。
        // 模板无值属性（<FvTableHeader sort />）在 vnode props 里是空字符串，需归一为 boolean
        sortable:
          headerType === 'text'
            ? ['', true].includes(rawProp(p, 'sort') as string | boolean)
            : false,
        headerDisabled: rawProp(p, 'headerDisabled') as ColDef['headerDisabled'],
        actionDisabled: rawProp(p, 'actionDisabled') as ColDef['actionDisabled'],
        actionDisabledHint: rawProp(p, 'actionDisabledHint') as string | undefined,
        actions: guardActions(
          (rawProp(p, 'actions') as FvTableAction[] ?? []).filter((a) => a in ACTION_META),
          rawProp(p, 'moreMenu') as FvTableMenuItem[] | undefined,
        ),
        moreMenu: rawProp(p, 'moreMenu') as FvTableMenuItem[] | undefined,
        customSlot: typeof children?.default === 'function' ? children.default : undefined,
      }
    })
    .filter((c) => c.headerType === 'action' || c.key)
})

/** 是否存在操作列（操作列固定与自绘横轨让位的判定源） */
const hasActionsColumn = computed(() => columns.value.some((c) => c.headerType === 'action'))

/** 多选选择列的列键（2026-12-24）：选择渲染由本组件自管（FvTableSelectCell），
    不走 Vuetify 的保留列 data-table-select——其行渲染会逐行读 Vuetify 选择模型，勾一下全表重渲染 */
const SELECT_KEY = '__select'
/** 选择列格：表头/表体同一组 props，保证两侧列宽与对齐一致（样式见样式段） */
const SELECT_CELL = { class: 'fv-table__select-cell' }

const tableHeaders = computed(() => [
  ...(props.selectMode === 'multiple'
    ? [{ title: '', key: SELECT_KEY, sortable: false, align: 'center' as const, headerProps: SELECT_CELL, cellProps: SELECT_CELL }]
    : []),
  ...columns.value.map((c) => ({
    title: c.title,
    key: c.key,
    align: c.align,
    sortable: c.sortable,
    // v4 原生列固定：fixed 布尔=true→'start'（贴左！），字符串 'end' 才打 .v-data-table-column--fixed-end
    // 贴右缘（2026-10-18 实测 VDataTableColumn.js 修正）；操作列样式一律瞄准原生 fixed 类（headers[].class 不透传）
    fixed: c.headerType === 'action' ? ('end' as const) : undefined,
  })),
])

/** 首列键：行高亮标记挂在每行首格（见模板 item 插槽） */
const firstColKey = computed(() => columns.value[0]?.key)

/** custom 列渲染桥：把 FvTableHeader 的 default 插槽内容画进单元格 */
const CustomCell = (p: { renderer: (args: { item: unknown }) => VNode[]; item: unknown }) =>
  p.renderer({ item: p.item })

/* ===== 选择 ===== */
const selectedRow = computed<Row | null>(() =>
  props.selectMode === 'single' && selected.value && !Array.isArray(selected.value) ? selected.value : null,
)

/** 已勾选行（multiple）= v-model:selected 的数组形态 */
const multiSelected = computed<Row[]>(() =>
  props.selectMode === 'multiple' && Array.isArray(selected.value) ? selected.value : [],
)

/** 行身份：rowKey 给出=按 key 值（消费方 computed 每轮产出引用全新但内容稳定的行，
    引用比对会全链路断裂）；未给=退回对象引用（存量语义）。itemValue 供 VDataTable 作行 key
    （infinite 累积/编辑重拉靠它对齐行 DOM 就地刷新，而非重建） */
const keyOf = (row: unknown): unknown => (props.rowKey ? (row as Record<string, unknown>)?.[props.rowKey] : row)

/** 行等价判定（key 优先，引用兜底） */
const sameRow = (a: unknown, b: unknown): boolean =>
  props.rowKey ? keyOf(a) === keyOf(b) && keyOf(a) !== undefined : a === b

/** 勾选身份 = 行身份；无 rowKey 时取原始对象——同一行的 reactive 代理与原对象须判为同一行 */
const identOf = (row: unknown): unknown => (props.rowKey ? keyOf(row) : toRaw(row))

const itemValue = (row: unknown) => keyOf(row)

/** 勾选身份索引（响应式 Set，逐键跟踪）：勾选框各自 has(key)——勾选变化只触发受影响的那一个，
    不随行数线性重算（3000 行实测省去每次约 150ms）。与 v-model:selected 同步：源数组一变
    （含消费方原地 push/splice）即对账；源 getter 读遍数组，下标/长度/各行 key 均入依赖 */
const checkedKeys = reactive(new Set<unknown>())
watch(
  () => multiSelected.value.map(identOf),
  (ids) => syncKeys(checkedKeys, ids),
  { flush: 'sync', immediate: true },
)

function isRowChecked(row: unknown): boolean {
  // rowKey 给出但该行无 key：无从对齐，按未勾选（同 sameRow 的 undefined 守卫）
  if (props.rowKey && keyOf(row) === undefined) return false
  return checkedKeys.has(identOf(row))
}

/** 索引集合对账：只增删差异键（逐键触发，不清空重建） */
function syncKeys(set: Set<unknown>, ids: unknown[]): void {
  const next = new Set(ids)
  const stale = [...set].filter((k) => !next.has(k))
  for (const k of stale) set.delete(k)
  for (const k of next) if (!set.has(k)) set.add(k)
}

/** 勾选集合写入：rows 全部置为 checked；原勾选顺序保留、新增行追加；无变化不回流 */
function setRowsChecked(rows: Row[], checked: boolean): void {
  const cur = multiSelected.value
  const prev = new Set(cur.map(identOf))
  const next = new Set(prev)
  for (const r of rows) {
    if (checked) next.add(identOf(r))
    else next.delete(identOf(r))
  }
  if (next.size === prev.size) return
  const added: Row[] = []
  const seen = new Set<unknown>()
  for (const r of rows) {
    const id = identOf(r)
    if (checked && !prev.has(id) && !seen.has(id)) {
      seen.add(id)
      added.push(r)
    }
  }
  selected.value = [...cur.filter((r) => next.has(identOf(r))), ...added]
}

function toggleRow(row: unknown): void {
  setRowsChecked([row as Row], !isRowChecked(row))
}

/** 表头全选态：表内全部行已勾选（无行 = false）；三态的半选 = 有任意勾选但表内未全选。
    先比长度再逐行判——勾选数不足时 O(1) 返回，不遍历全表 */
const allRowsChecked = computed(() => {
  const rows = display.value
  return rows.length > 0 && multiSelected.value.length >= rows.length && rows.every(isRowChecked)
})
const someRowsChecked = computed(() => multiSelected.value.length > 0)

function toggleAllRows(): void {
  setRowsChecked(display.value as Row[], !allRowsChecked.value)
}

/** 选择上下文：表头全选/行勾选框（FvTableSelectCell）经它读选中态并回流 */
const selection: FvTableSelection = {
  isSelected: isRowChecked,
  toggle: toggleRow,
  toggleAll: toggleAllRows,
  allSelected: allRowsChecked,
  someSelected: someRowsChecked,
}

/** 多选的「选中行」（2026-12-24 用户定稿）：多选下除勾选外另有单行高亮——配色同单选、全表至多一行。
 *  经 v-model:active 回流（同日加）：页面可跟随「当前选中行」启用/禁用按钮（如模块 1 Rule Log） */
const multiActive = defineModel<Row | null>('active', { default: null })

/** 当前高亮行：single = 选中行本身；multiple = multiActive */
const highlighted = computed<Row | null>(() =>
  props.selectMode === 'single' ? selectedRow.value : multiActive.value,
)

/** 行高亮索引（响应式 Set，至多一键）：RowActiveMark 各自 has(key)，高亮行变化只触发旧行/新行两个标记 */
const activeKeys = reactive(new Set<unknown>())
watch(
  () => {
    const h = highlighted.value
    return h === null ? [] : [identOf(h)]
  },
  (ids) => syncKeys(activeKeys, ids),
  { flush: 'sync', immediate: true },
)

/** 行高亮标记（无渲染，每行首格挂一个；2026-12-24）：高亮类直接落 <tr> 的 classList。
    不走 rowProps——它在 VDataTableRows 的渲染里被逐行调用，一旦读响应式选中态，每次选中/取消
    都重渲染全部行（5000 行实测约 3s）。标记只依赖 activeKeys.has(本行 key)：高亮行变化只动
    「旧行/新行」两个 <tr>；行重建时新标记挂载即按当前态补类，故类与高亮态恒一致 */
const RowActiveMark = defineComponent({
  props: { row: { type: null, required: true } },
  setup(props) {
    const inst = getCurrentInstance()
    let tr: HTMLElement | null = null
    const on = computed(() => activeKeys.has(identOf(props.row)))
    const apply = (v: boolean) => tr?.classList.toggle('fv-row--selected', v)
    onMounted(() => {
      // 渲染为 null → 子树锚点是注释节点，其所在单元格即行
      tr = (inst?.subTree.el as Node | null)?.parentElement?.closest('tr') ?? null
      apply(on.value)
    })
    watch(on, apply)
    // 标记卸载即摘类（首列变更时旧标记卸、新标记挂载后按当前态重补）
    onBeforeUnmount(() => apply(false))
    return () => null
  },
})

/** 已选行数（2026-12-24 用户定稿）：多选模式表格内左下角恒显「已选 N 行」——行数提示归表格自管，
    页面不再各自在底栏写一句。独立响应式作用域（同勾选框/行高亮的口径）：选中变化只重渲染这一句，
    选择态不进本组件模板，外壳与表格子树都不动 */
const SelectedCount = defineComponent({
  name: 'FvTableSelectedCount',
  setup() {
    const { t } = useI18n()
    return () =>
      h('span', { class: 'text-body-2 text-medium-emphasis' }, t('common.selectedCount', { n: multiSelected.value.length }))
  },
})

/** 行点击：single = 选中/再点取消；multiple（2026-12-24 用户定稿）= 行选中高亮——
    未勾选则勾上、已勾选不取消；再点已高亮行 = 取消选中，已勾选的保持不动 */
function onRowClick(_event: unknown, row: { item: Row }) {
  if (props.selectMode === 'multiple') {
    const r = row.item
    const active = multiActive.value !== null && sameRow(multiActive.value, r)
    multiActive.value = active ? null : r
    if (!active) setRowsChecked([r], true)
    return
  }
  selected.value = sameRow(selectedRow.value, row.item) ? null : row.item
}

/** 单元格禁用解析：headerDisabled 传布尔=整列、传谓词=逐行 */
function cellDisabled(col: ColDef, item: unknown): boolean {
  return typeof col.headerDisabled === 'function' ? col.headerDisabled(item) : !!col.headerDisabled
}

/** 操作列逐行禁用 */
function isActionDisabled(col: ColDef, item: unknown, a: FvTableAction): boolean {
  return !!col.actionDisabled?.(item, a)
}

/** more 菜单项禁用解析：布尔=整列禁、谓词=逐行禁（同 headerDisabled 口径） */
function isMenuItemDisabled(mi: FvTableMenuItem, item: unknown): boolean {
  return typeof mi.disabled === 'function' ? mi.disabled(item) : !!mi.disabled
}

/** more 菜单项 → FvMenuList 声明式（2026-11-10 收敛批）：disabled 逐行解析为布尔 */
function moreMenuItems(col: ColDef, item: Row): FvMenuListItem[] {
  return (col.moreMenu ?? []).map((mi) => ({
    key: mi.key,
    label: mi.label,
    icon: mi.icon,
    color: mi.color,
    disabled: isMenuItemDisabled(mi, item),
  }))
}

/* ===== 无限滚动状态（2026-12-15 定稿）：fetching = 触底续页在飞防重入锁（触底置位，
   数据回源/失败降沿/离底三处解锁）；loadedPages = display 已累积页数——append/replace 分流
   判源：data 变化时 pageIndex > loadedPages 即为「下一页回源数据」→ 累积，否则是新查询/刷新/
   编辑重拉 → 整体替换 ===== */
const fetching = ref(false)
const loadedPages = ref(1)
/** 铺满复查轮询计数（复位点在 data watch；消费点见 checkInfiniteFill）：布局落定时刻不定
    （字体/遮罩/首帧高度链逐级撑开），有界轮询直到几何可用——真浏览器首检即过时永不重轮 */
let fillRetryN = 0
let fillRetryTimer: number | undefined

/** 运行时守卫（同 more 口径，只报一次）：infinite 有数据却缺 pageContent，拉尽无从判定 */
let infiniteGuardFired = false
let rowKeyWarnFired = false

/* ===== 数据展示（insert 回显：本地副本，data 变更即重置） ===== */
const display = ref<Row[]>([...props.data])
/** 回流数据并入 display（2026-12-15 定稿）：rowKey 存在=按 key 对齐——已有 key 就地更新、
    新 key 追加尾部（computed 重算的同内容新引用不再翻倍/冲行）；无 rowKey=引用去重追加。
    并入后把 selected 重映射到当前引用——业务侧拿到的行对象恒为表内最新（switch 写回同体） */
function mergeIncoming(d: Row[]): Row[] {
  const acc = [...(display.value as Row[])]
  if (props.rowKey) {
    const idx = new Map<unknown, number>()
    acc.forEach((r, i) => idx.set(keyOf(r), i))
    for (const r of d) {
      const k = keyOf(r)
      const i = idx.get(k)
      if (i !== undefined) acc[i] = r
      else { idx.set(k, acc.length); acc.push(r) }
    }
  } else {
    for (const r of d) if (!acc.includes(r)) acc.push(r)
  }
  if (Array.isArray(selected.value)) {
    selected.value = selected.value.map((r) => (acc.find((x) => sameRow(x, r)) ?? r) as Row) as Row[]
  } else if (selected.value !== null && selected.value !== undefined) {
    const cur = selected.value as Row
    selected.value = (acc.find((x) => sameRow(x, cur)) ?? cur) as Row
  }
  return acc
}
watch(
  () => props.data,
  (d) => {
    // infinite 累积分支（2026-12-15 实测定稿）：
    // ① pageIndex > 已累积页数 = 触底翻页回源 → mergeIncoming 并入（rowKey 按 key 对齐；
    //    无 key 引用去重），append 不是数据刷新、不清选中——高亮/勾选天然延续；
    // ② pageIndex == 已累积页数且 >1 = 同页二次回流（消费方 computed 重算/i18n 合词条后
    //    重评/编辑重拉当前页）→ rowKey 在=就地对齐刷新内容，无 key=忽略（引用语义无从区分
    //    churn 与真刷新）；真「整表刷新」应由调用方回第 1 页触发替换分支（现有视图 search 已如此）
    fillRetryN = 0
    if (props.infinite && pageIndex.value > loadedPages.value) {
      display.value = mergeIncoming(d)
      loadedPages.value = pageIndex.value
      fetching.value = false
      return
    }
    if (props.infinite && pageIndex.value === loadedPages.value && loadedPages.value > 1) {
      if (props.rowKey) display.value = mergeIncoming(d)
      return
    }
    // 替换分支：新查询/刷新/编辑重拉（含回第 1 页），丢弃累积回到单页语义
    if (props.infinite && d.length && !props.pageContent && !infiniteGuardFired) {
      infiniteGuardFired = true
      console.error('[FvTable] infinite 模式必须传 pageContent（下一页/拉尽判定的唯一源）——触底自动加载已停用')
    }
    if (props.infinite && d.length && !props.rowKey && !rowKeyWarnFired) {
      rowKeyWarnFired = true
      console.warn('[FvTable] infinite 模式建议传 rowKey：消费方 computed 重算会让同页回流产出全新引用，无 key 时累积/选中仅按引用兜底，翻页竞态下可能错位')
    }
    loadedPages.value = pageIndex.value
    fetching.value = false
    display.value = [...d]
    // 行高亮：数据不论因何刷新（分页/再查询/落库重拉……）都清除（用户定稿 2026-10-16）——
    // single 即清除选中；multiple 清除单行选中高亮，已勾选的保留（跨页批量操作语义）
    if (props.selectMode === 'single' && selected.value !== null) selected.value = null
    multiActive.value = null
  },
  { immediate: true },
)


async function onInsert() {
  const row = await props.insert?.()
  if (row) {
    display.value = [row as Row, ...(display.value as Row[])]
    emit('inserted', row as Row)
  }
}

/* ===== 分页 ===== */
const paged = computed(() => !!props.pageContent)
const totalCount = computed(() => props.pageContent?.total ?? 0)
const totalPage = computed(() => props.pageContent?.totalPage ?? 1)

/** 页码窗口：最多 10 个，居中滑动并夹在 [1, totalPage] */
const pages = computed(() => {
  const size = Math.min(10, totalPage.value)
  const start = Math.min(Math.max(1, pageIndex.value - Math.floor(size / 2)), totalPage.value - size + 1)
  return Array.from({ length: size }, (_, i) => start + i)
})

function go(page: number) {
  pageIndex.value = Math.min(Math.max(1, page), totalPage.value)
}

function onPageSize(size: number) {
  pageSize.value = size
  pageIndex.value = 1
}

const sizeOptions = computed(() =>
  props.pageSizeOptions.map((n) => ({ value: n, title: t('common.perPage', { n }) })),
)

/* ===== 表格区滚动监听（2026-10-21 浮动双轨改版）：滚动即同步两条自绘浮轨几何。
   原「滚动中开原生竖轨 5s 自动隐藏」与「贴底摘末行边框」两类布局副作用机制全部废除
   （前者占列宽、后者 scrollHeight±1px 振荡=跳动根因）；边界回弹由 overscroll-behavior:none 抑制 ===== */
const rootRef = ref<HTMLElement>()
let wrapperEl: HTMLElement | null = null

/** 滚动容器出口（2026-12-16）：功能 2 双表横向滚动同步用——页面拿 wrapper 元素自挂 scroll 监听，
    只同步 scrollLeft（纵向各滚各的）；内部 wrapperEl 由 syncWrapperRef 自愈刷新，getter 恒取最新 */
defineExpose({ getScrollEl: (): HTMLElement | null => wrapperEl ?? rootRef.value?.querySelector('.v-table__wrapper') ?? null })

let lastScrollLeft = 0
function onWrapperScroll() {
  syncWrapperRef()
  syncXBar()
  syncYBar()
  // 仅横向位移变化才加宽横轨（纯纵滚不误触）
  if (wrapperEl && wrapperEl.scrollLeft !== lastScrollLeft) {
    lastScrollLeft = wrapperEl.scrollLeft
    armXBarWide()
  }
  // infinite（2026-12-15）：贴底续页；离底解锁防重入锁（失败页滚开再回底=自然重试）
  if (props.infinite && wrapperEl) {
    if (wrapperEl.scrollTop + wrapperEl.clientHeight >= wrapperEl.scrollHeight - INFINITE_BOTTOM_GAP) triggerLoadMore()
    else fetching.value = false
  }
}

/* ===== 自绘横向滚动条（2026-10-18 定稿）：原生横轨画在滚动容器边缘，横向滚动时从 sticky 右缘
   操作列下方穿过、观感"切进"操作列；改为自绘一条：溢出时常驻，**右端按操作列宽度让位**
   （滚动条永不出现在操作列下），拇指拖拽与 wrapper.scrollLeft 双向同步，轨点击跳位。
   原生横轨收槽（::-webkit-scrollbar height:0）；竖轨亦自绘常驻，闲置淡出机制见纵轨节 */
const xBar = reactive({ visible: false, inset: 0, lead: 0, thumbW: 0, left: 0, viewW: 0 })
const xbarTrack = ref<HTMLElement>()
let xResizeObs: ResizeObserver | undefined

/* 横轨加宽（用户定稿 2026-10-21）：拇指默认厚 4px；悬浮或横滚进行中加宽到 6px，
   停止滚动 3s 自动回落（纵轨不受此影响，维持 6px + 停滚 3s 淡出） */
const xBarWide = ref(false)
let xBarWideTimer: number | undefined
function armXBarWide() {
  xBarWide.value = true
  window.clearTimeout(xBarWideTimer)
  xBarWideTimer = window.setTimeout(() => { xBarWide.value = false }, 3000)
}

function syncXBar() {
  const w = wrapperEl ?? (rootRef.value?.querySelector('.v-table__wrapper') as HTMLElement | null)
  if (!w) return
  const max = w.scrollWidth - w.clientWidth
  xBar.visible = max > 1
  if (!xBar.visible) return
  // 固定列实测宽：声明了操作列（fv-table--has-actions）则末列即固定列（2026-10-18 实测 v4 fixed:'end'
  // 的类落在该列上，二者同一元素）；无操作列不查。**不得改回「全子树按类名找」**——类不存在时
  // querySelector 扫完整表（5000 行实测 3.6ms/次，逐滚动事件即逐帧卡顿源，2026-12-24）
  const sticky = (hasActionsColumn.value ? w.querySelector('thead > tr > th:last-child') : null) as HTMLElement | null
  xBar.inset = sticky?.offsetWidth ?? 0
  // 左固定选择列实测宽（2026-12-24）：多选时首列即选择列，横轨左端同样让位——滚动条不出现在固定列下
  const lead = (props.selectMode === 'multiple' ? w.querySelector('thead > tr > th:first-child') : null) as HTMLElement | null
  xBar.lead = lead?.offsetWidth ?? 0
  // v-show 首帧轨未展开（clientWidth=0）→ 用 wrapper 可用宽兜底
  const trackW = xbarTrack.value?.clientWidth || Math.max(w.clientWidth - xBar.inset - xBar.lead, 24)
  xBar.thumbW = Math.max(28, Math.round(trackW * Math.min(1, w.clientWidth / w.scrollWidth)))
  xBar.left = Math.round((w.scrollLeft / max) * Math.max(trackW - xBar.thumbW, 0))
}

/** 拇指左缘 → scrollLeft（含夹取） */
function scrollByThumbLeft(left: number) {
  const w = wrapperEl
  const trackW = xbarTrack.value?.clientWidth ?? 0
  if (!w || trackW <= 0) return
  const range = Math.max(trackW - xBar.thumbW, 1)
  w.scrollLeft = (Math.min(Math.max(left, 0), range) / range) * (w.scrollWidth - w.clientWidth)
}

function onXTrackDown(e: PointerEvent) {
  armXBarWide()
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  scrollByThumbLeft(e.clientX - rect.left - xBar.thumbW / 2)
}

function onXThumbDown(e: PointerEvent) {
  e.stopPropagation()
  armXBarWide()
  const startX = e.clientX
  const startLeft = xBar.left
  const move = (ev: PointerEvent) => scrollByThumbLeft(startLeft + ev.clientX - startX)
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

/* ===== 自绘纵向浮轨（2026-10-21 浮动改版）：原生竖轨永久收槽（含旧"滚动中开 8px"机制——
   占列宽致抖动），改自绘悬浮条：贴容器右缘、起于表头之下（top=thead 高+2，不压表头区），
   底端恒贴容器底缘 2px（横轨右缘止于 right:8+让位、纵轨占 right:2..8——相邻不相交，无需让位；
   旧 xBar.visible 时让 14px 致用户页纵轨短一截，2026-10-21 废）；
   拇指与 wrapper.scrollTop 双向同步，轨点击跳位。
   闲置淡出（用户定稿 2026-10-21）：任何滚动即复显并重置计时，停止滚动 3s 后淡出并关闭命中 ===== */
const yBar = reactive({ visible: false, top: 2, thumbH: 0, offset: 0 })
const ybarTrack = ref<HTMLElement>()
const ybarIdle = ref(false)
let ybarHideTimer: number | undefined

/** 复显纵轨并重置 3s 闲置淡出计时 */
function armYbarIdle() {
  ybarIdle.value = false
  window.clearTimeout(ybarHideTimer)
  ybarHideTimer = window.setTimeout(() => { ybarIdle.value = true }, 3000)
}

function syncYBar() {
  const w = wrapperEl ?? (rootRef.value?.querySelector('.v-table__wrapper') as HTMLElement | null)
  if (!w) return
  const max = w.scrollHeight - w.clientHeight
  yBar.visible = max > 1
  if (!yBar.visible) return
  const thead = w.querySelector('thead') as HTMLElement | null
  yBar.top = (thead?.offsetHeight ?? 0) + 2
  // v-show 首帧轨未展开 → 以视口高兜底（底缘恒 2px，与 CSS bottom 对齐）
  const trackH = ybarTrack.value?.clientHeight || Math.max(w.clientHeight - yBar.top - 2, 24)
  yBar.thumbH = Math.max(28, Math.round(trackH * Math.min(1, w.clientHeight / w.scrollHeight)))
  yBar.offset = Math.round((w.scrollTop / max) * Math.max(trackH - yBar.thumbH, 0))
  // 凡几何同步（滚动/尺寸变化/数据刷新）皆复显并重置淡出计时——滚动条"活动即现身"
  armYbarIdle()
}

/** 拇指上缘 → scrollTop（含夹取） */
function scrollByThumbTop(offset: number) {
  const w = wrapperEl
  const trackH = ybarTrack.value?.clientHeight ?? 0
  if (!w || trackH <= 0) return
  const range = Math.max(trackH - yBar.thumbH, 1)
  w.scrollTop = (Math.min(Math.max(offset, 0), range) / range) * (w.scrollHeight - w.clientHeight)
}

function onYTrackDown(e: PointerEvent) {
  armYbarIdle()
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  scrollByThumbTop(e.clientY - rect.top - yBar.thumbH / 2)
}

function onYThumbDown(e: PointerEvent) {
  e.stopPropagation()
  armYbarIdle()
  const startY = e.clientY
  const startOffset = yBar.offset
  const move = (ev: PointerEvent) => scrollByThumbTop(startOffset + ev.clientY - startY)
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function syncWrapperRef() {
  const root = rootRef.value
  if (!root) return
  const w = root.querySelector('.v-table__wrapper') as HTMLElement | null
  if (w !== wrapperEl) {
    wrapperEl?.removeEventListener('scroll', onWrapperScroll)
    wrapperEl = w
    w?.addEventListener('scroll', onWrapperScroll, { passive: true })
    // RO 随 wrapper 换挂（2026-12-15 infinite 兜底）：挂载首帧 wrapper 可能还不存在
    // （页面取数遮罩等），一次性 onMounted 建观察会漏 → 新 wrapper 出现即改挂
    xResizeObs?.disconnect()
    if (w) {
      xResizeObs = xResizeObs ?? new ResizeObserver(() => {
        // 容器尺寸变化（窗口缩放/布局过渡落定）→ 重算双浮轨几何；infinite 补铺满复查——
        // 首帧 nextTick 可能落在布局过渡中（ch 暂小=假溢出），RO 在落定后兜底重判
        // 可视宽度同时记下（拉尽尾行文字条的宽度，见 .fv-table__end-hint-text）
        xBar.viewW = w.clientWidth
        syncXBar()
        syncYBar()
        checkInfiniteFill()
      })
      xResizeObs.observe(w)
    }
  }
}

/* ===== 触底翻页（2026-12-15 定稿）：阈值与失败自愈参照 RuleLogDialog 触底续拉范式 ===== */
/** 距底多少像素算「触底」——RuleLogDialog 同款 48px 档 */
const INFINITE_BOTTOM_GAP = 48

/** VDataTable 的 body.append 插槽名（拉尽尾行用）：名字带点号，模板里经动态插槽名引用——
 *  直接写 `#body.append` 编译结果相同，但会被 eslint vue/valid-v-slot 把 .append 当修饰符误报 */
const END_HINT_SLOT = 'body.append'

/** 还有下一页：pageContent 缺失即无从判定（不触发，守卫报错见 data watch） */
const infiniteHasMore = computed(() => !!props.pageContent && pageIndex.value < totalPage.value)

/* ===== v-memo 依赖（2026-12-24）：表头 / 列 / 数据 / 选择模式 + 下面的 endHintShown = 影响 v-data-table 渲染的
   全部输入。本组件其余状态（自绘滚动条逐帧几何、fetching、勾选回流、loading……）变了只重渲染外壳，
   表格子树整体跳过。模板里给 v-data-table 新增任何依赖本组件状态的绑定，必须同步加进 memo 数组，
   否则该绑定不会更新 ===== */
/** 拉尽尾行是否渲染 */
const endHintShown = computed(() => props.infinite && props.endHint && display.value.length > 0 && !infiniteHasMore.value)

function triggerLoadMore() {
  if (!props.infinite || props.loading || fetching.value || !infiniteHasMore.value) return
  fetching.value = true
  go(pageIndex.value + 1)
}

/** 首屏/末页不足一屏自动续拉：无滚动条 = 无触底动作，逐页续到内容铺满视口或拉尽。
    首检可能落在布局过渡中（wrapper ch 暂小=假溢出误判），300ms 有界轮询复查兜底——
    RO 在隐藏 webview（IAB）里连 observe 初始回调都被压制，渲染管线回调不可依赖，用定时器 */
const FILL_RETRY_MAX = 5
function checkInfiniteFill() {
  const w = wrapperEl
  if (!props.infinite || !w) return
  if (w.scrollHeight - w.clientHeight > 2) {
    if (fillRetryN < FILL_RETRY_MAX) {
      fillRetryN++
      window.clearTimeout(fillRetryTimer)
      fillRetryTimer = window.setTimeout(() => { fillRetryTimer = undefined; checkInfiniteFill() }, 300)
    }
    return
  }
  triggerLoadMore()
}

/** 取数失败自愈：loading 高→低时若数据未回源（锁仍在）解锁，下次触底可重试；
    数据正常回源时 data watch 已先行清锁，此处只兜失败/空回流路径 */
watch(
  () => props.loading,
  (v, old) => {
    if (!v && old) fetching.value = false
  },
)

onMounted(() => {
  syncWrapperRef()
  syncXBar()
  syncYBar()
})
watch([() => props.data, pageIndex, pageSize], () =>
  void nextTick(() => {
    syncWrapperRef()
    syncXBar()
    syncYBar()
    checkInfiniteFill()
  }),
)
// actions 增减会改变固定列宽 → 让位宽度重算；表头高度入纵轨 top 亦需重测
watch(columns, () => void nextTick(() => {
  syncXBar()
  syncYBar()
}))
onBeforeUnmount(() => {
  wrapperEl?.removeEventListener('scroll', onWrapperScroll)
  xResizeObs?.disconnect()
  window.clearTimeout(ybarHideTimer)
  window.clearTimeout(xBarWideTimer)
  window.clearTimeout(fillRetryTimer)
})
</script>

<template>
  <div
    ref="rootRef"
    class="fv-table"
    :class="{ 'fv-table--has-actions': hasActionsColumn, 'fv-table--x-overflow': xBar.visible, 'fv-table--loading': loading }"
    :style="{ '--fv-table-view-w': xBar.viewW ? xBar.viewW + 'px' : undefined }"
  >
    <!-- 工具行：刷新钮左上角（refresh=true）/ FvNewButton 右上角（insert 回调存在） -->
    <div v-if="refresh || insert" class="fv-table__toolbar">
      <FvRefreshButton v-if="refresh" :loading="loading" @click="emit('refresh')" />
      <FvNewButton v-if="insert" class="fv-table__new" :label="t('common.add')" @click="onInsert" />
    </div>

    <!-- 浮动滚动轨层（2026-10-21）：横/纵自绘条以绝对定位悬浮于滚动区之上，
         不再侵占布局（旧横轨占 10px+8 边距在流内、原生竖轨滚动中开 8px 挤列宽一并废除） -->
    <div class="fv-table__scroll">
    <!-- v-memo（2026-12-24）：依赖见脚本 memo 段——外壳状态（滚动条几何等）变化不更新表格子树 -->
    <v-data-table
      v-memo="[tableHeaders, columns, display, selectMode, endHintShown]"
      :headers="tableHeaders"
      :items="display"
      :items-per-page="-1"
      hide-default-footer
      density="comfortable"
      class="vui-table--comfortable fv-table__vp"
      no-data-text=""
      sort-asc-icon="fas fa-chevron-up"
      sort-desc-icon="fas fa-chevron-down"
      :return-object="true"
      :item-value="itemValue"
      @click:row="onRowClick"
    >
      <!-- 多选选择列（2026-12-24）：表头全选 / 行勾选同一 FvTableSelectCell——同款外观；
           选中态在其内部各自读取，勾选变化不经本表重渲染 -->
      <template v-if="selectMode === 'multiple'" #[`header.${SELECT_KEY}`]>
        <FvTableSelectCell :selection="selection" />
      </template>
      <template v-if="selectMode === 'multiple'" #[`item.${SELECT_KEY}`]="{ item }">
        <FvTableSelectCell :selection="selection" :row="item" />
      </template>

      <template v-for="col in columns" :key="col.key" #[`item.${col.key}`]="{ item }">
        <!-- 行高亮标记：每行首格一个（类直接落 tr，见 RowActiveMark） -->
        <RowActiveMark v-if="col.key === firstColKey" :row="item" />

        <span v-if="col.headerType === 'text'" :class="col.headerClass">{{ (item as Record<string, unknown>)[col.key] }}</span>

        <FvSwitch
          v-else-if="col.headerType === 'switch'"
          :model-value="!!(item as Record<string, unknown>)[col.key]"
          :class="col.headerClass"
          :disabled="cellDisabled(col, item)"
          @update:model-value="(v: boolean) => {
            // 列级/行级禁用：不写回、不抛事件（禁用态而非隐藏，用户定稿 2026-10-16）
            if (cellDisabled(col, item)) return
            // 立即写回行数据（视觉即时更新），再交调用方落库；落库失败由调用方重拉覆盖
            ;(item as Record<string, unknown>)[col.key] = v
            emit('switch-change', { item: item as Row, key: col.key, value: v })
          }"
        />

        <FvMultiValueCell
          v-else-if="col.headerType === 'multiValue'"
          :values="(item as Record<string, unknown>)[col.key] as (string[] | string | undefined)"
          :class="col.headerClass"
        />

        <component
          :is="CustomCell"
          v-else-if="col.headerType === 'custom' && col.customSlot"
          :renderer="col.customSlot"
          :item="item"
        />

        <template v-else-if="col.headerType === 'action'">
          <template v-for="a in col.actions" :key="a">
            <!-- more：「…」下拉菜单入口（FvShell 顶栏同款 v-menu+v-tooltip 合并 activator 模式）；
                 @click.stop 挂 span 而非钮：menu 激活 prop 在 span 上，钮上 stop 会掐断冒泡致菜单不开 -->
            <FvMenuList
              v-if="a === 'more'"
              :items="moreMenuItems(col, item as Row)"
              :min-width="140"
              @select="(k: string) => emit('more-select', { item: item as Row, key: k })"
            >
              <template #activator="{ props: menuProps }">
                <v-tooltip
                  :text="col.actionDisabledHint ?? ''"
                  :disabled="!isActionDisabled(col, item, a) || !col.actionDisabledHint"
                  location="top"
                  content-class="vui-table-tip"
                >
                  <template #activator="{ props: tipProps }">
                    <span v-bind="{ ...menuProps, ...tipProps }" class="fv-table__action-wrap" @click.stop>
                      <FvIconButton
                        size="x-small"
                        :disabled="isActionDisabled(col, item, a)"
                        :label="t(ACTION_META.more.label)"
                      >
                        <v-icon :icon="ACTION_META.more.icon" size="14" class="fv-table__more-icon" />
                      </FvIconButton>
                    </span>
                  </template>
                </v-tooltip>
              </template>
            </FvMenuList>

            <!-- edit/delete/view：逐行禁用（内置行保护等）按钮置灰；禁用钮不抛鼠标事件，tooltip 挂外层 span -->
            <v-tooltip
              v-else
              :text="col.actionDisabledHint ?? ''"
              :disabled="!isActionDisabled(col, item, a) || !col.actionDisabledHint"
              location="top"
              content-class="vui-table-tip"
            >
              <template #activator="{ props: tipProps }">
                <span v-bind="tipProps" class="fv-table__action-wrap">
                  <FvIconButton
                    :icon="ACTION_META[a].icon"
                    :icon-size="14"
                    size="x-small"
                    :color="ACTION_META[a].color"
                    :disabled="isActionDisabled(col, item, a)"
                    :label="t(ACTION_META[a].label)"
                    @click.stop="(emit as (e: FvTableAction, item: Row) => void)(a, item as Row)"
                  />
                </span>
              </template>
            </v-tooltip>
          </template>
        </template>
      </template>
      <!-- 拉尽尾行（2026-12-16）：infinite+endHint 且有行且无下一页时，tbody 末尾弱文本「搜索完毕」
           （doc 模块1 §3.1：cursor 取完后最底部显示；单批即尽同样生效）。
           走 VDataTable body.append 槽=随内容自然滚动；默认关（性能报告已有页面级文本，零干扰） -->
      <template v-if="endHintShown" #[END_HINT_SLOT]>
        <tr class="fv-table__end-hint">
          <td :colspan="tableHeaders.length">
            <span class="fv-table__end-hint-text">{{ t('common.searchDone') }}</span>
          </td>
        </tr>
      </template>
    </v-data-table>

    <!-- 自绘横轨：悬浮贴滚动区底缘（left 8 / bottom 2），右端按操作列宽让位、左端按左固定选择列宽让位
         （2026-12-24）——两端都止于固定列边缘，滚动条不出现在固定列下（用户定稿：横向到操作列就结束） -->
    <div
      v-show="xBar.visible"
      ref="xbarTrack"
      class="fv-table__xbar"
      :class="{ 'fv-table__xbar--wide': xBarWide }"
      :style="{ left: 8 + xBar.lead + 'px', right: 8 + xBar.inset + 'px' }"
      @pointerdown="onXTrackDown"
    >
      <div
        class="fv-table__xbar-thumb"
        :style="{ width: xBar.thumbW + 'px', transform: `translateX(${xBar.left}px)` }"
        @pointerdown="onXThumbDown"
      />
    </div>

    <!-- 自绘纵轨：悬浮贴容器右缘，起于表头之下（不占用表头区域），底端给横轨让位；
         停滚 3s 挂 --idle 淡出并关闭命中 -->
    <div
      v-show="yBar.visible"
      ref="ybarTrack"
      class="fv-table__ybar"
      :class="{ 'fv-table__ybar--idle': ybarIdle }"
      :style="{ top: yBar.top + 'px' }"
      @pointerdown="onYTrackDown"
    >
      <div
        class="fv-table__ybar-thumb"
        :style="{ height: yBar.thumbH + 'px', transform: `translateY(${yBar.offset}px)` }"
        @pointerdown="onYThumbDown"
      />
    </div>

    <!-- 加载进度（2026-12-24 用户定稿统一）：各选择模式、触底续拉一律是表头上缘的一条线形进度。
         自绘而不走 v-data-table 的 loading——后者每次 loading 切换都重渲染全部行 -->
    <v-progress-linear v-if="loading" indeterminate class="fv-table__progress" />
    </div>

    <!-- 底栏（2026-12-24 起多选模式恒有）：左侧「已选 N 行」仅多选模式（用户定稿：行数提示归表格）；
         右侧=总数 + 大小选项 + 首页/上一页/页码/下一页/末页（紧凑单行，仅分页模式——infinite 与分页互斥，
         2026-12-15）。分页表落进既有分页条左端不增高；不分页/触底续拉的多选表只剩左侧一句，底栏收细 -->
    <template v-if="selectMode === 'multiple' || (paged && !infinite)">
      <v-divider />
      <div class="fv-table__footer">
        <SelectedCount v-if="selectMode === 'multiple'" />
        <v-spacer />
        <template v-if="paged && !infinite">
          <span class="text-body-2 text-medium-emphasis fv-table__total">{{ t('common.total', { n: totalCount }) }}</span>
          <v-select
            :model-value="pageSize"
            :items="sizeOptions"
            density="compact"
            hide-details
            class="fv-table__size"
            @update:model-value="(v: number) => onPageSize(v)"
          />
          <FvIconButton
            icon="fas fa-angles-left"
            :icon-size="14"
            size="x-small"
            :disabled="pageIndex <= 1"
            :label="t('common.firstPage')"
            @click="go(1)"
          />
          <FvIconButton
            icon="fas fa-chevron-left"
            :icon-size="14"
            size="x-small"
            :disabled="pageIndex <= 1"
            :label="t('common.prevPage')"
            @click="go(pageIndex - 1)"
          />
          <div class="fv-table__pages">
            <!-- 页码钮非图标钮：当前页 flat+primary、余页 text 无色（吃全局透明底+主色边框档），动态 prop 原样透传 -->
            <FvNormalButton
              v-for="p in pages"
              :key="p"
              :variant="p === pageIndex ? 'flat' : 'text'"
              :color="p === pageIndex ? 'primary' : undefined"
              size="x-small"
              class="fv-table__page"
              @click="go(p)"
            >
              {{ p }}
            </FvNormalButton>
          </div>
          <FvIconButton
            icon="fas fa-chevron-right"
            :icon-size="14"
            size="x-small"
            :disabled="pageIndex >= totalPage"
            :label="t('common.nextPage')"
            @click="go(pageIndex + 1)"
          />
          <FvIconButton
            icon="fas fa-angles-right"
            :icon-size="14"
            size="x-small"
            :disabled="pageIndex >= totalPage"
            :label="t('common.lastPage')"
            @click="go(totalPage)"
          />
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* 容器样式（2026-10-16 调优：内边距 0 + 四周边框）：圆角用标准输入框档（--vui-radius-s = 6px），
   边框同输入控件档令牌 --vui-border。overflow: clip 只做圆角裁剪、不产生滚动容器；
   内层 v-table 圆角同心收敛为 6 − 1 边框 = 5px */
.fv-table {
  padding: 0;
  border: 1px solid var(--vui-border);
  border-radius: var(--vui-radius-s);
  background: var(--vui-bg-container);
  overflow: clip;
  /* 滚动内收（用户定稿 2026-10-16）：本体为 flex 列，表格区独占滚动，工具行/分页条固定 */
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}

.fv-table__toolbar {
  flex: 0 0 auto;
}

.fv-table__footer {
  flex: 0 0 auto;
}

/* 滚动链：v-data-table → v-table → wrapper 逐层 flex 收高，wrapper 成为唯一滚动容器 */
.fv-table :deep(.v-data-table) {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.fv-table :deep(.v-data-table .v-table) {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.fv-table :deep(.v-table) {
  border-radius: calc(var(--vui-radius-s) - 1px) !important; /* 同心圆角（6 − 1 边框）；压过 tokens.css .v-table 的 !important */
}

/* 空数据仅显表头：隐藏 Vuetify 的 no-data 占位行 */
.fv-table :deep(.v-data-table-rows-no-data) {
  display: none;
}

/* 加载态只留表头进度条：隐藏 Vuetify 的 "Loading items" 占位行（用户定稿 2026-10-16） */
.fv-table :deep(.v-data-table-rows-loading) {
  display: none;
}

/* 行下边框（用户定稿 2026-10-16）：与外框同令牌。
   末行底边恒定**保留**（2026-10-21 定稿）：原由 at-bottom 类在贴底时动态摘除——贴边瞬间
   scrollHeight±1px 振荡正是"滚到底跳动回位"根因；修复取"规则静态化"而非"恒去除"
   （恒去除会把末行分隔线一并抹掉，用户报策略页无线=矫枉过正）；贴边回弹另由
   overscroll-behavior:none 抑制 */
.fv-table :deep(tbody tr td) {
  border-bottom: 1px solid var(--vui-border);
}

/* 排序箭头：chevron 上/下，12px 小图标（用户调优 2026-10-15）；
   布局改为 文字左侧 · 箭头吸附单元格右侧（覆盖 Vuetify 图标紧贴文字的默认）。
   2026-12-24 收窄到表头内容区：原「th 内图标一律 12px」把选择列的表头全选框一并压成 12px 小横杠
   （行勾选框 21px，两处不一致）；选择列走自定义槽、不在 __content 内，图标保持 FvCheckbox 自身尺寸 */
.fv-table :deep(thead .v-data-table__th__sort-icon .v-icon),
.fv-table :deep(thead th .v-data-table-header__content .v-icon) {
  font-size: 12px !important;
  width: 12px;
  height: 12px;
}

/* 多选选择列（2026-12-24）：表头/表体同一类——收窄左右内边距，勾选框（inline-flex）居中；
   列宽 = 16px 控件（FvCheckbox small）+ 两侧 8px。点击热区仍是控件默认 28×28，溢出盒体、落在内边距内 */
.fv-table :deep(.fv-table__select-cell) {
  padding-inline: 8px;
  text-align: center;
}

/* 选择列左固定（2026-12-24 用户定稿：横向滚动时勾选框列不动）：口径同右固定的操作列——sticky 贴表格
   左缘，内容从其下方滚过。选择列格自带 .fv-table__select-cell 类（headerProps/cellProps），无需 :not 链。
   - 表体格 z-index 1；表头选择格同时吸顶 + 贴左（左上角交叉单元），z-index 2 压过表体固定格——
     否则纵向滚动时后绘制的表体格会盖到表头上
   - 底色：无横向溢出恒透明（随行底 / 选中带连片）；出现下方穿越（根挂 fv-table--x-overflow）时
     染不透明遮挡底 + 右缘分界（1px 分隔线 + 柔和外投影，方向与操作列相反）；表头选择格底色不变
     （已是吸顶用的不透明表头灰）
   - 选中行：遮挡底换成选中配方的不透明版（行 tint 是半透明的，固定格须自带底才盖得住滚过的内容），
     首格 5px 竖条一并写出（box-shadow 是整条属性，会被分界线规则整体覆盖） */
.fv-table :deep(tbody > tr > td.fv-table__select-cell) {
  position: sticky;
  left: 0;
  z-index: 1;
}

.fv-table :deep(thead > tr > th.fv-table__select-cell) {
  left: 0;
  z-index: 2;
}

.fv-table--x-overflow :deep(tbody > tr > td.fv-table__select-cell),
.fv-table--x-overflow :deep(thead > tr > th.fv-table__select-cell) {
  box-shadow:
    1px 0 0 0 color-mix(in srgb, var(--vui-text) 14%, transparent),
    8px 0 10px -6px color-mix(in srgb, var(--vui-text) 20%, transparent);
}

.fv-table--x-overflow :deep(tbody > tr > td.fv-table__select-cell) {
  background: color-mix(in srgb, var(--vui-text) 3%, var(--vui-bg-container));
}

.fv-table--x-overflow :deep(tbody > tr.fv-row--selected > td.fv-table__select-cell) {
  background: color-mix(in srgb, var(--vui-primary) 10%, var(--vui-bg-container));
  box-shadow:
    inset 5px 0 0 var(--vui-primary),
    1px 0 0 0 color-mix(in srgb, var(--vui-text) 14%, transparent),
    8px 0 10px -6px color-mix(in srgb, var(--vui-text) 20%, transparent);
}

/* 操作列（固定末列，2026-10-16 重做）：
   - 突出：左侧阴影分界（1px 分隔线 + 8px 柔和外投影，--vui-text 投射双主题自适应）
   - 底色（2026-10-21 定稿）：无内容从操作列下方穿过（无横滚溢出）时**恒透明**——与行底完全
     一致、随行选中态连片；出现下方穿越（fv-table--x-overflow）时恢复原遮挡底（text 3% 配方）
   - 固定：sticky 贴右缘（表头交叉时 z-index 压层）
   - 列宽随 action 数量自适应：width:1% + nowrap 触发 table-layout:auto 的 shrink-to-fit——
     按钮不压缩、不多留白，增减 actions 列宽自动跟变（此前固定 padding 下 2 钮会被挤压变形）
   - 选择器用 v4 fixed-end 原生类（headers[].class 不透传；2026-10-18 修正：布尔 fixed 落 start=贴左，
     贴右必须 fixed:'end' → --fixed-end 类）；right:0 由 Vuetify 该类自带，不自写 */
/* 操作列固定（2026-10-18 定稿）：横滚时操作列恒钉表格右缘、内容从其下方滚过。
   不依赖 Vuetify headers[].fixed 是否把 --fixed-end 类打上（角色页实测未生效）——
   声明了操作列（fv-table--has-actions）即由本组件自钉最后一列；
   --fixed-end 类命中时同规则幂等叠加。空态/加载态整行（colspan）排除，避免贴右。 */
.fv-table :deep(.v-data-table-column--fixed-end),
.fv-table--has-actions :deep(.v-table__wrapper > table > thead > tr > th:last-child),
.fv-table--has-actions :deep(.v-table__wrapper > table > tbody > tr:not(.v-data-table-rows-no-data):not(.v-data-table-rows-loading):not(.v-data-table__tr--mobile):not(.fv-table__end-hint) > td:last-child) {
  position: sticky;
  right: 0;
  z-index: 1;
  width: 1%;
  white-space: nowrap;
  padding-inline: 8px; /* 图标钮列收紧（默认 16px 两侧留白过宽） */
  border-left: 0; /* 分隔线并入阴影层 */
  box-shadow:
    -1px 0 0 0 color-mix(in srgb, var(--vui-text) 14%, transparent),
    -8px 0 10px -6px color-mix(in srgb, var(--vui-text) 20%, transparent);
}

/* 横向重叠遮挡底（2026-10-21 定稿）：仅当有内容自操作列下方滚过（xBar.visible→根挂类）时染
   原 3% 不透明遮挡底；th 交叉格一并染（压过表头 14% 配方） */
.fv-table--x-overflow :deep(.v-data-table-column--fixed-end),
.fv-table--x-overflow.fv-table--has-actions :deep(.v-table__wrapper > table > thead > tr > th:last-child),
.fv-table--x-overflow.fv-table--has-actions :deep(.v-table__wrapper > table > tbody > tr:not(.v-data-table-rows-no-data):not(.v-data-table-rows-loading):not(.v-data-table__tr--mobile):not(.fv-table__end-hint) > td:last-child) {
  background: color-mix(in srgb, var(--vui-text) 3%, var(--vui-bg-container));
}

/* 无横滚重叠：Vuetify 给 tbody td 自带不透明 surface——一并显式清零，
   使操作格真透明（同表底、选中带整行连续无断缝；th 不受影响仍走表头 14% 配方） */
.fv-table:not(.fv-table--x-overflow) :deep(.v-table__wrapper > table > tbody > tr:not(.v-data-table-rows-no-data):not(.v-data-table-rows-loading):not(.v-data-table__tr--mobile):not(.fv-table__end-hint) > td:last-child) {
  background: transparent;
}

/* 拉尽尾行（2026-12-16）：居中弱文本、无边框（末数据行的常驻底边框仍是表尾基准线，
   提示行浮于其下）；不参与操作列贴右/遮挡底三链（选择器已 :not 排除）。
   2026-12-24 用户定稿重做（不要占到一个数据行的高度）：
   - td 只做载体：Vuetify 给表内 td 统一定了 height: 行高 44px，只收 padding 压不下去，须显式 height:auto
   - 文字条 = 内层 span，浅灰底（fill-alter 令牌，双主题自适应），一行文字 24px（12px 字 / 18px 行高）
   - 文字条 sticky 贴滚动区左缘、宽度 = 滚动区可视宽（--fv-table-view-w，RO 量得）：td 跨满整张表，
     表比视口宽时直接 center 会把文字居中到表格中部、横滚条在左端时文字在屏幕外
   - 横向溢出时 td 底部留 12px 滚动条通道（悬浮横轨：距底 2 + 轨高 10）——通道在文字条之下，
     拇指不再压字；无横向溢出不留 */
.fv-table :deep(.fv-table__end-hint > td) {
  height: auto;
  padding: 0;
  text-align: center;
  font-size: 12px;
  line-height: 18px;
  color: var(--vui-text-secondary);
}

.fv-table--x-overflow :deep(.fv-table__end-hint > td) {
  padding-bottom: 12px;
}

.fv-table__end-hint-text {
  position: sticky;
  left: 0;
  display: block;
  box-sizing: border-box;
  width: var(--fv-table-view-w, 100%);
  padding: 3px 16px;
  background: var(--vui-fill-alter);
}

/* 右上角交叉单元（表头吸顶 × 操作列贴右）：压过表头(2)与普通固定列(1) */
.fv-table :deep(th.v-data-table-column--fixed-end),
.fv-table--has-actions :deep(.v-table__wrapper > table > thead > tr > th:last-child) {
  z-index: 3;
}

/* 操作钮间距 4px（tooltip 包裹 span 后以 span 为间隔单位） */
.fv-table :deep(td.v-data-table-column--fixed-end .fv-table__action-wrap + .fv-table__action-wrap),
.fv-table--has-actions :deep(.v-table__wrapper > table > tbody > tr > td:last-child .fv-table__action-wrap + .fv-table__action-wrap) {
  margin-left: 4px;
}

.fv-table__action-wrap {
  display: inline-flex;
}

/* more「…」入口：全局同款次要图标色（与 FvTimer/FvMultiValueCell 等一致，双主题自适应） */
.fv-table__more-icon {
  color: var(--vui-text-secondary);
}

/* v4 表头结构：th > .v-data-table-header__content > (文字 + 图标)——
   内容盒 flex + 图标 margin-left:auto，实现 文字左 · 箭头贴右（用户调优 2026-10-15） */
.fv-table :deep(thead th .v-data-table-header__content) {
  display: flex;
  align-items: center;
  width: 100%;
}

.fv-table :deep(thead th .v-data-table-header__content .v-icon) {
  margin-left: auto;
}

.fv-table__toolbar {
  display: flex;
  align-items: center;
  padding: 8px 12px 8px; /* 与表头保持 8px 间距（用户调优 2026-10-15） */
}

/* New 钮恒贴右：仅刷新钮时工具行左对齐不受影响（2026-10-27 刷新钮入件） */
.fv-table__new {
  margin-left: auto;
}

/* 表格区内部滚动（2026-10-16 内收定稿）：wrapper 为唯一滚动容器，
   thead 的 sticky 绑定它（表头仍恒显示）；新增钮/分页条在 wrapper 之外故固定不动。
   2026-10-18 定稿：宽表横向内滚（overflow 双向）；表头与单元格文字一律不换行——
   列随内容撑开、超出交给横向滚动（th 的 sticky 纵向不受影响，横向随内容整体移动） */
.fv-table :deep(.v-table__wrapper) {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  /* 2026-10-21 浮动双轨后内容贴边，边界橡皮筋回弹可见度大增致"跳动"——
     禁自身弹性回弹与向祖先的链式滚动（页面级本就零滚动） */
  overscroll-behavior: none;
}

/* 浮动轨容器：相对定位锚（滚动区全高度）；v-data-table 拉伸填满 */
.fv-table__scroll {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.fv-table__vp {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
}

.fv-table :deep(th),
.fv-table :deep(td) {
  white-space: nowrap;
}

/* 滚动条策略（2026-10-18 再修订）：
   横向 = 原生横轨整体收槽（height 0），改由 .fv-table__xbar 自绘——拇指常驻、
   右端按固定操作列宽让位，滚动条不再从操作列下方穿过（用户定稿）；
   竖轨维持 2026-10-16 口径：闲置收槽（width 0），滚动中及停滚 5s 内开 8px。
   只用 ::-webkit-scrollbar（Chrome/Edge）：**不得设 scrollbar-width/color 标准属性**
   （新版 Chromium 设置标准属性会整体无视 webkit 伪元素）。Firefox 走原生，降级可接受。 */
.fv-table :deep(.v-table__wrapper)::-webkit-scrollbar {
  width: 0; /* 竖轨：闲置收槽 */
  height: 0; /* 横轨：收槽（自绘条接管） */
}

.fv-table :deep(.v-table__wrapper)::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--vui-text) 30%, transparent);
  border-radius: 4px;
}

/* 自绘横轨（2026-10-21 浮动化）：绝对定位悬浮滚动区底缘（left:8/bottom:2，right 由内联
   让出操作列宽——横轨到操作列左缘即止），不再占流内高度；
   光标一律默认箭头（用户定稿 2026-10-18：不改为手势），拖拽功能靠 pointer 事件而非 cursor 提示 */
.fv-table__xbar {
  position: absolute;
  left: 8px;
  bottom: 2px;
  height: 10px;
  z-index: 5;
}

/* 自绘纵轨：贴容器右缘悬浮（right:2/宽 6），top 由内联（表头之下）、底缘恒贴容器底 2px
   （与横轨右缘相邻不相交，不让位）；停滚 3s --idle 淡出（pointer-events 关闭，不拦点击） */
.fv-table__ybar {
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 6px;
  z-index: 5;
  transition: opacity 0.4s ease;
}

.fv-table__ybar--idle {
  opacity: 0;
  pointer-events: none;
}

.fv-table__ybar-thumb {
  position: absolute;
  top: 0;
  left: 0;
  width: 6px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--vui-text) 30%, transparent);
}

.fv-table__ybar-thumb:hover {
  background: color-mix(in srgb, var(--vui-text) 45%, transparent);
}

/* 横轨拇指（用户定稿 2026-10-21）：默认厚 4px；悬浮/滑动中 6px（--wide 类），停滚 3s 回落；
   轨 10px 高恒为命中区，厚度变化在轨内垂直居中（top 3/2） */
.fv-table__xbar-thumb {
  position: absolute;
  top: 3px;
  left: 0;
  height: 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--vui-text) 30%, transparent);
  transition: height 0.18s ease, top 0.18s ease;
}

.fv-table__xbar:hover .fv-table__xbar-thumb,
.fv-table__xbar--wide .fv-table__xbar-thumb {
  height: 6px;
  top: 2px;
}

.fv-table__xbar-thumb:hover {
  background: color-mix(in srgb, var(--vui-text) 45%, transparent);
}

/* 加载进度条（2026-12-24 用户定稿统一）：各选择模式、触底续拉一律是表头上缘的一条线形进度
   （Vuetify v-progress-linear 不定态，与 v-data-table 自带的表头进度同款组件同款默认值）。
   绝对定位贴滚动区上缘（= 吸顶表头顶边）、随表头恒可见；z 4 压表头(1)/操作列表头(3)、
   低于双浮轨（5）；不可命中 */
.fv-table__progress {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 4;
  pointer-events: none;
}

/* 加载中的压暗（沿用 Vuetify v-data-table--loading 的口径；loading 不再传给 v-data-table 故自管）：
   表头与表体的非固定列单元格整体半透明，固定列（右操作列 / 左选择列，2026-12-24）保持——
   固定格半透明会露出其下方滚过的内容；原底部悬浮胶囊已废 */
.fv-table--loading :deep(.v-table__wrapper > table > thead > tr > th:not(.v-data-table-column--fixed):not(.fv-table__select-cell)),
.fv-table--loading :deep(.v-table__wrapper > table > tbody > tr > td:not(.v-data-table-column--fixed-end):not(.fv-table__select-cell)) {
  opacity: var(--v-disabled-opacity);
}

.fv-table :deep(thead th) {
  position: sticky;
  top: 0;
  z-index: 1;
  /* 吸顶底色与表头深灰一致（防行内容透出） */
  background: color-mix(in srgb, var(--vui-text) 14%, var(--vui-bg-container));
}

/* 选中行（2026-10-20 改版，同日与侧栏菜单统一）：整行淡主题色底——与菜单选中同配方
   primary 10% 透明叠于容器底（明暗双主题自适应）；文字回归常规主题令牌色（随深浅联动，
   不再强制主题绿）；首格保留 5px 主题色竖条；悬停不变底色（见 main.css 全局段）；
   操作列随行态染色/遮挡依横滚重叠而定（2026-10-21 定稿，见操作列节）：无重叠随选中色，
   有重叠染不透明遮挡底（选中色天然被盖）。
   类由 RowActiveMark 直接落 <tr>（single 选中行 / multiple 单行选中高亮，同一配色） */
.fv-table :deep(tr.fv-row--selected) {
  background: color-mix(in srgb, var(--vui-primary) 10%, transparent);
}

.fv-table :deep(tr.fv-row--selected td:first-child) {
  box-shadow: inset 5px 0 0 var(--vui-primary);
}

/* 底栏：紧凑单行，总高 44px（分页 select 36 + 上下内边距 4）。
   min-height（2026-12-24 用户定稿）：多选不分页表的底栏只有「已选 N 行」一句，内容撑不到这个高度——
   保底到与分页条同高，避免和单选表的分页条高矮不一。box-sizing 须 border-box：content-box 下
   min-height 只管内容盒，44 + 内边距 8 会把分页条一并撑到 52px（实测踩过） */
.fv-table__footer {
  display: flex;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  min-height: 44px;
  padding: 4px 8px;
}

.fv-table__total {
  margin-right: 8px;
  white-space: nowrap;
}

.fv-table__size {
  flex: 0 0 auto;
  width: 120px;
  margin-right: 8px;
  /* 分页条 select 无 label：清零 tokens.css 为「Label 在上」预留的 24px 顶部内边距，
     否则可见字段盒被压到根盒底部，整行视觉低半格（2026-10-15 修复水平中线不对齐） */
  padding-top: 0;
}

.fv-table__pages {
  display: flex;
  gap: 2px;
}

.fv-table__page {
  min-width: 28px;
  padding: 0 4px;
  font-variant-numeric: tabular-nums;
}
</style>
