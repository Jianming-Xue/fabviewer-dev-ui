<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import dayjs from 'dayjs'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import { downloadBlob } from '@/shared/utils/download'
import { usePermissionStore } from '@/app/stores/permission'
import { downloadRawLogFiles } from '@/api/telemetry-hub/requests/rawLogRequest'
import FvCard from '@/shared/components/FvCard.vue'
import FvTable from '@/shared/components/FvTable.vue'
import FvTableHeader from '@/shared/components/FvTableHeader.vue'
import FvTextSelect from '@/shared/components/FvTextSelect.vue'
import FvTimer from '@/shared/components/FvTimer.vue'
import FvNormalButton from '@/shared/components/FvNormalButton.vue'
import FvPrimaryButton from '@/shared/components/FvPrimaryButton.vue'
import FvIconButton from '@/shared/components/FvIconButton.vue'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import { RAW_LOG_DOWNLOAD_LIMIT, useRawLogStore } from '../stores/rawLog'
import { validateTimeRange } from '@/shared/utils/time'

import type { RawLogFileDto } from '@/api/telemetry-hub/types/rawLogTypes'

/**
 * 原始日志下载页（模块 1 · 功能 3，doc 03，2026-12-16 新建）：
 * 上=搜索区 5 条件（Server Category 必填、时间 ≤3 天）/ 下=不分页结果列表 6 列 + 多选 + Download。
 * 权限＝功能级菜单 + DownloadOriginalLog（无权限 Download 禁用）；
 * 选中 >10 文件 Download 禁用 + tooltip（后端 >10 指纹整单报错的软兜底）。
 */
const FEATURE_URL = '/log-searching/raw-log-download'
const { t } = useI18n()
const store = useRawLogStore()
const permission = usePermissionStore()
const canDownloadOriginalLog = permission.hasControl(FEATURE_URL, 'rule-searching.download-original-log')
const { filters, options, rows, selected, loading, loadError, canDownload, overLimit } = storeToRefs(store)

onMounted(() => {
  store.loadOptions()
})

// ===== 时间 ≤3 天即时校验（§2.3；validateTimeRange maxSpanDays 参数化） =====
const timeIssues = computed(() => validateTimeRange(filters.value.startTime, filters.value.endTime, 3))
// 词条带命名插值（timeSpanDays 的 {days}）：params 必须一并交给 t——漏传时天数渲染为空，
// 提示词成了「时间范围不能超过  天」（2026-12-24 用户报）
const startErrors = computed(() =>
  timeIssues.value.filter((i) => i.field === 'start' || i.field === 'both').map((i) => t(i.key, i.params ?? {})),
)
const endErrors = computed(() =>
  timeIssues.value.filter((i) => i.field === 'end' || i.field === 'both').map((i) => t(i.key, i.params ?? {})),
)

const searchDisabled = computed(() => timeIssues.value.length > 0)

async function onEnvChange() {
  await store.reloadIpOptions(filters.value.env)
}

// ===== Server Category 必填（§2.6：空拦住不发请求）=====
// 错误落在控件上——红描边 + 右上角错误徽标，悬停出「此项为必填」，不弹 Toast
// （2026-12-24 用户定稿：与用户模块表单校验的呈现同口径，与同排时间条件的即时校验同一通道）。
// 点查询才标错；选中分类 / 重置即清除
const categoryError = ref('')

function onSearch() {
  if (!filters.value.serverCategory) {
    categoryError.value = t('validation.required')
    return
  }
  categoryError.value = ''
  void store.search()
}
// 表格刷新钮（用户定稿 2026-12-24）与「查询」钮调同一接口：FvTable @refresh 直接绑 onSearch

function onReset() {
  store.reset()
  categoryError.value = ''
}

