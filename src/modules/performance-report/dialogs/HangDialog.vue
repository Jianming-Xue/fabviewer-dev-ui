<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchHangList } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvEllipsisCopy from '@/shared/components/FvEllipsisCopy.vue'
import type { MESRuleHangInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'
import { msToSeconds } from '@/shared/utils/time'

/**
 * Server Hang 明细弹窗（doc 01 §5.6，经 openInteractiveDialog 打开——自模块1复刻，D3 定稿；
 * 2026-12-16 Fv 化：明细表裸 v-data-table → FvTable（无分页条档）；2026-12-24 与模块1 原版对齐——
 * 单选（点行高亮）+ 标题居中 + 开始 / 结束行日志两列缩写 + 复制钮（shared FvEllipsisCopy），
 * 两处 Server Hang 弹窗形态一致）：
 * 入参 = Top 500 行的 blockId（块 _id）+ startTime（块首行时间，定块索引）——2026-12-23 真实后端联调
 * 迁新契约（hang_list 两入参均必填；旧契约 id 单参后端已 404）；按开始行时间正序返回、不分页；
 * 仅 Hang Info > 0 的行可点开（拦截在调用侧），弹窗只有「关闭」。
 * 宿主每次打开全新挂载 → onMounted 拉取列表。
 */
const props = defineProps<{ blockId: string; startTime: string }>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

/** 日志列缩写阈值 / 弹窗宽度：与模块1 同名弹窗同参数（取值推导见
 *  modules/rule-searching/dialogs/HangDialog.vue——两列日志 + 时间 / 耗时列恰好铺满 1280 弹窗不出横向滚动） */
const LOG_MAX_CHARS = 44
const DIALOG_MAX_WIDTH = 1280

const entries = ref<MESRuleHangInfoDto[]>([])
const loading = ref(false)

onMounted(async () => {
  loading.value = true
  try {
    entries.value = await fetchHangList(props.blockId, props.startTime)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <FvInteractiveDialog
    v-model="open"
    :title="t('perfReport.serverRule.hang.title')"
    :max-width="DIALOG_MAX_WIDTH"
    center-title
  >
    <!-- 单选（点行高亮）+ 标题居中 + 日志列缩写复制：2026-12-24 与模块1 原版对齐（用户定稿 Server Hang 弹窗口径） -->
    <FvTable v-if="entries.length || loading" :data="entries" :loading="loading" select-mode="single">
      <!-- 时间 / 耗时不折行：hang_list 出参时间入站已解码成可读格式（带空格），窄列下会在空格处断成两行 -->
      <FvTableHeader :title="t('perfReport.serverRule.hang.startRow')" data-key="startTime" header-type="custom">
        <template #default="{ item }">
          <span class="vui-mono text-body-2 text-no-wrap">{{ (item as MESRuleHangInfoDto).startTime }}</span>
        </template>
      </FvTableHeader>
      <FvTableHeader :title="t('perfReport.serverRule.hang.endRow')" data-key="endTime" header-type="custom">
        <template #default="{ item }">
          <span class="vui-mono text-body-2 text-no-wrap">{{ (item as MESRuleHangInfoDto).endTime }}</span>
        </template>
      </FvTableHeader>
      <!-- 耗时：秒，3 位小数（§5.6 同模块1口径） -->
      <FvTableHeader :title="t('perfReport.serverRule.hang.cost')" data-key="hangCostMs" header-type="custom" align="end">
        <template #default="{ item }">
          <span class="vui-mono vui-numeric text-body-2 text-no-wrap">{{ msToSeconds((item as MESRuleHangInfoDto).hangCostMs) }} s</span>
        </template>
      </FvTableHeader>
      <!-- 日志两列：超 44 字缩写、悬停显全文、复制钮复制完整行（同模块1） -->
      <FvTableHeader :title="t('perfReport.serverRule.hang.startLog')" data-key="startLineLog" header-type="custom">
        <template #default="{ item }">
          <FvEllipsisCopy
            class="vui-mono perf-hang-log"
            :text="(item as MESRuleHangInfoDto).startLineLog"
            :max-chars="LOG_MAX_CHARS"
            :copy-label="t('perfReport.serverRule.hang.copyLog')"
          />
        </template>
      </FvTableHeader>
      <FvTableHeader :title="t('perfReport.serverRule.hang.endLog')" data-key="endLineLog" header-type="custom">
        <template #default="{ item }">
          <FvEllipsisCopy
            class="vui-mono perf-hang-log"
            :text="(item as MESRuleHangInfoDto).endLineLog"
            :max-chars="LOG_MAX_CHARS"
            :copy-label="t('perfReport.serverRule.hang.copyLog')"
          />
        </template>
      </FvTableHeader>
    </FvTable>
    <div v-else class="perf-hang-empty">{{ t('common.empty') }}</div>
    <template #actions>
      <FvNormalButton @click="open = false">{{ t('common.close') }}</FvNormalButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
/* 日志列：12px 等宽单行（缩写由 FvEllipsisCopy 按字符数截断；弹窗被视口压窄时不折行、走表格横向滚动） */
.perf-hang-log {
  font-size: 12px;
  white-space: nowrap;
}
.perf-hang-empty {
  display: grid;
  place-items: center;
  color: var(--vui-text-secondary);
  font-size: 13px;
  padding: 32px 0;
}
</style>
