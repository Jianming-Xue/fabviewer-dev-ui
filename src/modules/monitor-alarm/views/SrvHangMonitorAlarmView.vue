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
import { usePermissionStore } from '@/app/stores/permission'
import AlarmPriorityBadge from '../components/AlarmPriorityBadge.vue'
import AlarmFilterBar from '../components/AlarmFilterBar.vue'
import AlarmMoreInfoDialog from '../dialogs/AlarmMoreInfoDialog.vue'
import { useAlarmLogDownload } from '../components/useAlarmLogDownload'
import { useAlarmResolve } from '../components/useAlarmResolve'
import { DEFAULT_PREVIOUS_DAYS } from '../utils/alarmWindow'
import { fetchSrvHangMonitorAlarmDetailPage } from '@/api/telemetry-hub/requests/srvHangMonitorAlarmRequest'

import type { ServerHangMonitorDetailDto } from '@/api/telemetry-hub/types/srvHangMonitorAlarmTypes'

/**
 * 模块2 · 06 MES Server Hang 告警展示（2026-12-24 新建，文档冻结 v1.0.0；后端 telemetry-hub 同月实现）。
 * 单卡：工具栏（Environment / Previous Days / Refresh）+ 明细表（多选，工具行带列表刷新钮）+ 表下 Resolve / Alarm Log。
 * - 进页即查第 1 页（环境空 = 不限、天数空按 30）；**只有 Refresh / 列表刷新钮重查**（回第 1 页 + 清空多选），无定时刷新；
 *   Refresh 让工具栏两值生效；列表刷新钮只按已生效条件重查；
 * - 统计窗口按 issueTime（问题发生时间）过滤、含今天共 N 个自然日；已解决与未解决都返回；
 * - Resolved 开关：值 = resolvedTime 是否非空（行派生字段 resolved），已解决不可改回、无 Resolve 权限禁用；
 *   点关闭态 → ResolveAlarmDialog；成功按 issueId 合并回显、不重查不隐藏行（useAlarmResolve）；
 * - Resolve 钮：选中行含 ≥1 未解决才可用，只提交未解决行；
 * - Alarm Log：文档 06 无此按钮，2026-12-24 用户定稿增补（后端下载接口两类告警共用）；
 * - 操作列 more → More Info（三 Resolved 字段，数据取自行对象）。
 * 取数失败：FvAlertStrip 错误条 + 重试。
 */
const { t } = useI18n()

/* ===== 权限（文档 §2.1：功能级到本菜单 + 「解决」Resolve；读类 / 下载进入菜单即可） ===== */
const FEATURE_URL = '/monitor-alarm/srv-hang-monitor/view-resolve'
const permission = usePermissionStore()
const canResolve = computed(() => permission.hasControl(FEATURE_URL, 'monitor-alarm.srv-hang-monitor.view-resolve.resolve'))

/* ===== 查询条件：输入值（工具栏）与已生效值（请求用）分离——点 Refresh 才生效；进界面默认 30 天（文档 §2.2） ===== */
const environment = ref('')
const previousDays = ref(String(DEFAULT_PREVIOUS_DAYS))
const applied = reactive({ environment: '', previousDays: DEFAULT_PREVIOUS_DAYS })

/* ===== 表格区 ===== */
const rows = ref<ServerHangMonitorDetailDto[]>([])
/** FvTable switch 列按 data-key 取值：给出派生字段 resolved（出参不带，由 resolvedTime 派生） */
const tableRows = computed(() => rows.value.map((r) => ({ ...r, resolved: !!r.resolvedTime })))
const selected = ref<ServerHangMonitorDetailDto[]>([])
const pageContent = reactive({ total: 0, totalPage: 1, pageIndex: 1, pageSize: 20 })
const loading = ref(false)
const loadError = ref(false)
/** 在途序号：快速连续重查时只认最后一次的回复 */
let loadSeq = 0