// ===== Download（§4.1）：选中行 fileId+startTime+endTime 三元组 → zip 文件流 =====
// ===== 已下载文件标签（用户定稿 2026-12-24）：下载成功后，本次下载的文件以标签列在 Download 钮后
// （文件名 + 大小、单位 M），带关闭钮——同浏览器标签页。**只保留最近一次**（同日用户定稿「标签只维持一个」：
// 再下载即替换，不累积）；仅内存态，刷新即清 =====
interface DownloadedFile {
  name: string
  size: number
}
const downloaded = ref<DownloadedFile | null>(null)

const downloading = ref(false)
async function onDownload() {
  if (!canDownload.value || downloading.value) return
  downloading.value = true
  try {
    const { blob, filename } = await downloadRawLogFiles({
      files: selected.value.map((r: RawLogFileDto) => ({
        fileId: r.fileId,
        startTime: r.startTime,
        endTime: r.endTime,
      })),
    })
    const name = filename ?? `MESRawLogFile_${dayjs().format('YYYYMMDDHHmmss')}.zip`
    downloadBlob(blob, name)
    downloaded.value = { name, size: blob.size }
  } finally {
    downloading.value = false
  }
}

function clearDownloaded() {
  downloaded.value = null
}

/** 字节数 → M（恒以 M 为单位，保留 1 位小数；不足 0.1 M 标「<0.1」，不出「0.0」） */
function sizeInMB(bytes: number): string {
  const mb = bytes / 1024 / 1024
  return mb < 0.05 ? '<0.1 MB' : `${mb.toFixed(1)} MB`
}

const MONO_KEYS = new Set(['environment', 'ipaddress', 'serverCategory', 'startTime', 'endTime', 'fileName'])
function cellClass(key: string): string | undefined {
  return MONO_KEYS.has(key) ? 'vui-mono' : undefined
}

const downloadTip = computed(() =>
  overLimit.value ? t('ruleSearch.rawLog.downloadTip', { n: RAW_LOG_DOWNLOAD_LIMIT }) : '',
)
</script>

