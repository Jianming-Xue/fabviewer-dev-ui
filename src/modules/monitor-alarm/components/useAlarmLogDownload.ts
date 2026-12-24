import { ref, type Ref } from 'vue'

import { showOpError } from '@/shared/api/opError'
import { downloadLogMonitorAlarm } from '@/api/telemetry-hub/requests/logMonitorAlarmRequest'
import { formatTxTime } from '@/shared/utils/tx'
import { downloadBlob } from '@/shared/utils/download'

import type { MonitorIssueType } from '@/api/telemetry-hub/types/logMonitorAlarmTypes'

/**
 * Alarm Log 下载（模块2 · 05 §2.3 / 06 页增补，2026-12-24；两展示页共用）：
 * 下载**当前多选选中行**归属的原始日志——有选中行即可下载，不要求未解决（与 Resolve 钮判据不同），
 * 也不属「解决」动作、不受 Resolve 权限点管控。后端两类告警共用一个下载接口，入参 issueType 决定到哪张
 * 状态表取行：05 传 Keyword；06 传常量 Server Hang（后端只按「是否 Keyword」分表，三个 Hang 取值等效，
 * 故混选 Server Hang / Endless Rule / Rule Recovered 行一次请求即可）。
 * 按块去重后单次最多 10 块，超限由接口报错（errMsg 带实际块数）——不自动减选、不截断；
 * 包名取响应头 Content-Disposition（MESIssueLog_{yyyyMMddHHmmss}.zip），缺省按同口径前端兜底。
 */
export function useAlarmLogDownload(selected: Ref<Array<{ issueId: string }>>, issueType: MonitorIssueType) {
  const downloading = ref(false)

  async function download(): Promise<void> {
    if (!selected.value.length || downloading.value) return
    downloading.value = true
    try {
      const { blob, filename } = await downloadLogMonitorAlarm({
        issueIds: [...new Set(selected.value.map((r) => r.issueId))],
        issueType,
      })
      downloadBlob(blob, filename ?? `MESIssueLog_${formatTxTime()}.zip`)
    } catch (e) {
      showOpError(e)
    } finally {
      downloading.value = false
    }
  }

  return { downloading, download }
}
