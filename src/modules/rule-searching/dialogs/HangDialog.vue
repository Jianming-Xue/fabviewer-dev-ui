<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import { fetchHangList } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import type { MESRuleHangInfoDto, MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'
import { msToSeconds } from '@/shared/utils/time'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvEllipsisCopy from '@/shared/components/FvEllipsisCopy.vue'

/**
 * Server Hang 弹框（§3.6，经 openInteractiveDialog 打开）：ResultTable 的 Server Hang 列 hangCount>0 的
 * 行内钮点开，按被点的行（blockId + startTime）拉取 hang_list（2026-12-24 Hang 落库、入口启用）。
 * 明细表 = FvTable 单选（点行高亮、再点取消）、标题居中、开始 / 结束行日志两列 = 缩写 + 复制钮
 * （shared FvEllipsisCopy，与结果表 TID 列同形态；均用户定稿 2026-12-24），与性能报告的复刻弹窗同形态。
 * 宿主每次打开都是全新挂载 → onMounted 拉取列表，天然等效旧版「重开重拉」。
 */
const props = defineProps<{ row: MESRuleInfoDto }>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

/** 日志列缩写阈值（字符数）：44 字 + 省略号 ≈ 326px（12px 等宽 7.22px/字）+ 复制钮 20 + 间距 2 + 格内边距 32
 *  ≈ 379px；两列 + 时间列 192×2 + 耗时 99 ≈ 1241px，落在 1280 弹窗（表宽 1248px）内不出横向滚动条。
 *  弹窗原宽 980 时每列只放得下 23 字——恰是行首时间戳、看不到正文，故随日志列一并加宽到 1280
 *  （与 Rule 对比弹窗同宽）。性能报告的同名弹窗同参数 */
const LOG_MAX_CHARS = 44
const DIALOG_MAX_WIDTH = 1280

const entries = ref<MESRuleHangInfoDto[]>([])
const loading = ref(false)

onMounted(async () => {
  loading.value = true
  try {
    entries.value = await fetchHangList(props.row.blockId, props.row.startTime) // 按 startTime 正序返回（doc §5.4）
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <FvInteractiveDialog v-model="open" :title="t('ruleSearch.hang.title')" :max-width="DIALOG_MAX_WIDTH" center-title>
    <!-- 明细表：FvTable 单选，无分页条（不传 pageContent）；无数据显示「暂无数据」 -->
    <FvTable v-if="entries.length || loading" :data="entries" :loading="loading" select-mode="single">
      <!-- 时间 / 耗时不折行：可读时间格式带空格，窄列下会在空格处断成两行 -->
      <FvTableHeader :title="t('ruleSearch.hang.startRow')" data-key="startTime" header-type="custom">
        <template #default="{ item }">
          <span class="vui-mono text-body-2 text-no-wrap">{{ (item as MESRuleHangInfoDto).startTime }}</span>
        </template>
      </FvTableHeader>
      <FvTableHeader :title="t('ruleSearch.hang.endRow')" data-key="endTime" header-type="custom">
        <template #default="{ item }">
          <span class="vui-mono text-body-2 text-no-wrap">{{ (item as MESRuleHangInfoDto).endTime }}</span>
        </template>
      </FvTableHeader>
      <!-- 耗时：秒，3 位小数（§3.6） -->
      <FvTableHeader :title="t('ruleSearch.hang.cost')" data-key="hangCostMs" header-type="custom" align="end">
        <template #default="{ item }">
          <span class="vui-mono vui-numeric text-body-2 text-no-wrap">{{ msToSeconds((item as MESRuleHangInfoDto).hangCostMs) }} s</span>
        </template>
      </FvTableHeader>
      <!-- 日志两列：超 44 字缩写、悬停显全文、复制钮复制完整行（与结果表 TID 列同形态） -->
      <FvTableHeader :title="t('ruleSearch.hang.startLog')" data-key="startLineLog" header-type="custom">
        <template #default="{ item }">
          <FvEllipsisCopy
            class="vui-mono vui-hang-log"
            :text="(item as MESRuleHangInfoDto).startLineLog"
            :max-chars="LOG_MAX_CHARS"
            :copy-label="t('ruleSearch.hang.copyLog')"
          />
        </template>
      </FvTableHeader>
      <FvTableHeader :title="t('ruleSearch.hang.endLog')" data-key="endLineLog" header-type="custom">
        <template #default="{ item }">
          <FvEllipsisCopy
            class="vui-mono vui-hang-log"
            :text="(item as MESRuleHangInfoDto).endLineLog"
            :max-chars="LOG_MAX_CHARS"
            :copy-label="t('ruleSearch.hang.copyLog')"
          />
        </template>
      </FvTableHeader>
    </FvTable>
    <div v-else class="vui-hang-empty">{{ t('common.empty') }}</div>
    <template #actions>
      <!-- 弹框只有「关闭」按钮（§3.6） -->
      <FvNormalButton @click="open = false">{{ t('common.close') }}</FvNormalButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
/* 日志列：12px 等宽单行（缩写由 FvEllipsisCopy 按字符数截断；弹窗被视口压窄时不折行、走表格横向滚动） */
.vui-hang-log {
  font-size: 12px;
  white-space: nowrap;
}
.vui-hang-empty {
  display: grid;
  place-items: center;
  color: var(--vui-text-secondary);
  font-size: 13px;
  padding: 32px 0;
}
</style>
