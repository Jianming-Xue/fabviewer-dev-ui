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

// ===== 可选列抽屉（§3.3） =====
const columnsOpen = ref(false)

// ===== Rule Log 弹窗（§4.2）：FvInteractiveDialogHost 体系，编程式打开 =====
function openRuleLog() {
  const row = selected.value[0]
  if (row) void openInteractiveDialog(RuleLogDialog, { row, canDownloadAllLog: can('rule-searching.download-all-log') })
}

// ===== Hang 弹框（§3.5：本期入口恒置灰，链路先备好——落库启用后接 open-hang 事件即可） =====
function openHang() {
  const row = selected.value[0]
  if (row) void openInteractiveDialog(HangDialog, { row })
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
  <section>
    <h1 class="text-h5 font-weight-bold mb-4">{{ t('ruleSearch.nav.label') }}</h1>

    <!-- 上：搜索区 -->
    <FilterArea @search="onSearch" />

    <!-- 中：结果列表 / 下：选中行操作按钮（ResultTable 内） -->
    <ResultTable
      :can-download-raw-log="can('rule-searching.download-raw-log')"
      @export="onExport"
      @open-rule-log="openRuleLog"
      @raw-log="onRawLog"
      @open-hang="openHang"
      @open-columns="columnsOpen = true"
    />

    <ColumnSettingsDrawer v-model="columnsOpen" />
  </section>
</template>
