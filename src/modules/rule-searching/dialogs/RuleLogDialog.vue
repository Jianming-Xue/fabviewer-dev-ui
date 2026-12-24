<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { useI18n } from 'vue-i18n'

import FvInteractiveDialog from '@/shared/dialog/FvInteractiveDialog.vue'
import { fetchRuleInfoDetail, downloadFullLog } from '@/api/telemetry-hub/requests/ruleInfoRequest'
import { downloadBlob } from '@/shared/utils/download'
import FvIconButton from '@/shared/components/FvIconButton.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvSpinner from '@/shared/components/FvSpinner.vue'
import FvTextInput from '@/shared/components/FvTextInput.vue'

import type { MESRuleInfoDto } from '@/api/telemetry-hub/types/ruleInfoTypes'

/**
 * Rule Info Detail 弹窗（模块 1 · 功能 1 §4.2，doc 01 冻结契约，2026-12-16 重写）：
 * 经 openInteractiveDialog 打开；日志游标逐批（blockId+startTime+cursor，每批 500，
 * cursor 空=翻页结束）、全局过滤仅作用于已加载部分、重开从头加载（宿主全新挂载）。
 * 底部：成因分析（暂存禁用）/ 全量下载（**cursor 空且有 DownloadAllLog 权限才出现**——
 * 接口 11 后端拼 zip，文件名后端定名优先）/ 退出。
 * 2026-12-24 用户定稿二批：标题居中（center-title）；日志行左侧加**原始行号**
 * （行号不入选区不参与复制）。
 * 2026-12-24 二批追加（查找交互定稿）：搜索框后三枚工具钮——**Aa 大小写开关**
 * （点亮=区分大小写、熄灭=不区分）+ **上/下箭头**逐命中跳转（当前命中加深底色）；
 * 有命中**不隐藏其余行**，仅对命中词加底色标记（区别于早期的过滤隐藏形态）。
 */
const props = defineProps<{ row: MESRuleInfoDto; canDownloadAllLog: boolean }>()

const open = defineModel<boolean>({ required: true })

const { t } = useI18n()

const lines = ref<string[]>([])
const cursorNext = ref('')
const finished = ref(false)
const loading = ref(false)
const filterText = ref('')
const scrollEl = ref<HTMLElement | null>(null)

async function loadMore() {
  if (loading.value || finished.value) return
  loading.value = true
  try {
    const batch = await fetchRuleInfoDetail(props.row.blockId, props.row.startTime, cursorNext.value)
    lines.value.push(...batch.rawLogs)
    cursorNext.value = batch.cursor
    finished.value = batch.cursor === ''
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await loadMore()
  await nextTick()
  if (scrollEl.value) scrollEl.value.scrollTop = 0
})

function onScroll() {
  const el = scrollEl.value
  if (!el) return
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 48) loadMore()
}

// ===== 查找（2026-12-24 二批交互定稿）：不隐藏未命中行、仅底色标记；Aa 切大小写；上下钮逐命中跳转 =====
const caseSensitive = ref(false)
const activeHit = ref(-1)

interface LineSegment { t: string; hit: boolean }
/** 逐行切段（普通/命中）+ 命中序（按行序、行内出现序展平，供上下跳转）；
 *  不区分大小写时对两侧 toLowerCase 后定位，切片仍取原文 */
const search = computed(() => {
  const segs: LineSegment[][] = []
  const hits: { l: number; s: number }[] = []
  const q = filterText.value
  if (!q) return { segs, hits }
  const cs = caseSensitive.value
  const needle = cs ? q : q.toLowerCase()
  for (let li = 0; li < lines.value.length; li++) {
    const text = lines.value[li] ?? ''
    const hay = cs ? text : text.toLowerCase()
    const out: LineSegment[] = []
    let i = 0
    for (;;) {
      const j = hay.indexOf(needle, i)
      if (j === -1) {
        if (i < text.length) out.push({ t: text.slice(i), hit: false })
        break
      }
      if (j > i) out.push({ t: text.slice(i, j), hit: false })
      out.push({ t: text.slice(j, j + needle.length), hit: true })
      hits.push({ l: li, s: out.length - 1 })
      i = j + needle.length
    }
    segs.push(out)
  }
  return { segs, hits }
})

