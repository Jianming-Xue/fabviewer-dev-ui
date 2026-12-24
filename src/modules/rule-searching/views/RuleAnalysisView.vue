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
import FvEllipsisCopy from '@/shared/components/FvEllipsisCopy.vue'
import { useAlertToast } from '@/shared/toast/useAlertToast'
import { msToSeconds, validateTimeRange } from '@/shared/utils/time'
import ColumnSettingsDrawer from '../components/ColumnSettingsDrawer.vue'
import RuleCompareDialog from '../dialogs/RuleCompareDialog.vue'
import { buildResultColumns, cellText, TID_MAX_CHARS } from '../components/resultColumns'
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

// 开关名里的字段名走各控件同名词典键（2026-12-24 翻译走查：随语言切换，不再写死英文）
const SAME_X_FIELDS = [
  { key: 'environment', labelKey: 'ruleSearch.filter.env' },
  { key: 'hostIp', labelKey: 'ruleSearch.filter.ipaddress' },
  { key: 'serverId', labelKey: 'ruleSearch.columns.serverId' },
  { key: 'eqp', labelKey: 'ruleSearch.filter.eqp' },
  { key: 'carrier', labelKey: 'ruleSearch.filter.carrier' },
  { key: 'lot', labelKey: 'ruleSearch.filter.lot' },
  { key: 'ruleResult', labelKey: 'ruleSearch.filter.ruleResult' },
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
  <!-- vui-fill（tokens.css 满高页约定，用户定稿 2026-12-24）：页面整体不滚动，纵向滚动只发生在两张结果表
       各自的表格区（均分剩余高度）。此前根节点漏挂——表格随行数无限长高、整页滚动，触底续拉退化成「查询即全量拉取」 -->
  <section class="vui-analysis-page vui-fill">
    <!-- 页名由顶栏面包屑承载，卡上不再重复大字（用户定稿 2026-12-24，三页同口径） -->

    <!-- Source 区（问题样本） -->
    <FvCard border class="vui-analysis-page__search">
      <div class="pa-4 vui-analysis-page__body">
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
        refresh
        @refresh="onSearchSource"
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
    <FvCard
      border
      class="vui-analysis-page__search"
      :class="{ 'vui-target--gated': !targetEnabled }"
    >
      <div class="pa-4 vui-analysis-page__body">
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
            :label="t('ruleSearch.buttons.sameAs', { field: t(f.labelKey) })"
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
        refresh
        @refresh="onSearchTarget"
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
   900px 高实测 172px 档即如此）；空间仍不够时由两张搜索卡按比例收缩、条件区在卡内滚动。
   卡片间距 3px（用户定稿 2026-12-24：搜索卡→表格卡与用户模块拉齐，原 16px）；Source 表→Target 搜索卡是
   两个区的分界，保留 16px（mb-4）。两张表的刷新钮 = 再点一次各自区内的「查询」（onSearchSource / onSearchTarget） */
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

.vui-analysis-page__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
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
