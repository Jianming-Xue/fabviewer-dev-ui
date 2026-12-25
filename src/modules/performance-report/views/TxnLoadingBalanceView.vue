<script setup lang="ts">
// 模块 3 · doc 05 MES TXN 负载均衡报告（S2 实施，2026-12-15；2026-12-24 走查定稿批）：
// 与 doc 04 共用数据形态，按 IP 分线（SOURCE_REQ 已被后端累加掉）；
// 图区**按环境分坐标图**（2026-12-24 用户定稿）：Environment 选中=只查该环境一张图；
// 留空=逐候选环境取数一图一环境（后端 environment 必填、无「全部」语义，前端循环拼装；
// Set 去重——「同一个环境出现多个图」的 bug 就此闭合），每图标题「环境名 + AP Loading Balance」。
// 三控件口径（doc §2.2/§2.6）：Chart Type（折线/柱状，默认折线）与 Scale（秒/分钟，默认秒）
// **纯前端即时切换不重查**（控制器 setCfg，逐图应用）；RCV Only 开关改变后端数据范围——切换后须重新 Search。
// 每图 doc 04 同口径：图例居中、常驻可缩放滑轨（slider:'always'）、不挂回退/重置钮；单图铺满剩余高。
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { fetchMiscEnvList } from '@/api/telemetry-hub/requests/systemMiscRequest'
import { fetchTxnLoadingBalanceChart } from '@/api/telemetry-hub/requests/loadingRequest'
import type { MESTxnLoadingBalanceDto } from '@/api/telemetry-hub/types/loadingTypes'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import FvCard from '@/shared/components/FvCard.vue'
import FvSearchButton from '@/shared/components/FvSearchButton.vue'
import FvSwitch from '@/shared/components/FvSwitch.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import { minutesAgo, nowMinute, toApiTime14, validateTimeRangeHours } from '@/shared/utils/time'

import ChartPanel from '../components/ChartPanel.vue'
import { createSeriesChart, type SeriesChartController } from '../components/useSeriesChart'
import { wire14ToMs, type BucketPoint } from '../components/useTimeBucket'
import type { EChartsInstance } from '../utils/echarts'

/** 跨度上限：1 小时（后端 txnLoadingWindow 同口径、取等号合规；文档写「≤ 30 天」为滞后——
 *  2026-12-23 真实后端联调对齐，超限由后端报 InvalidParameterValue） */
const MAX_SPAN_HOURS = 1

const { t } = useI18n()

const start = ref(minutesAgo(60))
const end = ref(nowMinute())
const env = ref('')
const envItems = ref<string[]>([])
/** Chart Type / Scale：纯前端（不进接口入参，doc §2.2 注）；必选带默认值，
 *  类型放宽为 string 以容纳用户清空后的空值（空→红星下红提示 + 查询钮禁用，2026-12-24 定稿） */
const chartType = ref<string>('line')
const scale = ref<string>('sec')
/** RCV Only：进接口（唯一改变后端数据范围），默认开（doc §2.4） */
const rcvOnly = ref(true)
const loading = ref(false)
const errText = ref('')
const searched = ref(false)
/** 每环境一图（option 由控制器 onOption 写回、换数组引用触发重渲染——doc 03 panels 同方） */
interface ChartEntry {
  env: string
  full: { start: number; end: number }
  series: { key: string; points: BucketPoint[] }[]
  option: unknown
}
const charts = shallowRef<ChartEntry[]>([])
/** 每环境一个控制器（图卡 ready 时建绑、dispose 解绑） */
const panelCtrls = new Map<string, SeriesChartController>()

const timeIssues = computed(() => validateTimeRangeHours(start.value, end.value, MAX_SPAN_HOURS))
function issueMsg(field: 'start' | 'end'): string[] {
  return timeIssues.value
    .filter((i) => i.field === field || i.field === 'both')
    .map((i) => t(i.key, i.params ?? {}))
}

onMounted(() => {
  fetchMiscEnvList().then((v) => (envItems.value = v)).catch(() => {})
})

/** 环境非必选、不进校验与门控（2026-12-24 用户定稿）；其余四项全必选 */
const canSearch = computed(() => timeIssues.value.length === 0 && !!chartType.value && !!scale.value)

/** 条件红提示实时挂各自控件（doc 04 同口径）——时间项=实时跨度校验，
 *  Chart Type/Scale 项=必选未选（有默认值，仅清空触发） */
const chartTypeIssues = computed(() => (chartType.value ? [] : [t('perfReport.txnLoadingBalance.chartTypeRequired')]))
const scaleIssues = computed(() => (scale.value ? [] : [t('perfReport.txnLoadingBalance.scaleRequired')]))