// 查询词/大小写口径变化 → 命中序整体重算，当前指针复位
watch([filterText, caseSensitive], () => {
  activeHit.value = -1
})

function isActiveHit(li: number, si: number): boolean {
  const h = search.value.hits[activeHit.value]
  return !!h && h.l === li && h.s === si
}

/** 上/下逐命中跳转（循环）：首个「下」进第 1 个命中、首个「上」进最后一个；跳后该行居中 */
function gotoHit(delta: 1 | -1) {
  const hits = search.value.hits
  if (!hits.length) return
  const cur = activeHit.value
  activeHit.value =
    cur === -1
      ? delta > 0
        ? 0
        : hits.length - 1
      : (cur + delta + hits.length) % hits.length
  const h = hits[activeHit.value]
  if (!h) return
  void nextTick(() => {
    const pane = scrollEl.value
    const el = pane?.querySelector<HTMLElement>(`[data-line="${h.l}"]`)
    if (!pane || !el) return
    // 只滚日志区本体（scrollIntoView 会连带滚祖先滚动容器）：目标行行首移到视口中线
    const lr = el.getBoundingClientRect()
    const pr = pane.getBoundingClientRect()
    pane.scrollTop += lr.top - pr.top - (pane.clientHeight - lr.height) / 2
  })
}

// ===== 全量下载（接口 11）：cursor 空（翻页结束）+ DownloadAllLog 权限才出现（§1.1 / §4.2） =====
const downloading = ref(false)
async function downloadAll() {
  if (downloading.value) return
  downloading.value = true
  try {
    const { blob, filename } = await downloadFullLog({ blockId: props.row.blockId, startTime: props.row.startTime })
    downloadBlob(blob, filename ?? `MESRuleFullLog_${dayjs().format('YYYYMMDDHHmmss')}.zip`)
  } finally {
    downloading.value = false
  }
}
</script>

