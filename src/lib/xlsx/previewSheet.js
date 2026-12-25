export const PREVIEW_SHEET_ROW_LIMIT = 200;
export const PREVIEW_SHEET_COL_LIMIT = 40;

/**
 * @param {number} index
 */
export function spreadsheetColumnLabel(index) {
  let value = index + 1;
  let label = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    value = Math.floor((value - 1) / 26);
  }
  return label;
}

/**
 * @param {unknown} cell
 */
export function spreadsheetCellText(cell) {
  if (cell == null) return '';
  if (typeof cell !== 'object') return String(cell);
  const record = /** @type {{ m?: unknown, v?: unknown }} */ (cell);
  if (record.m != null && String(record.m) !== '') return String(record.m);
  if (record.v != null && String(record.v) !== '') return String(record.v);
  return '';
}

/**
 * @param {import('@fortune-sheet/core').Sheet | null | undefined} sheet
 */
export function buildSpreadsheetPreviewGrid(sheet) {
  /** @type {Map<string, string>} */
  const values = new Map();
  let maxRow = -1;
  let maxCol = -1;

  for (const entry of sheet?.celldata ?? []) {
    const row = Number(entry?.r);
    const col = Number(entry?.c);
    if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) continue;
    const text = spreadsheetCellText(entry.v);
    if (!text) continue;
    values.set(`${row}:${col}`, text);
    if (row > maxRow) maxRow = row;
    if (col > maxCol) maxCol = col;
  }

  const rowCount = Math.min(Math.max(maxRow + 1, 0), PREVIEW_SHEET_ROW_LIMIT);
  const colCount = Math.min(Math.max(maxCol + 1, 0), PREVIEW_SHEET_COL_LIMIT);
  /** @type {string[][]} */
  const rows = [];
  for (let row = 0; row < rowCount; row += 1) {
    const cells = [];
    for (let col = 0; col < colCount; col += 1) {
      cells.push(values.get(`${row}:${col}`) || '');
    }
    rows.push(cells);
  }

  return {
    rows,
    colCount,
    truncated: maxRow + 1 > PREVIEW_SHEET_ROW_LIMIT || maxCol + 1 > PREVIEW_SHEET_COL_LIMIT,
  };
}