/** hosts[] → 每 IP 一条线（无效时刻点丢弃、按时间升序） */
function toSeries(data: MESTxnLoadingBalanceDto): ChartEntry['series'] {
  return data.hosts.map((h) => ({
    key: h.ipaddress,
    points: h.points
      .map((p) => ({ t: wire14ToMs(p.time), v: p.count }))
      .filter((p) => !Number.isNaN(p.t))
      .sort((a, b) => a.t - b.t),
  }))
}

async function search(): Promise<void> {
  if (!canSearch.value || loading.value) return
  loading.value = true
  errText.value = ''
  try {
    const full = {
      start: wire14ToMs(toApiTime14(start.value)),
      end: wire14ToMs(toApiTime14(end.value)),
    }
    // 按环境分图：Environment 选中只查该环境；留空=逐候选环境（后端 environment 必填、无「全部」
    // 语义，前端循环拼装；Set 去保一图一环境），窗口内无数据的不出图
    const targets = [...new Set(env.value ? [env.value] : envItems.value)]
    const results = await Promise.all(
      targets.map(async (e) => ({
        env: e,
        data: await fetchTxnLoadingBalanceChart({
          environment: e,
          startTime: toApiTime14(start.value),
          endTime: toApiTime14(end.value),
          rcvOnly: rcvOnly.value,
        }),
      })),
    )
    searched.value = true
    charts.value = results
      .map((r) => ({ env: r.env, full, series: toSeries(r.data), option: undefined }))
      .filter((c) => c.series.length > 0)
    searchEpoch.value++
  } catch (e) {
    errText.value = (e as Error)?.message || t('perfReport.txnLoadingBalance.loadFailed')
  } finally {
    loading.value = false
  }
}

/** 查询代次：同窗口重复查询也强制重挂面板（否则控制器指向旧 series，图停旧帧） */
const searchEpoch = ref(0)

type ChartApi = {
  getInstance: () => EChartsInstance | undefined
  getHost: () => HTMLElement | undefined
}

function onPanelReady(envName: string, api: ChartApi): void {
  const c = charts.value.find((x) => x.env === envName)
  const inst = api.getInstance()
  const host = api.getHost()
  if (!c || !inst || !host) return
  panelCtrls.get(envName)?.unbind()
  const ctrl = createSeriesChart(
    c.series,
    c.full,
    {
      onOption: (o) => {
        c.option = o
        charts.value = [...charts.value]
      },
      // 不挂回退/重置钮：缩窗职能归常驻滑轨（2026-12-24 用户定稿，doc 04 同口径）
      onState: () => {},
    },
    {
      type: chartType.value === 'bar' ? 'bar' : 'line',
      minIntervalMs: scale.value === 'min' ? 60_000 : 0,
      legendCenter: true,
      slider: 'always',
    },
  )
  ctrl.bind(inst, host)
  panelCtrls.set(envName, ctrl)
}

function onPanelDispose(envName: string): void {
  panelCtrls.get(envName)?.unbind()
  panelCtrls.delete(envName)
}

/** Chart Type / Scale 纯前端即时切换（doc §2.3.1/§2.3.2）：逐图 setCfg、零请求 */
function applyFrontendCfg(): void {
  for (const c of panelCtrls.values()) {
    c.setCfg({ type: chartType.value === 'bar' ? 'bar' : 'line', minIntervalMs: scale.value === 'min' ? 60_000 : 0 })
  }
}
</script>

