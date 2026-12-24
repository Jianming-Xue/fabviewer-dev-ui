<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvMESRequestMessageParser from '@/shared/components/FvMESRequestMessageParser.vue'

/**
 * 告警 More Info 弹框（模块2 · 05 §2.5 / 06 §2.5，2026-12-24；经 openInteractiveDialog 打开，两页共用）：
 * 纯展示、字段全禁用、数据取自当前行对象不调接口，**只有「关闭」一个按钮**（与「解决」弹框不是同一个）。
 * - 05 关键字告警（传 ruleMessage）：Rule Message 全文（Label 形式）+「解析后的请求参数」
 *   （shared FvMESRequestMessageParser 逐行摆放；展开 / 折叠钮；滚动只发生在参数行区）；
 * - 06 Server Hang 告警（不传 ruleMessage）：只有下面三个 Resolved 字段；
 * - Resolved 三字段顺序 Time → User → Comment，原样回显解决时填写的备注（系统自动恢复行处置人显示 System）。
 */
const props = defineProps<{
  resolvedTime: string
  resolvedUser: string
  resolvedComment: string
  /** 块首行原文；传入（含空串）即显示 Rule Message 两区块 */
  ruleMessage?: string
}>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()
/** 参数区块默认展开（打开 More Info 多半就是来看参数的）；折叠后只剩原文 Label */
const expanded = ref(true)
</script>

<template>
  <FvInteractiveDialog v-model="open" :title="t('monitorAlarm.alarmView.moreInfoTitle')" :max-width="640" center-title>
    <div class="alarm-info vui-form-col pt-1">
      <template v-if="props.ruleMessage !== undefined">
        <div class="alarm-info__block">
          <span class="alarm-info__label">{{ t('monitorAlarm.alarmView.ruleMessageFull') }}</span>
          <!-- 全文纯展示：不截断、自动换行 -->
          <div class="alarm-info__text vui-mono">{{ props.ruleMessage }}</div>
        </div>
        <div class="alarm-info__block">
          <div class="alarm-info__head">
            <span class="alarm-info__label">{{ t('monitorAlarm.alarmView.parsedParams') }}</span>
            <FvNormalButton
              size="small"
              variant="text"
              :prepend-icon="expanded ? 'fas fa-chevron-up' : 'fas fa-chevron-down'"
              @click="expanded = !expanded"
            >
              {{ expanded ? t('monitorAlarm.alarmView.collapse') : t('monitorAlarm.alarmView.expand') }}
            </FvNormalButton>
          </div>
          <FvMESRequestMessageParser v-show="expanded" :message="props.ruleMessage" />
        </div>
      </template>
      <FvTimer :model-value="props.resolvedTime" mode="datetime" disabled :label="t('monitorAlarm.alarmView.resolvedTime')" />
      <FvTextInput :model-value="props.resolvedUser" disabled :label="t('monitorAlarm.alarmView.resolvedUser')" />
      <FvTextInput
        :model-value="props.resolvedComment"
        type="comment"
        disabled
        :label="t('monitorAlarm.alarmView.resolvedComment')"
      />
    </div>
    <template #actions>
      <FvNormalButton @click="open = false">{{ t('common.close') }}</FvNormalButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
.alarm-info__block {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* 区块小标题：与字段浮动 label 同档（13px / 18px / 次要色） */
.alarm-info__label {
  font-size: 13px;
  line-height: 18px;
  color: var(--vui-text-secondary);
}

.alarm-info__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

/* Rule Message 全文（Label 形式）：整段可读、不自身滚动 */
.alarm-info__text {
  padding: 6px 8px;
  border-radius: var(--vui-radius-s);
  background: var(--vui-fill-alter);
  font-size: 12px;
  line-height: 18px;
  color: var(--vui-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
