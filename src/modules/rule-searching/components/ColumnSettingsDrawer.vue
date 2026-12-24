<script setup lang="ts">
import { reactive, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import FvCheckbox from '@/shared/components/FvCheckbox.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'

import type { ColumnSettings } from '../stores/search'

/**
 * 列设置抽屉（§3.3；三段式布局用户定稿 2026-12-24）：
 * 上＝标题栏「选择显示列」／中＝唯一纵向滚动区，分割线上下两段（可隐藏列 3 个复选框｜可显示列：
 * EXEC_STATUS + Lock / Call 逐项展开的复选框，两列多行）／下＝仅确认钮。
 * 点抽屉外空白＝取消（草稿作废，下次打开按生效设置重新起草）。
 * 宽度：最小 400px（与改版前固定宽度一致），内容更宽时随内容撑开。
 * 选项复选框 = FvTable 选择列同款（FvCheckbox `small` 变体，16px），用户定稿 2026-12-24。
 * 模块 1 功能 1 / 功能 2 共用：当前设置与 Lock / Call 候选由页面注入、确认结果经 apply 交回页面
 * ——两页各自的 store 记忆键独立（不互染），抽屉自身不绑 store。候选进页面时查一次，抽屉只读、
 * 不再发请求。确认后不重新查询 —— 按已加载全部行就地重渲列。
 */
const { t } = useI18n()

const props = defineProps<{
  modelValue: boolean
  /** 当前生效设置（打开时作草稿初值） */
  settings: ColumnSettings
  /** Lock / Call 候选：页面进入时查一次注入 */
  lockItems: string[]
  callItems: string[]
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  apply: [settings: ColumnSettings]
}>()

/** 生效设置 → 草稿（数组拷贝：草稿上的勾选不触碰生效值） */
function toDraft(src: ColumnSettings): ColumnSettings {
  return { ...src, lockObjects: [...src.lockObjects], callSys: [...src.callSys] }
}

const draft = reactive<ColumnSettings>(toDraft(props.settings))

watch(
  () => props.modelValue,
  (open) => {
    if (open) Object.assign(draft, toDraft(props.settings)) // 打开时以当前生效设置为准
  },
)

/** 勾/取消勾一个候选：返回新数组；勾选先后 = 动态耗时列的先后 */
function toggleItem(list: string[], name: string, checked: boolean): string[] {
  return checked ? [...list, name] : list.filter((x) => x !== name)
}

function confirm() {
  emit('apply', toDraft(draft))
  emit('update:modelValue', false)
}
</script>

<template>
  <!-- width="auto"：Vuetify 把它原样落成内联 width:auto，绝对定位的抽屉按内容收缩；
       最小宽度由 .vui-column-drawer-host 兜底（Vuetify 把本组件 scope 标记带到抽屉根节点，scoped 样式可命中） -->
  <v-navigation-drawer
    :model-value="modelValue"
    location="right"
    width="auto"
    temporary
    class="vui-column-drawer-host"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="vui-column-drawer">
      <!-- 上：标题栏 -->
      <div class="vui-column-drawer__header">{{ t('ruleSearch.drawer.title') }}</div>

      <!-- 中：唯一纵向滚动区。
           选项行 = 表格选择列同款勾选框 + 文字，外层 label 包裹：点框、点文字都恰好切换一次 -->
      <div class="vui-column-drawer__middle">
        <!-- 上半：可隐藏列（默认显示，取消勾选即隐藏） -->
        <div class="vui-column-drawer__heading">{{ t('ruleSearch.drawer.hideable') }}</div>
        <label class="vui-column-drawer__option">
          <FvCheckbox v-model="draft.showTotalCost" icon-only small inline />
          <span>{{ t('ruleSearch.columns.totalCostTime') }}</span>
        </label>
        <label class="vui-column-drawer__option">
          <FvCheckbox v-model="draft.showCostSummary" icon-only small inline />
          <span>{{ t('ruleSearch.columns.costSummary') }}</span>
        </label>
        <label class="vui-column-drawer__option">
          <FvCheckbox v-model="draft.showUnaccounted" icon-only small inline />
          <span>{{ t('ruleSearch.columns.unaccountedCost') }}</span>
        </label>

        <v-divider class="my-3" />

        <!-- 下半：可显示列（默认不显示，勾选才出） -->
        <div class="vui-column-drawer__heading">{{ t('ruleSearch.drawer.showable') }}</div>
        <label class="vui-column-drawer__option">
          <FvCheckbox v-model="draft.showExecStatus" icon-only small inline />
          <span>{{ t('ruleSearch.columns.execStatus') }}</span>
        </label>

        <!-- Lock / Call：逐项展开、两列多行。两组共用一个栅格——列宽取两组里最宽的项，第二列上下对齐；
             有余宽时两列均分 -->
        <div class="vui-column-drawer__grid">
          <div class="vui-column-drawer__group vui-column-drawer__heading vui-column-drawer__heading--sub">
            {{ t('ruleSearch.drawer.lockObject') }}
          </div>
          <label v-for="name in lockItems" :key="name" class="vui-column-drawer__option">
            <FvCheckbox
              icon-only
              small
              inline
              :model-value="draft.lockObjects.includes(name)"
              @update:model-value="draft.lockObjects = toggleItem(draft.lockObjects, name, $event)"
            />
            <span>{{ name }}</span>
          </label>
          <div v-if="!lockItems.length" class="vui-column-drawer__group vui-column-drawer__empty">
            {{ t('common.empty') }}
          </div>

          <div class="vui-column-drawer__group vui-column-drawer__heading vui-column-drawer__heading--sub">
            {{ t('ruleSearch.drawer.callSys') }}
          </div>
          <label v-for="name in callItems" :key="name" class="vui-column-drawer__option">
            <FvCheckbox
              icon-only
              small
              inline
              :model-value="draft.callSys.includes(name)"
              @update:model-value="draft.callSys = toggleItem(draft.callSys, name, $event)"
            />
            <span>{{ name }}</span>
          </label>
          <div v-if="!callItems.length" class="vui-column-drawer__group vui-column-drawer__empty">
            {{ t('common.empty') }}
          </div>
        </div>
      </div>

      <!-- 下：仅确认钮（取消 = 点抽屉外空白） -->
      <div class="vui-column-drawer__footer">
        <FvPrimaryButton @click="confirm">{{ t('common.confirm') }}</FvPrimaryButton>
      </div>
    </div>
  </v-navigation-drawer>
</template>

<style scoped>
/* 抽屉根：最小宽度与改版前一致（400px），内容更宽时随内容撑开 */
.vui-column-drawer-host {
  min-width: 400px;
}

.vui-column-drawer {
  height: 100%;
  display: flex;
  flex-direction: column;
}

/* 标题栏：与 FvBaseDialog 标题同档（16px/700） */
.vui-column-drawer__header {
  flex: none;
  padding: 12px 16px 10px;
  font-size: 16px;
  font-weight: 700;
  color: var(--vui-text);
}

/* 中段：标题栏与确认钮之间唯一可滚动区 */
.vui-column-drawer__middle {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 16px 12px;
}

.vui-column-drawer__heading {
  margin-bottom: 4px;
  font-size: 14px;
  color: var(--vui-text-secondary);
}

.vui-column-drawer__heading--sub {
  margin-top: 16px;
}

/* 选项行：勾选框盒体 16px、点击热区 28px（FvCheckbox small 变体），行高与之齐平 */
.vui-column-drawer__option {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
  color: var(--vui-text);
  cursor: pointer;
}

/* Lock / Call 候选栅格：两列多行；下限取内容宽（长名称不折行、抽屉随之撑开），有余宽时两列均分 */
.vui-column-drawer__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(max-content, 1fr));
  gap: 0 24px;
}

/* 组标题 / 空候选提示：独占一行 */
.vui-column-drawer__group {
  grid-column: 1 / -1;
}

.vui-column-drawer__empty {
  font-size: 12px;
  color: var(--vui-text-placeholder);
}

/* 按钮区：右对齐（与 FvBaseDialog 按钮区同档） */
.vui-column-drawer__footer {
  flex: none;
  display: flex;
  justify-content: flex-end;
  padding: 8px 12px 12px;
}
</style>
