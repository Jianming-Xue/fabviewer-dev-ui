<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { openInteractiveDialog } from '@/shared/dialog/openInteractiveDialog'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import FvEllipsisText from '@/shared/components/FvEllipsisText.vue'
import FvRefreshButton from '@/shared/components/FvRefreshButton.vue'
import FvSwitch from '@/shared/components/FvSwitch.vue'
import { usePermissionStore } from '@/app/stores/permission'
import AlarmPriorityBadge from '../components/AlarmPriorityBadge.vue'
import AlarmFilterBar from '../components/AlarmFilterBar.vue'
import AlarmMoreInfoDialog from '../dialogs/AlarmMoreInfoDialog.vue'
import { useAlarmLogDownload } from '../components/useAlarmLogDownload'
import { useAlarmResolve } from '../components/useAlarmResolve'
import { DEFAULT_PREVIOUS_DAYS } from '../utils/alarmWindow'
import {
  fetchLogMonitorAlarmDetailPage,
  fetchLogMonitorAlarmSummaryList,
} from '@/api/telemetry-hub/requests/logMonitorAlarmRequest'

import type {
  LogMonitorAlarmDetailDto,
  LogMonitorSummaryInfoDto,
} from '@/api/telemetry-hub/types/logMonitorAlarmTypes'

/**
 * 模块2 · 05 MES 关键字告警展示（2026-12-24 新建，文档冻结 v1.0.0；后端 telemetry-hub 同月实现）。
 * 上下两卡（汇总卡不参与 flex 收缩、上限 46%：行数少时整张显示，多时表体内部滚动；余高全给明细卡）：
 * - 汇总卡：工具栏（Environment / Previous Days / Refresh）+ 汇总表（单选高亮）。进页查一次，**只有 Refresh
 *   重查**（清汇总行选中、不触发下方明细重查）；统计窗口按 reportTime、含今天共 N 个自然日；
 *   操作列「查看」= 触发下方明细的**唯一**动作（行选中只作「当前查看行」的高亮标识，不触发查询）；
 * - 明细卡：头行 = 标题 + 当前查看行的 item + environment + 列表刷新钮 +「只看未解决」开关（刷新钮并入头行，
 *   不另占 FvTable 工具行——1440×900 下省出一行表体）；点查看 → 回第 1 页、清空多选，按该组全量 issue 查询
 *   （不受统计窗口约束）；「只看未解决」开关两向切换都重查；表下 Resolve / Alarm Log；
 *   解决后按 issueId 合并回显、不隐藏行；重查只有三种动作——列表刷新 / 关闭未解决开关 / 重新点查看。
 * 取数失败：FvAlertStrip 错误条 + 重试（两卡各自独立）。
 */
const { t } = useI18n()

/* ===== 权限（文档 §2.1：功能级到本菜单 + 「解决」Resolve；读类 / 下载进入菜单即可） ===== */
const FEATURE_URL = '/monitor-alarm/log-monitor/view-resolve'
const permission = usePermissionStore()
const canResolve = computed(() => permission.hasControl(FEATURE_URL, 'monitor-alarm.log-monitor.view-resolve.resolve'))

/* ===== 查询条件：输入值（工具栏）与已生效值（请求用）分离——点 Refresh 才生效；进界面默认 30 天（文档 §2.2） ===== */
const environment = ref('')
const previousDays = ref(String(DEFAULT_PREVIOUS_DAYS))
const applied = reactive({ environment: '', previousDays: DEFAULT_PREVIOUS_DAYS })

/* ===== 上卡 · 汇总 ===== */
const summaryRows = ref<LogMonitorSummaryInfoDto[]>([])
/** 汇总表单选高亮：点「查看」时置为该行（= 当前查看行的视觉标识）；Refresh 清空。行点击只改高亮、不触发查询 */
const summarySelected = ref<LogMonitorSummaryInfoDto | null>(null)
const summaryLoading = ref(false)
const summaryError = ref(false)
let summarySeq = 0

async function loadSummary() {
  const seq = ++summarySeq
  summaryLoading.value = true
  summaryError.value = false
  try {
    const data = await fetchLogMonitorAlarmSummaryList(applied.environment, applied.previousDays)
    if (seq !== summarySeq) return
    summaryRows.value = data
  } catch {
    if (seq === summarySeq) summaryError.value = true
  } finally {
    if (seq === summarySeq) summaryLoading.value = false
  }
}

