import { detectTouchUi } from '../../hooks/useTouchUi.js';

/**
 * Keep the TipTap caret above the iPadOS Safari keyboard + accessory strip.
 * We cannot hide the system AutoFill / B·I·U bar from the web; this only
 * reserves scroll room and scrolls the caret into the visible viewport.
 *
 * @param {{
 *   scrollEl: HTMLElement | null,
 *   editor: import('@tiptap/core').Editor | null,
 *   enabled?: boolean,
 * }} options
 * @returns {() => void}
 */
export function bindTiptapIosKeyboardInset({ scrollEl, editor, enabled = true }) {
  if (!enabled || !scrollEl || typeof window === 'undefined') return () => {};
  if (!detectTouchUi()) return () => {};
  const vv = window.visualViewport;
  if (!vv) return () => {};

  let frame = 0;

  const keyboardInsetPx = () => {
    // layout viewport minus visible area (keyboard + accessory + browser chrome)
    const inset = Math.round(window.innerHeight - vv.height - vv.offsetTop);
    return Math.max(0, inset);
  };

  const scrollCaretIntoView = () => {
    if (!editor?.view || editor.isDestroyed) return;
    try {
      const { from } = editor.state.selection;
      const start = editor.view.coordsAtPos(from);
      const end = editor.view.coordsAtPos(from);
      const caretBottom = Math.max(start.bottom, end.bottom);
      const visibleBottom = vv.offsetTop + vv.height - 12;
      if (caretBottom <= visibleBottom) return;
      scrollEl.scrollTop += caretBottom - visibleBottom;
    } catch {
      // coordsAtPos can throw on empty / weird selections
    }
  };

  const apply = () => {
    frame = 0;
    const inset = keyboardInsetPx();
    // Ignore tiny chrome differences; only pad when a keyboard-sized overlay appears.
    const pad = inset > 80 ? inset : 0;
    if (pad) {
      scrollEl.style.setProperty('--tiptap-keyboard-inset', `${pad}px`);
      scrollEl.classList.add('tiptap-editor-shell__scroll--keyboard');
    } else {
      scrollEl.style.removeProperty('--tiptap-keyboard-inset');
      scrollEl.classList.remove('tiptap-editor-shell__scroll--keyboard');
    }
    if (pad && editor?.view?.hasFocus?.()) {
      scrollCaretIntoView();
    }
  };

  const schedule = () => {
    if (frame) return;
    frame = window.requestAnimationFrame(apply);
  };

  vv.addEventListener('resize', schedule);
  vv.addEventListener('scroll', schedule);
  window.addEventListener('focusin', schedule);
  editor?.on?.('selectionUpdate', schedule);
  apply();

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    vv.removeEventListener('resize', schedule);
    vv.removeEventListener('scroll', schedule);
    window.removeEventListener('focusin', schedule);
    editor?.off?.('selectionUpdate', schedule);
    scrollEl.style.removeProperty('--tiptap-keyboard-inset');
    scrollEl.classList.remove('tiptap-editor-shell__scroll--keyboard');
  };
}
