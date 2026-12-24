<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvEllipsisCopy from '@/shared/components/FvEllipsisCopy.vue'
import { msToSeconds } from '@/shared/utils/time'
import { useSearchStore } from '../stores/search'
import { buildResultColumns, TID_MAX_CHARS, type ResultColumn } from './resultColumns'
import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'

/**
 * 结果列表 + 下方操作按钮（模块 1 · 功能 1，doc 01 §三/§四，2026-12-16 迁 FvTable infinite）：
 * 触底逐批 500（拉尽「搜索完毕」endHint；失败不推进 cursor + 点击重试）、多选（复选框；
 * 行点击选中为既定偏差）、恒显 14 列 + 可隐藏 3 列 + EXEC_STATUS 可选 + 动态耗时 N 列 + Server Hang 末列
 * （hangCount>0 的行内钮点开 Hang 明细弹窗，2026-12-24 Hang 落库后启用）。
 * 按钮组（行为用户定稿 2026-12-24）：表内无行 → 三个数据按钮全禁用；Export 有数据即可用
 * （禁用态外观颜色不变、仅鼠标悬停呈禁用光标）；Rule Log 跟随「选中行」（点击行高亮的那一行，非勾选）；
 * Raw Log ≥1 行勾选 + DownloadRawLog 权限；可选列在按钮行最右。
 */
const props = defineProps<{
  /** Raw Log 下载权限点（DownloadRawLog；无权限按钮禁用 §1.1） */
  canDownloadRawLog: boolean
}>()

