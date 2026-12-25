/** Rule Searching 模块词典（模块 1 · 日志检索与分析：功能 1 MES Rule 信息检索 + 功能 2 失效性分析 + 功能 3 原始日志下载）
 *  中文术语（2026-12-24 用户定稿「包含表头」——三页的标签与表头一并中译；取词口径＝通用名词译中文、领域专名留英文：
 *  Rule / Server / TID / EQP / Lot / Carrier / EXEC_STATUS）。
 *  2026-12-25 用户定稿：Source / Target 界面中文改译「源日志 / 目标日志」（英文侧仍 Source / Target；导出文件名不变）。
 *  Environment=环境、Host IP=主机IP（同模块 2）、Server Category=Server 类别、Server Number=Server 编号、Rule Name=Rule 名称（同 config）、
 *  Min / Max Cost Time=最小 / 最大耗时、Desc Time=时间倒序、Error Code=错误码、Rule Result=Rule 结果；
 *  表头另：Request Type=请求类型、Total Cost Time=总耗时、Item Cost Summary=分项耗时汇总、UnAccounted Cost=未归类耗时；
 *  按钮：Rule Log=Rule 日志、Raw Log=原始日志、Export=导出、Deep Search=深度检索、Compare / Download Rule Info=比对 / 下载 Rule 信息、
 *  Same X=同源日志 X。
 *  2026-12-24 二批改译（用户定稿）：User ID=用户名（英文取 Username）、Server Hang=服务挂起
 *  （列表=服务挂起列表、行内钮 Hang=挂起）、Lock=锁、Call=调用——抽屉 Lock Object / Call Sys=锁对象 / 调用系统，
 *  动态耗时列头随之前缀「锁 / 调用 + 名称」（英文仍 Lock / Call + 名称，不再两种语言同形） */
export default {
  ruleSearch: {
    nav: {
      root: '日志检索',
      rootDesc: '日志检索与分析：MES Rule 信息检索 / 失效性分析 / 原始日志下载',
      label: 'MES Rule信息检索',
      labelDesc: '按条件从已落成的 MES 块日志中检索 Rule 信息',
      analysis: 'MES Rule失效性分析',
      analysisDesc: '源日志 / 目标日志双区检索，请求消息比对 + 完整日志比对',
      rawLog: '原始日志下载',
      rawLogDesc: '文件级检索、多选整文件打包下载',
    },
    control: {
      /** 三个下载动作权限点（doc 01/02/03 §1.1）；读类不设权限 */
      downloadRawLog: '原始日志下载',
      downloadAllLog: '弹窗全量下载',
      analysisDownloadAllLog: '对比区 Rule 日志下载',
      downloadOriginalLog: '原始日志下载',
    },
    filter: {
      env: '环境',
      serverCategory: 'Server 类别',
      serverNumber: 'Server 编号',
      startTime: '开始时间',
      endTime: '结束时间',
      ruleName: 'Rule 名称',
      tid: 'TID',
      eqp: 'EQP',
      carrier: 'Carrier',
      lot: 'Lot',
      minCost: '最小耗时',
      maxCost: '最大耗时',
      descTime: '时间倒序',
      ipaddress: '主机IP',
      userId: '用户名',
      errorCode: '错误码',
      ruleResult: 'Rule 结果',
      unitSeconds: '单位：秒',
    },
    columns: {
      env: '环境',
      ipaddress: '主机IP',
      serverId: 'Server ID',
      ruleName: 'Rule 名称',
      requestType: '请求类型',
      startTime: '开始时间',
      endTime: '结束时间',
      ruleResult: 'Rule 结果',
      errorCode: '错误码',
      eqpId: 'EqpID',
      lotId: 'Lot ID',
      carrierId: 'Carrier ID',
      userId: '用户名',
      tid: 'TID',
      totalCostTime: '总耗时',
      costSummary: '分项耗时汇总',
      unaccountedCost: '未归类耗时',
      execStatus: 'EXEC_STATUS',
      hang: '服务挂起',
      /** Server Hang 列行内钮短标签（列头全称、钮上短词 + 数量） */
      hangShort: '挂起',
      /** 动态耗时列头前缀：锁 / 调用 + 名称（英文侧仍 Lock / Call） */
      lockPrefix: '锁',
      callPrefix: '调用',
    },
    states: {
      emptyTitle: '暂无数据',
      errorTitle: '查询失败',
      loadFailed: '加载失败 · 点击重试',
    },
    buttons: {
      ruleLog: 'Rule 日志',
      rawLog: '原始日志',
      export: '导出',
      search: '查询',
      deepSearch: '深度检索',
      compare: '比对 Rule 信息',
      downloadRuleInfo: '下载 Rule 信息',
      download: '下载',
      sameAs: '同源日志{field}',
    },
    drawer: {
      /** 抽屉标题栏 */
      title: '选择显示列',
      hideable: '可隐藏列',
      /** 下半段：默认不显示、勾选才出的列（EXEC_STATUS + Lock / Call 耗时列） */
      showable: '可显示列',
      lockObject: '锁对象',
      callSys: '调用系统',
    },
    ruleLog: {
      title: 'Rule 信息详情',
      searchPlaceholder: '在已加载的日志中查找',
      /** 查找工具钮（Aa 大小写开关 / 上一处 / 下一处）的 aria + tooltip */
      caseSensitive: '区分大小写',
      prevMatch: '上一个匹配',
      nextMatch: '下一个匹配',
      finished: '已全部加载，搜索完毕',
      loadingMore: '正在加载…',
      rootCause: '成因分析',
    },
    hang: {
      title: '服务挂起列表',
      startRow: '开始行',
      endRow: '结束行',
      cost: '耗时',
      startLog: '开始行日志',
      endLog: '结束行日志',
      /** 日志列缩写格的复制钮（aria-label / tooltip）；成功反馈复用 common.copied */
      copyLog: '复制日志',
    },
    tid: {
      /** TID 缩写格的复制钮（aria-label / tooltip）；成功反馈复用 common.copied */
      copy: '复制 TID',
    },
    exportName: 'RuleInfo',
    analysis: {
      sourceTitle: '源日志（问题样本）',
      targetTitle: '目标日志（对照基准）',
      compareTitle: 'Rule 信息比对',
      leftHeader: '源日志',
      rightHeader: '目标日志',
      /** 请求消息比对表三列（2026-12-25 用户定稿，FvTable 组织） */
      paramName: '参数名',
      sourceValue: '源消息值',
      targetValue: '目标消息值',
      /** 必填条件红提示（2026-12-25 用户定稿：红星 + 控件红 Hint + 有 Hint 即禁用查询钮，同模块 3 TXN 负载报告页口径；Source/Target 共用） */
      envRequired: '请选择环境',
      tidRequired: '请输入 TID',
      parseFailed: '首行解析失败（结构不完整）',
      syncReleased: '一侧已取完到底，解除滚动同步',
      firstLineBox: '请求消息比对',
      fullLogBox: '完整日志比对',
      sourceExportName: 'Source_RuleInfo',
      targetExportName: 'Target_RuleInfo',
      targetEmpty: '未选中对照行',
    },
    rawLog: {
      fileName: '文件名',
      downloadTip: '单次最多下载 10 个文件',
      listFailed: '查询失败',
    },
  },
}
