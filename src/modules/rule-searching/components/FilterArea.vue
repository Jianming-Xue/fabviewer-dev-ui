<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import {
  isValidCostValue,
  isValidStarPattern,
  normalizeServerNumbers,
  validateTimeRange,
} from '@/shared/utils/time'
import { useAlertToast } from '@/shared/toast/useAlertToast'
import FvSwitch from '@/shared/components/FvSwitch.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import FvCard from '@/shared/components/FvCard.vue'
import { useSearchStore } from '../stores/search'

const { t } = useI18n()
const toast = useAlertToast()
const store = useSearchStore()
const { filters, options, moreShown } = storeToRefs(store)

const emit = defineEmits<{ search: [] }>()

// ===== 即时校验（§2.8 原「点 Search 才校验 Server Number」已改即时；输入即校验、错误落控件=红描边 + 右上角徽标，
//        任一不合法即禁用查询钮——2026-12-24 用户定稿，与功能 3 原始日志下载同口径） =====

const timeIssues = computed(() => validateTimeRange(filters.value.startTime, filters.value.endTime))
const startErrors = computed(() =>
  timeIssues.value.filter((i) => i.field === 'start' || i.field === 'both').map((i) => t(i.key)),
)
const endErrors = computed(() =>
  timeIssues.value.filter((i) => i.field === 'end' || i.field === 'both').map((i) => t(i.key)),
)

// Rule Name 精确比对不支持模糊（doc 01 §2.2 定稿）——星号校验仅 EQP / Carrier / Lot 三框（§2.2）
function starError(value: string): string[] {
  return isValidStarPattern(value) ? [] : [t('validation.starInvalid')]
}
const eqpErrors = computed(() => starError(filters.value.eqpId))
const carrierErrors = computed(() => starError(filters.value.carrierId))
const lotErrors = computed(() => starError(filters.value.lotId))

const minCostErrors = computed(() => {
  const v = filters.value.minCost
  return v && !isValidCostValue(v)
    ? [
        t('validation.numberRange', { min: '0', max: '99999.99' }) +
          ' · ' +
          t('validation.decimals', { n: 2 }),
      ]
    : []
})
const maxCostErrors = computed(() => {
  const v = filters.value.maxCost
  const base =
    v && !isValidCostValue(v)
      ? [
          t('validation.numberRange', { min: '0', max: '99999.99' }) +
            ' · ' +
            t('validation.decimals', { n: 2 }),
        ]
      : []
  if (base.length) return base
  const min = Number(filters.value.minCost)
  const max = Number(v)
  if (filters.value.minCost && v && Number.isFinite(min) && Number.isFinite(max) && min > max) {
    return [t('validation.minMax')]
  }
  return []
})

/** Server Number 校验（原 §2.8「只在点 Search 那一刻校验」，2026-12-24 用户定稿改即时——填错即红 Hint + 查询禁用，与功能 3 同口径） */
const serverNumberErrors = computed(() =>
  filters.value.serverCategory &&
  filters.value.serverNumber &&
  normalizeServerNumbers(filters.value.serverNumber) === null
    ? [t('validation.serverNumber')]
    : [],
)

/** 全部校验结果即时汇总——Hint 与查询禁用共用同一源 */
const allIssues = computed<string[]>(() => [
  ...startErrors.value,
  ...endErrors.value,
  ...eqpErrors.value,
  ...carrierErrors.value,
  ...lotErrors.value,
  ...minCostErrors.value,
  ...maxCostErrors.value,
  ...serverNumberErrors.value,
])

/** 查询禁用（用户定稿 2026-12-24，同功能 3）：必要条件不填 / 任一项填错即禁用 */
const searchDisabled = computed(() => allIssues.value.length > 0)

// ===== 联动（§2.7） =====

async function onEnvChange() {
  await store.reloadIpOptions(filters.value.env) // 内部会清空已选 Host IP
}

function onCategoryChange() {
  if (!filters.value.serverCategory) {
    filters.value.serverNumber = '' // Category 清空 → Number 一并清空；改选保留原值
  }
}

function onMinClear() {
  filters.value.minCost = '0'
}

function onMaxClear() {
  filters.value.maxCost = '999'
}

// ===== 按钮（§2.5 / §2.6） =====

function onSearch() {
  const errs = allIssues.value
  if (errs.length > 0) {
    // 查询钮此时已禁用，此路仅表格刷新钮（同一入口）可达——弹公共警告 Toast 说明拦在哪一项
    toast.warning(errs[0] ?? '')
    return
  }
  emit('search')
}

function onReset() {
  store.reset()
}

/** 表格刷新钮入口（用户定稿 2026-12-24）：刷新与「查询」钮走同一段逻辑——同一套校验拦不住才发请求、
 *  经 search 事件由页面调同一接口重查（游标回第一批）。RuleSearchView 经 ref 调用 */
defineExpose({ search: onSearch })
</script>

