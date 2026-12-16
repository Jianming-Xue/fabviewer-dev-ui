<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchRuleInfoDetail } from '@/api/telemetry-hub/requests/ruleInfo'
import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvSpinner from '@/shared/components/FvSpinner.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import { downloadBlob } from '@/shared/utils/download'

/**
 * Rule Log 弹窗（doc 01 §5.5，经 openInteractiveDialog 打开——自模块1复刻，D3 定稿；
 * 2026-12-16 Fv 化：过滤框裸 v-text-field → FvTextInput（prepend-icon/clear），形态与模块1原版分叉，
 * 待模块1 Vuetify 迁移批对齐）：
 * 入参 = Top 500 行 blockId + ruleName；rule_info/detail 游标式按需加载
 * （fingerprint, offset 触底续拉）、本地过滤（仅已加载部分）、全部加载完毕后出现「全量下载」。
 * 宿主每次打开全新挂载 → 状态天然归零 + onMounted 拉首屏。
 */
const props = defineProps<{ blockId: string; ruleName: string }>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

const lines = ref<string[]>([])
const finished = ref(false)
const loading = ref(false)
const fingerprint = ref('')
const offset = ref<number | undefined>(undefined)
const filterText = ref('')
const scrollEl = ref<HTMLElement | null>(null)

async function loadMore() {
  if (loading.value || finished.value) return
  loading.value = true
  try {
    const batch = await fetchRuleInfoDetail(props.blockId, fingerprint.value || undefined, offset.value)
    lines.value.push(...batch.raw.split('\n'))
    finished.value = batch.finished
    fingerprint.value = batch.fingerprint
    offset.value = batch.offset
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

/** 全量下载：全部日志加载完毕后出现（§5.5 同模块1 §4.2 口径） */
function downloadAll() {
  const blob = new Blob([lines.value.join('\n')], { type: 'text/plain;charset=utf-8' })
  downloadBlob(blob, `${props.ruleName}.log`)
}
</script>

<template>
  <FvInteractiveDialog v-model="open" :max-width="920">
    <template #title>
      <span>{{ t('perfReport.serverRule.ruleLog.title') }}</span>
      <span class="vui-mono text-body-2 text-medium-emphasis">{{ ruleName }}</span>
    </template>

    <FvTextInput
      v-model="filterText"
      :placeholder="t('perfReport.serverRule.ruleLog.searchPlaceholder')"
      prepend-icon="fas fa-filter"
      clear
      class="perf-rule-log__filter"
    />

    <div ref="scrollEl" class="perf-log-pane" @scroll="onScroll">
      <div v-for="(line, i) in filtered" :key="i" class="vui-mono perf-log-line">{{ line }}</div>
      <div v-if="loading" class="text-center py-3">
        <FvSpinner :size="20" />
      </div>
      <div v-if="finished" class="text-center text-body-2 text-medium-emphasis py-3">
        {{ t('perfReport.serverRule.ruleLog.finished') }}
      </div>
    </div>

    <template #actions>
      <FvNormalButton v-if="finished" variant="outlined" @click="downloadAll">
        {{ t('common.fullDownload') }}
      </FvNormalButton>
      <FvNormalButton @click="open = false">{{ t('common.close') }}</FvNormalButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
.perf-rule-log__filter {
  margin: 0 0 12px;
}

.perf-log-pane {
  height: min(480px, calc(80vh - 220px));
  overflow-y: auto;
  border-radius: var(--vui-radius);
  background: var(--vui-bg-elevated);
  border: 1px solid var(--vui-border);
  padding: 12px 16px;
}

.perf-log-line {
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-all;
  color: var(--vui-text);
}
</style>
