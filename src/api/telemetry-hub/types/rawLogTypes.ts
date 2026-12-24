/**
 * 原始日志下载域类型（模块 1 · 功能 3，doc 03 冻结 v1.0.0 口径，2026-12-16 新建）：
 * 文件级检索（按 LOG_FINGERPRINT 聚合，不分页一次全量）+ 整文件打包下载；
 * 时间 wire 14 位 yyyyMMddHHmmss（界面分钟精度、传参前补 00 由前端完成）。
 */

/** 接口 12 · raw_log/list 入参（条件平铺 JSON Body 顶层；doc 03 §6.1） */
export interface QueryRawLogFileRo {
  environment?: string
  ipaddress?: string
  /** 必填，为空前端拦住不发请求 */
  serverCategory: string
  /** yyyyMMddHHmmss（秒位 00 前端补好）；与结束差 ≤3 天 */
  startTime: string
  endTime: string
}

/** 接口 12 出参行（RawLogFileDto；fileId 不出列不显示） */
export interface RawLogFileDto {
  /** 行文档 LOG_FINGERPRINT 原值（不编码）；Download 传参 */
  fileId: string
  environment: string
  ipaddress: string
  serverCategory: string
  /** 该文件命中行最早 LOG_TIME（非全文件时间范围） */
  startTime: string
  /** 命中行最晚 LOG_TIME */
  endTime: string
  /** LOG_FILE 原值，含滚动序号（如 DT_PRD_MBX.FABsrv.log.1） */
  fileName: string
}

/** 接口 13 · raw_log/download 入参（doc 03 §6.2） */
export interface DownloadRawLogRo {
  /** 文件数组 1~10 个元素（指纹 ≤10 超过后端整单报错）；三字段均取接口 12 出参同名 */
  files: DownloadRawLogFile[]
}
export interface DownloadRawLogFile {
  fileId: string
  /** 命中行最早 LOG_TIME（步骤 6 作 .log 文件名 timestamp） */
  startTime: string
  endTime: string
}
