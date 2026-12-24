/** Monitor-Alarm 模块词典（2026-11-11 模块搬迁自 config 模块整段移入：logMonitor/srvHangMonitor/alarm
 *  三子树；键根 config.* → monitorAlarm.*；nav.label 改组名、新增 nav.config 叶子菜单键；
 *  2026-12-24 增模块2 · 05 / 06 告警展示两页（alarmView 两层：monitorAlarm.alarmView 两页共用词 +
 *  各域 alarmView 页面专有词）与 07 监控 Dashboard（dashboard 子树）） */
export default {
  monitorAlarm: {
    nav: {
      root: '监控告警',
      rootDesc: 'MES 日志关键字与服务挂起的监控告警：配置 / 查看与解决',
    },
    logMonitor: {
      nav: {
        label: 'MES日志关键字监控',
        // 二级组下叶子菜单：配置（2026-11-11 模块搬迁）+ 查看与解决（模块2 · 05，2026-12-24）
        config: '配置',
        viewResolve: '查看与解决',
        labelDesc: '维护关键字告警规则与通知配置：环境 × 项目 × 关键字',
      },
      control: {
        create: '新增规则',
        update: '编辑规则（含启停开关）',
        delete: '删除规则',
        // 解决动作权限点（模块2 · 05 §2.1：同时管控行内 Resolved 开关与批量 Resolve 钮）
        resolve: '解决告警（含 Resolved 开关与批量解决）',
      },
      search: {
        placeholder: '搜索 项目 / 描述 / 环境 / 关键字',
        // 搜索框 label（2026-11-11 用户定稿，角色页同款式：域词+匹配字段+模糊匹配）
        searchKeyword: 'Monitor Config（项目 / 描述 / 环境 / 关键字 模糊匹配）',
      },
      columns: {
        environment: '环境',
        item: '项目',
        enabled: '启用',
        description: '描述',
        keyword: '关键字',
        followRuleNames: '关注 Rule 名称',
        excludeKeywords: '排除关键字',
        excludeRuleNames: '排除 Rule 名称',
        priority: '优先级',
        lastUpdatedUser: '最后更新人',
        lastUpdatedTime: '最后更新时间',
      },
      states: {
        errorTitle: '规则列表加载失败',
      },
      form: {
        title: '新增规则',
        titleEditing: '编辑规则',
        // 查看态标题（2026-11-11 用户定稿：操作列查看钮开弹窗全禁用）
        titleViewing: '查看规则',
        tabKeyword: '关键字配置',
        tabAlarm: '通知配置',
        itemHint: '≤30 字符；创建后不可改，需删除重建',
        keywordHint: '命中的单个关键字（≤30 字符，字符集不限）',
        followHint: '设置后仅这些 Rule 触发告警；留空 = 不限制',
        excludeKeywordsHint: '命中关键字但含排除词的日志不告警；排除词不得为关键字子串',
        excludeRuleNamesHint: '这些 Rule 命中也不告警；不得与关注 Rule 名称相交',
        discardTitle: '放弃修改？',
        discardMsg: '当前修改尚未提交，确认放弃并关闭？',
      },
      validation: {
        serializedTooLong: '列表序列化超长（≤4000 字符）',
        ruleNameConflict: '关注与排除 Rule 名称冲突：{list}',
        excludeSubstring: '排除词「{list}」是关键字的子串，规则将永不触发',
      },
      // Warning 确认框文案（文档 v1.1.0：提交/启停/删除均先确认；运行时每轮重读配置、下一轮生效，
      // 不再写「不是立即生效」）
      warn: {
        enableTitle: '启用规则',
        enableMsg: '启用后告警服务将按该规则扫描日志（下一轮生效）。确认启用？',
        disableTitle: '停用规则',
        disableMsg: '停用后告警服务不再按该规则扫描日志，规则配置保留（下一轮生效）。确认停用？',
        submitTitle: '确认提交',
        submitCreateMsg: '确认新增该规则？保存后下一轮生效。',
        submitUpdateMsg: '确认保存修改？保存后下一轮生效。',
        deleteMsg: '删除后告警服务不再扫描该规则（下一轮生效）；已产生的告警永久保留。确认删除？',
      },
      toast: {
        saved: '规则已保存',
      },
      // ===== 05 关键字告警展示页专有词（2026-12-24；两页共用词在 monitorAlarm.alarmView） =====
      alarmView: {
        summaryColumns: {
          remainingCount: '剩余未处理数量',
          totalCount: '总数量',
          totalResolvedCount: '总解决数量',
          dailyCount: '今日问题数量',
          dailyResolvedCount: '今日解决数量',
          lastAlarmTime: '上次通知时间',
        },
        detailTitle: '告警明细',
        currentGroup: '当前查看：{item}（{environment}）',
        detailColumns: {
          lotId: 'LotId',
          issueMessage: '问题消息',
        },
      },
    },
    // ===== MES 服务挂起监控配置（模块2 · 03，文档 2026-11-10 配置侧定稿、同日前端实现） =====
    srvHangMonitor: {
      nav: {
        label: 'MES服务挂起监控',
        config: '配置',
        // 查看与解决叶子（模块2 · 06，2026-12-24）
        viewResolve: '查看与解决',
        labelDesc: '维护环境级 Server Hang / Endless Rule 告警阈值与通知配置',
      },
      control: {
        create: '新增配置',
        update: '修改配置（含启停开关）',
        delete: '删除配置',
        // 解决动作权限点（模块2 · 06 §2.1：同时管控行内 Resolved 开关与批量 Resolve 钮）
        resolve: '解决告警（含 Resolved 开关与批量解决）',
      },
      columns: {
        environment: '环境',
        enabled: '启用',
        maxDelay: '最大延迟耗时',
        maxRuleCost: '最大Rule执行耗时',
        priority: '优先级',
        lastUpdatedUser: '最后更新人',
        lastUpdatedTime: '最后更新时间',
      },
      states: {
        errorTitle: '配置列表加载失败',
      },
      form: {
        environmentHint: '一个环境仅一行配置；编辑时不可改，需删除重建',
        // maxDelay 取值范围 5~300 秒（后端 telemetry-hub v1.0.4，2026-12-24 定）
        maxDelayHint: '单位秒（5~300 整数，即不小于 5 秒、不大于 5 分钟）：Rule 日志断流超过该时长 → 报 Server Hang 告警',
        maxRuleCostHint: '单位秒（1~65535 整数）：单 Rule 写日志超过该时长 → 报 Endless Rule 告警',
      },
      validation: {
        maxDelayRange: '仅限 5 ~ 300 的整数（不小于 5 秒、不大于 5 分钟）',
        maxRuleCostRange: '仅限大于 0 且不超过 65535 的整数',
      },
      warn: {
        enableTitle: '启用配置',
        enableMsg: '启用后告警服务按该配置扫描该环境（下一轮生效）。确认启用？',
        disableTitle: '停用配置',
        disableMsg: '停用后该环境不再参与告警扫描，配置保留（下一轮生效）。确认停用？',
        submitTitle: '确认提交',
        submitCreateMsg: '确认新增该配置？保存后下一轮生效。',
        submitUpdateMsg: '确认保存修改？保存后下一轮生效。',
        deleteMsg: '删除后该环境停止告警扫描（下一轮生效）；已产生的告警永久保留。确认删除？',
      },
      // ===== 06 Server Hang 告警展示页专有词（2026-12-24；两页共用词在 monitorAlarm.alarmView） =====
      alarmView: {
        columns: {
          issueType: '问题类型',
          serverId: '服务ID',
          hangStartTime: '挂起开始时间',
        },
      },
    },
    // ===== 告警通知配置编辑器（模块2 · 01 §3.4 公共组件 AlarmCfgEditor 文案，两功能页共用） =====
    alarm: {
      interval: '通知间隔（分）',
      intervalHint: '告警聚合通知间隔：间隔内多条告警合并通知一次',
      mailSection: '邮件通知',
      mailTo: '收件人',
      mailCc: '抄送',
      feishuSection: '飞书通知',
      // feishuGroups Key-Value：Key=群机器人 webhook 地址 / Value=@ 的人 open_id（2026-12-23 真实后端联调对齐文档 v1.1.0）
      feishuGroupKey: '群 Webhook',
      feishuGroupKeyHint: '群机器人 webhook 地址（https://open.feishu.cn/open-apis/bot/v2/hook/…），一个地址对应一个群',
      feishuGroupValue: '特别提醒人（open_id）',
      // 字面 @ 须转义为 {'@'}——vue-i18n 的 @ 是链接消息语法，裸 @ 会致消息编译 SyntaxError（2026-11-10 实测坑）
      feishuGroupValueHint: "open_id 格式：ou_ 前缀 + 字母数字（如 ou_7d3a91c2e4f6）；{'@'} 的人必须在对应群里，否则 {'@'} 不生效（消息照发）",
      feishuAtHint: "{'@'} 的人必须在对应群里，否则 {'@'} 不生效（消息照发）",
      // 2026-11-11 用户定稿更名：@ 人 → 特别提醒（飞书官方术语）；原常驻灰提示转本字段问号 Hint
      validation: {
        // 下限 2（文档 v1.1.0 / 后端：必须 > 1）
        intervalRange: '仅限 2 ~ 99999 的整数（须大于 1）',
        emailInvalid: '邮箱格式不合法：{list}',
        serializedTooLong: '列表序列化超长（≤4000 字符）',
        openIdRule: 'open_id 须为 ou_ 前缀 + 字母数字（如 ou_7d3a91c2e4f6）',
        webhookRule: '须为飞书群机器人 webhook 地址（https://open.feishu.cn/open-apis/bot/v2/hook/…）',
      },
    },
    // ===== 告警展示两页共用词（模块2 · 05 / 06，2026-12-24）：工具栏 / 共有列 / 解决弹窗 / More Info。
    //     重叠列沿用本模块 2026-11-11 定稿术语（优先级 / 最大延迟耗时 / 最大Rule执行耗时 / Rule 名称），
    //     文档 06 的「等级 / 最大延迟 / 最大耗时」不采用 =====
    alarmView: {
      environment: '环境',
      environmentHint: '留空 = 不限环境',
      previousDays: '过去天数',
      previousDaysHint: '统计窗口含今天共 N 个自然日：1~60 的正整数；留空按 30 天',
      previousDaysRange: '仅限 1~60 的正整数（留空按 30 天）',
      priority: '优先级',
      hostIp: '主机IP',
      ruleName: 'Rule 名称',
      ruleMessage: 'Rule消息',
      tid: 'TID',
      issueTime: '问题时间',
      reportTime: '报告时间',
      alarmed: '是否通知',
      resolved: '是否解决',
      yes: '是',
      no: '否',
      onlyUnresolved: '只看未解决',
      resolve: '解决',
      alarmLog: 'Alarm Log',
      moreInfo: '更多信息',
      loadErrorTitle: '告警加载失败',
      // 解决弹窗（录入 Resolved Comment）
      resolveTitle: '解决告警',
      resolveMsg: '将解决 {n} 条告警。解决后不可改回未解决。',
      resolvedComment: '解决备注',
      resolvedCommentRequired: '解决备注不可为空',
      resolvedToast: '已解决 {n} 条告警',
      // More Info 弹框
      moreInfoTitle: '告警详情',
      ruleMessageFull: 'Rule Message',
      parsedParams: '解析后的请求参数',
      expand: '展开',
      collapse: '折叠',
      resolvedTime: '解决时间',
      resolvedUser: '解决人',
    },
    // ===== 07 监控 Dashboard（Home 页钩子挂载、无权限管控，2026-12-24） =====
    dashboard: {
      title: '监控 Dashboard',
      autoRefresh: 'Auto Refresh',
      alarmTitle: '未解决报警',
      alarmDetail: 'Alarm Detail',
      function: '功能',
      loadingTitle: 'FAB / LIST Server Loading',
      focusedEnv: '关注环境：{env}',
      noData: '暂无数据',
      updatedAt: '更新于 {time}',
      refreshFailed: '刷新失败',
      zoomOut: '回退上一级',
      resetZoom: '重置视图',
    },
  },
}