onMounted(() => loadSummary())

/** Refresh：按当前工具栏两值重查汇总；清汇总行选中，不动下方明细 */
function onRefresh(input: { environment: string; previousDays: number }) {
  applied.environment = input.environment
  applied.previousDays = input.previousDays
  summarySelected.value = null
  loadSummary()
}

/* ===== 下卡 · 明细 ===== */
/** 当前查看行（item + environment 定位键）；查看动作唯一来源 */
const currentGroup = ref<LogMonitorSummaryInfoDto | null>(null)
const onlyUnresolved = ref(false)
const detailRows = ref<LogMonitorAlarmDetailDto[]>([])
/** FvTable switch 列按 data-key 取值：给出派生字段 resolved（出参不带，由 resolvedTime 派生） */
const detailTableRows = computed(() => detailRows.value.map((r) => ({ ...r, resolved: !!r.resolvedTime })))
const selected = ref<LogMonitorAlarmDetailDto[]>([])
const detailPage = reactive({ total: 0, totalPage: 1, pageIndex: 1, pageSize: 20 })
const detailLoading = ref(false)
const detailError = ref(false)
let detailSeq = 0

async function loadDetail(page = detailPage.pageIndex) {
  const group = currentGroup.value
  if (!group) return
  const seq = ++detailSeq
  detailLoading.value = true
  detailError.value = false
  try {
    const data = await fetchLogMonitorAlarmDetailPage({
      environment: group.environment,
      item: group.item,
      onlyUnresolved: onlyUnresolved.value,
      pageIndex: page,
      pageSize: detailPage.pageSize,
    })
    if (seq !== detailSeq) return
    detailRows.value = data.data
    detailPage.total = data.totalSize
    detailPage.totalPage = data.totalPage
    detailPage.pageIndex = data.pageIndex
  } catch {
    if (seq === detailSeq) detailError.value = true
  } finally {
    if (seq === detailSeq) detailLoading.value = false
  }
}

/** 回第 1 页重查明细（已在第 1 页时 watch 不触发，手动拉） */
function reloadDetailFromPage1() {
  if (!currentGroup.value) return
  if (detailPage.pageIndex !== 1) detailPage.pageIndex = 1
  else loadDetail(1)
}

watch(
  () => [detailPage.pageIndex, detailPage.pageSize] as const,
  () => loadDetail(),
)

/** 汇总行「查看」：回第 1 页、清空明细多选，按该行的 item + environment 查询（同组重看 = 重查，行就地刷新；
 *  换组先清旧行，免得新标题下短暂显示别的组的行） */
function onViewGroup(row: LogMonitorSummaryInfoDto) {
  const changed = currentGroup.value?.item !== row.item || currentGroup.value?.environment !== row.environment
  currentGroup.value = row
  summarySelected.value = row
  selected.value = []
  if (changed) detailRows.value = []
  reloadDetailFromPage1()
}

/** 切换「只看未解决」 / 点列表刷新：按当前过滤条件重查第 1 页、清空多选 */
watch(onlyUnresolved, () => {
  selected.value = []
  reloadDetailFromPage1()
})

function onDetailRefresh() {
  selected.value = []
  reloadDetailFromPage1()
}

/* ===== 解决（useAlarmResolve：开关回拨 / 批量 / 按 issueId 合并回显） ===== */
const resolve = useAlarmResolve<LogMonitorAlarmDetailDto>({ domain: 'logMonitor', rows: detailRows, selected })
/** Resolved 开关逐行禁用：已解决不可改回；无 Resolve 权限整列禁用 */
const resolvedSwitchDisabled = (row: unknown) =>
  !canResolve.value || !!(row as LogMonitorAlarmDetailDto).resolvedTime

/* ===== Alarm Log 下载（选中行即可下载，不要求未解决） ===== */
const logDownload = useAlarmLogDownload(selected, 'Keyword')

/* ===== 操作列 more：More Info（含 Rule Message 全文与解析后的请求参数；数据取自行对象，不调接口） ===== */
const moreMenu = computed(() => [{ key: 'moreInfo', label: t('monitorAlarm.alarmView.moreInfo') }])

async function onMoreSelect({ item, key }: { item: LogMonitorAlarmDetailDto; key: string }) {
  if (key !== 'moreInfo') return
  await openInteractiveDialog(AlarmMoreInfoDialog, {
    resolvedTime: item.resolvedTime,
    resolvedUser: item.resolvedUser,
    resolvedComment: item.resolvedComment,
    ruleMessage: item.ruleMessage,
  })
}

