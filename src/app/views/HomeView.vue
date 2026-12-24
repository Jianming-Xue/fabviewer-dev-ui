<script setup lang="ts">
import { defineAsyncComponent, type Component } from 'vue'

import { getHomeHook } from '@/modules/registry'

/**
 * 首页：Home 页钩子宿主（2026-12-24 用户定稿；2026-10-15~2026-12-24 期间为空白页）。
 * 进入首页时经 registry 取全局唯一的 Home 钩子——模块在自己 manifest 的 home 字段里指定要挂的组件
 * （契约见 shared/module FvHomeHook），本页只负责渲染，不 import 任何业务模块；没有模块声明时保持空白。
 * 钩子组件不进路由表、不受菜单权限过滤（是否做权限管控归组件自己，如监控 Dashboard 文档定稿「无权限管控」）。
 */
const homeHook = getHomeHook()
const homeWidget: Component | null = homeHook
  ? defineAsyncComponent(homeHook.component as () => Promise<Component>)
  : null
</script>

<template>
  <section aria-label="Home">
    <component :is="homeWidget" v-if="homeWidget" />
  </section>
</template>
