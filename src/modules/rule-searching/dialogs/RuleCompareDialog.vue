<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import { fetchRuleInfoDetail } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import FvIconButton from '@/shared/components/FvIconButton.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvSpinner from '@/shared/components/FvSpinner.vue'
import FvTab from '@/shared/components/FvTab.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import { parseMESRequestMessage } from '@/shared/utils/mesRequestMessageParser'
import { compareFirstLine, compareLogs } from '../utils/compare'

import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'
import type { LogDiffRow, TopBoxCompare } from '../utils/compare'

/**
 * Rule Info 对比弹窗（模块 1 · 功能 2 §4.2，doc 02 冻结契约，2026-12-16 新建；
 * 2026-12-25 用户定稿重做）：
 * 标题居中；FvTab 双页签——页签 1=请求消息比对（FvTable 三列 参数名/源消息值/目标消息值，
 * 差异行标红）、页签 2=完整日志比对（双框行号对齐 + 搜索框，交互同功能 1 详情弹窗：
 * Aa 大小写 + 上/下逐命中跳转、只标记不隐藏，一次搜索同时命中左右两框，命中序按行号、同行先 Source）。
 * 正文 bodyScroll=false：弹窗 Body 不滚动，滚动只发生在页签内容区内部（表格区 / 日志框）。
 * 左栏恒 Source / 右栏恒 Target，各调 detail 游标拉完各自完整日志（cursor 独立互不影响）；
 * 消息比对只需两侧标志串行——首屏未命中即自动续拉（ensureMessageRows，页签 1 无滚动可触发预取）；
 * 联动滚动=偏移同步（一侧滚多少另一侧跟同偏移）；某侧 cursor 空且已到底 → 解除同步（本次对比内不恢复）；
 * 预取=距已加载末位约 20 原始行即触发，两侧 cursor 非空的都拉（不看触发侧）；换选/重开清空重取。
 */
const props = defineProps<{ source: MESRuleInfoDto; target: MESRuleInfoDto }>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

/* ===== 页签（v-show 双面板保活：日志偏移同步与滚动位置切页签不丢） ===== */
const tab = ref<'msg' | 'log'>('msg')
const tabItems = computed(() => [
  { title: t('ruleSearch.analysis.firstLineBox'), value: 'msg' },
  { title: t('ruleSearch.analysis.fullLogBox'), value: 'log' },
])

/* ===== 双侧游标加载（互不影响；重开=宿主全新挂载天然清空重取） ===== */

interface Side {
  lines: string[]
  cursor: string
  done: boolean
  loading: boolean
}

function emptySide(): Side {
  return { lines: [], cursor: '', done: false, loading: false }
}

const s = ref<Side>(emptySide())
const tt = ref<Side>(emptySide())

async function loadMore(side: 'source' | 'target'): Promise<void> {
  const state = side === 'source' ? s : tt
  const row = side === 'source' ? props.source : props.target
  if (state.value.loading || state.value.done) return
  state.value.loading = true
  try {
    const batch = await fetchRuleInfoDetail(row.blockId, row.startTime, state.value.cursor)
    state.value.lines.push(...batch.rawLogs)
    state.value.cursor = batch.cursor
    state.value.done = batch.cursor === ''
    void computeCompare()
  } finally {
    state.value.loading = false
    ensureMessageRows()
  }
}

/** 消息行（标志串行）未命中且未到底 → 自动续拉：页签 1 是表格视图、没有滚动预取的抓手 */
function ensureMessageRows(): void {
  if (sourceMsgIndex.value < 0 && !s.value.loading && !s.value.done) void loadMore('source')
  if (targetMsgIndex.value < 0 && !tt.value.loading && !tt.value.done) void loadMore('target')
}

onMounted(() => {
  void loadMore('source')
  void loadMore('target')
})

/* ===== 比对计算（两侧各自「第一条含标志串的行」= 消息行；其余行进页签 2） ===== */

const topBox = ref<TopBoxCompare | null>(null)
const logRows = ref<LogDiffRow[]>([])
const sourceMsgIndex = ref(-1)
const targetMsgIndex = ref(-1)

function firstMarkerIndex(lines: string[]): number {
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] ?? ''
    if (l.includes(':>>L') || l.includes(':>>T')) return i
  }
  return -1
}

function computeCompare(): void {
  const si = firstMarkerIndex(s.value.lines)
  const ti = firstMarkerIndex(tt.value.lines)
  sourceMsgIndex.value = si
  targetMsgIndex.value = ti
  if (si < 0 || ti < 0) {
    topBox.value = null // 消息行未加载到（继续拉，拉完仍无=解析失败态）
    return
  }
  const sp = parseMESRequestMessage(s.value.lines[si] ?? '')
  const tp = parseMESRequestMessage(tt.value.lines[ti] ?? '')
  topBox.value = compareFirstLine(sp, tp)
  // 页签 2：标志串行之外的原文（原始行号=全量行号；短侧留空补齐在 compareLogs 内）
  logRows.value = compareLogs(
    s.value.lines.filter((_, i) => i !== si),
    tt.value.lines.filter((_, i) => i !== ti),
  )
}

