<script setup lang="ts">
import { reactive, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'

/**
 * 动态耗时列选择抽屉（doc 01 §4.3——自模块1复刻，D3 定稿，模块内自持不升 shared；
 * 2026-12-16 Fv 化：候选多选裸 v-select → FvTextSelect mode=multiple，形态与模块1原版分叉，
 * 待模块1 Vuetify 迁移批对齐）：
 * 上表 + Top 500 表共用同一份勾选状态（页面持有、本抽屉只编辑草稿）；确认后不重查接口，
 * 两表按已加载行就地重渲；候选 props 注入（页面拉 sys_misc lock_object/call_sys 清单）；
 * 勾选记忆 key `performance-report.columns`（与模块1命名空间分开，用户定稿）。
 */
export interface PerfColumnSettings {
  lockObjects: string[]
  callSys: string[]
}

const props = defineProps<{
  modelValue: boolean
  /** 当前生效设置（打开时作草稿初值） */
  settings: PerfColumnSettings
  lockItems: string[]
  callItems: string[]
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  apply: [settings: PerfColumnSettings]
}>()

const { t } = useI18n()

const draft = reactive<PerfColumnSettings>({ lockObjects: [], callSys: [] })

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      draft.lockObjects = [...props.settings.lockObjects]
      draft.callSys = [...props.settings.callSys]
    }
  },
)

function confirm() {
  emit('apply', { lockObjects: [...draft.lockObjects], callSys: [...draft.callSys] })
  emit('update:modelValue', false)
}
</script>

<template>
  <v-navigation-drawer
    :model-value="modelValue"
    location="right"
    width="400"
    temporary
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="pa-5 d-flex flex-column h-100">
      <h3 class="text-subtitle-1 font-weight-bold mb-1">{{ t('common.optionalColumns') }}</h3>
      <p class="text-caption text-medium-emphasis mb-4">
        {{ t('perfReport.serverRule.drawer.scope') }}
      </p>

      <div class="text-body-2 text-medium-emphasis mt-4 mb-2">{{ t('perfReport.serverRule.drawer.lockObject') }}</div>
      <!-- attach：抽屉容器 overflow:auto 会裁剪 absolute 定位的菜单浮层（实测只露一行），挂 app 脱离 -->
      <FvTextSelect v-model="draft.lockObjects" :items="lockItems" :placeholder="t('common.noRestriction')" mode="multiple" attach />

      <div class="text-body-2 text-medium-emphasis mt-4 mb-2">{{ t('perfReport.serverRule.drawer.callSys') }}</div>
      <FvTextSelect v-model="draft.callSys" :items="callItems" :placeholder="t('common.noRestriction')" mode="multiple" attach />

      <v-spacer />
      <div class="d-flex justify-end ga-3 mt-6">
        <FvNormalButton @click="emit('update:modelValue', false)">
          {{ t('common.cancel') }}
        </FvNormalButton>
        <FvPrimaryButton @click="confirm">{{ t('common.confirm') }}</FvPrimaryButton>
      </div>
    </div>
  </v-navigation-drawer>
</template>