const yesNo = (v: boolean) => (v ? t('monitorAlarm.alarmView.yes') : t('monitorAlarm.alarmView.no'))
</script>

<template>
  <section class="lav-page vui-fill">
    <!-- 上卡 · 汇总：定高上限、表体内部滚动 -->
    <FvCard class="lav-summary">
      <AlarmFilterBar v-model:environment="environment" v-model:previous-days="previousDays" @refresh="onRefresh" />

      <FvAlertStrip v-if="summaryError" kind="error" class="mx-4" :title="t('monitorAlarm.alarmView.loadErrorTitle')">
        <FvNormalButton size="small" color="error" variant="text" @click="loadSummary()">
          {{ t('common.retry') }}
        </FvNormalButton>
      </FvAlertStrip>

      <div class="lav-summary__table">
        <FvTable
          v-model:selected="summarySelected"
          :data="summaryRows"
          :loading="summaryLoading"
          select-mode="single"
          @view="onViewGroup"
        >
          <FvTableHeader :title="t('monitorAlarm.alarmView.environment')" data-key="environment" />
          <FvTableHeader :title="t('monitorAlarm.logMonitor.columns.item')" data-key="item" header-type="custom">
            <template #default="{ item }">
              <span class="lav-cell-item">
                <FvEllipsisText :text="(item as LogMonitorSummaryInfoDto).item" :max-chars="30" />
              </span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('monitorAlarm.alarmView.priority')" data-key="priority" header-type="custom">
            <template #default="{ item }">
              <AlarmPriorityBadge :priority="(item as LogMonitorSummaryInfoDto).priority" />
            </template>
          </FvTableHeader>
          <!-- 5 个计数按 issue 数量统计；今日两列用固定今日边界，与统计窗口无关 -->
          <FvTableHeader
            :title="t('monitorAlarm.logMonitor.alarmView.summaryColumns.remainingCount')"
            data-key="remainingCnt"
          />
          <FvTableHeader :title="t('monitorAlarm.logMonitor.alarmView.summaryColumns.totalCount')" data-key="totalCnt" />
          <FvTableHeader
            :title="t('monitorAlarm.logMonitor.alarmView.summaryColumns.totalResolvedCount')"
            data-key="totalResolvedCnt"
          />
          <FvTableHeader :title="t('monitorAlarm.logMonitor.alarmView.summaryColumns.dailyCount')" data-key="dailyCnt" />
          <FvTableHeader
            :title="t('monitorAlarm.logMonitor.alarmView.summaryColumns.dailyResolvedCount')"
            data-key="dailyResolvedCnt"
          />
          <!-- 上次通知时间：发出通知的时刻（不是告警生成时刻）；从未通知为空白 -->
          <FvTableHeader
            :title="t('monitorAlarm.logMonitor.alarmView.summaryColumns.lastAlarmTime')"
            data-key="lastAlarmTime"
          />
          <!-- 查看 = 触发下方明细的唯一动作 -->
          <FvTableHeader header-type="action" :actions="['view']" />
        </FvTable>
      </div>
    </FvCard>

    <!-- 下卡 · 明细：铺满剩余高，表格内部滚动 -->
    <FvCard class="lav-detail">
      <div class="lav-detail__head">
        <span class="lav-detail__title">{{ t('monitorAlarm.logMonitor.alarmView.detailTitle') }}</span>
        <!-- 当前查看行标识：item + environment（明细表内不重复出这两列） -->
        <span v-if="currentGroup" class="lav-detail__group">
          {{
            t('monitorAlarm.logMonitor.alarmView.currentGroup', {
              item: currentGroup.item,
              environment: currentGroup.environment,
            })
          }}
        </span>
        <!-- 列表刷新：重查当前组第 1 页、清空多选（三种重查动作之一） -->
        <FvRefreshButton class="lav-detail__refresh" :loading="detailLoading" @click="onDetailRefresh" />
        <FvSwitch
          v-model="onlyUnresolved"
          class="lav-detail__switch"
          :label="t('monitorAlarm.alarmView.onlyUnresolved')"
          :disabled="!currentGroup"
        />
      </div>

      <FvAlertStrip v-if="detailError" kind="error" class="mx-4" :title="t('monitorAlarm.alarmView.loadErrorTitle')">
        <FvNormalButton size="small" color="error" variant="text" @click="loadDetail()">
          {{ t('common.retry') }}
        </FvNormalButton>
      </FvAlertStrip>

      <div class="lav-detail__table">
        <FvTable
          v-model:page-index="detailPage.pageIndex"
          v-model:page-size="detailPage.pageSize"
          v-model:selected="selected"
          :data="detailTableRows"
          :loading="detailLoading"
          :page-content="currentGroup ? detailPage : null"
          row-key="issueId"
          select-mode="multiple"
          @switch-change="resolve.onResolvedSwitch"
          @more-select="onMoreSelect"
        >
          <FvTableHeader :title="t('monitorAlarm.logMonitor.alarmView.detailColumns.lotId')" data-key="lotId" />
          <FvTableHeader :title="t('monitorAlarm.alarmView.ruleName')" data-key="ruleName" />
          <FvTableHeader :title="t('monitorAlarm.alarmView.hostIp')" data-key="hostIpAddress" />
          <!-- 命中行原文：截断 + 悬停全文 -->
          <FvTableHeader
            :title="t('monitorAlarm.logMonitor.alarmView.detailColumns.issueMessage')"
            data-key="issueMessage"
            header-type="custom"
          >
            <template #default="{ item }">
              <FvEllipsisText :text="(item as LogMonitorAlarmDetailDto).issueMessage" :max-chars="40" />
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('monitorAlarm.alarmView.tid')" data-key="tId" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono">{{ (item as LogMonitorAlarmDetailDto).tId }}</span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('monitorAlarm.alarmView.issueTime')" data-key="issueTime" />
          <FvTableHeader :title="t('monitorAlarm.alarmView.alarmed')" data-key="alarmed" header-type="custom">
            <template #default="{ item }">
              {{ yesNo((item as LogMonitorAlarmDetailDto).alarmed) }}
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('monitorAlarm.alarmView.reportTime')" data-key="reportTime" />
          <!-- Resolved：resolvedTime 派生的开关；打开态（已解决）禁用、不可改回 -->
          <FvTableHeader
            :title="t('monitorAlarm.alarmView.resolved')"
            data-key="resolved"
            header-type="switch"
            :header-disabled="resolvedSwitchDisabled"
          />
          <FvTableHeader header-type="action" :actions="['more']" :more-menu="moreMenu" />
        </FvTable>
      </div>

      <!-- 表下按钮行：Resolve（主操作，受 Resolve 权限点管控）+ Alarm Log（有选中行即可下载） -->
      <div class="lav-detail__actions">
        <FvPrimaryButton
          v-if="canResolve"
          :disabled="!resolve.selectedUnresolved.value.length"
          prepend-icon="fas fa-check"
          @click="resolve.resolveSelected()"
        >
          {{ t('monitorAlarm.alarmView.resolve') }}
        </FvPrimaryButton>
        <FvNormalButton
          :disabled="!selected.length"
          :loading="logDownload.downloading.value"
          prepend-icon="fas fa-download"
          @click="logDownload.download()"
        >
          {{ t('monitorAlarm.alarmView.alarmLog') }}
        </FvNormalButton>
      </div>
    </FvCard>
  </section>
</template>

<style scoped>
/* 满高双卡（3px 隙）：汇总卡定高上限（行多时表体内部滚动）、明细卡铺满剩余高并保底——
   上卡不封顶会把下卡挤到表头不可见（vui 满高页 flex 塌陷坑，配置页同款修法） */
.lav-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.lav-summary {
  flex: 0 0 auto;
  min-height: 120px;
  max-height: 46%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--vui-radius-s);
}

.lav-summary__table {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.lav-detail {
  flex: 1 1 auto;
  min-height: 240px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--vui-radius-s); /* 与 FvTable 自带圆角同心 */
}

.lav-detail__head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 6px 12px 0;
}

.lav-detail__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--vui-text);
}

.lav-detail__group {
  font-size: 13px;
  color: var(--vui-text-secondary);
}

.lav-detail__refresh {
  margin-left: auto;
}

.lav-detail__head > :last-child {
  margin-right: 0;
}

.lav-detail__table {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.lav-detail__actions {
  flex: 0 0 auto;
  display: flex;
  gap: 8px;
  padding: 8px 12px;
}

/* Item 列粗体（配置页同款） */
.lav-cell-item {
  font-weight: 600;
}
</style>