/** 页签 1 表格行（FvTable data：row-key 取 key；diff 供整行标红 :has 选择器命中） */
interface MsgRow {
  key: string
  source: string
  target: string
  diff: boolean
}
const msgRows = computed<MsgRow[]>(() => {
  const box = topBox.value
  if (!box?.ok) return []
  return box.rows.map((r) => ({ key: r.label, source: r.source, target: r.target, diff: r.diff }))
})

/* ===== 联动滚动：偏移同步 + 同步解除（一侧 cursor 空且已滚到底 §4.2） ===== */

const sPane = ref<HTMLElement | null>(null)
const tPane = ref<HTMLElement | null>(null)
const syncReleased = ref(false)

const PREFETCH_LINES = 20

function onPaneScroll(side: 'source' | 'target'): void {
  const mine = side === 'source' ? sPane : tPane
  const other = side === 'source' ? tPane : sPane
  const state = side === 'source' ? s : tt
  const el = mine.value
  if (!el) return
  // 预取（不看触发侧）：距已加载末位剩约 20 原始行即触发；两侧 cursor 非空的都拉
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - (PREFETCH_LINES + 4) * 24) {
    if (!s.value.loading && !s.value.done) void loadMore('source')
    if (!tt.value.loading && !tt.value.done) void loadMore('target')
  }
  // 偏移同步（一侧滚多少另一侧跟同偏移；短侧先到底停底=scroll 原生夹紧）
  if (syncReleased.value) return
  const o = other.value
  if (o && o.scrollTop !== el.scrollTop) o.scrollTop = el.scrollTop
  // 同步解除：一侧 cursor 空且已滚到底（本次对比内不恢复 §4.2）
  if (state.value.done && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) {
    syncReleased.value = true
  }
}

/* ===== 日志搜索（2026-12-25 用户定稿：交互同功能 1 详情弹窗查找——Aa 大小写 + 上/下逐命中、
   只标记不隐藏；一次搜索同时作用于左右两框，命中序=行号升序、同行先 Source 后 Target） ===== */
const filterText = ref('')
const caseSensitive = ref(false)
const activeHit = ref(-1)

interface LineSegment { t: string; hit: boolean }

const search = computed(() => {
  const sSegs: LineSegment[][] = []
  const tSegs: LineSegment[][] = []
  const hits: { side: 's' | 't'; i: number; si: number }[] = []
  const q = filterText.value
  if (!q) return { sSegs, tSegs, hits }
  const cs = caseSensitive.value
  const needle = cs ? q : q.toLowerCase()
  const scan = (text: string, side: 's' | 't', i: number): LineSegment[] => {
    const hay = cs ? text : text.toLowerCase()
    const out: LineSegment[] = []
    let p = 0
    for (;;) {
      const j = hay.indexOf(needle, p)
      if (j === -1) {
        if (p < text.length) out.push({ t: text.slice(p), hit: false })
        break
      }
      if (j > p) out.push({ t: text.slice(p, j), hit: false })
      out.push({ t: text.slice(j, j + needle.length), hit: true })
      hits.push({ side, i, si: out.length - 1 })
      p = j + needle.length
    }
    return out
  }
  for (let i = 0; i < logRows.value.length; i++) {
    const row = logRows.value[i]
    sSegs.push(scan(row?.source ?? '', 's', i))
    tSegs.push(scan(row?.target ?? '', 't', i))
  }
  return { sSegs, tSegs, hits }
})

// 查询词/大小写口径变化 → 命中序整体重算，当前指针复位
watch([filterText, caseSensitive], () => {
  activeHit.value = -1
})

function isActiveHit(side: 's' | 't', i: number, si: number): boolean {
  const h = search.value.hits[activeHit.value]
  return !!h && h.side === side && h.i === i && h.si === si
}

/** 上/下逐命中跳转（循环）：跳后目标行在所属日志框内居中（只滚框体、不动弹窗） */
function gotoHit(delta: 1 | -1) {
  const hits = search.value.hits
  if (!hits.length) return
  const cur = activeHit.value
  activeHit.value =
    cur === -1
      ? delta > 0
        ? 0
        : hits.length - 1
      : (cur + delta + hits.length) % hits.length
  const h = hits[activeHit.value]
  if (!h) return
  void nextTick(() => {
    const pane = h.side === 's' ? sPane.value : tPane.value
    const el = pane?.querySelector<HTMLElement>(`[data-line="${h.side}${h.i}"]`)
    if (!pane || !el) return
    const lr = el.getBoundingClientRect()
    const pr = pane.getBoundingClientRect()
    pane.scrollTop += lr.top - pr.top - (pane.clientHeight - lr.height) / 2
  })
}
</script>

