import { downloadBlob } from '@/shared/utils/download'

/**
 * Excel 导出 util（模块 3 · 性能报告复刻件，D5 定稿 2026-12-15：模块内自持、不动 rule-searching）：
 * exceljs 懒加载（与 RuleSearchView 同口径）——列声明式 {header, value(row)}，行=调用方已加载数据；
 * doc 01 §4.6「导出展开全部 Locked/Called」由调用方在 columns 里声明全部动态列即可，util 不感知。
 */
export interface ExcelColumn<T> {
  /** 列头（已翻译文案） */
  header: string
  /** 单元格取值（字符串原样、数字原样——耗时列由调用方定单位） */
  value: (row: T) => string | number
}

export async function exportRowsToExcel<T>(opts: {
  sheetName: string
  columns: ExcelColumn<T>[]
  rows: readonly T[]
  /** 下载文件名（无扩展名） */
  fileName: string
}): Promise<void> {
  const ExcelJS = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(opts.sheetName)
  ws.columns = opts.columns.map((c) => ({ header: c.header, key: c.header }))
  for (const row of opts.rows) {
    ws.addRow(opts.columns.map((c) => c.value(row)))
  }
  const buf = await wb.xlsx.writeBuffer()
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${opts.fileName}.xlsx`)
}
