<script setup lang="ts">
// 图卡通用外壳（模块 3 · 性能报告基建，2026-12-15）：
// 标题/副标题 + 工具钮（下载为图片 / 逐级回退 / 重置视图）+ echarts 实例生命周期
// （init/resize/dispose、html 主题类 MutationObserver 跟随）。
// option 由消费方整帧下发（props.option 换引用即 notMerge 全量替换）——dataZoom 窗口等
// 组件状态随 option 显式携带，控制器不依赖 dispatchAction；图数据与缩放逻辑归
// components/useSeriesChart.ts 控制器，本组件只管外壳与实例。
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import FvIconButton from '@/shared/components/FvIconButton.vue'
import FvSpinner from '@/shared/components/FvSpinner.vue'
import { downloadBlob } from '@/shared/utils/download'

import { cssVar, echarts, type EChartsInstance } from '../utils/echarts'

const props = withDefaults(
  defineProps<{
    /** 主标题（doc 03 §3.1「环境名 : Server Category」类） */
    title: string
    /** 副标题（doc 01 中/右图 = 选中行 Rule Name 类；空不渲染） */
    subtitle?: string
    /** 下载文件名（无扩展名） */
    fileName: string
    /** 显示逐级回退/重置两钮（时序缩放图，doc 03 §3.3） */
    zoomable?: boolean
    canZoomOut?: boolean
    /** 图高 px（缺省 300；fill 档忽略） */
    height?: number
    /** 纵向铺满父容器剩余高度（2026-12-24 TXN 负载页用户定稿）：外壳改 flex 列、
     *  host 吃满标题行以下全部空间（尺寸变化仍走既有 ResizeObserver → inst.resize）；
     *  父链须给确定高度（消费方卡 flex:1 + 本档 height:100%） */
    fill?: boolean
    loading?: boolean
    /** 整帧 option（markRaw 引用） */
    option?: unknown
  }>(),
  { zoomable: false, canZoomOut: false, height: 300, fill: false, loading: false },
)

const emit = defineEmits<{
  /** echarts 实例就绪——直接携带句柄（父模板 ref 晚于子 mounted，经 ref 取会扑空） */
  ready: [api: { getInstance: () => EChartsInstance | undefined; getHost: () => HTMLElement | undefined }]
  /** 实例即将销毁（消费方解绑事件） */
  dispose: [api: { getInstance: () => EChartsInstance | undefined; getHost: () => HTMLElement | undefined }]
  /** 容器尺寸变化（消费方重算柱宽/目标桶数重渲染） */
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

/** 每图下载为图片（doc 01~05 通用操作）：canvas 2x + 主题容器底色 */
function download() {
  const inst = instRef.value
  if (!inst) return
  const url = inst.getDataURL({ pixelRatio: 2, backgroundColor: cssVar('--vui-bg-container', '#ffffff') })
  const bin = atob((url.split(',')[1] ?? '') as string)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  downloadBlob(new Blob([bytes], { type: 'image/png' }), `${props.fileName}.png`)
}

defineExpose({ getInstance: () => instRef.value, getHost: () => hostEl.value })
</script>

<template>
  <div class="perf-chart" :class="{ 'perf-chart--fill': fill }">
    <div class="perf-chart__head">
      <div class="perf-chart__titles">
        <span class="perf-chart__title">{{ title }}</span>
        <span v-if="subtitle" class="perf-chart__subtitle">{{ subtitle }}</span>
      </div>
      <div class="perf-chart__actions">
        <template v-if="zoomable">
          <v-tooltip location="bottom" :text="t('perfReport.common.zoomOut')">
            <template #activator="{ props: tip }">
              <FvIconButton v-bind="tip" icon="fas fa-rotate-left" :label="t('perfReport.common.zoomOut')" :disabled="!canZoomOut" @click="emit('zoomOut')" />
            </template>
          </v-tooltip>
          <v-tooltip location="bottom" :text="t('perfReport.common.resetZoom')">
            <template #activator="{ props: tip }">
              <FvIconButton v-bind="tip" icon="fas fa-compress" :label="t('perfReport.common.resetZoom')" :disabled="!canZoomOut" @click="emit('resetZoom')" />
            </template>
          </v-tooltip>
        </template>
        <v-tooltip location="bottom" :text="t('perfReport.common.downloadImg')">
          <template #activator="{ props: tip }">
            <FvIconButton v-bind="tip" icon="fas fa-image" :label="t('perfReport.common.downloadImg')" @click="download" />
          </template>
        </v-tooltip>
      </div>
    </div>
    <div ref="hostEl" class="perf-chart__host" :style="fill ? undefined : { height: `${height}px` }" />
    <div v-if="loading" class="perf-chart__loading">
      <FvSpinner />
    </div>
  </div>
</template>

<style scoped>
.perf-chart {
  position: relative;
}
.perf-chart__head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 10px 12px 0;
}
.perf-chart__titles {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.perf-chart__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--vui-text);
  white-space: nowrap;
}
.perf-chart__subtitle {
  font-size: 12px;
  color: var(--vui-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.perf-chart__actions {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: auto;
}
.perf-chart__host {
  width: 100%;
}
/* fill 档（2026-12-24）：外壳 flex 列撑满父高，host 吃标题行以下全部剩余空间 */
.perf-chart--fill {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.perf-chart--fill .perf-chart__host {
  flex: 1 1 auto;
  min-height: 0;
}
.perf-chart__loading {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--vui-bg-container) 55%, transparent);
}
</style>