async function loadPage(page = pageContent.pageIndex) {
  const seq = ++loadSeq
  loading.value = true
  loadError.value = false
  try {
    const data = await fetchSrvHangMonitorAlarmDetailPage({
      environment: applied.environment,
      previousDays: applied.previousDays,
      pageIndex: page,
      pageSize: pageContent.pageSize,
    })
    if (seq !== loadSeq) return
    rows.value = data.data
    pageContent.total = data.totalSize
    pageContent.totalPage = data.totalPage
    pageContent.pageIndex = data.pageIndex
  } catch {
    // 错误条 + 重试承载（本页不弹全局 Dialog，配置两页同口径）
    if (seq === loadSeq) loadError.value = true
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

onMounted(() => loadPage(1))

/** 翻页 / 改每页大小重查（FvTable v-model 回写页码，取数归消费方） */
watch(
  () => [pageContent.pageIndex, pageContent.pageSize] as const,
  () => loadPage(),
)

/** 回第一页重查并清空表格多选（已在第 1 页就直接查；否则改页码，交给页码 watch 触发） */
function reloadFirstPage() {
  selected.value = []
  if (pageContent.pageIndex !== 1) pageContent.pageIndex = 1
  else loadPage(1)
}

/** Refresh：工具栏两值生效后回第一页重查 */
function onRefresh(input: { environment: string; previousDays: number }) {
  applied.environment = input.environment
  applied.previousDays = input.previousDays
  reloadFirstPage()
}

/** 列表刷新（表工具行刷新钮，2026-12-24 用户增补）：按已生效条件回第一页重查——工具栏改了没点 Refresh 的值不生效 */
function onListRefresh() {
  reloadFirstPage()
}

/* ===== 解决（useAlarmResolve：开关回拨 / 批量 / 按 issueId 合并回显） ===== */
const resolve = useAlarmResolve<ServerHangMonitorDetailDto>({ domain: 'srvHangMonitor', rows, selected })
/** Resolved 开关逐行禁用：已解决不可改回；无 Resolve 权限整列禁用 */
const resolvedSwitchDisabled = (row: unknown) =>
  !canResolve.value || !!(row as ServerHangMonitorDetailDto).resolvedTime

/* ===== Alarm Log 下载（选中行即可下载；issueType 传常量——后端非 Keyword 一律查 Server Hang 状态表） ===== */
const logDownload = useAlarmLogDownload(selected, 'Server Hang')

/* ===== 操作列 more：More Info（数据取自行对象，不调接口） ===== */
const moreMenu = computed(() => [{ key: 'moreInfo', label: t('monitorAlarm.alarmView.moreInfo') }])

async function onMoreSelect({ item, key }: { item: ServerHangMonitorDetailDto; key: string }) {
  if (key !== 'moreInfo') return
  await openInteractiveDialog(AlarmMoreInfoDialog, {
    resolvedTime: item.resolvedTime,
    resolvedUser: item.resolvedUser,
    resolvedComment: item.resolvedComment,
  })
}

const yesNo = (v: boolean) => (v ? t('monitorAlarm.alarmView.yes') : t('monitorAlarm.alarmView.no'))
</script>

<template>
  <section class="sav-page vui-fill">
    <FvCard class="sav-card">
      <AlarmFilterBar v-model:environment="environment" v-model:previous-days="previousDays" @refresh="onRefresh" />

      <FvAlertStrip v-if="loadError" kind="error" class="mx-4" :title="t('monitorAlarm.alarmView.loadErrorTitle')">
        <FvNormalButton size="small" color="error" variant="text" @click="loadPage()">
          {{ t('common.retry') }}
        </FvNormalButton>
      </FvAlertStrip>

      <div class="sav-table">
        <FvTable
          v-model:page-index="pageContent.pageIndex"
          v-model:page-size="pageContent.pageSize"
          v-model:selected="selected"
          :data="tableRows"
          :loading="loading"
          :page-content="pageContent"
          row-key="issueId"
          select-mode="multiple"
          refresh
          @refresh="onListRefresh"
          @switch-change="resolve.onResolvedSwitch"
          @more-select="onMoreSelect"
        >
          <FvTableHeader :title="t('monitorAlarm.alarmView.environment')" data-key="environment" />
          <FvTableHeader :title="t('monitorAlarm.alarmView.hostIp')" data-key="hostIpAddress" />
          <FvTableHeader :title="t('monitorAlarm.alarmView.priority')" data-key="priority" header-type="custom">
            <template #default="{ item }">
              <AlarmPriorityBadge :priority="(item as ServerHangMonitorDetailDto).priority" />
            </template>
          </FvTableHeader>
          <!-- 两个阈值是告警生成时的配置快照（秒），带 s 后缀（配置页同款） -->
          <FvTableHeader :title="t('monitorAlarm.srvHangMonitor.columns.maxDelay')" data-key="maxDelay" header-type="custom">
            <template #default="{ item }">
              <span class="vui-numeric">{{ (item as ServerHangMonitorDetailDto).maxDelay }}{{ t('common.seconds') }}</span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('monitorAlarm.srvHangMonitor.columns.maxRuleCost')" data-key="maxRuleCost" header-type="custom">
            <template #default="{ item }">
              <span class="vui-numeric">{{ (item as ServerHangMonitorDetailDto).maxRuleCost }}{{ t('common.seconds') }}</span>
            </template>
          </FvTableHeader>
          <!-- 三态照快照显示：Server Hang / Endless Rule / Rule Recovered -->
          <FvTableHeader :title="t('monitorAlarm.srvHangMonitor.alarmView.columns.issueType')" data-key="issueType" />
          <FvTableHeader :title="t('monitorAlarm.srvHangMonitor.alarmView.columns.serverId')" data-key="serverId" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono">{{ (item as ServerHangMonitorDetailDto).serverId }}</span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('monitorAlarm.alarmView.ruleName')" data-key="ruleName" />
          <FvTableHeader :title="t('monitorAlarm.alarmView.tid')" data-key="tId" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono">{{ (item as ServerHangMonitorDetailDto).tId }}</span>
            </template>
          </FvTableHeader>
          <!-- 块首行原文：截断 + 悬停全文（More Info 另有全文与解析后的参数） -->
          <FvTableHeader :title="t('monitorAlarm.alarmView.ruleMessage')" data-key="ruleMessage" header-type="custom">
            <template #default="{ item }">
              <span class="vui-mono">
                <FvEllipsisText :text="(item as ServerHangMonitorDetailDto).ruleMessage" :max-chars="40" />
              </span>
            </template>
          </FvTableHeader>
          <FvTableHeader :title="t('monitorAlarm.srvHangMonitor.alarmView.columns.hangStartTime')" data-key="issueTime" />
          <FvTableHeader :title="t('monitorAlarm.alarmView.alarmed')" data-key="alarmed" header-type="custom">
            <template #default="{ item }">
              {{ yesNo((item as ServerHangMonitorDetailDto).alarmed) }}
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

      <!-- 表下按钮行：Resolve（主操作，受 Resolve 权限点管控）+ Alarm Log（进入菜单即可下载） -->
      <div class="sav-actions">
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
/* 单卡满高：工具栏 / 按钮行定高，表格铺满剩余高、纵向滚动交给 FvTable 内部 */
.sav-page {
  display: flex;
  flex-direction: column;
}

.sav-card {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--vui-radius-s); /* 与 FvTable 自带圆角同心 */
}

.sav-table {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.sav-actions {
  flex: 0 0 auto;
  display: flex;
  gap: 8px;
  padding: 8px 12px;
}
</style>
