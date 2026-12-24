<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import { msToSeconds } from '@/shared/utils/time'
import { useSearchStore } from '../stores/search'
import { buildResultColumns, type ResultColumn } from './resultColumns'
import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'

/**
 * 结果列表 + 下方操作按钮（模块 1 · 功能 1，doc 01 §三/§四，2026-12-16 迁 FvTable infinite）：
 * 触底逐批 500（拉尽「搜索完毕」endHint；失败不推进 cursor + 点击重试）、多选（复选框；
 * 行点击选中为既定偏差）、恒显 14 列 + 可隐藏 3 列 + EXEC_STATUS 可选 + 动态耗时 N 列 + Server Hang 末列。
 * 按钮组：Export / 可选列 / Rule Log（恰选 1 行）/ Raw Log（≥1 行 + DownloadRawLog 权限）。
 */
const props = defineProps<{
  /** Raw Log 下载权限点（DownloadRawLog；无权限按钮禁用 §1.1） */
  canDownloadRawLog: boolean
}>()

const emit = defineEmits<{
  export: []
  'open-rule-log': []
  'raw-log': []
  'open-hang': []
  'open-columns': []
}>()

const { t } = useI18n()
const store = useSearchStore()
const {
  batchRows,
  pageIndex,
  pageContent,
  tableLoading,
  loadError,
  searched,
  selected,
  columns,
  dynamicColumns,
} = storeToRefs(store)

/** 可见列（Export 复用同一列表：只导显示中的列，Server Hang 不导 §4.1） */
const visibleColumns = computed<ResultColumn[]>(() =>
  buildResultColumns(columns.value, dynamicColumns.value, t),
)

const rowsEmpty = computed(() => batchRows.value.length === 0)
/** 加载中/空结果时三个数据按钮全禁用（§3.6） */
const dataBusy = computed(() => tableLoading.value || rowsEmpty.value)
const canRuleLog = computed(() => selected.value.length === 1 && !dataBusy.value)
const canRawLog = computed(() => selected.value.length >= 1 && !dataBusy.value && props.canDownloadRawLog)

// ===== 单元格渲染（秒列/动态耗时列走 FvTable custom 槽） =====

function secondsText(item: MESRuleInfoDto, key: keyof MESRuleInfoDto): string {
  return `${msToSeconds(Number(item[key]))} s`
}

/** 动态耗时列：costBreakDown[] 中 item+group 命中那条取 summary（秒显；缺该项显示空 §3.3） */
function breakdownText(item: MESRuleInfoDto, col: { kind: 'lock' | 'call'; name: string }): string {
  const group = col.kind === 'lock' ? 'LOCK' : 'CALL'
  const hit = item.costBreakDown.find((b) => b.group === group && b.item === col.name)
  return hit ? `${msToSeconds(hit.summary)} s` : ''
}

const monoKeys = new Set([
  'environment',
  'ipaddress',
  'serverId',
  'ruleName',
  'requestType',
  'startTime',
  'endTime',
  'ruleResult',
  'execStatus',
])
function cellClass(col: ResultColumn): string | undefined {
  if (monoKeys.has(col.key)) return 'vui-mono'
  return undefined
}

/** 恒显 14 列 + 可隐藏 3 列 + EXEC_STATUS（列结构五段 §3.2；Hang 末列模板内显式声明恒最后） */
const fixedCols = computed(() => visibleColumns.value.filter((c) => !c.kind.startsWith('breakdown')))
const dynOnly = computed(() => visibleColumns.value.filter((c) => c.kind.startsWith('breakdown')))
</script>

