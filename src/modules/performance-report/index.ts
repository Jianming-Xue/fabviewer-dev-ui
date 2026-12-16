import type { FvModule } from '@/shared/module'

import zhCN from './i18n/zh-CN'
import enUS from './i18n/en-US'

/**
 * 模块 3 · 性能报告（2026-12-15 立项，需求文档 fab-viewer-docs `模块3-性能报告/01~05`）：
 * 一级菜单「性能报告」下五页——MES 服务性能报告（doc 01，三图两表）/ MES Rule 性能报告（doc 02，
 * 天+Rule 双模式）/ MES 服务负载报告（doc 03，按 Host IP 柱图）/ MES TXN 负载报告（doc 04，
 * 按 SOURCE_REQ 折线）/ MES TXN 负载均衡报告（doc 05，按 IP 折线/柱）。
 * 五页权限一律**仅菜单级**（doc 各 §1.1：全页无控件权限点，controls 不注册——同 monitor-alarm 两配置页口径）。
 * 后端 8 个新增接口未部署：telemetry-hub mocks 先行（真实候选下拉走已部署的 sys_misc）。
 */
const performanceReportModule: FvModule = {
  id: 'performance-report',
  key: 'perfReport.nav.root',
  icon: 'fas fa-gauge-high',
  url: '/performance-report',
  version: '1.0.0',
  order: 40,
  features: [
    {
      id: 'performance-report.mes-server-rule',
      key: 'perfReport.nav.serverRule',
      url: '/performance-report/server-rule',
      order: 10,
      component: () => import('./views/ServerRuleReportView.vue'),
    },
    {
      id: 'performance-report.mes-rule',
      key: 'perfReport.nav.ruleDaily',
      url: '/performance-report/rule-daily',
      order: 20,
      component: () => import('./views/RuleDailyReportView.vue'),
    },
    {
      id: 'performance-report.mes-server-loading',
      key: 'perfReport.nav.serverLoading',
      url: '/performance-report/server-loading',
      order: 30,
      component: () => import('./views/ServerLoadingView.vue'),
    },
    {
      id: 'performance-report.mes-txn-loading',
      key: 'perfReport.nav.txnLoading',
      url: '/performance-report/txn-loading',
      order: 40,
      component: () => import('./views/TxnLoadingView.vue'),
    },
    {
      id: 'performance-report.mes-txn-loading-balance',
      key: 'perfReport.nav.txnLoadingBalance',
      url: '/performance-report/txn-loading-balance',
      order: 50,
      component: () => import('./views/TxnLoadingBalanceView.vue'),
    },
  ],
  messages: { 'zh-CN': zhCN, 'en-US': enUS },
}

export default performanceReportModule