<template>
  <!-- vui-fill（tokens.css 满高页约定，用户定稿 2026-12-24）：页面整体不滚动，纵向滚动只发生在结果表 -->
  <section class="vui-rawlog-page vui-fill">
    <!-- 页名由顶栏面包屑承载，卡上不再重复大字（用户定稿 2026-12-24，三页同口径） -->

    <!-- 上：搜索区 5 条件（无折叠区/无排序开关 §2.1）。重置/查询与条件同行（用户定稿 2026-12-24）；
         必填三条件带红星（Server Category / 开始时间 / 结束时间，同用户管理 required 口径），
         Environment 与 Host IP 选填（不限）不带 -->
    <FvCard border class="vui-rawlog-page__search">
      <div class="pa-6 vui-rawlog-page__body">
        <div class="vui-rawlog-grid">
          <FvTextSelect
            v-model="filters.env"
            :items="options.env"
            :label="t('ruleSearch.filter.env')"
            :placeholder="t('common.noRestriction')"
            @update:model-value="onEnvChange"
          />
          <FvTextSelect
            v-model="filters.ipaddress"
            :items="options.ipaddress"
            :label="t('ruleSearch.filter.ipaddress')"
            :placeholder="t('common.noRestriction')"
          />
          <FvTextSelect
            v-model="filters.serverCategory"
            :items="options.serverCategory"
            :label="t('ruleSearch.filter.serverCategory')"
            :error-messages="categoryError"
            required
            @update:model-value="categoryError = ''"
          />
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

          <div class="vui-rawlog-grid__actions">
            <FvNormalButton @click="onReset">{{ t('common.reset') }}</FvNormalButton>
            <FvPrimaryButton :disabled="searchDisabled" @click="onSearch">
              {{ t('common.search') }}
            </FvPrimaryButton>
          </div>
        </div>
      </div>
    </FvCard>

    <!-- 下：结果列表（不分页一次全量 §3.1；无分页组件=不传 pageContent）。
         结果卡不描边（用户定稿 2026-12-24：表格在卡内的内外边距对齐用户管理页），表格四边各留 5px 外边距。
         多选走 FvTable 2026-12-24 口径（同日用户定稿）：勾选列左固定不随横向滚动、表内左下角「已选 N 行」、
         加载指示=表头上缘进度线（:loading）——页面不再自加加载转圈 -->
    <FvCard class="vui-rawlog-page__result">
      <FvAlertStrip v-if="loadError" kind="error" class="ma-4" :title="t('ruleSearch.rawLog.listFailed')" />

      <FvTable
        v-model:selected="selected"
        class="vui-rawlog-page__table"
        :data="rows"
        :loading="loading"
        row-key="fileId"
        select-mode="multiple"
        refresh
        @refresh="onSearch"
      >
        <FvTableHeader :title="t('ruleSearch.columns.env')" data-key="environment" :header-class="cellClass('environment')" />
        <FvTableHeader :title="t('ruleSearch.columns.ipaddress')" data-key="ipaddress" :header-class="cellClass('ipaddress')" />
        <!-- 第 3 列按 doc 03 §3.2 是 Server Category（不是功能 1 的 Server ID），标签取条件区同名词（2026-12-24 翻译时对齐） -->
        <FvTableHeader :title="t('ruleSearch.filter.serverCategory')" data-key="serverCategory" :header-class="cellClass('serverCategory')" />
        <FvTableHeader :title="t('ruleSearch.columns.startTime')" data-key="startTime" :header-class="cellClass('startTime')" />
        <FvTableHeader :title="t('ruleSearch.columns.endTime')" data-key="endTime" :header-class="cellClass('endTime')" />
        <FvTableHeader :title="t('ruleSearch.rawLog.fileName')" data-key="fileName" :header-class="cellClass('fileName')" />
      </FvTable>

      <!-- 列表脚：Download 靠表格左侧下方（用户定稿 2026-12-24：由右端移到左端，同功能 1 结果卡底部按钮行的摆法）；
           其后是本次下载的文件标签（文件名 + 大小 M + 关闭钮，同日用户定稿：像浏览器标签页，只保留最近一次）。
           「共 N 条 / 暂无数据」是本页自加的提示，同日去掉；已选行数由 FvTable 在表格内左下角显示 -->
      <v-divider />
      <div class="vui-rawlog-page__footer d-flex align-center flex-wrap ga-3 pa-3">
        <v-tooltip location="top" :disabled="!overLimit">
          <template #activator="{ props: tipProps }">
            <span v-bind="tipProps">
              <FvPrimaryButton :disabled="!canDownload || !canDownloadOriginalLog || downloading" @click="onDownload">
                {{ t('ruleSearch.buttons.download') }}
              </FvPrimaryButton>
            </span>
          </template>
          {{ downloadTip }}
        </v-tooltip>

        <span v-if="downloaded" class="vui-dl-tag" :title="downloaded.name">
          <span class="vui-dl-tag__name vui-mono">{{ downloaded.name }}</span>
          <span class="vui-dl-tag__size">{{ sizeInMB(downloaded.size) }}</span>
          <FvIconButton
            icon="fas fa-xmark"
            :icon-size="12"
            size="x-small"
            :label="t('common.close')"
            @click="clearDownloaded"
          />
        </span>
      </div>
    </FvCard>
  </section>
</template>

<style scoped>
/* 满高布局链（用户管理页同构，用户定稿 2026-12-24）：页面为 flex 列——结果卡吃掉剩余高度并自身收成 flex 列，
   FvTable 在卡内收高、表内滚动，卡底 Download 行固定在滚动区之外。
   卡片间距 3px（同日定稿：与用户模块搜索卡→表格卡间距拉齐，原 24px）；表格刷新钮 = 再点一次「查询」（onSearch）。
   页面整体不出滚动条：结果卡保底 220px（约表头 + 两行 + 底栏）；空间仍不够时由搜索卡收缩、条件区在卡内滚动 */
