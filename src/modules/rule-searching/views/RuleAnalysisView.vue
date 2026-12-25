<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import dayjs from 'dayjs'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import { downloadBlob } from '@/shared/utils/download'
import { usePermissionStore } from '@/app/stores/permission'
import { downloadFullLog } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import FvCard from '@/shared/components/FvCard.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import FvSwitch from '@/shared/components/FvSwitch.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvEllipsisCopy from '@/shared/components/FvEllipsisCopy.vue'
import { msToSeconds, validateTimeRange } from '@/shared/utils/time'
import ColumnSettingsDrawer from '../components/ColumnSettingsDrawer.vue'
import RuleCompareDialog from '../dialogs/RuleCompareDialog.vue'
import { buildResultColumns, cellText, TID_MAX_CHARS } from '../components/resultColumns'
import { useAnalysisStore } from '../stores/analysis'

import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'
import type { ComponentPublicInstance } from 'vue'

/**
 * MES Rule 失效性分析页（模块 1 · 功能 2，doc 02，2026-12-16 新建；2026-12-25 用户定稿改中文名）：
 * 上=Source 区（问题样本：5 条件检索 + 升序游标列表 + Export/可选列）；
 * 中=Target 区（对照基准：Same X 七开关 + 自有时间 + Deep Search；门禁=Source 选中 1 条，
 * 未选中全区禁用；Source 换选/取消 → Target 条件复位+列表清空+开关回全关 §3.5）；
 * 两列表共用一份列设置（一个抽屉实例驱动两表 §2.6）+ 横向滚动偏移同步（getScrollEl 出口）；
 * 对比入口：Compare Rule Info（弹窗比对）/ Download Rule Info（Source 行块日志 zip，权限管控）。
 * 权限＝功能级菜单 + DownloadAllLog（Download Rule Info 禁用）。
 */
const FEATURE_URL = '/log-searching/rule-analysis'
const { t } = useI18n()
const store = useAnalysisStore()
const permission = usePermissionStore()
const canDownloadAllLog = permission.hasControl(FEATURE_URL, 'rule-searching.analysis-download-all-log')

const {
  envOptions,
  sourceFilters,
  sourceSelected,
  targetFilters,
  sameX,
  deepSearch,
  targetSelected,
  sBatchRows,
  sAccumulated,
  sPageIndex,
  sPageContent,
  sLoading,
  sLoadError,
  tBatchRows,
  tAccumulated,
  tPageIndex,
  tPageContent,
  tLoading,
  tLoadError,
  columns,
  dynamicColumns,
} = storeToRefs(store)

onMounted(() => {
  store.loadOptions()
  void nextTick(wireScrollSync)
})

// ===== Source 检索（Environment/TID 必填；时间 ≤1 天即时校验 §2.3） =====
const sourceTimeIssues = computed(() => validateTimeRange(sourceFilters.value.startTime, sourceFilters.value.endTime))
const sourceStartErrors = computed(() =>
  sourceTimeIssues.value.filter((i) => i.field === 'start' || i.field === 'both').map((i) => t(i.key)),
)
const sourceEndErrors = computed(() =>
  sourceTimeIssues.value.filter((i) => i.field === 'end' || i.field === 'both').map((i) => t(i.key)),
)

/** 必填条件红提示实时挂控件（2026-12-25 用户定稿，同模块 3 TXN 负载报告页口径：
 *  必填项红星、违反条件即红 Hint、有任一红 Hint 查询钮禁用，不再走 Toast） */
const sourceEnvErrors = computed(() => (sourceFilters.value.env ? [] : [t('ruleSearch.analysis.envRequired')]))
const sourceTidErrors = computed(() => (sourceFilters.value.tid ? [] : [t('ruleSearch.analysis.tidRequired')]))
const canSearchSource = computed(
  () =>
    sourceTimeIssues.value.length === 0 &&
    sourceEnvErrors.value.length === 0 &&
    sourceTidErrors.value.length === 0,
)

function onSearchSource() {
  if (!canSearchSource.value || sLoading.value) return
  store.searchSource()
}

// ===== Target 检索（门禁=Source 选中；Same Environment 勾上=取 Source 行 env） =====
const targetEnabled = computed(() => sourceSelected.value !== null)

