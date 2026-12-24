/** Monitor-Alarm 模块词典（2026-11-11 模块搬迁自 config 模块整段移入：logMonitor/srvHangMonitor/alarm
 *  三子树；键根 config.* → monitorAlarm.*；nav.label 改组名、新增 nav.config 叶子菜单键） */
export default {
  monitorAlarm: {
    nav: {
      root: 'Monitor & Alarm',
      rootDesc: 'MES log-keyword and server-hang monitoring alarms: config (now) / view & resolve (planned)',
    },
    logMonitor: {
      nav: {
        label: 'MES Log Keyword Monitor',
        // Leaf menus under the group (2026-11-11 module move): existing page renamed Config; view/resolve planned
        config: 'Config',
        labelDesc: 'Maintain keyword alarm rules and notification configs: Environment × Item × Keyword',
      },
      control: {
        create: 'Create Rule',
        update: 'Edit Rule (incl. enable switch)',
        delete: 'Delete Rule',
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
    },
    // ===== MES Server Hang Monitor Config (Module 2 · 03, doc finalized 2026-11-10, built same day) =====
    srvHangMonitor: {
      nav: {
        label: 'MES Server Hang Monitor',
        config: 'Config',
        labelDesc: 'Maintain per-environment Server Hang / Endless Rule alarm thresholds and notifications',
      },
      control: {
        create: 'Create Config',
        update: 'Edit Config (incl. enable switch)',
        delete: 'Delete Config',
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
        maxDelayHint: 'Seconds (integer 1–65535): a Server Hang alarm fires when log silence exceeds it',
        maxRuleCostHint: 'Seconds (integer 1–65535): an Endless Rule alarm fires when a Rule keeps writing logs beyond it',
      },
      validation: {
        thresholdRange: 'Integer greater than 0 and ≤ 65535 only',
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
  },
}
