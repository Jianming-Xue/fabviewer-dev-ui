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
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import { useAlertToast } from '@/shared/toast/useAlertToast'
import { msToSeconds, validateTimeRange } from '@/shared/utils/time'
import ColumnSettingsDrawer from '../components/ColumnSettingsDrawer.vue'
import RuleCompareDialog from '../dialogs/RuleCompareDialog.vue'
import { buildResultColumns, cellText } from '../components/resultColumns'
import { useAnalysisStore } from '../stores/analysis'

import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'
import type { ComponentPublicInstance } from 'vue'

/**
 * MES Rule 实效分析页（模块 1 · 功能 2，doc 02，2026-12-16 新建）：
 * 上=Source 区（问题样本：5 条件检索 + 升序游标列表 + Export/可选列）；
 * 中=Target 区（对照基准：Same X 七开关 + 自有时间 + Deep Search；门禁=Source 选中 1 条，
 * 未选中全区禁用；Source 换选/取消 → Target 条件复位+列表清空+开关回全关 §3.5）；
 * 两列表共用一份列设置（一个抽屉实例驱动两表 §2.6）+ 横向滚动偏移同步（getScrollEl 出口）；
 * 对比入口：Compare Rule Info（弹窗比对）/ Download Rule Info（Source 行块日志 zip，权限管控）。
 * 权限＝功能级菜单 + DownloadAllLog（Download Rule Info 禁用）。
 */
const FEATURE_URL = '/log-searching/rule-analysis'
const { t } = useI18n()
const toast = useAlertToast()
const store = useAnalysisStore()
const permission = usePermissionStore()
const canDownloadAllLog = permission.hasControl(FEATURE_URL, 'rule-searching.analysis-download-all-log')

