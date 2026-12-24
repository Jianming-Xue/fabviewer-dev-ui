/**
 * 块首行解析器（模块 1 · 功能 2 对比区，附录 A 权威实现——前端复盘路，2026-12-16）。
 * 两端（派生层 Go / 前端 TS）实现同一套算法，同一条首行解出的 KV 集合必须逐字节一致。
 * 纯字符串扫描（无正则回溯）：引号开合（"）与转义（\）两状态位贯穿——引号内的 { } 空格 =
 * 一律字面量。Rule 块（:>>L）走 一~三 步；TXN 块（:>>T）只取请求体第一个 token。
 * 兜底：结构不完整（attributes={ 缺失 / 计数不归 0 / class=ASSOC 块切不出 2 块）⇒ 整条不解析
 * （返回 ok:false，UI 显「首行解析失败」态）；一律不截断、不打 MISS 标记。
 */

export interface KvEntry {
  key: string
  value: string
}

export type FirstLineParseResult =
  | { ok: true; form: 'kv'; kv: KvEntry[] }
  /** XML 形态：kv 为全集（含 XMLDATA 对），xmlText=XMLDATA 原文（交 compare 的 XML 行展开） */
  | { ok: true; form: 'xml'; kv: KvEntry[]; xmlText: string }
  | { ok: true; form: 'txn'; kv: KvEntry[] }
  | { ok: false }

const MARKER_L = 'FwEventManager:message to process: :>>L'
const MARKER_T = 'FwEventManager:message to process: :>>T'

const strip = (s: string): string => s.trim()

/** 只剥首尾一对引号（值内部引号一律不动；转义引号 \" 已在扫描层去反斜杠） */
function trimQuotes(s: string): string {
  const t = strip(s)
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1)
  return t
}

/** 按第一个空格切一次（不是所有空格——值内含空格会被 split 切坏，附录 A §七-2） */
function partitionAtFirstSpace(s: string): { head: string; tail: string } {
  const i = s.indexOf(' ')
  if (i < 0) return { head: s, tail: '' }
  return { head: s.slice(0, i), tail: strip(s.slice(i + 1)) }
}

function allIndexOf(s: string, ch: string): number[] {
  const out: number[] = []
  for (let i = s.indexOf(ch); i >= 0; i = s.indexOf(ch, i + 1)) out.push(i)
  return out
}

/** 计数切块（附录 A 2.2）：{ +1 / } -1 引号内不计数，每次归 0 收一段（带左右大括号） */
function cutBlocks(text: string): string[] {
  const blocks: string[] = []
  let depth = 0
  let start = -1
  let inQuote = false
  let esc = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (esc) {
      esc = false
      continue
    }
    if (c === '\\') {
      esc = true
      continue
    }
    if (c === '"') {
      inQuote = !inQuote
      continue
    }
    if (inQuote) continue
    if (c === '{') {
      if (depth === 0) start = i
      depth += 1
    } else if (c === '}') {
      depth -= 1
      if (depth === 0 && start >= 0) {
        blocks.push(text.slice(start, i + 1))
        start = -1
      }
    }
  }
  return blocks
}

/** 2.1 请求头 KV：等号定位法——Key 从 = 回退到第一个空格；Value 到下一个 = 的 Key 起点 */
function headerKv(header: string): KvEntry[] {
  const eqs = allIndexOf(header, '=')
  const out: KvEntry[] = []
  for (let n = 0; n < eqs.length; n++) {
    const p = eqs[n] ?? 0
    const j = header.lastIndexOf(' ', p)
    const keyStart = j < 0 ? 0 : j + 1
    const key = trimQuotes(header.slice(keyStart, p))
    if (!key) continue // 兜底④：key = value 等号前留空格 → 跳过该对
    let valEnd = header.length
    const nextEq = eqs[n + 1]
    if (nextEq !== undefined) {
      const j2 = header.lastIndexOf(' ', nextEq)
      valEnd = j2 < 0 ? 0 : j2 + 1
    }
    out.push({ key, value: trimQuotes(strip(header.slice(p + 1, valEnd))) })
  }
  return out
}

/** 取「块内部」第二段（class=ASSOC 两块形态的取值路） */
function tailValue(piece: string): string {
  const t = strip(piece.replace(/^\{/, '').replace(/\}$/, ''))
  return trimQuotes(partitionAtFirstSpace(t).tail)
}

