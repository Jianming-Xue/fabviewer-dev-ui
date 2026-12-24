import { ref, shallowRef, watch } from 'vue'

/** FvTable pageContent 合成形态（组件契约：totalPage=拉尽判定唯一源） */
export interface CursorPageContent {
  total: number
  totalPage: number
  pageIndex: number
  pageSize: number
}

export interface CursorBatch<Row> {
  contents: Row[]
  cursor: string
}

/**
 * 游标逐批 → FvTable infinite 适配（模块 1 功能 1/2 共用；2026-12-16）。
 * 公式与 perf ServerRuleReportView 先例同款（D4）：每次「翻页」= 上一次 `cursor` 原样回传拉下一批，
 * `data` 传「刚取回的批」（组件内部按 rowKey 累积），`pageContent` 合成
 * `totalPage = cursorNext ? pageIndex+1 : pageIndex`——拉尽判定即 cursor 空。
 * **失败回滚（perf 先例缺此步）**：`infiniteHasMore = pageIndex < totalPage`，失败若不回滚 pageIndex，
 * 回退前 `pi(N+1) < totalPage(N+1)` 恒假——拉尽判定把触底/手动重试门挡死；本适配 catch 里
 * `pageIndex -= 1` 回退 + cursor 不动（只在成功分支写）+ loadError 置位；
 * 「点击重试」（doc 01 §3.1）= `pageIndex += 1` 走 watch 链用未推进 cursor 重拉同一批。
 * epoch 串行化：新 Search 作废旧在途回包（竞态窗口旧批不得落新表）。
 */
export function useCursorTable<Row>(
  fetchBatch: (cursor: string) => Promise<CursorBatch<Row>>,
  /** singleShot()=true 的那次查询只取一批即拉尽（功能 2 快速检索：结果只输出第一行 §3.6） */
  opts?: { singleShot?: () => boolean },
) {
  /** 刚取回的一批（喂 FvTable :data；组件内部累积显示） */
  const batchRows = shallowRef<Row[]>([])
  /** 已加载全部行的累积（Export 范围=当前已加载的全部行，doc 01 §4.1） */
  const accumulated = shallowRef<Row[]>([])
  const cursorNext = ref('')
  const pageIndex = ref(1)
  const pageContent = ref<CursorPageContent | null>(null)
  const loading = ref(false)
  const loadError = ref('')
  /** cursor 取完（拉尽）——「搜索完毕」判定 */
  const searchDone = ref(false)
  let epoch = 0
  /** 回滚写页号时吞掉一次 watch（回滚不得再触发加载） */
  let suppressLoad = false

  async function loadBatch(pi: number): Promise<void> {
    if (loading.value || pi < 1) return
    const cursor = pi === 1 ? '' : cursorNext.value
    if (pi > 1 && !cursor) return
    const my = ++epoch
    loading.value = true
    loadError.value = ''
    try {
      const resp = await fetchBatch(cursor)
      if (my !== epoch) return
      const singleShot = pi === 1 && (opts?.singleShot?.() ?? false)
      const nextCursor = singleShot ? '' : resp.cursor
      batchRows.value = resp.contents
      cursorNext.value = nextCursor
      accumulated.value = pi === 1 ? resp.contents : [...accumulated.value, ...resp.contents]
      pageContent.value = {
        total: accumulated.value.length,
        totalPage: nextCursor ? pi + 1 : pi,
        pageIndex: pi,
        pageSize: resp.contents.length,
      }
      searchDone.value = nextCursor === ''
    } catch (e) {
      if (my !== epoch) return
      if (pi > 1) {
        suppressLoad = true
        pageIndex.value = pi - 1 // 恢复 infiniteHasMore；cursor 未推进=重试拉同一批
      }
      loadError.value = (e as Error)?.message || ''
    } finally {
      if (my === epoch) loading.value = false
    }
  }

  /** 触底/重试统一走页号 watch（FvTable v-model 回流与 retry 写入都汇到此） */
  watch(pageIndex, (pi) => {
    if (suppressLoad) {
      suppressLoad = false
      return
    }
    void loadBatch(pi)
  })

  /** 新查询：清累积回第 1 页（选中清空由调用方处理——FvTable replace 分支多选保留，doc 要求一律清） */
  function search(): void {
    epoch++
    cursorNext.value = ''
    batchRows.value = []
    accumulated.value = []
    pageContent.value = null
    searchDone.value = false
    loadError.value = ''
    if (pageIndex.value === 1) void loadBatch(1)
    else pageIndex.value = 1 // watch 链触发 loadBatch(1)
  }

  /** 「加载失败 · 点击重试」：首批失败直拉；续批失败页号已回退，+1 复走 watch 链重拉同一批 */
  function retry(): void {
    if (pageContent.value === null) void loadBatch(1)
    else pageIndex.value += 1
  }

  return { batchRows, accumulated, cursorNext, pageIndex, pageContent, loading, loadError, searchDone, search, retry }
}
