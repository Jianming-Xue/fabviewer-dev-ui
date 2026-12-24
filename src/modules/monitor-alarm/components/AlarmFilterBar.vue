<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import { fetchMiscEnvList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import { DEFAULT_PREVIOUS_DAYS } from '../utils/alarmWindow'

/**
 * 告警展示工具栏（模块件，2026-12-24；模块2 · 05 关键字告警展示 / 06 Server Hang 告警展示两页共用）：
 * Environment 下拉（可为空 = 不限环境；候选 Misc env/list，接口异常下拉空、不阻断页面）+
 * Previous Days 输入（1~60 正整数，越界 / 非整数前端拦截；**留空 = 按默认 30 天**，不是「不限」）+ Refresh 钮。
 * 点 Refresh（或表单内 Enter）经校验后抛 refresh，携带解析好的查询条件；输入过程不触发查询。
 */
const { t } = useI18n()

const environment = defineModel<string>('environment', { default: '' })
const previousDays = defineModel<string>('previousDays', { default: '' })

const emit = defineEmits<{
  refresh: [input: { environment: string; previousDays: number }]
}>()

const formRef = ref()
const envOptions = ref<string[]>([])

/** 留空放行；有值须为 1~60 的正整数 */
const daysRule = (v: unknown) => {
  const s = String(v ?? '').trim()
  if (!s) return true
  return (/^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= 60) || t('monitorAlarm.alarmView.previousDaysRange')
}

onMounted(async () => {
  try {
    envOptions.value = await fetchMiscEnvList()
  } catch {
    // 候选拉取失败：下拉空、不阻断页面其他部分（文档口径）
  }
})

async function onRefresh() {
  const { valid } = await formRef.value.validate()
  if (!valid) return
  const s = previousDays.value.trim()
  emit('refresh', {
    environment: environment.value.trim(),
    previousDays: s ? Number(s) : DEFAULT_PREVIOUS_DAYS,
  })
}
</script>

<template>
  <!-- align-end：Refresh 钮底边与控件底边齐平（角色页 / 配置页查询栏定式）；外距归零防错位 -->
  <v-form ref="formRef" class="alarm-filter" @submit.prevent="onRefresh">
    <FvTextSelect
      v-model="environment"
      class="alarm-filter__env"
      :items="envOptions"
      :label="t('monitorAlarm.alarmView.environment')"
      :hint="t('monitorAlarm.alarmView.environmentHint')"
      show-hint
    />
    <FvTextInput
      v-model="previousDays"
      class="alarm-filter__days"
      :label="t('monitorAlarm.alarmView.previousDays')"
      :hint="t('monitorAlarm.alarmView.previousDaysHint')"
      show-hint
      :rules="[daysRule]"
      inputmode="numeric"
      maxlength="2"
      clear
    />
    <FvPrimaryButton type="submit" prepend-icon="fas fa-rotate-right">{{ t('common.refresh') }}</FvPrimaryButton>
  </v-form>
</template>

<style scoped>
.alarm-filter {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 8px 12px 1px;
}

/* 全局字段规范 margin 3/3/7 在 align-end 工具栏里把控件抬起、与钮底边错位——局部归零（角色页同口径） */
.alarm-filter__env {
  flex: 0 1 240px;
  margin: 0;
}

.alarm-filter__days {
  flex: 0 1 180px;
  margin: 0;
}
</style>