.vui-rawlog-page {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

/* 搜索卡：常规高度下保持自然高；仅当结果卡已到下限仍放不下时才收缩（卡内 .pa-6 条件区滚动） */
.vui-rawlog-page__search {
  flex: 0 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.vui-rawlog-page__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

/* 结果卡：basis 0 + grow 1 ＝ 恰好吃掉剩余高度（basis 取内容高会让搜索卡被表格内容挤扁）。
   卡不描边、圆角与 FvTable 自带圆角同心（用户管理页同构，用户定稿 2026-12-24：表格在卡内的内外边距拉齐） */
.vui-rawlog-page__result {
  flex: 1 1 0;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--vui-radius-s);
}

/* 表格外边距 5px（对齐用户管理页——表格自带边框与结果卡边缘留隙） */
.vui-rawlog-page__table {
  margin: 5px;
}

/* 已下载文件标签（用户定稿 2026-12-24：浏览器标签页样式）：灰底描边圆角条（内容高 32 + 描边 1×2 = 34，
   与 36 的 Download 钮同排居中）；文件名等宽（同表格 File Name 列，超长省略、title 看全名），大小次要色；
   右端关闭钮（x-small 图标钮 32px = 标签内容高，落在描边之内不出标签） */
.vui-dl-tag {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  height: 32px;
  padding-left: 10px;
  border: 1px solid color-mix(in srgb, var(--vui-text) 33%, transparent);
  border-radius: var(--vui-radius-s);
  background: var(--vui-fill-alter);
  font-size: 13px;
  line-height: 1;
  white-space: nowrap;
}

.vui-dl-tag__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.vui-dl-tag__size {
  flex: 0 0 auto;
  margin-left: 8px;
  color: var(--vui-text-secondary);
}

/* 搜索区一行＝5 条件 + 重置/查询（用户定稿 2026-12-24；§2.1：5 条件平铺，窄屏自动降列）。
   6 轨栅格：3 个下拉可收缩、2 个时间轨保底 195px（FvTimer 只伸不缩，窄于最小外宽会压到相邻格——
   195 = 分段基宽 176 + 时钟钮右边距 11 + 边框 2 + 根外边距 3×2，实测值），末轨按内容宽放按钮组 */
.vui-rawlog-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) repeat(2, minmax(195px, 1fr)) max-content;
  gap: 4px 16px;
  align-items: end;
}

/* 按钮组靠行尾右对齐。右 3px / 下 7px ＝ 字段外边距规格（tokens.css 3/3/7）的右、下份额：
   按钮右缘、底边与相邻输入框的框缘齐平。由按钮侧补齐而不是把字段外边距归零——
   字段在降列后的多行栅格里仍靠 3/3/7 维持行间节奏 */
.vui-rawlog-grid__actions {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-self: end;
  padding: 0 3px 7px 0;
}

/* 降列：1400px 以下一行放不下（时间轨两个 195 + 按钮组后，下拉窄到装不下「Server Category」标签）→ 3 列，
   按钮组落第二行末格。再窄按时间框保底宽继续降（每列须 ≥195）：932px 以下 2 列、721px 以下 1 列，
   按钮组恒落最后一行行尾、不单独占行——原断点在 769~932px 仍按 3 列排，格子窄于时间框、条件互相压住
   （2026-12-24 实测补）。1400 档比模块 1 其余页的 1280 高：那几页按钮独占一行，本页按钮并进了条件行 */
@media (max-width: 1399px) {
  .vui-rawlog-grid {
    grid-template-columns: repeat(3, minmax(195px, 1fr));
  }
}

@media (max-width: 932px) {
  .vui-rawlog-grid {
    grid-template-columns: repeat(2, minmax(195px, 1fr));
  }
}

@media (max-width: 721px) {
  .vui-rawlog-grid {
    grid-template-columns: minmax(195px, 1fr);
  }
}
</style>
