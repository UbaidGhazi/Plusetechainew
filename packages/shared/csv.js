// CSV for lead and usage exports. Quotes every cell, and neutralises cells that a spreadsheet
// would run as a formula (=, +, -, @, tab, CR) by prefixing a single quote.

const FORMULA_START = /^[=+\-@\t\r]/

function cell(value) {
  if (value == null) return '""'
  let s = String(value)
  if (FORMULA_START.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

/** columns: [[header, (row) => value], ...] */
export function toCsv(rows, columns) {
  const lines = [columns.map(([header]) => cell(header)).join(',')]
  for (const row of rows) lines.push(columns.map(([, get]) => cell(get(row))).join(','))
  return lines.join('\r\n') + '\r\n'
}