const targetTimeIssues = computed(() => validateTimeRange(targetFilters.value.startTime, targetFilters.value.endTime))
const targetStartErrors = computed(() =>
  targetTimeIssues.value.filter((i) => i.field === 'start' || i.field === 'both').map((i) => t(i.key)),
)
const targetEndErrors = computed(() =>
  targetTimeIssues.value.filter((i) => i.field === 'end' || i.field === 'both').map((i) => t(i.key)),
)

/** 环境必填——但勾了 Same Environment 时取 Source 行值、控件禁用，不再要求手填（store §3.1 同口径） */
const targetEnvErrors = computed(() =>
  targetFilters.value.env || sameX.value.environment ? [] : [t('ruleSearch.analysis.envRequired')],
)
/** 校验不通过即禁用查询钮、红 Hint 实时落控件（2026-12-25 用户定稿，与 Source 区同口径，Toast 已撤） */
const canSearchTarget = computed(
  () => targetEnabled.value && targetTimeIssues.value.length === 0 && targetEnvErrors.value.length === 0,
)

function onSearchTarget() {
  if (!canSearchTarget.value || tLoading.value) return
  store.searchTarget()
}

// 开关名里的字段名走各控件同名词典键（2026-12-24 翻译走查：随语言切换，不再写死英文）
// 2026-12-25 用户定稿拆两档：环境/主机IP/Server ID 常驻首行；EQP/Carrier/Lot/Rule 结果进第二行折叠区（默认隐藏）
const SAME_X_BASE = [
  { key: 'environment', labelKey: 'ruleSearch.filter.env' },
  { key: 'hostIp', labelKey: 'ruleSearch.filter.ipaddress' },
  { key: 'serverId', labelKey: 'ruleSearch.columns.serverId' },
] as const
const SAME_X_MORE = [
  { key: 'eqp', labelKey: 'ruleSearch.filter.eqp' },
  { key: 'carrier', labelKey: 'ruleSearch.filter.carrier' },
  { key: 'lot', labelKey: 'ruleSearch.filter.lot' },
  { key: 'ruleResult', labelKey: 'ruleSearch.filter.ruleResult' },
] as const

/** Same X 折叠区开关（默认隐藏，同功能 1「展开更多条件」机制；收起即清空四个勾选，不留隐式条件） */
const sameXMore = ref(false)
function toggleSameXMore() {
  sameXMore.value = !sameXMore.value
  if (!sameXMore.value) {
    for (const f of SAME_X_MORE) sameX.value[f.key] = false
  }
}

// ===== 列头（两表共用一份列设置 §2.6；无 Server Hang 段 §2.5） =====
const visibleColumns = computed(() => buildResultColumns(columns.value, dynamicColumns.value, t))
const fixedCols = computed(() => visibleColumns.value.filter((c) => !c.kind.startsWith('breakdown')))
const dynOnly = computed(() => visibleColumns.value.filter((c) => c.kind.startsWith('breakdown')))

const monoKeys = new Set([
  'environment',
  'ipaddress',
  'serverId',
  'ruleName',
  'requestType',
  'startTime',
  'endTime',
  'ruleResult',
  'execStatus',
])
function cellClass(col: { key: string }): string | undefined {
  return monoKeys.has(col.key) ? 'vui-mono' : undefined
}

function secondsText(item: MESRuleInfoDto, key: keyof MESRuleInfoDto): string {
  return `${msToSeconds(Number(item[key]))} s`
}
function breakdownText(item: MESRuleInfoDto, col: { kind: 'lock' | 'call'; name: string }): string {
  const group = col.kind === 'lock' ? 'LOCK' : 'CALL'
  const hit = item.costBreakDown.find((b) => b.group === group && b.item === col.name)
  return hit ? `${msToSeconds(hit.summary)} s` : ''
}

// ===== 双表横向滚动同步（§2.6 偏移同步；只同步 scrollLeft，纵向各滚各的） =====
const sourceTableRef = ref<ComponentPublicInstance | null>(null)
const targetTableRef = ref<ComponentPublicInstance | null>(null)
let syncing = false
let unwires: (() => void)[] = []

type TableWithScroll = ComponentPublicInstance & { getScrollEl: () => HTMLElement | null }