/** 2.3 单块取 KV：甲=普通键值块按第一个空格切；乙=class=ASSOC 形态声明块（必须恰切 2 块） */
function blockKv(block: string): { entry: KvEntry; isForm: boolean } | null {
  const body = strip(block.replace(/^\{/, '').replace(/\}$/, ''))
  if (body.startsWith('class=ASSOC')) {
    const rest = strip(body.slice('class=ASSOC'.length))
    const sub = cutBlocks(rest)
    if (sub.length !== 2) return null // 兜底③：不是 2 块 ⇒ 整条不解析
    const key = tailValue(sub[0] ?? '')
    const value = tailValue(sub[1] ?? '')
    return { entry: { key, value }, isForm: true }
  }
  const { head, tail } = partitionAtFirstSpace(body)
  return { entry: { key: trimQuotes(head), value: trimQuotes(tail) }, isForm: false }
}

/** Rule 块 三步（剥壳 → 切 KV 合成 → XMLDATA 探测） */
function parseRule(body: string): FirstLineParseResult {
  // 第一步：砍前缀（含尾随空格）→ 砍方法名 → 定位 attributes={ → 计数找结尾 → 摘段
  const p = body.indexOf(MARKER_L + ' ')
  if (p < 0) {
    // 标志串后可能无空格（行尾即止）——回退不带空格匹配
    const q = body.indexOf(MARKER_L)
    if (q < 0) return { ok: false }
    return continueRule(body.slice(q + MARKER_L.length))
  }
  return continueRule(body.slice(p + MARKER_L.length + 1))
}

function continueRule(s: string): FirstLineParseResult {
  // 1.2 砍方法名：第一个空格之前的 token
  const q = s.indexOf(' ')
  if (q < 0) return { ok: false }
  const rest = s.slice(q + 1)
  // 1.3 定位 attributes={
  const a = rest.indexOf('attributes={')
  if (a < 0) return { ok: false } // 兜底①
  const braceStart = a + 'attributes='.length
  // 1.4 计数找结尾（引号内不计数）
  let depth = 0
  let inQuote = false
  let esc = false
  let braceEnd = -1
  for (let i = braceStart; i < rest.length; i++) {
    const c = rest[i]
    if (esc) {
      esc = false
      continue
    }
    if (c === '\\') {
      esc = true
      continue
    }
    if (c === '"') {
      inQuote = !inQuote
      continue
    }
    if (inQuote) continue
    if (c === '{') depth += 1
    else if (c === '}') {
      depth -= 1
      if (depth === 0) {
        braceEnd = i
        break
      }
    }
  }
  if (braceEnd < 0) return { ok: false } // 兜底②：扫到串尾计数没归 0

  // 第二步：请求头等号定位法 + attributes 内部切块，合成同一集合
  const attrsData = rest.slice(braceStart, braceEnd + 1)
  const header = strip(rest.slice(0, a) + rest.slice(braceEnd + 1))
  const kv: KvEntry[] = headerKv(header)
  const inner = attrsData.slice(1, -1)
  for (const block of cutBlocks(inner)) {
    const r = blockKv(block)
    if (!r) return { ok: false } // 兜底③冒泡
    kv.push(r.entry)
  }

  // 第三步：XMLDATA 探测（XML 形态才有这一对；解析交 compare 层按标签行展开）
  const xml = kv.find((e) => e.key === 'XMLDATA')
  if (xml) return { ok: true, form: 'xml', kv, xmlText: xml.value }
  return { ok: true, form: 'kv', kv }
}

/** TXN 块（附录 A §四）：砍到 :>>T 后取第一个 token = TxnName，以 ruleName 键入集合 */
function parseTxn(body: string): FirstLineParseResult {
  const p = body.indexOf(MARKER_T)
  if (p < 0) return { ok: false }
  const s = strip(body.slice(p + MARKER_T.length))
  const sp = s.indexOf(' ')
  const txnName = sp < 0 ? s : s.slice(0, sp)
  if (!txnName) return { ok: false } // 兜底⑧：取不到 ⇒ RULENAME 留空（整条失败态）
  return { ok: true, form: 'txn', kv: [{ key: 'ruleName', value: txnName }] }
}

/** 入口：按标志串分流（首行判定只认标志串自己——日志原文没有行标识字段，doc 02 §4.2） */
export function parseFirstLine(raw: string): FirstLineParseResult {
  const hasT = raw.includes(MARKER_T)
  const hasL = raw.includes(MARKER_L)
  // 同行双标志按先出现者分流（正常只会有其一）
  if (hasT && (!hasL || raw.indexOf(MARKER_T) < raw.indexOf(MARKER_L))) return parseTxn(raw)
  if (hasL) return parseRule(raw)
  return { ok: false }
}
