<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { parseMESRequestMessage } from '@/shared/utils/mesRequestMessageParser'

/**
 * MES 请求消息解析展示（Fv 族，2026-12-24 用户定稿；首消费 = 模块 2 告警 More Info 弹框）：
 * 把一条 MES 块首行（`ruleMessage`）解析出的 KV **按行摆放**——一行一对（Key 列 + Value 列），
 * 纯展示、无状态、**不截断**（Value 自动换行，长 XML 原文整段可读）。
 * - 解析引擎见 shared/utils/mesRequestMessageParser（附录 A 权威算法：Rule 块三步 / TXN 块取 TxnName）；
 * - 结构不完整 ⇒ 整条不解析，显「无法解析」态（不猜、不打 MISS 标记）；空消息显空态；
 * - 类列表容器（边框圆角 + 每行发丝线含末行 + 内部滚动）——**滚动只发生在本组件的行区**，
 *   外层 `maxHeight`（CSS 长度）封顶，默认 240px。
 */
defineOptions({ name: 'FvMESRequestMessageParser' })

const props = withDefaults(
  defineProps<{
    /** 块首行原文（ruleMessage） */
    message?: string
    /** 行区最大高度（CSS 长度）；超出在行区内滚动 */
    maxHeight?: string
  }>(),
  { message: '', maxHeight: '240px' },
)

const { t } = useI18n()

const parsed = computed(() => parseMESRequestMessage(props.message))
</script>

<template>
  <div class="fv-msg-parser">
    <div v-if="!message" class="fv-msg-parser__state">{{ t('common.empty') }}</div>
    <div v-else-if="!parsed.ok" class="fv-msg-parser__state">{{ t('common.messageParseFailed') }}</div>
    <div v-else class="fv-msg-parser__rows" :style="{ maxHeight }">
      <div v-for="(entry, i) in parsed.kv" :key="i" class="fv-msg-parser__row">
        <span class="fv-msg-parser__key vui-mono">{{ entry.key }}</span>
        <span class="fv-msg-parser__value vui-mono">{{ entry.value }}</span>
      </div>
      <div v-if="!parsed.kv.length" class="fv-msg-parser__state">{{ t('common.empty') }}</div>
    </div>
  </div>
</template>

<style scoped>
/* 类列表容器：边框圆角；行区内部滚动（滚动只发生在行区） */
.fv-msg-parser {
  min-width: 0;
  border: 1px solid var(--vui-border);
  border-radius: var(--vui-radius-s);
  overflow: hidden;
  background: var(--vui-bg-container);
}

.fv-msg-parser__rows {
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* 行间发丝线每行都有、末行无条件保留（vui 行列表定稿口径） */
.fv-msg-parser__row {
  display: grid;
  /* Key 列随内容收放、最宽 240px；Value 列吃满余量 */
  grid-template-columns: fit-content(240px) minmax(0, 1fr);
  column-gap: 16px;
  padding: 4px 10px;
  border-bottom: 1px solid var(--vui-split);
  font-size: 13px;
  line-height: 20px;
}

.fv-msg-parser__key {
  color: var(--vui-text-secondary);
  overflow-wrap: anywhere;
}

/* 值一律不截断：长串自动换行 */
.fv-msg-parser__value {
  color: var(--vui-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.fv-msg-parser__state {
  padding: 8px 10px;
  font-size: 13px;
  line-height: 20px;
  color: var(--vui-text-secondary);
}
</style>