function wireScrollSync(): void {
  const a = (sourceTableRef.value as TableWithScroll | null)?.getScrollEl?.() ?? null
  const b = (targetTableRef.value as TableWithScroll | null)?.getScrollEl?.() ?? null
  if (!a || !b) return
  const forward = () => {
    if (syncing || a.scrollLeft === b.scrollLeft) return
    syncing = true
    b.scrollLeft = a.scrollLeft
    syncing = false
  }
  const backward = () => {
    if (syncing || a.scrollLeft === b.scrollLeft) return
    syncing = true
    a.scrollLeft = b.scrollLeft
    syncing = false
  }
  a.addEventListener('scroll', forward, { passive: true })
  b.addEventListener('scroll', backward, { passive: true })
  unwires = [
    () => a.removeEventListener('scroll', forward),
    () => b.removeEventListener('scroll', backward),
  ]
}

onBeforeUnmount(() => {
  for (const u of unwires) u()
})

// ===== 列设置抽屉（两表共用一份 §2.6；2026-12-25 用户定稿=唯一入口在 Source 结果卡右下角，Target 行钮已撤） =====
const columnsOpen = ref(false)

// ===== Export（§2.7/§3.8）：已加载全部行、只导显示中的列；Source_/Target_ 前缀区分 =====
const exporting = ref(false)

async function onExport(side: 'source' | 'target') {
  exporting.value = true
  try {
    const rows = side === 'source' ? sAccumulated.value : tAccumulated.value
    const exportColumns = buildResultColumns(columns.value, dynamicColumns.value, t)
    const { default: ExcelJS } = await import('exceljs')
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet(side === 'source' ? 'Source' : 'Target')
    sheet.columns = exportColumns.map((c) => ({ header: c.title, key: c.key, width: 22 }))
    for (const row of rows) {
      const record: Record<string, string> = {}
      for (const col of exportColumns) record[col.key] = cellText(row, col)
      sheet.addRow(record)
    }
    const buffer = await workbook.xlsx.writeBuffer()
    const ts = dayjs().format('YYYYMMDDHHmmss')
    const name = side === 'source' ? t('ruleSearch.analysis.sourceExportName') : t('ruleSearch.analysis.targetExportName')
    downloadBlob(
      new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `${name}_${ts}.xlsx`,
    )
  } finally {
    exporting.value = false
  }
}

// ===== 对比 / Download Rule Info（§4.1：Target 选中 1 行；下载的是 Source 那条） =====
const compareOpen = ref(false)
const comparing = computed(() => sourceSelected.value !== null && targetSelected.value !== null)

function onCompare() {
  if (!comparing.value) return
  compareOpen.value = true
}

const downloading = ref(false)
async function onDownloadRuleInfo() {
  const src = sourceSelected.value
  if (!src || downloading.value) return
  downloading.value = true
  try {
    const { blob, filename } = await downloadFullLog({ blockId: src.blockId, startTime: src.startTime })
    downloadBlob(blob, filename ?? `MESRuleFullLog_${dayjs().format('YYYYMMDDHHmmss')}.zip`)
  } finally {
    downloading.value = false
  }
}
</script>

