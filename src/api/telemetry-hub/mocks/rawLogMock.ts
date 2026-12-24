import { zipSync, strToU8 } from 'fflate'

import { registerMock } from '@/shared/api/mock'

import { msToWire, pick, seededRand } from './perfMockUtils'

import type { TelemetryReplyDto } from '../types/types'
import type { DownloadRawLogRo, QueryRawLogFileRo, RawLogFileDto } from '../types/rawLogTypes'

/**
 * telemetry-hub 服务 Mock · 原始日志下载域（模块 1 · 功能 3，doc 03 冻结 v1.0.0 契约，2026-12-16 新建）：
 * - 12 raw_log/list：不分页一次全量——命中行池按 LOG_FINGERPRINT 聚合（后端公共聚合库扮演：
 *   每文件 1~8 条命中行，startTime/endTime 取命中行最小/最大、LOG_FILE 作 fileName）；
 * - 13 raw_log/download：files[]（≤10）逐个「整文件还原」——每指纹一个 .log、ENV/HostIP 两级目录、
 *   文件名 {fileName}_{入参 startTime}.log，fflate 现场打 zip 直回 Blob（不走统一壳）。
 * 种子值与 systemMiscMock 候选对齐（PROD/PIRUN、FAB/TEST/ASSY）。
 */

const ok = <T>(data: T): TelemetryReplyDto<T> => ({ code: 'OK', success: true, errMsg: '', data, txId: '' })

const ENVS = ['PROD', 'PIRUN'] as const
type Env = (typeof ENVS)[number]
const IPS: Record<Env, string[]> = {
  PROD: ['10.18.100.1', '10.18.100.2'],
  PIRUN: ['10.18.101.5'],
}
const CATEGORIES = ['FAB', 'TEST', 'ASSY']

const pad = (n: number, w: number): string => String(n).padStart(w, '0')
const hex = (seed: string): string => seededRand(seed)().toString(16).slice(2, 14).padEnd(12, '0')

/* ===== 物理文件池：44 个指纹（=物理文件），每文件 1~8 条命中行散布最近 3 天（52% 落最近 24h） ===== */

interface FileHit {
  fileId: string
  environment: Env
  ipaddress: string
  category: string
  fileName: string
  logTime: string
}

const FILES = Array.from({ length: 44 }, (_, i) => {
  const rand = seededRand(`rawfile.${i}`)
  const environment = ENVS[i % ENVS.length] as Env
  return {
    fileId: hex(`fp.${i}`),
    environment,
    ipaddress: pick(IPS[environment], rand),
    category: pick(CATEGORIES, rand),
    fileName: `DT_PRD_MBX.${pick(CATEGORIES, rand)}srv.log.${1 + Math.floor(rand() * 3)}`,
    dense: rand() < 0.52,
    hitCount: 1 + Math.floor(rand() * 8),
  }
})

const HITS: FileHit[] = FILES.flatMap((f, i) =>
  Array.from({ length: f.hitCount }, (_, k) => {
    const rand = seededRand(`hit.${i}.${k}`)
    const spanMs = f.dense ? 24 * 3600_000 : 3 * 24 * 3600_000
    return {
      fileId: f.fileId,
      environment: f.environment,
      ipaddress: f.ipaddress,
      category: f.category,
      fileName: f.fileName,
      logTime: msToWire(Date.now() - Math.floor(rand() * spanMs)),
    }
  }),
)

const FILE_BY_ID = new Map(FILES.map((f) => [f.fileId, f]))

/* ===== 12 · raw_log/list（聚合 + 时间窗过滤，不分页全量回传） ===== */

registerMock('POST', '/telemetry-hub/api/v1/raw_log/list', ({ body }) => {
  const p = (body ?? {}) as unknown as QueryRawLogFileRo
  const hit = HITS.filter((h) => {
    if (p.environment && h.environment !== p.environment) return false
    if (p.ipaddress && h.ipaddress !== p.ipaddress) return false
    if (p.serverCategory && h.category !== p.serverCategory) return false // SERVER_CATEGORY term（必填）
    if (h.logTime < p.startTime || h.logTime > p.endTime) return false
    return true
  })
  const groups = new Map<string, FileHit[]>()
  for (const h of hit) {
    const arr = groups.get(h.fileId) ?? []
    arr.push(h)
    groups.set(h.fileId, arr)
  }
  const out: RawLogFileDto[] = [...groups.entries()].map(([fileId, arr]) => {
    const times = arr.map((h) => h.logTime).sort()
    return {
      fileId,
      environment: arr[0]?.environment ?? 'PROD',
      ipaddress: arr[0]?.ipaddress ?? '',
      serverCategory: arr[0]?.category ?? 'FAB',
      startTime: times[0] ?? '',
      endTime: times[times.length - 1] ?? '',
      fileName: arr[0]?.fileName ?? '',
    }
  })
  return ok(out.sort((a, b) => a.startTime.localeCompare(b.startTime)))
})

/* ===== 13 · raw_log/download（逐指纹整文件还原 → zip；>10 由前端软上限拦，Mock 不复刻后端报错） ===== */

registerMock('POST', '/telemetry-hub/api/v1/raw_log/download', ({ body }) => {
  const ro = (body ?? {}) as unknown as DownloadRawLogRo
  const files: Record<string, Uint8Array> = {}
  for (const f of ro.files ?? []) {
    const meta = FILE_BY_ID.get(f.fileId)
    const folder = meta ? `${meta.environment}/${meta.ipaddress}` : 'UNKNOWN/UNKNOWN'
    const name = `${meta?.fileName ?? 'unknown'}.${f.startTime}.log`
    const rand = seededRand(`content.${f.fileId}`)
    const lines: string[] = Array.from({ length: 60 }, (_, i) => {
      const t = msToWire(Date.now() - 3600_000 + i * 211)
      return `${t} ${meta?.fileName ?? 'unknown'} [${pad(i + 1, 3)}] ${['JOB START', 'RECIPE SET', 'LOT PROCESS', 'TRACE END'][Math.floor(rand() * 4)] ?? 'LOG'}`
    })
    files[`${folder}/${name}`] = strToU8(lines.join('\n'))
  }
  return new Blob([zipSync(files) as BlobPart], { type: 'application/zip' })
})
