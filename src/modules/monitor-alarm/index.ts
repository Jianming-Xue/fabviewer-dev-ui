import type { FvModule } from '@/shared/module'

import zhCN from './i18n/zh-CN'
import enUS from './i18n/en-US'

/**
 * 模块 · 监控告警（2026-11-11 用户定稿新建：自 config 模块搬迁 MES 日志关键字监控 /
 * MES 服务挂起监控两功能，并改**组+叶子**菜单树）：
 * - 二级组：MES日志关键字监控 / MES服务挂起监控（功能组无路由，children 承载叶子）；
 * - 三级叶子：每组两个——「配置」（模块2 · 01 / 03，原页面整体迁入，URL /monitor-alarm/<域>/config）+
 *   「查看与解决」（模块2 · 05 / 06 告警展示，2026-12-24；URL /monitor-alarm/<域>/view-resolve）；
 * - 权限：
 *   · 配置页（文档 v1.1.0 §3.1，2026-12-23 真实后端联调对齐）：功能级 + 三个动作权限点 Create / Update / Delete，
 *     Update 同时管控列表 Enabled 启停开关；读类进入菜单即可；
 *   · 查看与解决页（文档 05 / 06 §2.1）：功能级 + 一个动作权限点 Resolve（同时管控行内 Resolved 开关与
 *     批量 Resolve 钮）；汇总 / 明细 / Alarm Log 下载进入菜单即可。后端不做按动作鉴权，权限点纯前端管控。
 * - Home 页钩子（2026-12-24 用户定稿，模块2 · 07 监控 Dashboard）：`home` 字段声明要挂到首页的组件，
 *   进入 Home 时经 registry 取钩子渲染——非菜单页、无权限管控；**全局只允许一个模块声明**。
 * 自描述 manifest：模块名/图标/URL + 功能树（菜单/路由/权限目录由此派生，registry 聚合）。
 */
const monitorAlarmModule: FvModule = {
  id: 'monitor-alarm',
  key: 'monitorAlarm.nav.root',
  icon: 'fas fa-bell',
  url: '/monitor-alarm',
  version: '1.0.0',
  order: 30,
  features: [
    {
      // 功能组（无路由）：MES 日志关键字监控（模块2 · 01 / 05）
      id: 'monitor-alarm.log-monitor',
      key: 'monitorAlarm.logMonitor.nav.label',
      order: 10,
      children: [
        {
          id: 'monitor-alarm.log-monitor.config',
          key: 'monitorAlarm.logMonitor.nav.config',
          url: '/monitor-alarm/log-monitor/config',
          order: 10,
          component: () => import('./views/LogMonitorCfgView.vue'),
          controls: [
            { id: 'monitor-alarm.log-monitor.config.create', key: 'monitorAlarm.logMonitor.control.create', type: 'button' },
            { id: 'monitor-alarm.log-monitor.config.update', key: 'monitorAlarm.logMonitor.control.update', type: 'button' },
            { id: 'monitor-alarm.log-monitor.config.delete', key: 'monitorAlarm.logMonitor.control.delete', type: 'button' },
          ],
        },
        {
          // 查看与解决（模块2 · 05 关键字告警展示，2026-12-24）
          id: 'monitor-alarm.log-monitor.view-resolve',
          key: 'monitorAlarm.logMonitor.nav.viewResolve',
          url: '/monitor-alarm/log-monitor/view-resolve',
          order: 20,
          component: () => import('./views/LogMonitorAlarmView.vue'),
          controls: [
            { id: 'monitor-alarm.log-monitor.view-resolve.resolve', key: 'monitorAlarm.logMonitor.control.resolve', type: 'button' },
          ],
        },
      ],
    },
    {
      // 功能组（无路由）：MES 服务挂起监控（模块2 · 03 / 06）
      id: 'monitor-alarm.srv-hang-monitor',
      key: 'monitorAlarm.srvHangMonitor.nav.label',
      order: 20,
      children: [
        {
          id: 'monitor-alarm.srv-hang-monitor.config',
          key: 'monitorAlarm.srvHangMonitor.nav.config',
          url: '/monitor-alarm/srv-hang-monitor/config',
          order: 10,
          component: () => import('./views/SrvHangMonitorCfgView.vue'),
          controls: [
            { id: 'monitor-alarm.srv-hang-monitor.config.create', key: 'monitorAlarm.srvHangMonitor.control.create', type: 'button' },
            { id: 'monitor-alarm.srv-hang-monitor.config.update', key: 'monitorAlarm.srvHangMonitor.control.update', type: 'button' },
            { id: 'monitor-alarm.srv-hang-monitor.config.delete', key: 'monitorAlarm.srvHangMonitor.control.delete', type: 'button' },
          ],
        },
        {
          // 查看与解决（模块2 · 06 Server Hang 告警展示，2026-12-24）
          id: 'monitor-alarm.srv-hang-monitor.view-resolve',
          key: 'monitorAlarm.srvHangMonitor.nav.viewResolve',
          url: '/monitor-alarm/srv-hang-monitor/view-resolve',
          order: 20,
          component: () => import('./views/SrvHangMonitorAlarmView.vue'),
          controls: [
            { id: 'monitor-alarm.srv-hang-monitor.view-resolve.resolve', key: 'monitorAlarm.srvHangMonitor.control.resolve', type: 'button' },
          ],
        },
      ],
    },
  ],
  // Home 页钩子：监控 Dashboard 挂到首页（模块2 · 07；全局唯一声明位，契约见 shared/module FvHomeHook）
  home: {
    id: 'monitor-alarm.dashboard',
    component: () => import('./components/MonitorDashboard.vue'),
  },
  messages: { 'zh-CN': zhCN, 'en-US': enUS },
}

export default monitorAlarmModule
