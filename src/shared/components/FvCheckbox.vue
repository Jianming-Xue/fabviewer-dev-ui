<script setup lang="ts">
/**
 * 全局 Checkbox（Fv 族，2026-10-20 用户定稿）：包装 Vuetify v-checkbox（带label）/
 * v-checkbox-btn（iconOnly 纯勾，树/表格选择列场景），统一规格：
 * - 选中色=主题色：color 固定 primary 内部收口（调用点不传色）；
 * - 悬停不变色：Vuetify 选择控件 hover 圆形垫层（__input::before）已由 tokens.css
 *   全局交互基线统一摘除（同按钮/菜单项不悬停变底），组件不再逐处压制；
 * - 点击反馈=全局浅灰水波纹（.v-selection-control ripple 令牌既有）。
 * - small（2026-12-24 自权限树 FvTreeList 收口为组件变体）：16px 三态勾选框——三态 glyph 一律主题色
 *   （未选中=主题色空框 60% 透明、选中=主题色对号、部分选中=空框 + 中心 6px 实心小方块），
 *   盒体 16×16（点击热区仍是控件默认的 28×28，溢出盒体居中）。权限树首创（用户定稿 2026-10-16），
 *   FvTable 选择列同日定为同款——两处共用这一份样式，是三态勾选框的单一事实源。
 * density=compact + hide-details 内置；label/v-model/indeterminate/disabled/事件等
 * 经 attrs 原样透传（inheritAttrs:false + v-bind="$attrs" 手动挂到内层，多根安全）。
 */
defineOptions({ inheritAttrs: false })

const props = defineProps<{ iconOnly?: boolean; small?: boolean }>()
</script>

<template>
  <v-checkbox-btn
    v-if="props.iconOnly"
    color="primary"
    density="compact"
    hide-details
    :class="{ 'fv-check--sm': props.small }"
    :indeterminate-icon="props.small ? 'far fa-square' : undefined"
    v-bind="$attrs"
  />
  <v-checkbox v-else color="primary" density="compact" hide-details v-bind="$attrs" />
</template>

<style scoped>
/* small 变体（16px 三态勾选框）：默认 28px 盒体在 32px 树行内喧宾夺主，收到 16px 档；
   点击热区仍是控件默认的 28×28（__input 溢出盒体居中），不影响可点性 */
.fv-check--sm {
  min-height: 0;
}

.fv-check--sm :deep(.v-selection-control__wrapper) {
  width: 16px;
  height: 16px;
}

/* 三态 glyph 统一主题色（Vuetify 默认未选中为正文色） */
.fv-check--sm :deep(.v-selection-control__input .v-icon) {
  font-size: 16px;
  color: var(--vui-primary);
}

/* 部分选中：外层方框中心的小实体方框，与外框留约 4px 空白（16px 框 / 6px 心） */
.fv-check--sm :deep(.v-selection-control__input:has(> input[aria-checked="mixed"]) > .v-icon) {
  position: relative;
}

.fv-check--sm :deep(.v-selection-control__input:has(> input[aria-checked="mixed"]) > .v-icon)::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: 6px;
  height: 6px;
  transform: translate(-50%, -50%);
  background: currentColor;
}
</style>
