import { useEffect, useRef } from 'react';
import { useTouchUi } from '../../hooks/useTouchUi.js';

const LONG_PRESS_MS = 480;
const LONG_PRESS_MOVE_PX = 10;

/**
 * File name that opens rename on double-click, or on a long touch press.
 *
 * @param {{
 *   name: string,
 *   enabled?: boolean,
 *   onRename?: () => void,
 *   className?: string,
 *   title?: string,
 * }} props
 */
export default function RenamableFileTitle({
  name,
  enabled = false,
  onRename,
  className = '',
  title,
}) {
  const touchUi = useTouchUi();
  const holdRef = useRef(
    /** @type {{ timer: ReturnType<typeof setTimeout>, x: number, y: number } | null} */ (null),
  );
  const longPressFiredRef = useRef(false);
  const canRename = Boolean(enabled && typeof onRename === 'function');

  const clearHold = () => {
    if (holdRef.current?.timer) clearTimeout(holdRef.current.timer);
    holdRef.current = null;
  };

  useEffect(() => () => clearHold(), []);

  const requestRename = () => {
    if (!canRename) return;
    onRename();
  };

  return (
    <span
      className={`renamable-file-title${canRename ? ' renamable-file-title--enabled' : ''}${
        className ? ` ${className}` : ''
      }`}
      title={
        canRename
          ? `${title || name} — 두 번 클릭하거나 길게 눌러 이름 변경`
          : title || name
      }
      onDoubleClick={(event) => {
        if (!canRename) return;
        event.preventDefault();
        event.stopPropagation();
        requestRename();
      }}
      onContextMenu={(event) => {
        if (!longPressFiredRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        longPressFiredRef.current = false;
      }}
      onPointerDown={(event) => {
        if (!canRename) return;
        if (event.pointerType === 'mouse' || event.button !== 0) return;
        if (!touchUi && event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
        clearHold();
        const { clientX, clientY } = event;
        holdRef.current = {
          x: clientX,
          y: clientY,
          timer: setTimeout(() => {
            holdRef.current = null;
            longPressFiredRef.current = true;
            requestRename();
          }, LONG_PRESS_MS),
        };
      }}
      onPointerMove={(event) => {
        const hold = holdRef.current;
        if (!hold) return;
        if (Math.hypot(event.clientX - hold.x, event.clientY - hold.y) < LONG_PRESS_MOVE_PX) return;
        clearHold();
      }}
      onPointerUp={clearHold}
      onPointerCancel={clearHold}
    >
      {name}
    </span>
  );
}