<template>
  <FvCard border>
    <div class="pa-6 vui-filter-area__body">
      <!-- 栅格 5 列 × N 行（§2.1：平铺 12 项排 5/5/2） -->
      <div class="vui-filter-grid">
        <!-- 行 1 -->
        <FvTextSelect
          v-model="filters.env"
          :items="options.env"
          :label="t('ruleSearch.filter.env')"
          :placeholder="t('common.noRestriction')"
          @update:model-value="onEnvChange"
        />
        <FvTextSelect
          v-model="filters.serverCategory"
          :items="options.serverCategory"
          :label="t('ruleSearch.filter.serverCategory')"
          :placeholder="t('common.noRestriction')"
          @update:model-value="onCategoryChange"
        />
        <FvTextInput
          v-model="filters.serverNumber"
          :label="t('ruleSearch.filter.serverNumber')"
          :disabled="!filters.serverCategory"
          :error-messages="serverNumberErrors"
          placeholder="1,2,3"
        />
        <!-- 时间对：FvTimer 分钟精度（秒段/秒轮隐藏）；不启用 clearable（用户定稿）。
             本页唯一必要条件＝时间对（doc01 §2 其余条件皆选填），带红星、不填/填错即红 Hint 并禁用查询
             （2026-12-24 用户定稿，与功能 3 同口径） -->
        <FvTimer
          v-model="filters.startTime"
          mode="datetime"
          precision="minute"
          :label="t('ruleSearch.filter.startTime')"
          :error-messages="startErrors"
          required
        />
        <FvTimer
          v-model="filters.endTime"
          mode="datetime"
          precision="minute"
          :label="t('ruleSearch.filter.endTime')"
          :error-messages="endErrors"
          :hint="t('time.mustLaterThan')"
          show-hint
          required
        />

        <!-- 行 2 -->
        <FvTextInput
          v-model="filters.ruleName"
          :label="t('ruleSearch.filter.ruleName')"
        />
        <FvTextInput v-model="filters.tid" :label="t('ruleSearch.filter.tid')" />
        <FvTextInput
          v-model="filters.eqpId"
          :label="t('ruleSearch.filter.eqp')"
          :error-messages="eqpErrors"
        />
        <FvTextInput
          v-model="filters.carrierId"
          :label="t('ruleSearch.filter.carrier')"
          :error-messages="carrierErrors"
        />
        <FvTextInput
          v-model="filters.lotId"
          :label="t('ruleSearch.filter.lot')"
          :error-messages="lotErrors"
        />

        <!-- 行 3：Min / Max Cost Time + Desc Time 开关占一格（§2.4） -->
        <FvTextInput
          v-model="filters.minCost"
          :label="t('ruleSearch.filter.minCost')"
          :error-messages="minCostErrors"
          :hint="t('ruleSearch.filter.unitSeconds')"
          show-hint
          inputmode="decimal"
          clear
          @click:clear="onMinClear"
        />
        <FvTextInput
          v-model="filters.maxCost"
          :label="t('ruleSearch.filter.maxCost')"
          :error-messages="maxCostErrors"
          inputmode="decimal"
          clear
          @click:clear="onMaxClear"
        />
        <FvSwitch
          v-model="filters.descTime"
          :label="t('ruleSearch.filter.descTime')"
          class="vui-filter-switch"
        />

        <!-- 折叠区 4 项（默认收起；收起那一刻值已清空） -->
        <template v-if="moreShown">
          <FvTextSelect
            v-model="filters.ipaddress"
            :items="options.ipaddress"
            :label="t('ruleSearch.filter.ipaddress')"
            :placeholder="t('common.noRestriction')"
          />
          <FvTextInput v-model="filters.userId" :label="t('ruleSearch.filter.userId')" />
          <FvTextInput v-model="filters.errorCode" :label="t('ruleSearch.filter.errorCode')" />
          <FvTextSelect
            v-model="filters.ruleResult"
            :items="options.ruleResult"
            :label="t('ruleSearch.filter.ruleResult')"
            :placeholder="t('common.noRestriction')"
          />
        </template>
      </div>

      <!-- 操作行：底部右对齐，展开更多（幽灵）最左 -->
      <div class="d-flex justify-end ga-3 mt-4">
        <FvPrimaryButton variant="text" @click="store.toggleMore()">
          <v-icon :icon="moreShown ? 'fas fa-angles-up' : 'fas fa-angles-down'" start size="14" />
          {{ moreShown ? t('common.collapseMore') : t('common.expandMore') }}
        </FvPrimaryButton>
        <FvNormalButton @click="onReset">{{ t('common.reset') }}</FvNormalButton>
        <FvPrimaryButton :disabled="searchDisabled" @click="onSearch">{{ t('common.search') }}</FvPrimaryButton>
      </div>
    </div>
  </FvCard>
</template>

<style scoped>
/* 满高页配合（RuleSearchView，用户定稿 2026-12-24）：窗口过矮、结果卡已到高度下限时本卡收缩，
   条件区在卡内滚动——页面整体不出滚动条；常规高度下卡不收缩，本规则不产生滚动条 */
.vui-filter-area__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

/* 条件区 5 列 × N 行栅格（§2.1；窄屏自动降列） */
.vui-filter-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px 16px;
}

/* Desc Time 开关与同行输入框盒纵向居中（用户定稿 2026-12-24）。栅格行高由输入框撑出
   （上 3 外距 + 24 label 区 + 36 盒 + 下 7 外距），开关根若随行拉伸再居中会比输入框盒高 8px；
   改为贴行底 + 同款 7px 下外距——36px 高的开关正好落在输入框盒区，左右 3px 同步字段外距 */
.vui-filter-switch {
  align-self: end;
  margin: 0 3px 7px;
}

@media (max-width: 1280px) {
  .vui-filter-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .vui-filter-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
