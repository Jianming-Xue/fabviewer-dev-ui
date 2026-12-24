<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FvEllipsisText from './FvEllipsisText.vue'
import FvIconButton from './FvIconButton.vue'
import { copyText } from '@/shared/utils/clipboard'

/**
 * 缩写文本 + 复制钮（Fv 族，2026-12-24 首抽：模块 1 结果表 TID 列 + Server Hang 弹窗日志列，
 * 模块 1 / 性能报告两模块消费）：文本超过 `maxChars` 按字符数缩写——前 maxChars 字 + 省略号、
 * 悬停显全文（FvEllipsisText，System Misc 卡片值同口径）；复制钮恒显（文本非空即有，用户定稿
 * 「全部都可以复制」）：一键复制**完整**文本，成功后图标短暂变主题色 ✓ 1.5s（Toast / 语义弹窗的
 * 复制同款反馈）。空值整段不渲染。
 * - 「已复制」态放在本组件内：FvTable 表格子树挂 v-memo，放在消费方的状态变化不会更新单元格。
 * - 点击不冒泡到行（表格行点击 = 选中该行）。
 * - 字体 / 字号由调用方经 class 下发（如 `vui-mono`），透传到根节点。
 */
const props = withDefaults(
  defineProps<{
    text?: string | null
    /** 缩写阈值（字符数）；不传 = 不缩写（只带复制钮） */
    maxChars?: number
    /** 复制钮无障碍文案 / 悬停提示（调用方传已翻译文案，如「复制 TID」「复制日志」） */
    copyLabel: string
  }>(),
  { text: '', maxChars: undefined },
)

const { t } = useI18n()

const full = computed(() => props.text ?? '')

const copied = ref(false)
let copiedTimer: number | undefined

async function onCopy() {
  if (!(await copyText(full.value))) return
  copied.value = true
  window.clearTimeout(copiedTimer)
  copiedTimer = window.setTimeout(() => (copied.value = false), 1500)
}

onUnmounted(() => window.clearTimeout(copiedTimer))
</script>

<template>
  <span v-if="full" class="fv-ellipsis-copy">
    <FvEllipsisText :text="full" :max-chars="maxChars" />
    <v-tooltip location="top" open-delay="300" content-class="vui-table-tip">
      <template #activator="{ props: tipProps }">
        <!-- 紧凑密度（Vuetify 图标钮默认密度 = 档位高 + 12px，x-small 也有 32px 会把 44px 的行撑到 50px）：
             small 档紧凑密度 = 20px，与同行 28px 的勾选框相比不撑行高 -->
        <FvIconButton
          v-bind="tipProps"
          size="small"
          density="compact"
          :label="copyLabel"
          @click.stop="onCopy"
        >
          <v-icon
            :icon="copied ? 'fas fa-check' : 'fas fa-copy'"
            size="14"
            class="fv-ellipsis-copy__icon"
            :class="{ 'fv-ellipsis-copy__icon--copied': copied }"
          />
        </FvIconButton>
      </template>
      {{ copied ? t('common.copied') : copyLabel }}
    </v-tooltip>
  </span>
</template>

<style scoped>
/* 文本 + 复制钮同行 */
.fv-ellipsis-copy {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

/* 复制图标：表格行内次要图标色（操作列「…」同款，双主题自适应）；复制成功的 ✓ 换主题色以便察觉 */
.fv-ellipsis-copy__icon {
  color: var(--vui-text-secondary);
}
.fv-ellipsis-copy__icon--copied {
  color: var(--vui-primary);
}
</style>