<template>
  <FvInteractiveDialog v-model="open" :max-width="1280" center-title :body-scroll="false">
    <template #title>
      <span>{{ t('ruleSearch.analysis.compareTitle') }}</span>
      <span class="vui-mono text-body-2 text-medium-emphasis">{{ source.ruleName }}</span>
    </template>

    <!-- 填充链（同 LogMonitorCfgEditDialog 定式）：bodyScroll=false 后本层吃满正文，
         Tab 条恒显、页签内容区各自内部滚动，弹窗 Body 不出滚动条 -->
    <div class="vui-compare">
      <FvTab v-model="tab" :items="tabItems" class="vui-compare__tabs" />

      <!-- 页签 1 · 请求消息比对：FvTable 三列（参数名 / 源消息值 / 目标消息值），差异行整行标红 -->
      <div v-show="tab === 'msg'" class="vui-compare__pane">
        <div v-if="!topBox" class="vui-compare__state">
          <FvSpinner :size="20" />
        </div>
        <div v-else-if="!topBox.ok" class="vui-compare__state" style="color: var(--vui-error)">
          {{ t('ruleSearch.analysis.parseFailed') }}
        </div>
        <FvTable v-else class="vui-compare__table" :data="msgRows" row-key="key">
          <FvTableHeader :title="t('ruleSearch.analysis.paramName')" data-key="key" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono">{{ (item as MsgRow).key }}</span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('ruleSearch.analysis.sourceValue')" data-key="source" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono" :class="{ 'vui-cmp-diff': (item as MsgRow).diff }">{{ (item as MsgRow).source }}</span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('ruleSearch.analysis.targetValue')" data-key="target" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono" :class="{ 'vui-cmp-diff': (item as MsgRow).diff }">{{ (item as MsgRow).target }}</span>
            </template>
          </FvTableHeader>
        </FvTable>
      </div>

      <!-- 页签 2 · 完整日志比对：搜索框 + 左右两框（行号逐行对齐、差异行标红、偏移同步滚动） -->
      <div v-show="tab === 'log'" class="vui-compare__pane">
        <div class="vui-compare__tools mb-2">
          <FvTextInput
            v-model="filterText"
            :placeholder="t('ruleSearch.ruleLog.searchPlaceholder')"
            prepend-icon="fas fa-filter"
            clear
            hide-details
            class="vui-compare__tools-input"
          />
          <v-tooltip :text="t('ruleSearch.ruleLog.caseSensitive')" location="top" open-delay="300" content-class="vui-table-tip">
            <template #activator="{ props: tipProps }">
              <FvIconButton
                v-bind="tipProps"
                :label="t('ruleSearch.ruleLog.caseSensitive')"
                :color="caseSensitive ? 'primary' : undefined"
                @click="caseSensitive = !caseSensitive"
              >
                <span class="vui-compare__aa">Aa</span>
              </FvIconButton>
            </template>
          </v-tooltip>
          <v-tooltip :text="t('ruleSearch.ruleLog.prevMatch')" location="top" open-delay="300" content-class="vui-table-tip">
            <template #activator="{ props: tipProps }">
              <FvIconButton
                v-bind="tipProps"
                icon="fas fa-chevron-up"
                :label="t('ruleSearch.ruleLog.prevMatch')"
                :disabled="!search.hits.length"
                @click="gotoHit(-1)"
              />
            </template>
          </v-tooltip>
          <v-tooltip :text="t('ruleSearch.ruleLog.nextMatch')" location="top" open-delay="300" content-class="vui-table-tip">
            <template #activator="{ props: tipProps }">
              <FvIconButton
                v-bind="tipProps"
                icon="fas fa-chevron-down"
                :label="t('ruleSearch.ruleLog.nextMatch')"
                :disabled="!search.hits.length"
                @click="gotoHit(1)"
              />
            </template>
          </v-tooltip>
          <span v-if="syncReleased" class="text-caption text-medium-emphasis ml-3">
            {{ t('ruleSearch.analysis.syncReleased') }}
          </span>
        </div>

        <div class="vui-compare__panes">
          <div class="vui-compare__col">
            <div class="text-caption text-medium-emphasis mb-1">{{ t('ruleSearch.analysis.leftHeader') }}</div>
            <div ref="sPane" class="vui-log-pane" @scroll="onPaneScroll('source')">
              <div
                v-for="(row, i) in logRows"
                :key="`s${row.no}`"
                class="vui-compare-line"
                :class="{ 'vui-compare-line--diff': row.diff, 'vui-compare-line--empty': row.source === null }"
                :data-line="`s${i}`"
              >
                <span class="vui-compare-no">{{ row.source === null ? '' : row.no }}</span>
                <span class="vui-log-line">
                  <template v-for="(seg, si) in search.sSegs[i] ?? [{ t: row.source ?? '', hit: false }]" :key="si">
                    <span :class="{ 'vui-log-hit': seg.hit, 'vui-log-hit--active': seg.hit && isActiveHit('s', i, si) }">{{ seg.t }}</span>
                  </template>
                </span>
              </div>
              <div v-if="s.loading" class="text-center py-2"><FvSpinner :size="20" /></div>
            </div>
          </div>
          <div class="vui-compare__col">
            <div class="text-caption text-medium-emphasis mb-1">{{ t('ruleSearch.analysis.rightHeader') }}</div>
            <div ref="tPane" class="vui-log-pane" @scroll="onPaneScroll('target')">
              <div
                v-for="(row, i) in logRows"
                :key="`t${row.no}`"
                class="vui-compare-line"
                :class="{ 'vui-compare-line--diff': row.diff, 'vui-compare-line--empty': row.target === null }"
                :data-line="`t${i}`"
              >
                <span class="vui-compare-no">{{ row.target === null ? '' : row.no }}</span>
                <span class="vui-log-line">
                  <template v-for="(seg, si) in search.tSegs[i] ?? [{ t: row.target ?? '', hit: false }]" :key="si">
                    <span :class="{ 'vui-log-hit': seg.hit, 'vui-log-hit--active': seg.hit && isActiveHit('t', i, si) }">{{ seg.t }}</span>
                  </template>
                </span>
              </div>
              <div v-if="tt.loading" class="text-center py-2"><FvSpinner :size="20" /></div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <template #actions>
      <FvNormalButton @click="open = false">{{ t('common.close') }}</FvNormalButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