<template>
  <!-- vui-fill（tokens.css 满高页约定，用户定稿 2026-12-24）：页面整体不滚动，纵向滚动只发生在两张结果表
       各自的表格区（均分剩余高度）。此前根节点漏挂——表格随行数无限长高、整页滚动，触底续拉退化成「查询即全量拉取」 -->
  <section class="vui-analysis-page vui-fill">
    <!-- 页名由顶栏面包屑承载，卡上不再重复大字（用户定稿 2026-12-24，三页同口径） -->

    <!-- Source 区（问题样本） -->
    <FvCard border class="vui-analysis-page__search">
      <div class="pa-4 vui-analysis-page__body">
        <div class="text-subtitle-2 font-weight-bold mb-2">{{ t('ruleSearch.analysis.sourceTitle') }}</div>
        <!-- 五等分一行（2026-12-25 用户定稿，同模块 3 TXN 负载报告页口径）：开始/结束时间占第 1、2 格，
             环境/Rule 名称/TID 占 3~5 格，带前缀图标的查询钮跟在 TID 后；校验不通过即禁用（原因见各控件红 Hint） -->
        <div class="vui-source-grid">
          <FvTimer
            v-model="sourceFilters.startTime"
            mode="datetime"
            precision="minute"
            required
            :label="t('ruleSearch.filter.startTime')"
            :error-messages="sourceStartErrors"
          />
          <FvTimer
            v-model="sourceFilters.endTime"
            mode="datetime"
            precision="minute"
            required
            :label="t('ruleSearch.filter.endTime')"
            :error-messages="sourceEndErrors"
          />
          <FvTextSelect
            v-model="sourceFilters.env"
            :items="envOptions"
            required
            :label="t('ruleSearch.filter.env')"
            :error-messages="sourceEnvErrors"
          />
          <FvTextInput v-model="sourceFilters.ruleName" :label="t('ruleSearch.filter.ruleName')" />
          <FvTextInput
            v-model="sourceFilters.tid"
            required
            :label="t('ruleSearch.filter.tid')"
            :error-messages="sourceTidErrors"
          />
          <FvSearchButton :disabled="!canSearchSource || sLoading" :loading="sLoading" @click="onSearchSource" />
        </div>
      </div>
    </FvCard>

    <FvCard class="mb-4 vui-analysis-page__result">
      <FvAlertStrip v-if="sLoadError" kind="error" class="ma-4" :title="t('ruleSearch.states.errorTitle')">
        <FvNormalButton size="small" color="error" variant="text" @click="store.sRetry()">
          {{ t('common.retry') }}
        </FvNormalButton>
      </FvAlertStrip>

      <FvTable
        ref="sourceTableRef"
        v-model:selected="sourceSelected"
        v-model:page-index="sPageIndex"
        class="vui-analysis-page__table"
        :data="sBatchRows"
        :page-content="sPageContent"
        :loading="sLoading"
        infinite
        row-key="blockId"
        select-mode="single"
        end-hint
      >
        <template v-for="col in fixedCols" :key="col.key">
          <FvTableHeader
            v-if="col.kind === 'multi'"
            :title="col.title"
            :data-key="col.key"
            header-type="multiValue"
            :header-class="cellClass(col)"
          />
          <FvTableHeader
            v-else-if="col.kind === 'result'"
            :title="col.title"
            :data-key="col.key"
            header-type="custom"
            :header-class="cellClass(col)"
          >
            <template #default="{ item }">
              <span :class="{ 'vui-cell--cancel': (item as MESRuleInfoDto).ruleResult === 'CANCELRULE' }">
                {{ (item as MESRuleInfoDto).ruleResult }}
              </span>
            </template>
          </FvTableHeader>
          <FvTableHeader
            v-else-if="col.kind === 'seconds'"
            :title="col.title"
            :data-key="col.key"
            header-type="custom"
            :header-class="cellClass(col)"
          >
            <template #default="{ item }">{{ secondsText(item as MESRuleInfoDto, col.key as keyof MESRuleInfoDto) }}</template>
          </FvTableHeader>
          <!-- TID：单值等宽直显；超 TID_MAX_CHARS 字缩写、每格带复制钮（shared FvEllipsisCopy，用户定稿 2026-12-24）。
               custom 格不吃 header-class，等宽类直接挂组件根节点 -->
          <FvTableHeader
            v-else-if="col.kind === 'tid'"
            :title="col.title"
            :data-key="col.key"
            header-type="custom"
          >
            <template #default="{ item }">
              <FvEllipsisCopy
                class="vui-mono"
                :text="(item as MESRuleInfoDto).tid"
                :max-chars="TID_MAX_CHARS"
                :copy-label="t('ruleSearch.tid.copy')"
              />
            </template>
          </FvTableHeader>
          <FvTableHeader v-else :title="col.title" :data-key="col.key" :header-class="cellClass(col)" />
        </template>
        <FvTableHeader
          v-for="d in dynOnly"
          :key="`dyn:${d.kind}:${d.breakdownName}`"
          :title="d.title"
          :data-key="d.key"
          header-type="custom"
        >
          <template #default="{ item }">
            {{ breakdownText(item as MESRuleInfoDto, { kind: d.kind === 'breakdown-lock' ? 'lock' : 'call', name: d.breakdownName ?? '' }) }}
          </template>
        </FvTableHeader>
      </FvTable>

      <v-divider />
      <div class="d-flex align-center ga-3 pa-3">
        <FvNormalButton
          variant="outlined"
          :disabled="sLoading || sBatchRows.length === 0"
          @click="onExport('source')"
        >
          {{ t('ruleSearch.buttons.export') }}
        </FvNormalButton>
        <v-spacer />
        <!-- 可选列：Source/Target 共用一个入口，钉在 Source 右下角（2026-12-25 用户定稿；两表本就共用一份列设置） -->
        <FvNormalButton variant="outlined" :disabled="sLoading" @click="columnsOpen = true">
          {{ t('common.optionalColumns') }}
        </FvNormalButton>
      </div>
    </FvCard>

    <!-- Target 区（对照基准）：门禁=Source 选中 1 条 §3.1 -->
    <FvCard
      border
      class="vui-analysis-page__search vui-analysis-page__search--target"
      :class="{ 'vui-target--gated': !targetEnabled }"
    >
      <div class="pa-4 vui-analysis-page__body">
        <div class="text-subtitle-2 font-weight-bold mb-2">{{ t('ruleSearch.analysis.targetTitle') }}</div>

        <!-- Same X 开关行 1（2026-12-25 用户定稿：4 等分、每开关占一格；常驻三开关 + 展开/收起钮占第 4 格） -->
        <div class="vui-samex-grid mb-1">
          <FvSwitch
            v-for="f in SAME_X_BASE"
            :key="f.key"
            v-model="sameX[f.key]"
            :label="t('ruleSearch.buttons.sameAs', { field: t(f.labelKey) })"
            :disabled="!targetEnabled"
          />
          <FvPrimaryButton variant="text" class="vui-samex-toggle" @click="toggleSameXMore">
            <v-icon :icon="sameXMore ? 'fas fa-angles-up' : 'fas fa-angles-down'" start size="14" />
            {{ sameXMore ? t('common.collapseMore') : t('common.expandMore') }}
          </FvPrimaryButton>
        </div>

        <!-- Same X 开关行 2（折叠区，默认隐藏；四开关各占一格，收起即清空勾选不留隐式条件） -->
        <div v-if="sameXMore" class="vui-samex-grid mb-1">
          <FvSwitch
            v-for="f in SAME_X_MORE"
            :key="f.key"
            v-model="sameX[f.key]"
            :label="t('ruleSearch.buttons.sameAs', { field: t(f.labelKey) })"
            :disabled="!targetEnabled"
          />
        </div>

        <!-- 检索行（2026-12-25 用户定稿，与 Source 区同口径）：五等分，开始/结束时间占第 1、2 格、环境第 3 格，
             深度检索开关与查询钮（带前缀图标）同组紧跟环境后（开关垂直居中于钮）；
             必填红星 + 红 Hint + 违反即禁用（Same Environment 勾上时环境免填不标错） -->
        <div class="vui-target-grid">
          <FvTimer
            v-model="targetFilters.startTime"
            mode="datetime"
            precision="minute"
            required
            :label="t('ruleSearch.filter.startTime')"
            :error-messages="targetStartErrors"
            :disabled="!targetEnabled"
          />
          <FvTimer
            v-model="targetFilters.endTime"
            mode="datetime"
            precision="minute"
            required
            :label="t('ruleSearch.filter.endTime')"
            :error-messages="targetEndErrors"
            :disabled="!targetEnabled"
          />
          <FvTextSelect
            v-model="targetFilters.env"
            :items="envOptions"
            required
            :label="t('ruleSearch.filter.env')"
            :error-messages="targetEnvErrors"
            :disabled="!targetEnabled || sameX.environment"
          />
          <!-- 深度检索开关不单独占格：与查询钮同组（开关垂直居中于钮），整组紧跟环境框后（2026-12-25 用户定稿） -->
          <div class="vui-target-actions">
            <FvSwitch
              v-model="deepSearch"
              :label="t('ruleSearch.buttons.deepSearch')"
              :disabled="!targetEnabled"
            />
            <FvSearchButton :disabled="!canSearchTarget || tLoading" :loading="tLoading" @click="onSearchTarget" />
          </div>
        </div>

      </div>
    </FvCard>

    <FvCard class="vui-analysis-page__result">
      <FvAlertStrip v-if="tLoadError" kind="error" class="ma-4" :title="t('ruleSearch.states.errorTitle')">
        <FvNormalButton size="small" color="error" variant="text" @click="store.tRetry()">
          {{ t('common.retry') }}
        </FvNormalButton>
      </FvAlertStrip>

      <FvTable
        ref="targetTableRef"
        v-model:selected="targetSelected"
        v-model:page-index="tPageIndex"
        class="vui-analysis-page__table"
        :data="tBatchRows"
        :page-content="tPageContent"
        :loading="tLoading"
        infinite
        row-key="blockId"
        select-mode="single"
        end-hint
      >
        <template v-for="col in fixedCols" :key="col.key">
          <FvTableHeader
            v-if="col.kind === 'multi'"
            :title="col.title"
            :data-key="col.key"
            header-type="multiValue"
            :header-class="cellClass(col)"
          />
          <FvTableHeader
            v-else-if="col.kind === 'result'"
            :title="col.title"
            :data-key="col.key"
            header-type="custom"
            :header-class="cellClass(col)"
          >
            <template #default="{ item }">
              <span :class="{ 'vui-cell--cancel': (item as MESRuleInfoDto).ruleResult === 'CANCELRULE' }">
                {{ (item as MESRuleInfoDto).ruleResult }}
              </span>
            </template>
          </FvTableHeader>
          <FvTableHeader
            v-else-if="col.kind === 'seconds'"
            :title="col.title"
            :data-key="col.key"
            header-type="custom"
            :header-class="cellClass(col)"
          >
            <template #default="{ item }">{{ secondsText(item as MESRuleInfoDto, col.key as keyof MESRuleInfoDto) }}</template>
          </FvTableHeader>
          <!-- TID：同 Source 表（shared FvEllipsisCopy） -->
          <FvTableHeader
            v-else-if="col.kind === 'tid'"
            :title="col.title"
            :data-key="col.key"
            header-type="custom"
          >
            <template #default="{ item }">
              <FvEllipsisCopy
                class="vui-mono"
                :text="(item as MESRuleInfoDto).tid"
                :max-chars="TID_MAX_CHARS"
                :copy-label="t('ruleSearch.tid.copy')"
              />
            </template>
          </FvTableHeader>
          <FvTableHeader v-else :title="col.title" :data-key="col.key" :header-class="cellClass(col)" />
        </template>
        <FvTableHeader
          v-for="d in dynOnly"
          :key="`dyn:${d.kind}:${d.breakdownName}`"
          :title="d.title"
          :data-key="d.key"
          header-type="custom"
        >
          <template #default="{ item }">
            {{ breakdownText(item as MESRuleInfoDto, { kind: d.kind === 'breakdown-lock' ? 'lock' : 'call', name: d.breakdownName ?? '' }) }}
          </template>
        </FvTableHeader>
      </FvTable>

      <v-divider />
      <div class="d-flex align-center ga-3 pa-3">
        <FvNormalButton
          variant="outlined"
          :disabled="!targetEnabled || tLoading || tBatchRows.length === 0"
          @click="onExport('target')"
        >
          {{ t('ruleSearch.buttons.export') }}
        </FvNormalButton>
        <v-divider vertical class="mx-2 my-1" />
        <!-- Download Rule Info：Target 选中 1 行 + DownloadAllLog 权限；下载的是 Source 那条（§4.1） -->
        <FvPrimaryButton :disabled="!targetSelected || !canDownloadAllLog || downloading" @click="onDownloadRuleInfo">
          {{ t('ruleSearch.buttons.downloadRuleInfo') }}
        </FvPrimaryButton>
        <FvPrimaryButton :disabled="!comparing" @click="onCompare">
          {{ t('ruleSearch.buttons.compare') }}
        </FvPrimaryButton>
      </div>
    </FvCard>

    <!-- 设置与 Lock / Call 候选由本页 store 注入、确认结果写回本页 store（记忆键独立，不与功能 1 互染）——
         此前抽屉内部绑死功能 1 的 store：本页表头不随之变化，反而改写了功能 1 的列设置（2026-12-24 修） -->
    <ColumnSettingsDrawer
      v-model="columnsOpen"
      :settings="columns"
      :lock-items="store.lockObjectOptions"
      :call-items="store.callSysOptions"
      @apply="store.applyColumns"
    />
    <!-- 换选/重开 Compare 清空重取：v-if 双选中才挂载，宿主全新实例天然重取 §4.2 -->
    <RuleCompareDialog
      v-if="comparing"
      v-model="compareOpen"
      :source="sourceSelected as MESRuleInfoDto"
      :target="targetSelected as MESRuleInfoDto"
    />
  </section>