<template>
  <FvCard border>
    <!-- 失败态：请求失败不推进 cursor，已加载行保留；点击重试重拉同一批（§3.1） -->
    <FvAlertStrip v-if="loadError" kind="error" class="ma-4" :title="t('ruleSearch.states.errorTitle')">
      <FvNormalButton size="small" color="error" variant="text" @click="store.retryCursor()">
        {{ t('common.retry') }}
      </FvNormalButton>
    </FvAlertStrip>

    <FvTable
      v-model:selected="selected"
      v-model:page-index="pageIndex"
      :data="batchRows"
      :page-content="pageContent"
      :loading="tableLoading"
      infinite
      row-key="blockId"
      select-mode="multiple"
      end-hint
    >
      <template v-for="col in fixedCols" :key="col.key">
        <!-- 多值列：首值 + 角标（§3.4） -->
        <FvTableHeader
          v-if="col.kind === 'multi'"
          :title="col.title"
          :data-key="col.key"
          header-type="multiValue"
          :header-class="cellClass(col)"
        />
        <!-- Rule Result：CANCELRULE 单元格标红（仅该单元格） -->
        <FvTableHeader
          v-else-if="col.kind === 'result'"
          :title="col.title"
          :data-key="col.key"
          header-type="custom"
          :header-class="cellClass(col)"
        >
          <template #default="{ item }">
            <span :class="{ 'vui-cell--cancel': (item as MESRuleInfoDto).ruleResult === 'CANCELRULE' }">
              {{ (item as MESRuleInfoDto).ruleResult }}
            </span>
          </template>
        </FvTableHeader>
        <!-- 耗时三列：毫秒存、秒显（§3.2） -->
        <FvTableHeader
          v-else-if="col.kind === 'seconds'"
          :title="col.title"
          :data-key="col.key"
          header-type="custom"
          :header-class="cellClass(col)"
        >
          <template #default="{ item }">{{ secondsText(item as MESRuleInfoDto, col.key as keyof MESRuleInfoDto) }}</template>
        </FvTableHeader>
        <FvTableHeader
          v-else
          :title="col.title"
          :data-key="col.key"
          :header-class="cellClass(col)"
        />
      </template>

      <!-- 动态耗时 N 列：选 N 项追加 N 列，位置在 Server Hang 之前（§3.3） -->
      <FvTableHeader
        v-for="d in dynOnly"
        :key="`dyn:${d.kind}:${d.breakdownName}`"
        :title="d.title"
        :data-key="d.key"
        header-type="custom"
      >
        <template #default="{ item }">
          {{ breakdownText(item as MESRuleInfoDto, { kind: d.kind === 'breakdown-lock' ? 'lock' : 'call', name: d.breakdownName ?? '' }) }}
        </template>
      </FvTableHeader>

      <!-- Server Hang 末列：行内按钮带数量（数量>0 可点、≤0 不可点 §3.5）；本期未落库恒置灰 -->
      <FvTableHeader :title="t('ruleSearch.columns.hang')" data-key="__hang" header-type="custom" align="end">
        <template #default="{ item }">
          <v-tooltip location="top">
            <template #activator="{ props: tipProps }">
              <span v-bind="tipProps">
                <FvNormalButton
                  size="small"
                  variant="tonal"
                  color="error"
                  disabled
                  @click="emit('open-hang')"
                >
                  Hang ({{ (item as MESRuleInfoDto).hangCount }})
                </FvNormalButton>
              </span>
            </template>
            {{ t('ruleSearch.hang.disabledTip') }}
          </v-tooltip>
        </template>
      </FvTableHeader>
    </FvTable>

    <!-- 空表引导（页级弱文本；未查询引导 / 空结果两态） -->
    <div v-if="rowsEmpty && !tableLoading" class="text-center text-body-2 text-medium-emphasis py-2">
      {{ searched ? t('ruleSearch.states.emptyTitle') : t('ruleSearch.states.notSearched') }}
    </div>

    <!-- 下方操作按钮（§四）：次按钮组 | 主按钮组 -->
    <v-divider />
    <div class="d-flex align-center ga-3 pa-3">
      <FvNormalButton variant="outlined" :disabled="dataBusy" @click="emit('export')">
        {{ t('ruleSearch.buttons.export') }}
      </FvNormalButton>
      <FvNormalButton variant="outlined" :disabled="tableLoading" @click="emit('open-columns')">
        {{ t('common.optionalColumns') }}
      </FvNormalButton>
      <v-divider vertical class="mx-2 my-1" />
      <FvPrimaryButton :disabled="!canRuleLog" @click="emit('open-rule-log')">
        {{ t('ruleSearch.buttons.ruleLog') }}
      </FvPrimaryButton>
      <!-- Raw Log：≥1 行 + DownloadRawLog 权限；无权限按钮禁用（§1.1 / §4.3） -->
      <FvPrimaryButton :disabled="!canRawLog" @click="emit('raw-log')">
        {{ t('ruleSearch.buttons.rawLog') }}
      </FvPrimaryButton>
    </div>
  </FvCard>
</template>

<style scoped>
/* CANCELRULE 单元格标红（§3.4） */
.vui-cell--cancel {
  display: inline-block;
  padding: 2px 8px;
  border-radius: var(--vui-radius-xs);
  background: var(--vui-error-bg);
  color: var(--vui-error);
  font-size: 13px;
}
</style>
