<script setup lang="ts">
// 模块 3 · doc 01 MES 服务性能报告（S4 实施，2026-12-15，五页最重）：
// 搜索卡 5 条件（时间/Env 必填，CAT/Rule Result 选填，doc §2.2）→ Search 并行触发
// 接口 1（上表首批）+ 接口 2（左饼，常显，doc §3.5）；上表单选一行 → 接口 3（右柱后端算部分）
// + 中嵌套饼就地算（接口 1 出参，doc §3.3 不另调接口）；未选中行中/右图整块隐藏（§3.6）。
// 上表 17 列游标 100/批（FvTable infinite 游标适配同 P2）、Top 500 卡 12 列游标 50/批 + 表头三态
// 排序（FvTable 内建 sort 挂 Cost Time/已显示动态列/Hang Info——动态列值加载时展开为行字段，doc §5.7）；
// 抽屉勾选上/下表共用、确认就地重渲（§4.3）；Export 无视勾选全展开 Locked/Called（§4.6）；
// Full Log / Rule Log / Hang 弹窗走模块内复刻件（§5.5/§5.6）。
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import {
  fetchServerRuleCalRate,
  fetchServerRuleCostDist,
  fetchServerRulePage,
  fetchServerRuleTop500,
} from '@/api/telemetry-hub/requests/serverRuleRequest'
import { downloadFullLog } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import { fetchMiscCallSysList, fetchMiscEnvList, fetchMiscLockObjectList, fetchMiscRuleResultList, fetchMiscServerCategoryList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import type { MESServerCostDistDto, MESServerRuleCalRateDto, MESServerRulePerDto, MESServerRulePerTop500Dto } from '@/api/telemetry-hub/types/serverRuleTypes'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvIconButton from '@/shared/components/FvIconButton.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvSwitch from '@/shared/components/FvSwitch.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import { openInteractiveDialog } from '@/shared/dialog/openInteractiveDialog'
import { downloadBlob } from '@/shared/utils/download'
import { minutesAgo, nowMinute, toApiTime14, validateTimeRange } from '@/shared/utils/time'
import type { EChartsCoreOption } from 'echarts/core'

import HangDialog from '../dialogs/HangDialog.vue'
import RuleLogDialog from '../dialogs/RuleLogDialog.vue'
import ChartPanel from '../components/ChartPanel.vue'
import ColumnSettingsDrawer, { type PerfColumnSettings } from '../components/ColumnSettingsDrawer.vue'
import { buildCalRateOption, buildCostDistOption, buildNestedPieOption, dynField, expandDynFields } from '../components/serverRuleOptions'
import { exportRowsToExcel } from '../utils/excel'

/** 跨度上限（doc 01 §2.3：≤ 30 天；后端不拦、归前端约束） */
const MAX_SPAN_DAYS = 30
/** 上表 8 个耗时列字段（秒；列序固定 Max→STDEV，模板 v-for 渲染） */
const COST_COLS = ['max', 'p98', 'p95', 'p90', 'min', 'total', 'average', 'stdev'] as const

const { t } = useI18n()

/* ===== 搜索卡 ===== */
const start = ref(minutesAgo(60))
const end = ref(nowMinute())
const env = ref('')
const cat = ref('')
const ruleResult = ref('')
const envItems = ref<string[]>([])
const catItems = ref<string[]>([])
const ruleResultItems = ref<string[]>([])
const loading = ref(false)
const errText = ref('')
const searchedOnce = ref(false)
const searchEpoch = ref(0)

const timeIssues = computed(() => validateTimeRange(start.value, end.value, MAX_SPAN_DAYS))
function issueMsg(field: 'start' | 'end'): string[] {
  return timeIssues.value
    .filter((i) => i.field === field || i.field === 'both')
    .map((i) => t(i.key, i.params ?? {}))
}
const canSearch = computed(() => timeIssues.value.length === 0 && !!env.value)

function searchCond() {
  return {
    startTime: toApiTime14(start.value),
    endTime: toApiTime14(end.value),
    environment: env.value,
    serverCategory: cat.value || undefined,
    ruleResult: ruleResult.value || undefined,
  }
}

/* ===== 候选下拉（sys_misc 已部署；异常静默空候选不阻断，doc §2.4） ===== */
onMounted(() => {
  fetchMiscEnvList().then((v) => (envItems.value = v)).catch(() => {})
  fetchMiscServerCategoryList().then((v) => (catItems.value = v)).catch(() => {})
  fetchMiscRuleResultList().then((v) => (ruleResultItems.value = v)).catch(() => {})
  fetchMiscLockObjectList().then((v) => (lockItems.value = v)).catch(() => {})
  fetchMiscCallSysList().then((v) => (callItems.value = v)).catch(() => {})
})

/* ===== 动态列设置（上/下表共用，doc §4.3；记忆 key 独立命名空间） ===== */
const COLS_KEY = 'performance-report.columns'
function loadCols(): PerfColumnSettings {
  try {
    const raw = localStorage.getItem(COLS_KEY)
    if (raw) {
      const p = JSON.parse(raw) as PerfColumnSettings
      return { lockObjects: Array.isArray(p.lockObjects) ? p.lockObjects : [], callSys: Array.isArray(p.callSys) ? p.callSys : [] }
    }
  } catch { /* 损坏即重置 */ }
  return { lockObjects: [], callSys: [] }
}
const columnSettings = ref<PerfColumnSettings>(loadCols())
const drawerOpen = ref(false)
const lockItems = ref<string[]>([])
const callItems = ref<string[]>([])

function applyCols(next: PerfColumnSettings): void {
  columnSettings.value = next
  localStorage.setItem(COLS_KEY, JSON.stringify(next))
}

/** 已勾选的动态列清单（两表同序渲染：先 Locked 后 Called，勾选序） */
const dynCols = computed(() => [
  ...columnSettings.value.lockObjects.map((g) => ({ kind: 'LOCK' as const, group: g, key: dynField('LOCK', g), title: `Locked ${g}` })),
  ...columnSettings.value.callSys.map((g) => ({ kind: 'CALL' as const, group: g, key: dynField('CALL', g), title: `Called ${g}` })),
])

/* ===== 左饼（接口 2，Search 并行刷新，常显 §3.2） ===== */
const distOption = shallowRef<EChartsCoreOption>()
let distReqId = 0
async function loadDist(): Promise<void> {
  const reqId = ++distReqId
  try {
    const dist: MESServerCostDistDto = await fetchServerRuleCostDist(searchCond())
    if (reqId === distReqId) distOption.value = buildCostDistOption(dist)
  } catch { /* 左饼失败静默（不阻断其他部分） */ }
}

/* ===== 上表（接口 1，游标 100/批，单选联动 §四） ===== */
interface PerRow extends MESServerRulePerDto {
  _key: string
}
const tableRows = shallowRef<PerRow[]>([])
const accumulated = shallowRef<PerRow[]>([])
const cursorNext = ref('')
const tablePageIndex = ref(1)
const tablePageContent = ref<{ total: number; totalPage: number; pageIndex: number; pageSize: number } | null>(null)
const selectedRow = ref<PerRow | null>(null)
const searchDone = ref(false)

async function loadBatch(pageIndex: number): Promise<void> {
  if (loading.value) return
  const cursor = pageIndex === 1 ? '' : cursorNext.value
  if (pageIndex > 1 && !cursor) return
  loading.value = true
  try {
    const resp = await fetchServerRulePage({ ...searchCond(), cursor })
    const batch: PerRow[] = resp.contents.map((r) => ({ ...expandDynFields(r), _key: `${r.serverCategory}|${r.ruleName}` }))
    tableRows.value = batch
    cursorNext.value = resp.cursor
    accumulated.value = pageIndex === 1 ? batch : [...accumulated.value, ...batch]
    tablePageContent.value = {
      total: accumulated.value.length,
      totalPage: resp.cursor ? pageIndex + 1 : pageIndex,
      pageIndex,
      pageSize: batch.length,
    }
    errText.value = ''
    searchDone.value = cursorNext.value === ''
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.serverRule.loadFailed')
  } finally {
    loading.value = false
  }
}

function search(): void {
  if (!canSearch.value || loading.value) return
  searchedOnce.value = true
  searchEpoch.value++
  tablePageIndex.value = 1
  cursorNext.value = ''
  tableRows.value = []
  accumulated.value = []
  tablePageContent.value = null
  selectedRow.value = null
  searchDone.value = false
  void loadBatch(1)
  void loadDist()
  // Top 500：已存在有效 Search + 开关开 → 查第一批（doc §5.2 情况 2）
  if (top500Enabled.value) void loadTop500(1)
}

function onPageIndexChange(idx: number): void {
  tablePageIndex.value = idx
  void loadBatch(idx)
}

/** 选中行切换：中/右图联动（接口 3 + 就地算），解除选中整块隐藏（§3.6） */
watch(selectedRow, (row) => {
  if (row) void loadCalRate()
})

/* ===== 右柱（接口 3，选中行时刷新 §3.4/§3.5） ===== */
const calRate = shallowRef<MESServerRuleCalRateDto>()
const calRateLoading = ref(false)
let calRateReqId = 0
async function loadCalRate(): Promise<void> {
  const row = selectedRow.value
  if (!row) return
  const reqId = ++calRateReqId
  calRateLoading.value = true
  try {
    const r = await fetchServerRuleCalRate({
      ...searchCond(),
      selectedServerCategory: row.serverCategory,
      selectedRuleName: row.ruleName,
    })
    if (reqId === calRateReqId && selectedRow.value === row) calRate.value = r
  } catch {
    if (reqId === calRateReqId) calRate.value = undefined
  } finally {
    calRateLoading.value = false
  }
}

/* ===== 中/右图 option ===== */
const midOption = computed(() => (selectedRow.value ? buildNestedPieOption(selectedRow.value) : undefined))
const rightOption = computed(() =>
  selectedRow.value ? buildCalRateOption(selectedRow.value.serverCategory, selectedRow.value, calRate.value) : undefined,
)
const chartTitle = computed(() => (cat.value ? `${env.value} : ${cat.value}` : env.value))

/* ===== Top 500 卡（接口 4，游标 50/批；开关 4 态 §5.2） ===== */
interface TopRow extends MESServerRulePerTop500Dto {
  _key: string
}
const top500Enabled = ref(false)
const top500RuleName = ref('')
const top500Rows = shallowRef<TopRow[]>([])
const top500Accumulated = shallowRef<TopRow[]>([])
const top500CursorNext = ref('')
const top500PageIndex = ref(1)
const top500PageContent = ref<{ total: number; totalPage: number; pageIndex: number; pageSize: number } | null>(null)
const top500Loading = ref(false)
const top500SearchDone = ref(false)

watch(top500Enabled, (on) => {
  // 情况 3：未 Search 就打开 → 只显示空表不查询；情况 4：Search 后打开 → 查第一批
  if (on && searchedOnce.value && top500Accumulated.value.length === 0) void loadTop500(1)
})

function top500Cond() {
  const rn = top500RuleName.value.trim()
  return { ...searchCond(), ruleName: rn || undefined }
}

async function loadTop500(pageIndex: number): Promise<void> {
  if (top500Loading.value) return
  const cursor = pageIndex === 1 ? '' : top500CursorNext.value
  if (pageIndex > 1 && !cursor) return
  top500Loading.value = true
  try {
    const resp = await fetchServerRuleTop500({ ...top500Cond(), cursor })
    const batch: TopRow[] = resp.contents.map((r) => ({ ...expandDynFields(r), _key: r.blockId }))
    top500Rows.value = batch
    top500CursorNext.value = resp.cursor
    top500Accumulated.value = pageIndex === 1 ? batch : [...top500Accumulated.value, ...batch]
    top500PageContent.value = {
      total: top500Accumulated.value.length,
      totalPage: resp.cursor ? pageIndex + 1 : pageIndex,
      pageIndex,
      pageSize: batch.length,
    }
    top500SearchDone.value = top500CursorNext.value === ''
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.serverRule.loadFailed')
  } finally {
    top500Loading.value = false
  }
}

function onTop500Page(idx: number): void {
  top500PageIndex.value = idx
  void loadTop500(idx)
}

/** Refetch：按当前 Rule Name 重查第一批（§5.3） */
function refetchTop500(): void {
  if (!searchedOnce.value || top500Loading.value) return
  top500PageIndex.value = 1
  top500CursorNext.value = ''
  top500Rows.value = []
  top500Accumulated.value = []
  top500PageContent.value = null
  top500SearchDone.value = false
  void loadTop500(1)
}

/* ===== 行动作（§5.5/§5.6）——弹窗与全量下载入参 = Top 500 行 blockId + startTime（模块 1 新契约，2026-12-23 联调迁移） ===== */
function openHang(row: TopRow): void {
  if (row.hangCount > 0) void openInteractiveDialog(HangDialog, { blockId: row.blockId, startTime: row.startTime })
}
function openRuleLog(row: TopRow): void {
  void openInteractiveDialog(RuleLogDialog, {
    blockId: row.blockId,
    startTime: row.startTime,
    ruleName: row.ruleName,
  })
}
async function fullLog(row: TopRow): Promise<void> {
  // 接口 11：后端拼 zip（{ruleName}_{块首行时间}.zip），文件名后端定名优先
  const { blob, filename } = await downloadFullLog({ blockId: row.blockId, startTime: row.startTime })
  downloadBlob(blob, filename ?? `${row.ruleName}-fulllog.zip`)
}

/** Top 500 more 菜单（§5.5）：Rule Log / Full Log 行操作 + 整表 Export */
function onRowAction(row: TopRow, key: string): void {
  if (key === 'ruleLog') openRuleLog(row)
  else if (key === 'fullLog') void fullLog(row)
  else if (key === 'export') void exportTop500()
}

/* ===== Export（上/下表共用；无视勾选全展开 Locked/Called，doc §4.6） ===== */
interface ExportDynCol {
  header: string
  kind: 'LOCK' | 'CALL'
  group: string
}
function exportColumns(): ExportDynCol[] {
  const cols: ExportDynCol[] = lockItems.value.map((g): ExportDynCol => ({ header: `Locked ${g}`, kind: 'LOCK', group: g }))
  cols.push(...callItems.value.map((g): ExportDynCol => ({ header: `Called ${g}`, kind: 'CALL', group: g })))
  return cols
}
async function exportUpper(): Promise<void> {
  const dyn = exportColumns()
  await exportRowsToExcel({
    sheetName: 'server_rule',
    columns: [
      { header: 'Server Category', value: (r: PerRow) => r.serverCategory },
      { header: 'Rule Name', value: (r: PerRow) => r.ruleName },
      { header: 'Inline', value: (r: PerRow) => (r.inline ? 'true' : 'false') },
      { header: 'Check Point', value: (r: PerRow) => `${Math.round(Math.min(1, Math.max(0, r.checkpoint)) * 100)}%` },
      { header: 'Count', value: (r: PerRow) => r.count },
      { header: 'Success CNT', value: (r: PerRow) => r.successCount },
      { header: 'Failed CNT', value: (r: PerRow) => r.failedCount },
      { header: 'Max', value: (r: PerRow) => r.max },
      { header: 'P98', value: (r: PerRow) => r.p98 },
      { header: 'P95', value: (r: PerRow) => r.p95 },
      { header: 'P90', value: (r: PerRow) => r.p90 },
      { header: 'Min', value: (r: PerRow) => r.min },
      { header: 'Total', value: (r: PerRow) => r.total },
      { header: 'Average', value: (r: PerRow) => r.average },
      { header: 'STDEV', value: (r: PerRow) => r.stdev },
      { header: 'Total Locked', value: (r: PerRow) => r.totalLocked },
      { header: 'Total Called', value: (r: PerRow) => r.totalCalled },
      ...dyn.map((d) => ({
        header: d.header,
        value: (r: PerRow) => r.costBreakDown?.find((c) => c.item === d.kind && c.group === d.group)?.summary ?? 0,
      })),
    ],
    rows: accumulated.value,
    fileName: t('perfReport.serverRule.exportUpperName'),
  })
}
async function exportTop500(): Promise<void> {
  const dyn = exportColumns()
  await exportRowsToExcel({
    sheetName: 'top_500',
    columns: [
      { header: 'Start Time', value: (r: TopRow) => r.startTime },
      { header: 'End Time', value: (r: TopRow) => r.endTime },
      { header: 'Server ID', value: (r: TopRow) => r.serverId },
      { header: 'Rule Name', value: (r: TopRow) => r.ruleName },
      { header: 'Cost Time', value: (r: TopRow) => r.costTime },
      { header: 'MES Cost Time', value: (r: TopRow) => r.mesCostTime },
      { header: 'Total Locked', value: (r: TopRow) => r.totalLocked },
      { header: 'Total Called', value: (r: TopRow) => r.totalCalled },
      { header: 'Hang Info', value: (r: TopRow) => r.hangCount },
      { header: 'Rule Result', value: (r: TopRow) => r.ruleResult },
      { header: 'Host IP', value: (r: TopRow) => r.hostIp },
      { header: 'TID', value: (r: TopRow) => r.tid },
      ...dyn.map((d) => ({
        header: d.header,
        value: (r: TopRow) => r.costBreakDown?.find((c) => c.item === d.kind && c.group === d.group)?.summary ?? 0,
      })),
    ],
    rows: top500Accumulated.value,
    fileName: t('perfReport.serverRule.exportTopName'),
  })
}

const fmt = (v: number | undefined): string => (v == null ? '' : (Math.round(v * 1000) / 1000).toString())
</script>

<template>
  <div class="vui-fill psr-page">
    <!-- 搜索卡：5 条件 + Search（doc §二） -->
    <FvCard border class="psr-search">
      <v-form class="psr-search__form" @submit.prevent="search">
        <FvTimer
          v-model="start"
          mode="datetime"
          precision="minute"
          required
          :label="t('perfReport.common.startTime')"
          :error-messages="issueMsg('start')"
        />
        <FvTimer
          v-model="end"
          mode="datetime"
          precision="minute"
          required
          :label="t('perfReport.common.endTime')"
          :error-messages="issueMsg('end')"
        />
        <FvTextSelect v-model="env" :items="envItems" :label="t('perfReport.common.environment')" required />
        <FvTextSelect v-model="cat" :items="catItems" :label="t('perfReport.common.serverCategory')" />
        <FvTextSelect v-model="ruleResult" :items="ruleResultItems" :label="t('perfReport.common.ruleResult')" />
        <FvSearchButton :disabled="!canSearch || loading" :loading="loading" />
      </v-form>
    </FvCard>

    <FvAlertStrip v-if="errText" kind="error" :text="errText" class="psr-error" />

    <!-- Rule Report 卡（§三）：上三图 + 上表 + 表下 Export/Top 500 开关 -->
    <FvCard border class="psr-report">
      <div class="psr-charts">
        <ChartPanel
          :key="`dist-${searchEpoch}`"
          class="psr-charts__item"
          :title="chartTitle"
          :subtitle="t('perfReport.serverRule.allRulesCost')"
          file-name="all-rules-cost"
          :height="260"
          :option="distOption"
        />
        <template v-if="selectedRow">
          <ChartPanel
            :key="`mid-${selectedRow._key}-${searchEpoch}`"
            class="psr-charts__item"
            :title="chartTitle"
            :subtitle="selectedRow.ruleName"
            file-name="rule-cost-breakdown"
            :height="260"
            :option="midOption"
          />
          <ChartPanel
            :key="`rate-${selectedRow._key}-${searchEpoch}`"
            class="psr-charts__item"
            :title="chartTitle"
            :subtitle="selectedRow.ruleName"
            file-name="rule-cal-rate"
            :height="260"
            :loading="calRateLoading"
            :option="rightOption"
          />
        </template>
      </div>

      <div class="psr-table">
        <FvTable
          :data="tableRows"
          v-model:selected="selectedRow"
          :loading="loading"
          :page-content="tablePageContent"
          infinite
          select-mode="single"
          row-key="_key"
          :page-index="tablePageIndex"
          @update:page-index="onPageIndexChange"
        >
          <FvTableHeader :title="t('perfReport.serverRule.col.serverCategory')" data-key="serverCategory" />
          <FvTableHeader :title="t('perfReport.serverRule.col.ruleName')" data-key="ruleName" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono">{{ (item as PerRow).ruleName }}</span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('perfReport.serverRule.col.inline')" data-key="inline" header-type="custom">
            <template #default="{ item }">
              {{ (item as PerRow).inline ? 'true' : 'false' }}
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('perfReport.serverRule.col.checkpoint')" data-key="checkpoint" header-type="custom" align="end">
            <template #default="{ item }">
              {{ Math.round(Math.min(1, Math.max(0, (item as PerRow).checkpoint)) * 100) }}%
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('perfReport.serverRule.col.count')" data-key="count" align="end" />
          <FvTableHeader :title="t('perfReport.serverRule.col.successCount')" data-key="successCount" align="end" />
          <FvTableHeader :title="t('perfReport.serverRule.col.failedCount')" data-key="failedCount" align="end" />
          <FvTableHeader v-for="d in dynCols" :key="d.key" :title="d.title" :data-key="d.key" header-type="custom" align="end">
            <template #default="{ item }">
              {{ fmt((item as PerRow & Record<string, number>)[d.key]) }}
            </template>
          </FvTableHeader>
          <!-- 8 个耗时列（秒）：统一 fmt 3 位小数——真实后端 average/stdev 为完整浮点（2026-12-23 联调），
               mock 两位小数时期未暴露；与动态耗时列同口径 -->
          <FvTableHeader
            v-for="k in COST_COLS"
            :key="k"
            :title="t(`perfReport.serverRule.col.${k}`)"
            :data-key="k"
            header-type="custom"
            align="end"
          >
            <template #default="{ item }">
              {{ fmt((item as PerRow & Record<string, number>)[k]) }}
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('perfReport.serverRule.col.totalLocked')" data-key="totalLocked" align="end" />
          <FvTableHeader :title="t('perfReport.serverRule.col.totalCalled')" data-key="totalCalled" align="end" />
        </FvTable>
        <div class="psr-table__foot">
          <span v-if="searchDone" class="psr-done">{{ t('perfReport.ruleDaily.searchDone') }}</span>
          <FvIconButton icon="fas fa-table-columns" :label="t('perfReport.serverRule.drawer.entry')" @click="drawerOpen = true" />
          <FvNormalButton :disabled="accumulated.length === 0" @click="exportUpper">
            {{ t('perfReport.serverRule.export') }}
          </FvNormalButton>
          <FvSwitch v-model="top500Enabled" :label="t('perfReport.serverRule.top500')" class="psr-table__top500" />
        </div>
      </div>
    </FvCard>

    <!-- Top 500 卡（§五）：开关开时显示在 Rule Report 卡下方 -->
    <FvCard v-if="top500Enabled" border class="psr-top">
      <div class="psr-top__bar">
        <FvTextInput
          v-model="top500RuleName"
          :label="t('perfReport.common.ruleName')"
          :placeholder="t('perfReport.serverRule.top500Exact')"
        />
        <FvNormalButton :disabled="!searchedOnce || top500Loading" @click="refetchTop500">
          {{ t('perfReport.serverRule.refetch') }}
        </FvNormalButton>
        <span v-if="top500SearchDone" class="psr-done">{{ t('perfReport.ruleDaily.searchDone') }}</span>
      </div>
      <FvTable
        :data="top500Rows"
        :loading="top500Loading"
        :page-content="top500PageContent"
        infinite
        row-key="_key"
        :page-index="top500PageIndex"
        @update:page-index="onTop500Page"
        @more-select="(p: { item: unknown; key: string | symbol }) => onRowAction(p.item as TopRow, String(p.key))"
      >
        <FvTableHeader :title="t('perfReport.serverRule.col.startTime')" data-key="startTime" header-type="custom">
          <template #default="{ item }">
            <span class="vui-mono">{{ (item as TopRow).startTime }}</span>
          </template>
        </FvTableHeader>
        <FvTableHeader :title="t('perfReport.serverRule.col.endTime')" data-key="endTime" header-type="custom">
          <template #default="{ item }">
            <span class="vui-mono">{{ (item as TopRow).endTime }}</span>
          </template>
        </FvTableHeader>
        <FvTableHeader :title="t('perfReport.serverRule.col.serverId')" data-key="serverId" header-type="custom">
          <template #default="{ item }">
            <span class="vui-mono">{{ (item as TopRow).serverId }}</span>
          </template>
        </FvTableHeader>
        <FvTableHeader :title="t('perfReport.serverRule.col.ruleName')" data-key="ruleName" header-type="custom">
          <template #default="{ item }">
            <span class="vui-mono">{{ (item as TopRow).ruleName }}</span>
          </template>
        </FvTableHeader>
        <FvTableHeader :title="t('perfReport.serverRule.col.costTime')" data-key="costTime" header-type="custom" align="end" sort>
          <template #default="{ item }">
            {{ fmt((item as TopRow).costTime) }}
          </template>
        </FvTableHeader>
        <FvTableHeader v-for="d in dynCols" :key="d.key" :title="d.title" :data-key="d.key" header-type="custom" align="end" sort>
          <template #default="{ item }">
            {{ fmt((item as TopRow & Record<string, number>)[d.key]) }}
          </template>
        </FvTableHeader>
        <FvTableHeader :title="t('perfReport.serverRule.col.mesCostTime')" data-key="mesCostTime" header-type="custom" align="end">
          <template #default="{ item }">
            {{ fmt((item as TopRow).mesCostTime) }}
          </template>
        </FvTableHeader>
        <FvTableHeader :title="t('perfReport.serverRule.col.totalLocked')" data-key="totalLocked" align="end" />
        <FvTableHeader :title="t('perfReport.serverRule.col.totalCalled')" data-key="totalCalled" align="end" />
        <FvTableHeader :title="t('perfReport.serverRule.col.hangInfo')" data-key="hangCount" header-type="custom" align="end" sort>
          <template #default="{ item }">
            <button
              v-if="(item as TopRow).hangCount > 0"
              type="button"
              class="psr-hang-btn"
              :aria-label="t('perfReport.serverRule.hang.title')"
              @click="openHang(item as TopRow)"
            >
              {{ (item as TopRow).hangCount }}
            </button>
          </template>
        </FvTableHeader>
        <FvTableHeader :title="t('perfReport.serverRule.col.ruleResult')" data-key="ruleResult" />
        <FvTableHeader :title="t('perfReport.serverRule.col.hostIp')" data-key="hostIp" header-type="custom">
          <template #default="{ item }">
            <span class="vui-mono">{{ (item as TopRow).hostIp }}</span>
          </template>
        </FvTableHeader>
        <FvTableHeader :title="t('perfReport.serverRule.col.tid')" data-key="tid" header-type="custom">
          <template #default="{ item }">
            <span class="vui-mono">{{ (item as TopRow).tid }}</span>
          </template>
        </FvTableHeader>
        <FvTableHeader
          :title="t('perfReport.serverRule.col.actions')"
          data-key="_actions"
          header-type="action"
          :actions="['more']"
          :more-menu="[
            { key: 'ruleLog', label: t('perfReport.serverRule.ruleLogBtn'), icon: 'fas fa-scroll' },
            { key: 'fullLog', label: t('perfReport.serverRule.fullLogBtn'), icon: 'fas fa-download' },
            { key: 'export', label: t('perfReport.serverRule.exportRow'), icon: 'fas fa-file-excel' },
          ]"
        />
      </FvTable>
    </FvCard>

    <ColumnSettingsDrawer
      v-model="drawerOpen"
      :settings="columnSettings"
      :lock-items="lockItems"
      :call-items="callItems"
      @apply="applyCols"
    />
  </div>
</template>

<style scoped>
.psr-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
}
.psr-search {
  flex: 0 0 auto;
}
.psr-search__form {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px 16px;
  padding: 12px;
}
.psr-error {
  flex: 0 0 auto;
}
.psr-report {
  flex: 1 1 auto;
  min-height: 320px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.psr-charts {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
}
.psr-charts__item {
  border: 1px solid var(--vui-border);
  border-radius: var(--vui-radius-s);
  min-width: 0;
}
.psr-table {
  flex: 1 1 auto;
  min-height: 240px;
  display: flex;
  flex-direction: column;
}
.psr-table > :first-child {
  flex: 1 1 auto;
  min-height: 0;
}
.psr-table__foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px 10px;
}
.psr-table__top500 {
  margin-left: auto;
}
.psr-done {
  font-size: 12px;
  color: var(--vui-text-secondary);
}
.psr-top {
  flex: 0 1 auto;
  display: flex;
  flex-direction: column;
  min-height: 280px;
}
.psr-top__bar {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  padding: 10px 12px 0;
}
.psr-hang-btn {
  border: none;
  background: transparent;
  color: var(--vui-primary);
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
  padding: 2px 6px;
  text-decoration: underline;
}
</style>
