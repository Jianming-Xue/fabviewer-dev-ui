<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchHangList } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import type { MESRuleHangInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'
import { msToSeconds } from '@/shared/utils/time'

/**
 * Server Hang 明细弹窗（doc 01 §5.6，经 openInteractiveDialog 打开——自模块1复刻，D3 定稿；
 * 2026-12-16 Fv 化：明细表裸 v-data-table → FvTable（无分页条档），形态与模块1原版分叉，
 * 待模块1 Vuetify 迁移批对齐）：
 * 入参 = Top 500 行的 blockId（块 _id）+ startTime（块首行时间，定块索引）——2026-12-23 真实后端联调
 * 迁新契约（hang_list 两入参均必填；旧契约 id 单参后端已 404）；按开始行时间正序返回、不分页；
 * 仅 Hang Info > 0 的行可点开（拦截在调用侧），弹窗只有「关闭」。
 * 宿主每次打开全新挂载 → onMounted 拉取列表。
 */
const props = defineProps<{ blockId: string; startTime: string }>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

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
  <FvInteractiveDialog v-model="open" :title="t('perfReport.serverRule.hang.title')" :max-width="980">
    <FvTable v-if="entries.length || loading" :data="entries" :loading="loading">
      <FvTableHeader :title="t('perfReport.serverRule.hang.startRow')" data-key="startTime" header-type="custom">
        <template #default="{ item }">
          <span class="vui-mono text-body-2">{{ (item as MESRuleHangInfoDto).startTime }}</span>
        </template>
      </FvTableHeader>
      <FvTableHeader :title="t('perfReport.serverRule.hang.endRow')" data-key="endTime" header-type="custom">
        <template #default="{ item }">
          <span class="vui-mono text-body-2">{{ (item as MESRuleHangInfoDto).endTime }}</span>
        </template>
      </FvTableHeader>
      <!-- 耗时：秒，3 位小数（§5.6 同模块1口径） -->
      <FvTableHeader :title="t('perfReport.serverRule.hang.cost')" data-key="hangCostMs" header-type="custom" align="end">
        <template #default="{ item }">
          <span class="vui-mono vui-numeric text-body-2">{{ msToSeconds((item as MESRuleHangInfoDto).hangCostMs) }} s</span>
        </template>
      </FvTableHeader>
      <FvTableHeader :title="t('perfReport.serverRule.hang.startLog')" data-key="startLineLog" header-type="custom">
        <template #default="{ item }">
          <div class="vui-mono perf-hang-log">{{ (item as MESRuleHangInfoDto).startLineLog }}</div>
        </template>
      </FvTableHeader>
      <FvTableHeader :title="t('perfReport.serverRule.hang.endLog')" data-key="endLineLog" header-type="custom">
        <template #default="{ item }">
          <div class="vui-mono perf-hang-log">{{ (item as MESRuleHangInfoDto).endLineLog }}</div>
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
.perf-hang-log {
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  max-width: 320px;
}
.perf-hang-empty {
  display: grid;
  place-items: center;
  color: var(--vui-text-secondary);
  font-size: 13px;
  padding: 32px 0;
}
</style>
