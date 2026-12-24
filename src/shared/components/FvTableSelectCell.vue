<script lang="ts">
import type { ComputedRef } from 'vue'

/** FvTable 选择上下文（FvTable 构造、经 props 传入）：选择列勾选框经它读选中态并回流 */
export interface FvTableSelection {
  /** 行是否已勾选 */
  isSelected: (row: unknown) => boolean
  /** 行勾选切换 */
  toggle: (row: unknown) => void
  /** 表头全选 / 取消全选（作用于当前表内全部行） */
  toggleAll: () => void
  /** 表内全部行均已勾选（无行 = false） */
  allSelected: ComputedRef<boolean>
  /** 有任意勾选（含翻页/累积之前已勾的行） */
  someSelected: ComputedRef<boolean>
}
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from 'vuetify'

import FvCheckbox from './FvCheckbox.vue'

/**
 * 表格选择列勾选框（FvTable 内部件，2026-12-24 用户定稿）：表头全选与行勾选同一组件 = 同一外观。
 * 外观 = FvCheckbox small 变体：与角色权限树同款的 16px 三态勾选框（三态一律主题色——未选中空框、
 * 选中对号、表头部分选中 = 空框 + 中心小方块；用户 2026-12-24 对比权限树后定「调成那边的样式」）。
 * 此前由 Vuetify 两处各自渲染——表头图标被「th 内图标一律 12px」规则压成小横杠、行图标 21px，
 * 且未选中为正文色。
 * - 选中态经 props.selection 在本组件内读取：每个勾选框是独立响应式作用域，勾选变化只重渲染
 *   受影响的这一个，表格其余行不重渲染（大数据量下整表重渲染一次 5000 行实测约 3s）
 * - 不传 row = 表头全选；传 row = 行勾选（点击不冒泡到行——行点击是「行选中」语义）
 * - inline：树里勾选框处于 flex 行内自然收窄，单元格（块级）里须 inline-flex 才随 text-align 居中
 */
defineOptions({ name: 'FvTableSelectCell' })

const props = defineProps<{ selection: FvTableSelection; row?: unknown }>()

const { t } = useLocale()

const checked = computed(() =>
  props.row === undefined ? props.selection.allSelected.value : props.selection.isSelected(props.row),
)
/** 表头三态：有勾选但表内未全选 */
const indeterminate = computed(() => props.row === undefined && props.selection.someSelected.value && !checked.value)
</script>

<template>
  <FvCheckbox
    icon-only
    small
    inline
    :model-value="checked"
    :indeterminate="indeterminate"
    :aria-label="row === undefined ? t('$vuetify.dataTable.ariaLabel.selectAll') : t('$vuetify.dataTable.ariaLabel.selectRow')"
    @click.stop
    @update:model-value="row === undefined ? selection.toggleAll() : selection.toggle(row)"
  />
</template>
