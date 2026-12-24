<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import FvIconButton from '@/shared/components/FvIconButton.vue'
import FvSpinner from '@/shared/components/FvSpinner.vue'

import { cssVar, echarts, type EChartsInstance } from '../utils/echarts'

/**
 * Dashboard 图卡外壳（模块私有，2026-12-24；监控 Dashboard B 区请求数折线图用）：
 * 图标题 +（停轮询时）逐级回退 / 重置两钮 + echarts 实例生命周期（init / resize / dispose、html 主题类
 * MutationObserver 跟随）。option 由消费方整帧下发（props.option 换引用即 notMerge 全量替换）——
 * dataZoom 窗口等状态随 option 显式携带，控制器（useLoadingChart）不依赖 dispatchAction；本组件只管外壳与实例。
 * 与 performance-report 的 ChartPanel 同类、按用户定稿各自实现：这份没有「下载为图片」（文档 07 无此钮），
 * 多了空态遮罩。坑同源：**ready / dispose 事件直接携带实例句柄**——父模板 ref 晚于子 mounted，经 ref 取会扑空。
 */
const props = withDefaults(
  defineProps<{
    title: string
    /** 图高 px */
    height?: number
    /** 显示逐级回退 / 重置两钮（停轮询后才可缩放） */
    zoomable?: boolean
    canZoomOut?: boolean
    loading?: boolean
    /** 空态：序列全无数据时盖「暂无数据」 */
    empty?: boolean
    /** 整帧 option（markRaw 引用） */
    option?: unknown
  }>(),
  { height: 240, zoomable: false, canZoomOut: false, loading: false, empty: false, option: undefined },
)

const emit = defineEmits<{
  /** echarts 实例就绪——直接携带句柄 */
  ready: [api: { getInstance: () => EChartsInstance | undefined; getHost: () => HTMLElement | undefined }]
  /** 实例即将销毁（消费方解绑事件） */
  dispose: [api: { getInstance: () => EChartsInstance | undefined; getHost: () => HTMLElement | undefined }]
  /** 容器尺寸变化（消费方重算目标桶数重渲染） */
  resize: []
  /** 主题类切换（html.vui-light/vui-dark）→ 消费方重读令牌重渲染 */
  themeChange: []
  zoomOut: []
  resetZoom: []
}>()

const { t } = useI18n()
const hostEl = ref<HTMLElement>()
const instRef = shallowRef<EChartsInstance>()

let ro: ResizeObserver | undefined
let mo: MutationObserver | undefined

const api = () => ({ getInstance: () => instRef.value, getHost: () => hostEl.value })

onMounted(() => {
  if (!hostEl.value) return
  const inst = echarts.init(hostEl.value, undefined, { renderer: 'canvas' })
  instRef.value = inst
  if (props.option) inst.setOption(props.option as never, true)
  ro = new ResizeObserver(() => {
    inst.resize()
    emit('resize')
  })
  ro.observe(hostEl.value)
  mo = new MutationObserver(() => emit('themeChange'))
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  emit('ready', api())
})

onBeforeUnmount(() => {
  ro?.disconnect()
  mo?.disconnect()
  emit('dispose', api())
  instRef.value?.dispose()
  instRef.value = undefined
})

watch(
  () => props.option,
  (o) => {
    if (o && instRef.value) instRef.value.setOption(o as never, true)
  },
)

defineExpose({ getInstance: () => instRef.value, getHost: () => hostEl.value })

/** 空态遮罩底色 = 容器底色不透明（令牌实时取）：半透明会把底下的空轴刻度透出来像鬼影（2026-12-24 真实后端空数据截图抓出） */
const maskBg = () => cssVar('--vui-bg-container', '#ffffff')
</script>

<template>
  <div class="dash-chart">
    <div class="dash-chart__head">
      <span class="dash-chart__title">{{ title }}</span>
      <div v-if="zoomable" class="dash-chart__actions">
        <v-tooltip location="bottom" :text="t('monitorAlarm.dashboard.zoomOut')">
          <template #activator="{ props: tip }">
            <FvIconButton
              v-bind="tip"
              icon="fas fa-rotate-left"
              :label="t('monitorAlarm.dashboard.zoomOut')"
              :disabled="!canZoomOut"
              @click="emit('zoomOut')"
            />
          </template>
        </v-tooltip>
        <v-tooltip location="bottom" :text="t('monitorAlarm.dashboard.resetZoom')">
          <template #activator="{ props: tip }">
            <FvIconButton
              v-bind="tip"
              icon="fas fa-compress"
              :label="t('monitorAlarm.dashboard.resetZoom')"
              :disabled="!canZoomOut"
              @click="emit('resetZoom')"
            />
          </template>
        </v-tooltip>
      </div>
    </div>
    <div ref="hostEl" class="dash-chart__host" :style="{ height: `${height}px` }" />
    <div v-if="loading" class="dash-chart__mask">
      <FvSpinner />
    </div>
    <div v-else-if="empty" class="dash-chart__mask dash-chart__mask--text" :style="{ background: maskBg() }">
      {{ t('monitorAlarm.dashboard.noData') }}
    </div>
  </div>
</template>

<style scoped>
.dash-chart {
  position: relative;
  min-width: 0;
  padding: 10px 12px 0;
  border: 1px solid var(--vui-border);
  border-radius: var(--vui-radius-s);
  background: var(--vui-bg-container);
}

.dash-chart__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 4px;
}

.dash-chart__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--vui-text);
  white-space: nowrap;
}

.dash-chart__actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}

.dash-chart__host {
  width: 100%;
}

.dash-chart__mask {
  position: absolute;
  inset: 34px 1px 1px;
  display: grid;
  place-items: center;
}

.dash-chart__mask--text {
  font-size: 13px;
  color: var(--vui-text-secondary);
}
</style>