</template>

<style scoped>
/* 满高布局链（用户管理页同构，用户定稿 2026-12-24）：页面为 flex 列——两张结果卡均分剩余高度（basis 0）并各自
   收成 flex 列，FvTable 在卡内收高、表内滚动，卡底操作按钮行固定在滚动区之外。
   页面整体不出滚动条：结果卡各保底 150px（约表头 + 近一整行 + 按钮行；再抬下限会把搜索卡的查询钮裁掉半截，
   900px 高实测 172px 档即如此）；空间仍不够时只压 Source 搜索卡（单行、卡内滚动兜底），Target 搜索卡不压缩（2026-12-25 用户定稿）。
   卡片间距 3px（用户定稿 2026-12-24：搜索卡→表格卡与用户模块拉齐，原 16px）；Source 表→Target 搜索卡是
   两个区的分界，保留 16px（mb-4）。两表刷新钮已隐藏（2026-12-25 用户定稿），重查走各自检索行的「查询」 */
.vui-analysis-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

/* 搜索卡：常规高度下保持自然高；仅当结果卡已到下限仍放不下时才收缩（卡内 .pa-4 条件区滚动） */
.vui-analysis-page__search {
  flex: 0 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 纵向分配（2026-12-25 用户定稿：source 调小、target 调大）——Target 卡要容纳开关行+检索行+折叠行
   多行，永不压缩（展开「更多条件」也整卡全显）；Source 卡只有一行条件，空间不足时先压它（卡内滚动兜底） */
.vui-analysis-page__search--target {
  flex: 0 0 auto;
}

/* overflow-x 同开：窗口过窄时五等分行卡内横向滚动兜底（TXN 均衡页用户定稿同口径） */
.vui-analysis-page__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

/* 结果卡不描边、圆角与 FvTable 自带圆角同心（用户管理页同构，用户定稿 2026-12-24：表格在卡内的内外边距拉齐） */
.vui-analysis-page__result {
  flex: 1 1 0;
  min-height: 150px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--vui-radius-s);
}

