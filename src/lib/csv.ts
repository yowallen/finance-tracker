function csvCell(value: string | number): string {
  const text = String(value)
  if (/[",\n\r]/.test(text)) return `"${text.replaceAll('"', '""')}"`
  return text
}

/** UTF-8 CSV with a BOM so Excel keeps the peso sign and quoted commas. */
export function toCsv(rows: Array<Array<string | number>>): string {
  const body = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
  return `\uFEFF${body}`
}