/* 弹窗填充链：根层吃满 body（flex 列）、Tab 条不缩、页签内容区 flex:1 内部滚动 */
.vui-compare {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.vui-compare__tabs {
  flex: none;
  margin-bottom: 12px;
}
.vui-compare__pane {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* 页签 1 状态位（加载中 / 解析失败）：贴顶居中，不抢表格高度 */
.vui-compare__state {
  padding: 32px 0;
  text-align: center;
  font-size: 14px;
}

/* 页签 1 表格：FvTable 满高链（卡内滚动同款），滚动只发生在表格区 */
.vui-compare__table {
  flex: 1 1 auto;
  min-height: 0;
}
/* 差异行整行浅红底：FvTable 不透传 row-class，按「行内含差异标记」命中 tr */
.vui-compare__table :deep(tr:has(.vui-cmp-diff)) {
  background: var(--vui-error-bg);
}

/* 页签 2 查找行（交互同功能 1 详情弹窗）：输入框吃满余宽、工具钮贴右成组 */
.vui-compare__tools {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}
/* 无 Label 输入框：抹掉 tokens 预留的 24px 上置 Label 区与字段外边距（RuleLogDialog 同修） */
.vui-compare__tools-input {
  flex: 1 1 auto;
  min-width: 0;
  padding-top: 0;
  margin: 0;
}
.vui-compare__aa {
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
}

/* 页签 2 双日志框：两列等高、各自内部滚动（高度由填充链给，不再定档） */
.vui-compare__panes {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.vui-compare__col {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.vui-log-pane {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  border-radius: var(--vui-radius);
  background: var(--vui-bg-elevated);
  border: 1px solid var(--vui-border);
  padding: 8px 12px;
}

.vui-compare-line {
  display: flex;
  gap: 8px;
  font-size: 12px;
  line-height: 1.7;
}
.vui-compare-no {
  min-width: 34px;
  text-align: right;
  color: var(--vui-text-secondary);
  user-select: none;
  flex: none;
}
.vui-compare-line--diff {
  background: var(--vui-error-bg);
}
.vui-compare-line--empty .vui-log-line {
  color: var(--vui-text-secondary);
}
.vui-log-line {
  white-space: pre-wrap;
  word-break: break-all;
  color: var(--vui-text);
  min-width: 0;
}

/* 查找命中段：琥珀底标记（配方同功能 1 详情弹窗），当前命中加深一档 */
.vui-log-hit {
  background: color-mix(in srgb, var(--vui-warning) 32%, transparent);
  border-radius: 2px;
}
.vui-log-hit--active {
  background: color-mix(in srgb, var(--vui-warning) 68%, transparent);
}
</style>
