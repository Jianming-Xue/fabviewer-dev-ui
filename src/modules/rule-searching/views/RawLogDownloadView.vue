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
import FvSpinner from '@/shared/components/FvSpinner.vue'
import FvAlertStrip from '@/shared/components/FvAlertStrip.vue'
import { useAlertToast } from '@/shared/toast/useAlertToast'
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
const toast = useAlertToast()
const store = useRawLogStore()
const permission = usePermissionStore()
const canDownloadOriginalLog = permission.hasControl(FEATURE_URL, 'rule-searching.download-original-log')
const { filters, options, rows, selected, loading, loadError, searched, hasRows, canDownload, overLimit } =
  storeToRefs(store)

onMounted(() => {
  store.loadOptions()
})

// ===== 时间 ≤3 天即时校验（§2.3；validateTimeRange maxSpanDays 参数化） =====
const timeIssues = computed(() => validateTimeRange(filters.value.startTime, filters.value.endTime, 3))
const startErrors = computed(() =>
  timeIssues.value.filter((i) => i.field === 'start' || i.field === 'both').map((i) => t(i.key)),
)
const endErrors = computed(() =>
  timeIssues.value.filter((i) => i.field === 'end' || i.field === 'both').map((i) => t(i.key)),
)

const searchDisabled = computed(() => timeIssues.value.length > 0)

async function onEnvChange() {
  await store.reloadIpOptions(filters.value.env)
}

function onSearch() {
  if (!filters.value.serverCategory) {
    // Server Category 必填（§2.6：空拦住不发请求）
    toast.warning(t('validation.required'))
    return
  }
  void store.search()
}

function onReset() {
  store.reset()
}

// ===== Download（§4.1）：选中行 fileId+startTime+endTime 三元组 → zip 文件流 =====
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
    downloadBlob(blob, filename ?? `MESRawLogFile_${dayjs().format('YYYYMMDDHHmmss')}.zip`)
  } finally {
    downloading.value = false
  }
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
  <section>
    <h1 class="text-h5 font-weight-bold mb-4">{{ t('ruleSearch.nav.rawLog') }}</h1>

    <!-- 上：搜索区 5 条件（无折叠区/无排序开关 §2.1） -->
    <FvCard border class="mb-6">
      <div class="pa-6">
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
          />
          <FvTimer
            v-model="filters.startTime"
            mode="datetime"
            precision="minute"
            :label="t('ruleSearch.filter.startTime')"
            :error-messages="startErrors"
          />
          <FvTimer
            v-model="filters.endTime"
            mode="datetime"
            precision="minute"
            :label="t('ruleSearch.filter.endTime')"
            :error-messages="endErrors"
            :hint="t('time.mustLaterThan')"
            show-hint
          />
        </div>

        <div class="d-flex justify-end ga-3 mt-4">
          <FvNormalButton @click="onReset">{{ t('common.reset') }}</FvNormalButton>
          <FvPrimaryButton :disabled="searchDisabled" @click="onSearch">
            {{ t('common.search') }}
          </FvPrimaryButton>
        </div>
      </div>
    </FvCard>

    <!-- 下：结果列表（不分页一次全量 §3.1；无分页组件=不传 pageContent） -->
    <FvCard border>
      <FvAlertStrip v-if="loadError" kind="error" class="ma-4" :title="t('ruleSearch.rawLog.listFailed')" />

      <div v-if="loading" class="text-center py-10">
        <FvSpinner :size="44" />
      </div>

      <FvTable
        v-else
        v-model:selected="selected"
        :data="rows"
        row-key="fileId"
        select-mode="multiple"
      >
        <FvTableHeader :title="t('ruleSearch.columns.env')" data-key="environment" :header-class="cellClass('environment')" />
        <FvTableHeader :title="t('ruleSearch.columns.ipaddress')" data-key="ipaddress" :header-class="cellClass('ipaddress')" />
        <FvTableHeader :title="t('ruleSearch.columns.serverId')" data-key="serverCategory" :header-class="cellClass('serverCategory')" />
        <FvTableHeader :title="t('ruleSearch.columns.startTime')" data-key="startTime" :header-class="cellClass('startTime')" />
        <FvTableHeader :title="t('ruleSearch.columns.endTime')" data-key="endTime" :header-class="cellClass('endTime')" />
        <FvTableHeader :title="t('ruleSearch.rawLog.fileName')" data-key="fileName" :header-class="cellClass('fileName')" />
      </FvTable>

      <!-- 列表脚：共 N 条（出参数组长度 §3.1）| Download -->
      <template v-if="!loading">
        <v-divider />
        <div class="d-flex align-center ga-3 pa-3">
          <span class="text-body-2 text-medium-emphasis">
            {{ t('ruleSearch.rawLog.total', { n: rows.length }) }}
          </span>
          <span v-if="!hasRows" class="text-body-2 text-medium-emphasis">
            {{ searched ? t('ruleSearch.states.emptyTitle') : t('ruleSearch.states.notSearched') }}
          </span>
          <v-spacer />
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
        </div>
      </template>
    </FvCard>
  </section>
</template>

<style scoped>
/* 搜索区 5 列一行（§2.1：5 条件平铺；窄屏自动降列） */
.vui-rawlog-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px 16px;
}

@media (max-width: 1280px) {
  .vui-rawlog-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .vui-rawlog-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
