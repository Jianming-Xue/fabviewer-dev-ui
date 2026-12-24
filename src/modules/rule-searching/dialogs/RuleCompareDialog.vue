<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import { fetchRuleInfoDetail } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import FvSpinner from '@/shared/components/FvSpinner.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import { parseMESRequestMessage } from '@/shared/utils/mesRequestMessageParser'
import { compareFirstLine, compareLogs } from '../utils/compare'

import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'
import type { LogDiffRow, TopBoxCompare } from '../utils/compare'

/**
 * Rule Info 对比弹窗（模块 1 · 功能 2 §4.2，doc 02 冻结契约，2026-12-16 新建）：
 * 左栏恒 Source / 右栏恒 Target，各调 detail 游标拉完各自完整日志（cursor 独立互不影响）。
 * 上框=请求消息比对：两侧各自「自上而下第一条含 :>>L / :>>T 标志串」的行按附录 A 解析，
 * KV 按 Key 严格相等对齐字典序（XML 形态按标签行展开），值不等/单侧缺=差异行；
 * 下框=完整日志比对（标志串行之外的原文）：行号逐行对齐、短侧留空补齐、按行号差异标红。
 * 联动滚动=偏移同步（一侧滚多少另一侧跟同偏移）；某侧 cursor 空且已到底 → 解除同步（本次对比内不恢复）；
 * 预取=距已加载末位约 20 原始行即触发，两侧 cursor 非空的都拉（不看触发侧）；换选/重开清空重取。
 */
const props = defineProps<{ source: MESRuleInfoDto; target: MESRuleInfoDto }>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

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
  }
}

onMounted(() => {
  void loadMore('source')
  void loadMore('target')
})

/* ===== 比对计算（两侧各自「第一条含标志串的行」= 消息行；其余行进下框） ===== */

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
  // 下框：标志串行之外的原文（原始行号=全量行号；短侧留空补齐在 compareLogs 内）
  logRows.value = compareLogs(
    s.value.lines.filter((_, i) => i !== si),
    tt.value.lines.filter((_, i) => i !== ti),
  )
}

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

/* ===== 上框呈现 ===== */

const topBoxTitle = computed(() =>
  topBox.value?.ok && topBox.value.form === 'xml'
    ? t('ruleSearch.analysis.firstLineBox') + ' · XML'
    : t('ruleSearch.analysis.firstLineBox'),
)
</script>

<template>
  <FvInteractiveDialog v-model="open" :max-width="1280">
    <template #title>
      <span>{{ t('ruleSearch.analysis.compareTitle') }}</span>
      <span class="vui-mono text-body-2 text-medium-emphasis">{{ source.ruleName }}</span>
    </template>

    <!-- 上框：请求消息比对（三列表 Key | Source | Target；差异行标红；比到块首行标志串） -->
    <div class="vui-compare-box">
      <div class="text-body-2 text-medium-emphasis mb-1">{{ topBoxTitle }}</div>
      <div v-if="!topBox" class="text-center py-4">
        <FvSpinner :size="20" />
      </div>
      <div v-else-if="!topBox.ok" class="text-center text-body-2 py-4" style="color: var(--vui-error)">
        {{ t('ruleSearch.analysis.parseFailed') }}
      </div>
      <div v-else class="vui-compare-table" :class="{ 'vui-compare-table--xml': topBox.form === 'xml' }">
        <div class="vui-compare-row vui-compare-head">
          <div>{{ topBox.form === 'xml' ? 'Tag' : t('ruleSearch.analysis.keyHeader') }}</div>
          <div>{{ t('ruleSearch.analysis.leftHeader') }}</div>
          <div>{{ t('ruleSearch.analysis.rightHeader') }}</div>
        </div>
        <div
          v-for="row in topBox.rows"
          :key="row.label"
          class="vui-compare-row"
          :class="{ 'vui-compare-row--diff': row.diff }"
        >
          <div class="vui-mono">{{ row.label }}</div>
          <div class="vui-mono">{{ row.source }}</div>
          <div class="vui-mono">{{ row.target }}</div>
        </div>
      </div>
    </div>

    <!-- 下框：完整日志比对（左 Source / 右 Target；行号逐行对齐；差异行标红；偏移同步滚动） -->
    <div class="vui-compare-box mt-3">
      <div class="text-body-2 text-medium-emphasis mb-1">
        {{ t('ruleSearch.analysis.fullLogBox') }}
        <span v-if="syncReleased" class="ml-2">({{ t('ruleSearch.analysis.syncReleased') }})</span>
      </div>
      <div class="vui-compare-panes">
        <div>
          <div class="text-caption text-medium-emphasis mb-1">{{ t('ruleSearch.analysis.leftHeader') }}</div>
          <div ref="sPane" class="vui-log-pane" @scroll="onPaneScroll('source')">
            <div
              v-for="row in logRows"
              :key="`s${row.no}`"
              class="vui-compare-line"
              :class="{ 'vui-compare-line--diff': row.diff, 'vui-compare-line--empty': row.source === null }"
            >
              <span class="vui-compare-no">{{ row.source === null ? '' : row.no }}</span>
              <span class="vui-log-line">{{ row.source ?? '' }}</span>
            </div>
            <div v-if="s.loading" class="text-center py-2"><FvSpinner :size="20" /></div>
          </div>
        </div>
        <div>
          <div class="text-caption text-medium-emphasis mb-1">{{ t('ruleSearch.analysis.rightHeader') }}</div>
          <div ref="tPane" class="vui-log-pane" @scroll="onPaneScroll('target')">
            <div
              v-for="row in logRows"
              :key="`t${row.no}`"
              class="vui-compare-line"
              :class="{ 'vui-compare-line--diff': row.diff, 'vui-compare-line--empty': row.target === null }"
            >
              <span class="vui-compare-no">{{ row.target === null ? '' : row.no }}</span>
              <span class="vui-log-line">{{ row.target ?? '' }}</span>
            </div>
            <div v-if="tt.loading" class="text-center py-2"><FvSpinner :size="20" /></div>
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
/* 上框：三列表（Key | Source | Target）；差异行浅红底 */
.vui-compare-box {
  border: 1px solid var(--vui-border);
  border-radius: var(--vui-radius);
  padding: 10px 12px;
}

.vui-compare-table {
  max-height: 280px;
  overflow-y: auto;
  border-radius: var(--vui-radius-s);
}

.vui-compare-row {
  display: grid;
  grid-template-columns: minmax(140px, 28%) 1fr 1fr;
  gap: 8px;
  padding: 3px 8px;
  font-size: 12px;
  line-height: 1.6;
  border-bottom: 1px solid color-mix(in srgb, var(--vui-border) 55%, transparent);
  word-break: break-all;
}

.vui-compare-head {
  font-weight: 600;
  color: var(--vui-text-secondary);
  position: sticky;
  top: 0;
  background: var(--vui-bg-container);
}

.vui-compare-row--diff {
  background: var(--vui-error-bg);
}

/* 下框：左右两日志窗（行号列 + 原文；折行不算新行） */
.vui-compare-panes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.vui-log-pane {
  height: min(380px, 46vh);
  min-height: 220px;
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
</style>