<template>
  <FvInteractiveDialog v-model="open" :max-width="920" center-title>
    <template #title>
      <span>{{ t('ruleSearch.ruleLog.title') }}</span>
      <span class="vui-mono text-body-2 text-medium-emphasis">{{ row.ruleName }}</span>
    </template>

    <!-- 查找行（二批交互定稿）：输入框 + Aa 大小写开关（点亮=区分）+ 上/下逐命中跳转钮 -->
    <div class="vui-rule-log__tools mb-3">
      <FvTextInput
        v-model="filterText"
        :placeholder="t('ruleSearch.ruleLog.searchPlaceholder')"
        prepend-icon="fas fa-filter"
        clear
        hide-details
        class="vui-rule-log__tools-input"
      />
      <v-tooltip :text="t('ruleSearch.ruleLog.caseSensitive')" location="top" open-delay="300" content-class="vui-table-tip">
        <template #activator="{ props: tipProps }">
          <FvIconButton
            v-bind="tipProps"
            :label="t('ruleSearch.ruleLog.caseSensitive')"
            :color="caseSensitive ? 'primary' : undefined"
            @click="caseSensitive = !caseSensitive"
          >
            <span class="fv-log-tools__aa">Aa</span>
          </FvIconButton>
        </template>
      </v-tooltip>
      <v-tooltip :text="t('ruleSearch.ruleLog.prevMatch')" location="top" open-delay="300" content-class="vui-table-tip">
        <template #activator="{ props: tipProps }">
          <FvIconButton
            v-bind="tipProps"
            icon="fas fa-chevron-up"
            :label="t('ruleSearch.ruleLog.prevMatch')"
            :disabled="!search.hits.length"
            @click="gotoHit(-1)"
          />
        </template>
      </v-tooltip>
      <v-tooltip :text="t('ruleSearch.ruleLog.nextMatch')" location="top" open-delay="300" content-class="vui-table-tip">
        <template #activator="{ props: tipProps }">
          <FvIconButton
            v-bind="tipProps"
            icon="fas fa-chevron-down"
            :label="t('ruleSearch.ruleLog.nextMatch')"
            :disabled="!search.hits.length"
            @click="gotoHit(1)"
          />
        </template>
      </v-tooltip>
    </div>

    <!-- 日志行滚动区：原文一行一条、行首原始行号、长行折行、触底加载（cursor 非空才续拉）；
         查找只标记不隐藏 -->
    <div ref="scrollEl" class="vui-log-pane" @scroll="onScroll">
      <div
        v-for="(text, li) in lines"
        :key="li"
        class="vui-mono vui-log-line"
        :data-line="li"
      >
        <span class="vui-log-line__no">{{ li + 1 }}</span>
        <span class="vui-log-line__text">
          <template v-for="(seg, si) in search.segs[li] ?? [{ t: text, hit: false }]" :key="si">
            <span :class="{ 'vui-log-hit': seg.hit, 'vui-log-hit--active': seg.hit && isActiveHit(li, si) }">{{ seg.t }}</span>
          </template>
        </span>
      </div>
      <div v-if="loading" class="text-center py-3">
        <FvSpinner :size="20" />
      </div>
      <div v-if="finished" class="text-center text-body-2 text-medium-emphasis py-3">
        {{ t('ruleSearch.ruleLog.finished') }}
      </div>
    </div>

    <template #actions>
      <!-- 成因分析居左（本期置灰，AI 分析预留） -->
      <FvNormalButton variant="text" disabled class="fv-rule-log__cause">
        {{ t('ruleSearch.ruleLog.rootCause') }}
      </FvNormalButton>
      <!-- 全量下载：翻页结束 + 权限才出现（无权限不出现 §1.1） -->
      <FvNormalButton v-if="finished && canDownloadAllLog" variant="outlined" :disabled="downloading" @click="downloadAll">
        {{ t('common.fullDownload') }}
      </FvNormalButton>
      <FvNormalButton @click="open = false">{{ t('common.close') }}</FvNormalButton>
    </template>
  </FvInteractiveDialog>
</template>

<style scoped>
/* 日志正文：等宽、深底浮层档 */
.vui-log-pane {
  height: min(480px, calc(80vh - 220px));
  overflow-y: auto;
  border-radius: var(--vui-radius);
  background: var(--vui-bg-elevated);
  border: 1px solid var(--vui-border);
  padding: 12px 16px;
}

.vui-log-line {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--vui-text);
}

/* 行号栏：右对齐定宽、弱化色；user-select:none 使框选/复制日志时不带行号 */
.vui-log-line__no {
  flex: none;
  min-width: 3em;
  text-align: right;
  color: var(--vui-text-secondary);
  user-select: none;
}

.vui-log-line__text {
  white-space: pre-wrap;
  word-break: break-all;
}

/* 查找命中段：琥珀底标记（color-mix 配方同 tokens 家族），随深/浅主题一致 */
.vui-log-hit {
  background: color-mix(in srgb, var(--vui-warning) 32%, transparent);
  border-radius: 2px;
}

/* 当前跳转到的命中：同色系加深一档以辨「这一个」 */
.vui-log-hit--active {
  background: color-mix(in srgb, var(--vui-warning) 68%, transparent);
}

/* 查找行：输入框吃满余宽、工具钮贴右成组 */
.vui-rule-log__tools {
  display: flex;
  align-items: center;
  gap: 2px;
}

/* 本行输入框无 Label：抹掉 tokens 给 .v-text-field 预留的 24px 上置 Label 区与字段外边距，
   否则框体被垫低、工具钮与可见框不纵向居中（钮对 60px 全盒居中、框只占下缘 36px） */
.vui-rule-log__tools-input {
  flex: 1 1 auto;
  min-width: 0;
  padding-top: 0;
  margin: 0;
}

/* Aa 大小写开关字形 */
.fv-log-tools__aa {
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
}

.fv-rule-log__cause {
  margin-right: auto;
}
</style>
