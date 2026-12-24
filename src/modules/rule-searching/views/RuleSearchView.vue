<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import dayjs from 'dayjs'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import { downloadBlob } from '@/shared/utils/download'
import { openInteractiveDialog } from '@/shared/dialog/openInteractiveDialog'
import { usePermissionStore } from '@/app/stores/permission'
import ColumnSettingsDrawer from '../components/ColumnSettingsDrawer.vue'
import FilterArea from '../components/FilterArea.vue'
import ResultTable from '../components/ResultTable.vue'
import HangDialog from '../dialogs/HangDialog.vue'
import RuleLogDialog from '../dialogs/RuleLogDialog.vue'
import { buildResultColumns, cellText } from '../components/resultColumns'
import { downloadRawLog } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import { useAlertToast } from '@/shared/toast/useAlertToast'
import { useSearchStore } from '../stores/search'

import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'

/**
 * MES Rule 信息检索页（模块 1 · 功能 1，doc 01，2026-12-16 新契约改造）：
 * 上=搜索区 / 中=结果列表（游标逐批） / 下=选中行操作按钮（Export / Raw Log / Rule Log / 可选列）。
 * 权限＝功能级菜单 + 两个下载动作点：DownloadRawLog（Raw Log 禁用）/
 * DownloadAllLog（弹窗「全量下载」不出现）；读类不设权限。
 */
const FEATURE_URL = '/log-searching/mes-rule-info'
const { t } = useI18n()
const toast = useAlertToast()
const store = useSearchStore()
const permission = usePermissionStore()
const can = (id: string) => permission.hasControl(FEATURE_URL, id)
const { accumulated, selected, columns, dynamicColumns } = storeToRefs(store)

onMounted(() => {
  store.loadOptions()
})

function onSearch() {
  if (!store.search()) {
    // Server Number 校验未过（FilterArea 即时校验已拦一道，此处兜底）
    toast.warning(t('validation.serverNumber'))
  }
}

// ===== 表格刷新钮（用户定稿 2026-12-24）：与「查询」钮调用同一接口 =====
const filterRef = ref<InstanceType<typeof FilterArea>>()

/** 刷新 = 再点一次「查询」：经 FilterArea 同一入口（同一套校验）→ search 事件 → store.search()，
 *  按搜索卡当前条件重查、游标回第一批 */
function onRefresh() {
  filterRef.value?.search()
}

// ===== 可选列抽屉（§3.3） =====
const columnsOpen = ref(false)

// ===== Rule Log 弹窗（§4.2）：FvInteractiveDialogHost 体系，编程式打开 =====
/** 打开结果表的「选中行」（点击行高亮的那一行，经 ResultTable 抛上来；用户定稿 2026-12-24——不再取勾选行） */
function openRuleLog(row: MESRuleInfoDto) {
  void openInteractiveDialog(RuleLogDialog, { row, canDownloadAllLog: can('rule-searching.download-all-log') })
}

// ===== Hang 弹框（§3.5）：Server Hang 列 hangCount>0 的行内钮点开，按**被点的那一行**取明细
// （不取勾选行——Hang 钮每行一个，与勾选状态无关；2026-12-24 Hang 落库、入口启用） =====
function openHang(row: MESRuleInfoDto) {
  void openInteractiveDialog(HangDialog, { row })
}

// ===== Raw Log（§4.3）：勾选行 lines[{startLineId,startTime}] → 物理文件级 .zip 下载 =====
const downloading = ref(false)
async function onRawLog() {
  if (selected.value.length < 1) return
  downloading.value = true
  try {
    const { blob, filename } = await downloadRawLog({
      lines: selected.value.map((r: MESRuleInfoDto) => ({ startLineId: r.startLineId, startTime: r.startTime })),
    })
    downloadBlob(blob, filename ?? `MESRawLog_${dayjs().format('YYYYMMDDHHmmss')}.zip`)
  } finally {
    downloading.value = false
  }
}

// ===== Export（§4.1）：已加载全部行 → Excel，只导显示中的列，Server Hang 不导 =====
const exporting = ref(false)
const exportColumns = computed(() => buildResultColumns(columns.value, dynamicColumns.value, t))

async function onExport() {
  exporting.value = true
  try {
    // exceljs 体积大，点 Export 那一刻才加载
    const { default: ExcelJS } = await import('exceljs')
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('RuleInfo')
    sheet.columns = exportColumns.value.map((c) => ({ header: c.title, key: c.key, width: 22 }))
    for (const row of accumulated.value) {
      const record: Record<string, string> = {}
      for (const col of exportColumns.value) record[col.key] = cellText(row, col)
      sheet.addRow(record)
    }
    const buffer = await workbook.xlsx.writeBuffer()
    const ts = dayjs().format('YYYYMMDDHHmmss') // 文件名只带导出时刻（§4.1）
    downloadBlob(
      new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${t('ruleSearch.exportName')}_${ts}.xlsx`,
    )
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <!-- vui-fill（tokens.css 满高页约定，用户定稿 2026-12-24）：页面整体不滚动，纵向滚动只发生在结果表的
       表格区。此前根节点漏挂——表格随行数无限长高、整页滚动，触底续拉退化成「查询即全量拉取」 -->
  <section class="vui-rule-search-page vui-fill">
    <!-- 上：搜索区（页名由顶栏面包屑承载，卡上不再重复大字——用户定稿 2026-12-24） -->
    <FilterArea ref="filterRef" class="vui-rule-search-page__search" @search="onSearch" />

    <!-- 中：结果列表 / 下：选中行操作按钮（ResultTable 内） -->
    <ResultTable
      class="vui-rule-search-page__result"
      :can-download-raw-log="can('rule-searching.download-raw-log')"
      @export="onExport"
      @open-rule-log="openRuleLog"
      @raw-log="onRawLog"
      @open-hang="openHang"
      @open-columns="columnsOpen = true"
      @refresh="onRefresh"
    />

    <!-- 设置与 Lock / Call 候选由本页 store 注入、确认结果写回本页 store（抽屉为功能 1 / 功能 2 共用件） -->
    <ColumnSettingsDrawer
      v-model="columnsOpen"
      :settings="columns"
      :lock-items="store.options.lockObject"
      :call-items="store.options.callSys"
      @apply="store.applyColumns"
    />
  </section>
</template>

<style scoped>
/* 满高布局链（用户管理页同构）：页面为 flex 列——结果卡吃掉剩余高度并自身收成 flex 列，
   FvTable 在卡内收高、表内滚动，卡底操作按钮行固定在滚动区之外。
   卡片间距 3px（用户定稿 2026-12-24：与用户模块搜索卡→表格卡间距拉齐，原 24px）。
   页面整体不出滚动条（用户定稿 2026-12-24）：结果卡保底 220px（约表头 + 两行 + 按钮行）；
   空间仍不够时由搜索卡收缩、条件区在卡内滚动（FilterArea .vui-filter-area__body） */
.vui-rule-search-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

/* 搜索卡：常规高度下保持自然高（下方有余量时不收缩）；仅当结果卡已到下限仍放不下时才收缩 */
.vui-rule-search-page__search {
  flex: 0 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 结果卡：basis 0 + grow 1 ＝ 恰好吃掉剩余高度。basis 必须为 0——若取内容高，
   搜索卡会按比例分摊收缩、被上万像素的表格内容挤扁。
   卡不描边、圆角与 FvTable 自带圆角同心（用户管理页同构，用户定稿 2026-12-24：表格在卡内的内外边距拉齐） */
.vui-rule-search-page__result {
  flex: 1 1 0;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--vui-radius-s);
}
</style>
