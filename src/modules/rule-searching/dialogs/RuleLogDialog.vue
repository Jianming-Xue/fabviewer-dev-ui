<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import dayjs from 'dayjs'
import { useI18n } from 'vue-i18n'

import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import { fetchRuleInfoDetail, downloadFullLog } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import { downloadBlob } from '@/shared/utils/download'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvSpinner from '@/shared/components/FvSpinner.vue'

import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'

/**
 * Rule Info Detail 弹窗（模块 1 · 功能 1 §4.2，doc 01 冻结契约，2026-12-16 重写）：
 * 经 openInteractiveDialog 打开；日志游标逐批（blockId+startTime+cursor，每批 500，
 * cursor 空=翻页结束）、全局过滤仅作用于已加载部分、重开从头加载（宿主全新挂载）。
 * 底部：成因分析（暂存禁用）/ 全量下载（**cursor 空且有 DownloadAllLog 权限才出现**——
 * 接口 11 后端拼 zip，文件名后端定名优先）/ 退出。
 */
const props = defineProps<{ row: MESRuleInfoDto; canDownloadAllLog: boolean }>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

const lines = ref<string[]>([])
const cursorNext = ref('')
const finished = ref(false)
const loading = ref(false)
const filterText = ref('')
const scrollEl = ref<HTMLElement | null>(null)

async function loadMore() {
  if (loading.value || finished.value) return
  loading.value = true
  try {
    const batch = await fetchRuleInfoDetail(props.row.blockId, props.row.startTime, cursorNext.value)
    lines.value.push(...batch.rawLogs)
    cursorNext.value = batch.cursor
    finished.value = batch.cursor === ''
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await loadMore()
  await nextTick()
  if (scrollEl.value) scrollEl.value.scrollTop = 0
})

function onScroll() {
  const el = scrollEl.value
  if (!el) return
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 48) loadMore()
}

const filtered = computed(() =>
  filterText.value ? lines.value.filter((l) => l.includes(filterText.value)) : lines.value,
)

// ===== 全量下载（接口 11）：cursor 空（翻页结束）+ DownloadAllLog 权限才出现（§1.1 / §4.2） =====
const downloading = ref(false)
async function downloadAll() {
  if (downloading.value) return
  downloading.value = true
  try {
    const { blob, filename } = await downloadFullLog({ blockId: props.row.blockId, startTime: props.row.startTime })
    downloadBlob(blob, filename ?? `MESRuleFullLog_${dayjs().format('YYYYMMDDHHmmss')}.zip`)
  } finally {
    downloading.value = false
  }
}
</script>

<template>
  <FvInteractiveDialog v-model="open" :max-width="920">
    <template #title>
      <span>{{ t('ruleSearch.ruleLog.title') }}</span>
      <span class="vui-mono text-body-2 text-medium-emphasis">{{ row.ruleName }}</span>
    </template>

    <v-text-field
      v-model="filterText"
      :placeholder="t('ruleSearch.ruleLog.searchPlaceholder')"
      density="compact"
      variant="outlined"
      prepend-inner-icon="fas fa-filter"
      clearable
      hide-details
      class="mb-3"
    />

    <!-- 日志行滚动区：原文一行一条、长行折行、触底加载（cursor 非空才续拉） -->
    <div ref="scrollEl" class="vui-log-pane" @scroll="onScroll">
      <div
        v-for="(line, i) in filtered"
        :key="i"
        class="vui-mono vui-log-line"
      >{{ line }}</div>
      <div v-if="loading" class="text-center py-3">
        <FvSpinner :size="20" />
      </div>
      <div v-if="finished" class="text-center text-body-2 text-medium-emphasis py-3">
        {{ t('ruleSearch.ruleLog.finished') }}
      </div>
    </div>

    <template #actions>
      <!-- 成因分析居左（本期置灰，AI 分析预留） -->
      <FvNormalButton variant="text" disabled class="fv-rule-log__cause">
        {{ t('ruleSearch.ruleLog.rootCause') }}
      </FvNormalButton>
      <!-- 全量下载：翻页结束 + 权限才出现（无权限不出现 §1.1） -->
      <FvNormalButton v-if="finished && canDownloadAllLog" variant="outlined" :disabled="downloading" @click="downloadAll">
        {{ t('common.fullDownload') }}
      </FvNormalButton>
      <FvNormalButton @click="open = false">{{ t('common.close') }}</FvNormalButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
/* 日志正文：等宽、深底浮层档 */
.vui-log-pane {
  height: min(480px, calc(80vh - 220px));
  overflow-y: auto;
  border-radius: var(--vui-radius);
  background: var(--vui-bg-elevated);
  border: 1px solid var(--vui-border);
  padding: 12px 16px;
}

.vui-log-line {
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-all;
  color: var(--vui-text);
}

.fv-rule-log__cause {
  margin-right: auto;
}
</style>
