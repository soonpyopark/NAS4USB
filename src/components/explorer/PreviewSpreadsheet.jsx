import { useEffect, useMemo, useState } from 'react';
import {
  buildSpreadsheetPreviewGrid,
  spreadsheetColumnLabel,
} from '../../lib/xlsx/previewSheet.js';

/**
 * @param {{
 *   sheets: import('@fortune-sheet/core').Sheet[],
 * }} props
 */
export default function PreviewSpreadsheet({ sheets }) {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [sheets]);

  const sheet = sheets[activeIndex] || sheets[0] || null;
  const grid = useMemo(() => buildSpreadsheetPreviewGrid(sheet), [sheet]);

  return (
    <div className="file-preview-pane__sheet">
      {sheets.length > 1 ? (
        <div className="file-preview-pane__sheet-tabs" role="tablist" aria-label="시트">
          {sheets.map((item, index) => (
            <button
              key={item.id || `${item.name}-${index}`}
              type="button"
              role="tab"
              aria-selected={index === activeIndex}
              className={`file-preview-pane__sheet-tab${index === activeIndex ? ' is-active' : ''}`}
              onClick={() => setActiveIndex(index)}
            >
              {item.name || `시트 ${index + 1}`}
            </button>
          ))}
        </div>
      ) : null}
      {grid.rows.length === 0 ? (
        <p className="file-preview-pane__sheet-empty">(빈 시트)</p>
      ) : (
        <div className="file-preview-pane__sheet-scroll">
          <table className="file-preview-pane__sheet-table">
            <thead>
              <tr>
                <th className="file-preview-pane__sheet-corner" />
                {Array.from({ length: grid.colCount }, (_, col) => (
                  <th key={col}>{spreadsheetColumnLabel(col)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.rows.map((cells, row) => (
                <tr key={row}>
                  <th>{row + 1}</th>
                  {cells.map((text, col) => (
                    <td key={col}>{text}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {grid.truncated ? (
        <p className="file-preview-pane__caption">앞부분만 표시합니다. 전체를 보려면 여세요.</p>
      ) : null}
    </div>
  );
}
