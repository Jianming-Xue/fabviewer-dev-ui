import type { FvModule } from '@/shared/module'

import zhCN from './i18n/zh-CN'
import enUS from './i18n/en-US'

/**
 * 模块 1 · 日志检索与分析（2026-12-16 按冻结 doc01~03 扩容为三功能；2026-12-17 用户定稿
 * **不设 Searching 中间组**——三叶子直接挂模块根作二级菜单，同「用户和安全」形态）：
 * - 功能 1 MES Rule信息检索（存量页按新契约改造：游标逐批/多选/Raw Log/下载权限点）；
 * - 功能 2 MES Rule实效分析（新页：Source/Target 双区检索 + 对比区上下框比对）；
 * - 功能 3 原始日志下载（新页：文件级检索 + 多选整文件打包下载）。
 * 权限＝功能级（三叶子菜单）+ 三个下载动作控制点（DownloadRawLog / DownloadAllLog /
 * DownloadOriginalLog；读类不设权限——旧 export/rule-log/full-log/columns 四 controls 退役）。
 * 自描述 manifest：模块名/图标/URL + 功能树（菜单/路由/权限目录由此派生，registry 聚合）。
 */
const ruleSearchingModule: FvModule = {
  id: 'rule-searching',
  key: 'ruleSearch.nav.root',
  icon: 'fas fa-magnifying-glass',
  // 模块组 URL 与功能路由 URL 分离（2026-10-16）：同串会让模块授权串同时成为
  // 功能的"自身授权"，权限树中该行无法呈现被动选中（用户定稿改注册表）
  url: '/log-searching',
  version: '1.1.0',
  order: 10,
  features: [
    {
      id: 'rule-searching.mes-rule-info',
      key: 'ruleSearch.nav.label',
      url: '/log-searching/mes-rule-info',
      order: 10,
      component: () => import('./views/RuleSearchView.vue'),
      // 页内下载动作控制点（读类不设权限；hasControl 消费）
      controls: [
        { id: 'rule-searching.download-raw-log', key: 'ruleSearch.control.downloadRawLog', type: 'button' },
        { id: 'rule-searching.download-all-log', key: 'ruleSearch.control.downloadAllLog', type: 'button' },
      ],
    },
    {
      id: 'rule-searching.rule-analysis',
      key: 'ruleSearch.nav.analysis',
      url: '/log-searching/rule-analysis',
      order: 20,
      component: () => import('./views/RuleAnalysisView.vue'),
      controls: [
        { id: 'rule-searching.analysis-download-all-log', key: 'ruleSearch.control.analysisDownloadAllLog', type: 'button' },
      ],
    },
    {
      id: 'rule-searching.raw-log-download',
      key: 'ruleSearch.nav.rawLog',
      url: '/log-searching/raw-log-download',
      order: 30,
      component: () => import('./views/RawLogDownloadView.vue'),
      // DownloadOriginalLog（doc 03 §1.1 权限点名待确认——联调对齐只改此 id 串）
      controls: [
        { id: 'rule-searching.download-original-log', key: 'ruleSearch.control.downloadOriginalLog', type: 'button' },
      ],
    },
  ],
  messages: { 'zh-CN': zhCN, 'en-US': enUS },
}

export default ruleSearchingModule