<template>
  <div class="vui-fill pbl-page">
    <!-- 搜索卡：固定顶部，一行五等分 + 开关/查询钮随列（2026-12-24 走查定稿）；
         时间2项 + Chart Type/Scale 必选（红星 + 违反即控件红提示、查询钮禁用），Environment 非必选不校验 -->
    <FvCard border class="pbl-search">
      <v-form class="pbl-search__form" @submit.prevent="search">
        <FvTimer
          v-model="start"
          mode="datetime"
          precision="minute"
          required
          :label="t('perfReport.common.startTime')"
          :error-messages="issueMsg('start')"
        />
        <FvTimer
          v-model="end"
          mode="datetime"
          precision="minute"
          required
          :label="t('perfReport.common.endTime')"
          :error-messages="issueMsg('end')"
        />
        <FvTextSelect v-model="env" :items="envItems" :label="t('perfReport.common.environment')" />
        <FvTextSelect
          v-model="chartType"
          :items="[
            { title: t('perfReport.txnLoadingBalance.typeLine'), value: 'line' },
            { title: t('perfReport.txnLoadingBalance.typeBar'), value: 'bar' },
          ]"
          :label="t('perfReport.txnLoadingBalance.chartType')"
          :error-messages="chartTypeIssues"
          required
          @update:model-value="applyFrontendCfg"
        />
        <FvTextSelect
          v-model="scale"
          :items="[
            { title: t('perfReport.txnLoadingBalance.scaleSec'), value: 'sec' },
            { title: t('perfReport.txnLoadingBalance.scaleMin'), value: 'min' },
          ]"
          :label="t('perfReport.txnLoadingBalance.scale')"
          :error-messages="scaleIssues"
          required
          @update:model-value="applyFrontendCfg"
        />
        <FvSwitch v-model="rcvOnly" :label="t('perfReport.txnLoadingBalance.rcvOnly')" />
        <FvSearchButton :disabled="!canSearch || loading" :loading="loading" />
      </v-form>
    </FvCard>

    <FvAlertStrip v-if="errText" kind="error" :text="errText" class="pbl-error">
      <FvSearchButton :label="t('common.retry')" :disabled="!canSearch" @click="search" />
    </FvAlertStrip>

    <!-- 图区：按环境分坐标图，一图一环境（2026-12-24 用户定稿）；每图标题拼环境名、
         常驻滑轨、不挂回退/重置钮（缩窗职能归滑轨，doc 04 口径）；单图铺满剩余高、多图定高堆叠滚动 -->
    <div class="pbl-charts">
      <template v-if="charts.length">
        <FvCard
          v-for="c in charts"
          :key="`${searchEpoch}-${c.env}`"
          border
          class="pbl-chart-card"
          :class="{ 'pbl-chart-card--fill': charts.length === 1 }"
        >
          <ChartPanel
            :title="`${c.env} ${t('perfReport.txnLoadingBalance.titleSuffix')}`"
            :file-name="`${c.env}-loading-balance`"
            :fill="charts.length === 1"
            :option="c.option"
            :loading="loading"
            @ready="(api) => onPanelReady(c.env, api)"
            @dispose="onPanelDispose(c.env)"
            @resize="panelCtrls.get(c.env)?.render()"
            @theme-change="panelCtrls.get(c.env)?.render()"
          />
        </FvCard>
      </template>
      <FvCard v-else-if="searched && !loading" border class="pbl-empty">
        <span>{{ t('perfReport.txnLoadingBalance.empty') }}</span>
      </FvCard>
    </div>
  </div>
</template>

<style scoped>
.pbl-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
}
.pbl-search {
  flex: 0 0 auto;
}
/* 一行布局（2026-12-24 走查定稿）：时间2项 + 三个下拉框五等分，RCV Only 开关与查询钮跟在 Scale 后。
   轨下限 195px 保 FvTimer 外宽 189（框只伸不缩，窄轨溢出格子——fvtimer-layout-gotchas 实测口径）。
   整行需 ≈1205px（5×195 + 6×8 距 + 开关 94 + 钮 64 + 卡距 24）；窄于此（如 1280 窗侧栏展开
   内容仅 1012）卡内横向滚动取回开关与查询钮（用户定稿），日历/下拉面板走 overlay 不受裁剪。 */
.pbl-search__form {
  display: grid;
  grid-template-columns: repeat(5, minmax(195px, 1fr)) auto auto;
  align-items: end;
  gap: 12px 8px;
  padding: 12px;
  overflow-x: auto;
}
.pbl-search__form > .v-btn {
  justify-self: start;
}
/* 清零 tokens 字段 7px 下外距：align-items:end 对齐外边距盒，按钮无下外距 →
   控件可见底缘会高 7px；清零后查询钮底缘与五个组件可见底缘同线（doc 04 同方） */
.pbl-search__form > .fv-timer,
.pbl-search__form > .fv-text-select {
  margin-bottom: 0;
}
/* 开关与其他控件垂直居中（实机定）：.v-input 是 grid 容器、在 auto 轨里内在宽度贡献为 0
   （Chrome 实测轨塌成 0），须给根 width:max-content；盒高与 .v-field 同为 36px，
   align-self:end 贴行底零下外距 = 盒中心与输入框盒中心同线 */
.pbl-search__form > .fv-switch-wrap {
  align-self: end;
  width: max-content;
}
.pbl-error {
  flex: 0 0 auto;
}
.pbl-charts {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
/* 多图（Environment 留空=全部环境）：定高卡自上而下堆叠、图区滚动（doc 03 口径） */
.pbl-chart-card {
  flex: 0 0 auto;
}
/* 单图（Environment 选中）铺满剩余高（2026-12-24 用户定稿，doc 04 fill 档）：
   卡吃 .pbl-charts 全部余量、内部 flex 列把高度递给 ChartPanel fill；min-height 保底 */
.pbl-chart-card--fill {
  flex: 1 1 auto;
  min-height: 280px;
  display: flex;
  flex-direction: column;
}
.pbl-empty {
  display: grid;
  place-items: center;
  color: var(--vui-text-secondary);
  font-size: 13px;
  padding: 48px 0;
}
</style>