/* 表格外边距 5px（对齐用户管理页——表格自带边框与结果卡边缘留隙） */
.vui-analysis-page__table {
  margin: 5px;
}

/* Target 检索行（2026-12-25 用户定稿，与 Source 行同口径）：五等分整行——开始/结束时间占第 1、2 格、
   环境第 3 格、深度检索开关第 4 格（垂直居中）、查询钮贴第 5 格左缘；
   轨道下限与外边距清零同 .vui-source-grid（见 fvtimer-layout-gotchas） */
.vui-target-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(195px, 1fr));
  align-items: end;
  gap: 12px 8px;
}
.vui-target-grid > .fv-timer,
.vui-target-grid > .fv-text-select {
  margin: 0;
}
/* 开关+查询钮整组：占第 4~5 格、贴左缘底对齐（与输入框同线），组内开关垂直居中于钮 */
.vui-target-actions {
  grid-column: 4 / -1;
  justify-self: start;
  align-self: end;
  display: flex;
  align-items: center;
  gap: 16px;
}
.vui-target-actions > .fv-switch-wrap {
  margin: 0;
}

/* Same X 开关行（2026-12-25 用户定稿）：4 等分、每开关占一格；行 1 第 4 格=展开/收起钮（贴列左缘） */
.vui-samex-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: center;
  gap: 4px 16px;
}
.vui-samex-grid > .fv-switch-wrap {
  margin: 0;
}
.vui-samex-toggle {
  justify-self: start;
}

/* Source 检索行（2026-12-25 用户定稿，同模块 3 TXN 负载报告页口径）：
   条件五等分（开始/结束时间占第 1、2 格）+ 查询钮尾轨跟 TID 后，一行排完；
   align-items:end + 字段外边距清零＝底缘平齐（横排间距由 gap 单一承担）；
   轨道下限 minmax(195px,1fr)——FvTimer 内容宽 189px，列宽不足盒会溢出格子（见 fvtimer-layout-gotchas），
   过窄时由卡内横向滚动兜底 */
.vui-source-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(195px, 1fr)) auto;
  align-items: end;
  gap: 12px 8px;
}
.vui-source-grid > .fv-timer,
.vui-source-grid > .fv-text-select,
.vui-source-grid > .fv-text-input,
.vui-source-grid > .v-btn {
  margin: 0;
}

/* Target 门禁：未启用整区置灰（控件各自 disabled + 卡片透明度提示 §3.1） */
.vui-target--gated {
  opacity: 0.72;
}

.vui-cell--cancel {
  display: inline-block;
  padding: 2px 8px;
  border-radius: var(--vui-radius-xs);
  background: var(--vui-error-bg);
  color: var(--vui-error);
  font-size: 13px;
}
</style>
