/** Monitor-Alarm 模块词典（2026-11-11 模块搬迁自 config 模块整段移入：logMonitor/srvHangMonitor/alarm
 *  三子树；键根 config.* → monitorAlarm.*；nav.label 改组名、新增 nav.config 叶子菜单键；
 *  2026-12-24 增模块2 · 05 / 06 告警展示两页（alarmView 两层：monitorAlarm.alarmView 两页共用词 +
 *  各域 alarmView 页面专有词）与 07 监控 Dashboard（dashboard 子树）） */
export default {
  monitorAlarm: {
    nav: {
      root: 'Monitor & Alarm',
      rootDesc: 'MES log-keyword and server-hang monitoring alarms: config / view & resolve',
    },
    logMonitor: {
      nav: {
        label: 'MES Log Keyword Monitor',
        // Leaf menus under the group: Config (2026-11-11 module move) + View & Resolve (Module 2 · 05, 2026-12-24)
        config: 'Config',
        viewResolve: 'View & Resolve',
        labelDesc: 'Maintain keyword alarm rules and notification configs: Environment × Item × Keyword',
      },
      control: {
        create: 'Create Rule',
        update: 'Edit Rule (incl. enable switch)',
        delete: 'Delete Rule',
        // Resolve action permission point (Module 2 · 05 §2.1: covers both the inline Resolved switch and the batch Resolve button)
        resolve: 'Resolve Alarm (incl. Resolved switch and batch resolve)',
      },
      search: {
        placeholder: 'Search Item / Description / Environment / Keyword',
        // Search input label (2026-11-11 user-finalized, roles-page pattern: domain + fuzzy fields)
        searchKeyword: 'Monitor Config (fuzzy: Item / Description / Environment / Keyword)',
      },
      columns: {
        environment: 'Environment',
        item: 'Item',
        enabled: 'Enabled',
        description: 'Description',
        keyword: 'Keyword',
        followRuleNames: 'Follow Rule Name',
        excludeKeywords: 'Exclude Keywords',
        excludeRuleNames: 'Exclude Rule Names',
        priority: 'Priority',
        lastUpdatedUser: 'Last Updated User',
        lastUpdatedTime: 'Last Updated Time',
      },
      states: {
        errorTitle: 'Failed to load rules',
      },
      form: {
        title: 'New Rule',
        titleEditing: 'Edit Rule',
        // View-mode title (2026-11-11: table view action opens the dialog fully disabled)
        titleViewing: 'View Rule',
        tabKeyword: 'Keyword Config',
        tabAlarm: 'Alarm Config',
        itemHint: '≤30 chars; locked after creation — delete and recreate to change',
        keywordHint: 'The single keyword to match (≤30 chars, any characters)',
        followHint: 'When set, only these Rule Names trigger alerts; empty = no restriction',
        excludeKeywordsHint: 'Lines containing an exclude term are suppressed; no term may be a substring of Keyword',
        excludeRuleNamesHint: 'These Rule Names never alert; must not intersect Follow Rule Name',
        discardTitle: 'Discard changes?',
        discardMsg: 'Unsaved changes will be lost. Discard and close?',
      },
      validation: {
        serializedTooLong: 'Serialized list exceeds 4000 characters',
        ruleNameConflict: 'Follow / Exclude Rule Names conflict: {list}',
        excludeSubstring: 'Exclude term "{list}" is a substring of Keyword — the rule would never fire',
      },
      warn: {
        enableTitle: 'Enable Rule',
        enableMsg: 'Once enabled, the alarm service scans logs with this rule (takes effect next round). Enable it?',
        disableTitle: 'Disable Rule',
        disableMsg: 'Once disabled, the alarm service stops scanning with this rule; the rule is kept (takes effect next round). Disable it?',
        submitTitle: 'Confirm Submit',
        submitCreateMsg: 'Create this rule? It takes effect next round after saving.',
        submitUpdateMsg: 'Save the changes? They take effect next round.',
        deleteMsg: 'After deletion the alarm service stops scanning this rule (takes effect next round); existing alarms are kept. Delete it?',
      },
      toast: {
        saved: 'Rule saved',
      },
      // ===== Page-specific words of the 05 keyword alarm view (2026-12-24; shared words live in monitorAlarm.alarmView) =====
      alarmView: {
        summaryColumns: {
          remainingCount: 'Remaining Count',
          totalCount: 'Total Count',
          totalResolvedCount: 'Total Resolved Count',
          dailyCount: 'Daily Count',
          dailyResolvedCount: 'Daily Resolved Count',
          lastAlarmTime: 'Last Alarm Time',
        },
        detailTitle: 'Alarm Detail',
        currentGroup: 'Viewing: {item} ({environment})',
        detailColumns: {
          lotId: 'LotId',
          issueMessage: 'Issue Message',
        },
      },
    },
    // ===== MES Server Hang Monitor Config (Module 2 · 03, doc finalized 2026-11-10, built same day) =====
    srvHangMonitor: {
      nav: {
        label: 'MES Server Hang Monitor',
        config: 'Config',
        // View & Resolve leaf (Module 2 · 06, 2026-12-24)
        viewResolve: 'View & Resolve',
        labelDesc: 'Maintain per-environment Server Hang / Endless Rule alarm thresholds and notifications',
      },
      control: {
        create: 'Create Config',
        update: 'Edit Config (incl. enable switch)',
        delete: 'Delete Config',
        // Resolve action permission point (Module 2 · 06 §2.1: covers both the inline Resolved switch and the batch Resolve button)
        resolve: 'Resolve Alarm (incl. Resolved switch and batch resolve)',
      },
      columns: {
        environment: 'Environment',
        enabled: 'Enabled',
        maxDelay: 'Max Delay',
        maxRuleCost: 'Max Rule Cost',
        priority: 'Priority',
        lastUpdatedUser: 'Last Updated User',
        lastUpdatedTime: 'Last Updated Time',
      },
      states: {
        errorTitle: 'Failed to load configs',
      },
      form: {
        environmentHint: 'One row per environment; locked while editing — delete and recreate to change',
        // maxDelay range 5–300 seconds (backend telemetry-hub v1.0.4, decided 2026-12-24)
        maxDelayHint: 'Seconds (integer 5–300, i.e. at least 5s and at most 5min): a Server Hang alarm fires when log silence exceeds it',
        maxRuleCostHint: 'Seconds (integer 1–65535): an Endless Rule alarm fires when a Rule keeps writing logs beyond it',
      },
      validation: {
        maxDelayRange: 'Integer between 5 and 300 only (at least 5s and at most 5min)',
        maxRuleCostRange: 'Integer greater than 0 and ≤ 65535 only',
      },
      warn: {
        enableTitle: 'Enable Config',
        enableMsg: 'Once enabled, the alarm service scans this environment with this config (takes effect next round). Enable it?',
        disableTitle: 'Disable Config',
        disableMsg: 'Once disabled, this environment is no longer scanned for alarms; the config is kept (takes effect next round). Disable it?',
        submitTitle: 'Confirm Submit',
        submitCreateMsg: 'Create this config? It takes effect next round after saving.',
        submitUpdateMsg: 'Save the changes? They take effect next round.',
        deleteMsg: 'After deletion this environment is no longer scanned for alarms (takes effect next round); existing alarms are kept. Delete it?',
      },
      // ===== Page-specific words of the 06 Server Hang alarm view (2026-12-24; shared words live in monitorAlarm.alarmView) =====
      alarmView: {
        columns: {
          issueType: 'Issue Type',
          serverId: 'ServerID',
          hangStartTime: 'Hang Start Time',
        },
      },
    },
    // ===== Alarm notification config editor (Module 2 · 01 §3.4 shared component AlarmCfgEditor; used by both features) =====
    alarm: {
      interval: 'Notify Interval (min)',
      intervalHint: 'Aggregation window: alarms within the interval are notified together',
      mailSection: 'Email Notification',
      mailTo: 'To',
      mailCc: 'CC',
      feishuSection: 'Feishu Notification',
      // feishuGroups Key-Value: Key=group bot webhook URL / Value=open_ids to mention (2026-12-23 real-backend alignment with doc v1.1.0)
      feishuGroupKey: 'Group Webhook',
      feishuGroupKeyHint: 'Group bot webhook URL (https://open.feishu.cn/open-apis/bot/v2/hook/…); one URL maps to one group',
      feishuGroupValue: 'Special Reminder Members (open_id)',
      feishuGroupValueHint: 'open_id format: ou_ prefix + alphanumerics (e.g. ou_7d3a91c2e4f6); mentioned users must be in the target group, otherwise the mention has no effect (the message is still sent)',
      feishuAtHint: 'Mentioned users must be in the target group, otherwise the mention has no effect (the message is still sent)',
      // Literal @ must be escaped as {'@'} — bare @ is vue-i18n linked-message syntax (compilation SyntaxError)
      // 2026-11-11 user-finalized rename: @ Users -> Special Reminder; former standing gray hint moved to this field's question-mark hint
      validation: {
        intervalRange: 'Integer between 2 and 99999 only (must be greater than 1)',
        emailInvalid: 'Invalid email address: {list}',
        openIdRule: 'open_id must be ou_ prefix + alphanumerics (e.g. ou_7d3a91c2e4f6)',
        serializedTooLong: 'Serialized list exceeds 4000 characters',
        webhookRule: 'Must be a Feishu group bot webhook URL (https://open.feishu.cn/open-apis/bot/v2/hook/…)',
      },
    },
    // ===== Words shared by the two alarm view pages (Module 2 · 05 / 06, 2026-12-24): toolbar / common columns /
    //       resolve dialog / More Info =====
    alarmView: {
      environment: 'Environment',
      environmentHint: 'Leave empty for all environments',
      previousDays: 'Previous Days',
      previousDaysHint: 'Statistics window of N calendar days including today: an integer from 1 to 60; empty = 30 days',
      previousDaysRange: 'An integer from 1 to 60 only (empty = 30 days)',
      priority: 'Priority',
      hostIp: 'Host IP',
      ruleName: 'Rule Name',
      ruleMessage: 'Rule Message',
      tid: 'TID',
      issueTime: 'Issue Time',
      reportTime: 'Report Time',
      alarmed: 'Alarmed',
      resolved: 'Resolved',
      yes: 'Yes',
      no: 'No',
      onlyUnresolved: 'Unresolved only',
      resolve: 'Resolve',
      alarmLog: 'Alarm Log',
      moreInfo: 'More Info',
      loadErrorTitle: 'Failed to load alarms',
      // Resolve dialog (entering the Resolved Comment)
      resolveTitle: 'Resolve Alarm',
      resolveMsg: '{n} alarm(s) will be resolved. A resolved alarm cannot be set back to unresolved.',
      resolvedComment: 'Resolved Comment',
      resolvedCommentRequired: 'Resolved Comment is required',
      resolvedToast: '{n} alarm(s) resolved',
      // More Info dialog
      moreInfoTitle: 'Alarm Info',
      ruleMessageFull: 'Rule Message',
      parsedParams: 'Parsed Request Parameters',
      expand: 'Expand',
      collapse: 'Collapse',
      resolvedTime: 'Resolved Time',
      resolvedUser: 'Resolved User',
    },
    // ===== 07 Monitor Dashboard (mounted on Home via the module home hook, no permission control; 2026-12-24) =====
    dashboard: {
      title: 'Monitor Dashboard',
      autoRefresh: 'Auto Refresh',
      alarmTitle: 'Unresolved Alarms',
      alarmDetail: 'Alarm Detail',
      function: 'Function',
      loadingTitle: 'FAB / LIST Server Loading',
      focusedEnv: 'Focused environment: {env}',
      noData: 'No data',
      updatedAt: 'Updated at {time}',
      refreshFailed: 'Refresh failed',
      zoomOut: 'Zoom out one level',
      resetZoom: 'Reset view',
    },
  },
}