const {
  envOptions,
  sourceFilters,
  sourceSelected,
  searchedSource,
  targetFilters,
  sameX,
  deepSearch,
  targetSelected,
  searchedTarget,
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

function onSearchSource() {
  if (sourceTimeIssues.value.length > 0) {
    toast.warning(t(sourceTimeIssues.value[0]?.key ?? 'validation.timeRequired'))
    return
  }
  if (!store.searchSource()) toast.warning(t('validation.required'))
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

function onSearchTarget() {
  if (!targetEnabled.value) return
  if (targetTimeIssues.value.length > 0) {
    toast.warning(t(targetTimeIssues.value[0]?.key ?? 'validation.timeRequired'))
    return
  }
  if (!store.searchTarget()) toast.warning(t('validation.required'))
}

const SAME_X_FIELDS = [
  { key: 'environment', label: 'Environment' },
  { key: 'hostIp', label: 'Host IP' },
  { key: 'serverId', label: 'ServerID' },
  { key: 'eqp', label: 'EQP' },
  { key: 'carrier', label: 'Carrier' },
  { key: 'lot', label: 'Lot' },
  { key: 'ruleResult', label: 'Rule Result' },
] as const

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

// ===== 列设置抽屉（两表共用一份 §2.6；D4 定稿=Target 行可选列入口，Source 行 Export 旁同开一实例） =====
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
  <section>
    <h1 class="text-h5 font-weight-bold mb-4">{{ t('ruleSearch.nav.analysis') }}</h1>

    <!-- Source 区（问题样本） -->
    <FvCard border class="mb-4">
      <div class="pa-4">
        <div class="text-subtitle-2 font-weight-bold mb-2">{{ t('ruleSearch.analysis.sourceTitle') }}</div>
        <div class="vui-analysis-grid">
          <FvTextSelect v-model="sourceFilters.env" :items="envOptions" :label="t('ruleSearch.filter.env')" />
          <FvTimer
            v-model="sourceFilters.startTime"
            mode="datetime"
            precision="minute"
            :label="t('ruleSearch.filter.startTime')"
            :error-messages="sourceStartErrors"
          />
          <FvTimer
            v-model="sourceFilters.endTime"
            mode="datetime"
            precision="minute"
            :label="t('ruleSearch.filter.endTime')"
            :error-messages="sourceEndErrors"
          />
          <FvTextInput v-model="sourceFilters.ruleName" :label="t('ruleSearch.filter.ruleName')" />
          <FvTextInput v-model="sourceFilters.tid" :label="t('ruleSearch.filter.tid')" />
        </div>
        <div class="d-flex justify-end mt-2">
          <FvPrimaryButton @click="onSearchSource">{{ t('common.search') }}</FvPrimaryButton>
        </div>
      </div>
    </FvCard>

    <FvCard border class="mb-4">
      <FvAlertStrip v-if="sLoadError" kind="error" class="ma-4" :title="t('ruleSearch.states.errorTitle')">
        <FvNormalButton size="small" color="error" variant="text" @click="store.sRetry()">
          {{ t('common.retry') }}
        </FvNormalButton>
      </FvAlertStrip>

      <FvTable
        ref="sourceTableRef"
        v-model:selected="sourceSelected"
        v-model:page-index="sPageIndex"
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
        <FvNormalButton variant="outlined" :disabled="sLoading" @click="columnsOpen = true">
          {{ t('common.optionalColumns') }}
        </FvNormalButton>
        <v-spacer />
        <span class="text-caption text-medium-emphasis">
          {{ sBatchRows.length === 0 && !sLoading
            ? (searchedSource ? t('ruleSearch.states.emptyTitle') : t('ruleSearch.states.notSearched'))
            : '' }}
        </span>
      </div>
    </FvCard>

    <!-- Target 区（对照基准）：门禁=Source 选中 1 条 §3.1 -->
    <FvCard border class="mb-4" :class="{ 'vui-target--gated': !targetEnabled }">
      <div class="pa-4">
        <div class="d-flex align-center mb-2">
          <div class="text-subtitle-2 font-weight-bold">{{ t('ruleSearch.analysis.targetTitle') }}</div>
          <span v-if="!targetEnabled" class="text-caption text-medium-emphasis ml-3">
            {{ t('ruleSearch.analysis.targetGatedTip') }}
          </span>
        </div>

        <!-- Same X 七开关（默认全关 §3.2；勾上取 Source 行同名字段） -->
        <div class="vui-samex-grid mb-2">
          <FvSwitch
            v-for="f in SAME_X_FIELDS"
            :key="f.key"
            v-model="sameX[f.key]"
            :label="t('ruleSearch.buttons.sameAs', { field: f.label })"
            :disabled="!targetEnabled"
          />
        </div>

        <div class="vui-analysis-grid">
          <FvTextSelect
            v-model="targetFilters.env"
            :items="envOptions"
            :label="t('ruleSearch.filter.env')"
            :disabled="!targetEnabled || sameX.environment"
          />
          <FvTimer
            v-model="targetFilters.startTime"
            mode="datetime"
            precision="minute"
            :label="t('ruleSearch.filter.startTime')"
            :error-messages="targetStartErrors"
            :disabled="!targetEnabled"
          />
          <FvTimer
            v-model="targetFilters.endTime"
            mode="datetime"
            precision="minute"
            :label="t('ruleSearch.filter.endTime')"
            :error-messages="targetEndErrors"
            :disabled="!targetEnabled"
          />
          <FvSwitch
            v-model="deepSearch"
            :label="t('ruleSearch.buttons.deepSearch')"
            :disabled="!targetEnabled"
            class="mt-1"
          />
        </div>
        <div class="d-flex justify-end mt-2">
          <FvPrimaryButton :disabled="!targetEnabled" @click="onSearchTarget">
            {{ t('common.search') }}
          </FvPrimaryButton>
        </div>
      </div>
    </FvCard>

    <FvCard border>
      <FvAlertStrip v-if="tLoadError" kind="error" class="ma-4" :title="t('ruleSearch.states.errorTitle')">
        <FvNormalButton size="small" color="error" variant="text" @click="store.tRetry()">
          {{ t('common.retry') }}
        </FvNormalButton>
      </FvAlertStrip>

      <FvTable
        ref="targetTableRef"
        v-model:selected="targetSelected"
        v-model:page-index="tPageIndex"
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
        <FvNormalButton variant="outlined" :disabled="!targetEnabled || tLoading" @click="columnsOpen = true">
          {{ t('common.optionalColumns') }}
        </FvNormalButton>
        <v-divider vertical class="mx-2 my-1" />
        <!-- Download Rule Info：Target 选中 1 行 + DownloadAllLog 权限；下载的是 Source 那条（§4.1） -->
        <FvPrimaryButton :disabled="!targetSelected || !canDownloadAllLog || downloading" @click="onDownloadRuleInfo">
          {{ t('ruleSearch.buttons.downloadRuleInfo') }}
        </FvPrimaryButton>
        <FvPrimaryButton :disabled="!comparing" @click="onCompare">
          {{ t('ruleSearch.buttons.compare') }}
        </FvPrimaryButton>
        <v-spacer />
        <span class="text-caption text-medium-emphasis">
          {{ tBatchRows.length === 0 && !tLoading && targetEnabled
            ? (searchedTarget ? t('ruleSearch.states.emptyTitle') : t('ruleSearch.states.notSearched'))
            : '' }}
        </span>
      </div>
    </FvCard>

    <ColumnSettingsDrawer v-model="columnsOpen" />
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
/* 检索条件栅格（5 格一行；Target 区 4 格） */
.vui-analysis-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px 16px;
}

/* Same X 七开关两行 */
.vui-samex-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px 16px;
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