const emit = defineEmits<{
  /** Export（表内有行才会抛） */
  export: []
  /** Rule Log：抛当前「选中行」（点击行高亮的那一行，非勾选） */
  'open-rule-log': [row: MESRuleInfoDto]
  'raw-log': []
  /** Server Hang 列行内钮（hangCount>0 可点）：抛被点的那一行 */
  'open-hang': [row: MESRuleInfoDto]
  'open-columns': []
  /** 表格刷新钮（FvTable refresh）：与查询同接口重查，逻辑归页面（用户定稿 2026-12-24） */
  refresh: []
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

/** 多选表的「选中行」（点击行高亮、再点取消——与勾选框不是一回事；经 FvTable v-model:active 回流） */
const activeRow = ref<MESRuleInfoDto | null>(null)

/** Export：表内有行即可用（用户定稿 2026-12-24）。不用 disabled 属性——会变灰；改 aria-disabled +
 *  点击拦截 + 悬停禁用光标，外观颜色与可用态完全一致 */
const canExport = computed(() => !rowsEmpty.value)
/** Raw Log：≥1 行勾选 + DownloadRawLog 权限（无权限按钮禁用 §1.1 / §4.3） */
const canRawLog = computed(() => selected.value.length >= 1 && props.canDownloadRawLog)
/** Rule Log：有「选中行」才可用（用户定稿 2026-12-24：跟随点击行高亮，不看勾选） */
const canRuleLog = computed(() => activeRow.value !== null)

function onExport() {
  if (canExport.value) emit('export')
}
function onRuleLog() {
  if (canRuleLog.value) emit('open-rule-log', activeRow.value as MESRuleInfoDto)
}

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
  <!-- 结果卡不描边（用户定稿 2026-12-24：表格在卡内的内外边距对齐用户管理页——描边卡 + 表格自带边框成了双层框）；
       表格四边各留 5px 外边距（.vui-result-table） -->
  <FvCard>
    <!-- 失败态：请求失败不推进 cursor，已加载行保留；点击重试重拉同一批（§3.1） -->
    <FvAlertStrip v-if="loadError" kind="error" class="ma-4" :title="t('ruleSearch.states.errorTitle')">
      <FvNormalButton size="small" color="error" variant="text" @click="store.retryCursor()">
        {{ t('common.retry') }}
      </FvNormalButton>
    </FvAlertStrip>

    <FvTable
      v-model:selected="selected"
      v-model:active="activeRow"
      v-model:page-index="pageIndex"
      class="vui-result-table"
      :data="batchRows"
      :page-content="pageContent"
      :loading="tableLoading"
      infinite
      row-key="blockId"
      select-mode="multiple"
      end-hint
      refresh
      @refresh="emit('refresh')"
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
        <!-- TID：单值等宽直显；超 TID_MAX_CHARS 字缩写、每格带复制钮（shared FvEllipsisCopy，用户定稿 2026-12-24）。
             custom 格不吃 header-class，等宽类直接挂组件根节点 -->
        <FvTableHeader
          v-else-if="col.kind === 'tid'"
          :title="col.title"
          :data-key="col.key"
          header-type="custom"
        >
          <template #default="{ item }">
            <FvEllipsisCopy
              class="vui-mono"
              :text="(item as MESRuleInfoDto).tid"
              :max-chars="TID_MAX_CHARS"
              :copy-label="t('ruleSearch.tid.copy')"
            />
          </template>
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

      <!-- Server Hang 末列：行内按钮带数量（数量>0 可点开 Hang 明细弹窗、≤0 不可点 §3.5；
           2026-12-24 Hang 已落库，入口启用）。点击不冒泡到行（行点击 = 选中该行） -->
      <FvTableHeader :title="t('ruleSearch.columns.hang')" data-key="__hang" header-type="custom" align="end">
        <template #default="{ item }">
          <FvNormalButton
            size="small"
            variant="tonal"
            color="error"
            :disabled="!((item as MESRuleInfoDto).hangCount > 0)"
            @click.stop="emit('open-hang', item as MESRuleInfoDto)"
          >
            {{ t('ruleSearch.columns.hangShort') }} ({{ (item as MESRuleInfoDto).hangCount }})
          </FvNormalButton>
        </template>
      </FvTableHeader>
    </FvTable>

    <!-- 空结果提示：仅「查询后无数据」时显示。未查询时表格不放引导文案
         （2026-12-24 用户定稿：原「填写条件后点击 查询」从表格拿掉） -->
    <div v-if="rowsEmpty && !tableLoading && searched" class="text-center text-body-2 text-medium-emphasis py-2">
      {{ t('ruleSearch.states.emptyTitle') }}
    </div>

    <!-- 下方操作按钮（§四）：次按钮组 | 主按钮组。
         已选行数不在这里——多选表统一由 FvTable 在表格内左下角显示（2026-12-24 用户定稿） -->
    <v-divider />
    <div class="d-flex align-center ga-3 pa-3">
      <!-- Export：软禁用——外观不变，仅鼠标悬停呈禁用光标（.vui-export-btn--inactive）；ripple 随之关闭 -->
      <FvNormalButton
        variant="outlined"
        class="vui-export-btn"
        :class="{ 'vui-export-btn--inactive': !canExport }"
        :aria-disabled="!canExport || undefined"
        :ripple="canExport"
        @click="onExport"
      >
        {{ t('ruleSearch.buttons.export') }}
      </FvNormalButton>
      <v-divider vertical class="mx-2 my-1" />
      <!-- Rule Log / Raw Log：禁用态即 Primary 按钮的标准禁用效果（用户定稿 2026-12-24） -->
      <FvPrimaryButton :disabled="!canRuleLog" @click="onRuleLog">
        {{ t('ruleSearch.buttons.ruleLog') }}
      </FvPrimaryButton>
      <FvPrimaryButton :disabled="!canRawLog" @click="emit('raw-log')">
        {{ t('ruleSearch.buttons.rawLog') }}
      </FvPrimaryButton>
      <!-- 可选列：按钮行最右（用户定稿 2026-12-24） -->
      <v-spacer />
      <FvNormalButton variant="outlined" :disabled="tableLoading" @click="emit('open-columns')">
        {{ t('common.optionalColumns') }}
      </FvNormalButton>
    </div>
  </FvCard>
</template>

<style scoped>
/* 表格外边距 5px（用户定稿 2026-12-24：对齐用户管理页——表格自带边框与结果卡边缘留隙） */
.vui-result-table {
  margin: 5px;
}

/* Export 软禁用：外观颜色不变，仅鼠标悬停呈禁用光标（用户定稿 2026-12-24） */
.vui-export-btn--inactive {
  cursor: not-allowed;
}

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
