<script setup lang="ts">
import { reactive, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { EChartsCoreOption } from 'echarts/core'

import FvCard from '@/shared/components/FvCard.vue'
import DashboardChartPanel from './DashboardChartPanel.vue'
import type { EChartsInstance } from '../utils/echarts'
import { createLoadingChart, type LoadingChartController, type LoadingSeries, type TimeWindow } from './useLoadingChart'

/**
 * 监控 Dashboard · B 区「FAB / LIST Loading」（模块2 · 07 §三，2026-12-24）：
 * 每个服务类别一张卡片（FAB / LIST），卡内**按环境分图**（一个环境一张折线图，标题「环境名 + 服务类名 +
 * Server Loading」），每个 Host IP 一条折线；横轴恒 30 分钟窗口。
 * 数据 / 轮询 / 增量合并 / 关注环境过滤归父组件 MonitorDashboard；本组件只负责把 `groups` 画出来：
 * 每图一个 useLoadingChart 控制器（序列与窗口每次渲染现取，轮询推进窗口无须重建），
 * `zoomable`（= 停轮询）切换控制器的缩放开关——轮询中视图恒等于全量窗口，停轮询后窗口冻结可框选 / 平移 / 回退。
 */
const props = withDefaults(
  defineProps<{
    /** 分组序列：key = `${environment}|${serverCategory}` */
    groups: Record<string, LoadingSeries[]>
    /** 要出图的环境（父组件已按关注环境配置过滤） */
    envs: string[]
    /** 当前 30 分钟窗口 */
    window: TimeWindow
    /** 可缩放（= Auto Refresh 关） */
    zoomable: boolean
    loading?: boolean
    failed?: boolean
    updatedAt?: string
    /** 关注环境（非空 = 只显示这一个环境，标题旁注明） */
    focusedEnv?: string
  }>(),
  { loading: false, failed: false, updatedAt: '', focusedEnv: '' },
)

const { t } = useI18n()

/** 服务类别固定两类（后端同样只按这两类过滤） */
const CATEGORIES = ['FAB', 'LIST'] as const

const keyOf = (env: string, category: string) => `${env}|${category}`

/* ===== 每图一个控制器：图卡就绪（拿到 echarts 实例）时才建并绑定 ===== */
const controllers = new Map<string, LoadingChartController>()
/** 整帧 option（markRaw 引用；含 formatter 函数，不进响应式深代理） */
const options = shallowRef<Record<string, EChartsCoreOption>>({})
/** 各图「可回退」态（回退 / 重置钮启用依据） */
const zoomState = reactive<Record<string, boolean>>({})

function controllerOf(key: string): LoadingChartController {
  let ctrl = controllers.get(key)
  if (!ctrl) {
    ctrl = createLoadingChart(
      { series: () => props.groups[key] ?? [], window: () => props.window },
      {
        onOption: (option) => {
          options.value = { ...options.value, [key]: option }
        },
        onState: (state) => {
          zoomState[key] = state.canZoomOut
        },
      },
    )
    controllers.set(key, ctrl)
  }
  return ctrl
}

function renderAll(): void {
  for (const c of controllers.values()) c.render()
}

function applyInteractive(): void {
  for (const c of controllers.values()) {
    c.setInteractive(props.zoomable)
    c.render()
  }
}

/** 图卡 ready / dispose 事件携带的句柄形态（与 DashboardChartPanel 的 emit 载荷同构） */
type ChartApi = {
  getInstance: () => EChartsInstance | undefined
  getHost: () => HTMLElement | undefined
}

function onReady(key: string, api: ChartApi): void {
  const inst = api.getInstance()
  const host = api.getHost()
  if (!inst || !host) return
  controllerOf(key).bind(inst, host)
  controllerOf(key).setInteractive(props.zoomable)
}

function onDispose(key: string): void {
  controllers.get(key)?.unbind()
  controllers.delete(key)
}

/** 空态：该分组在窗口内一个点都没有 */
function hasData(key: string): boolean {
  return (props.groups[key] ?? []).some((s) => s.points.length > 0)
}

/* 数据 / 窗口更新 → 各图重渲染（两者同一次轮询里一起换，一个 watcher 即可） */
watch(() => [props.groups, props.window.start, props.window.end], renderAll)

/* 停轮询 ↔ 轮询：切换缩放开关（切回轮询时清空缩放层级，视图回全量窗口） */
watch(() => props.zoomable, applyInteractive)

const status = () =>
  props.failed
    ? t('monitorAlarm.dashboard.refreshFailed')
    : props.updatedAt
      ? t('monitorAlarm.dashboard.updatedAt', { time: props.updatedAt })
      : ''
</script>

<template>
  <FvCard border class="dlp">
    <div class="dlp__head">
      <span class="dlp__title">{{ t('monitorAlarm.dashboard.loadingTitle') }}</span>
      <span v-if="focusedEnv" class="dlp__note">{{ t('monitorAlarm.dashboard.focusedEnv', { env: focusedEnv }) }}</span>
      <span v-if="status()" class="dlp__status" :class="{ 'dlp__status--error': failed }">{{ status() }}</span>
    </div>

    <div class="dlp__cards">
      <FvCard v-for="cat in CATEGORIES" :key="cat" border class="dlp-card">
        <div v-if="envs.length" class="dlp-card__charts">
          <DashboardChartPanel
            v-for="env in envs"
            :key="keyOf(env, cat)"
            :title="`${env} ${cat} Server Loading`"
            :option="options[keyOf(env, cat)]"
            :zoomable="zoomable"
            :can-zoom-out="!!zoomState[keyOf(env, cat)]"
            :loading="loading"
            :empty="!hasData(keyOf(env, cat))"
            @ready="onReady(keyOf(env, cat), $event)"
            @dispose="onDispose(keyOf(env, cat))"
            @resize="renderAll"
            @theme-change="renderAll"
            @zoom-out="controllers.get(keyOf(env, cat))?.zoomOut()"
            @reset-zoom="controllers.get(keyOf(env, cat))?.resetZoom()"
          />
        </div>
        <div v-else class="dlp-card__empty">
          {{ loading ? '' : t('monitorAlarm.dashboard.noData') }}
        </div>
      </FvCard>
    </div>
  </FvCard>
</template>

<style scoped>
.dlp {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px 12px;
  border-radius: var(--vui-radius-s);
}

.dlp__head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dlp__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--vui-text);
}

.dlp__note {
  font-size: 12px;
  color: var(--vui-text-secondary);
}

.dlp__status {
  margin-left: auto;
  font-size: 12px;
  color: var(--vui-text-secondary);
}

.dlp__status--error {
  color: var(--vui-error);
}

/* 两张类别卡并排，窄屏自动换行 */
.dlp__cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(560px, 1fr));
  gap: 10px;
}

.dlp-card {
  border-radius: var(--vui-radius-s);
}

/* 卡内按环境分图：窄卡自动换行 */
.dlp-card__charts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(420px, 1fr));
  gap: 10px;
  padding: 10px;
}

.dlp-card__empty {
  padding: 24px 10px;
  font-size: 13px;
  color: var(--vui-text-secondary);
}
</style>
