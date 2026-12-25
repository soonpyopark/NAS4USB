import { useLayoutEffect, useRef, useState } from 'react';
import { useTouchUi } from '../../hooks/useTouchUi.js';
import ContextMenu from './ContextMenu.jsx';

export default function FileExplorerToolbar({
  syncedMenuItems = [],
  hasSelection,
  canRename = false,
  hasClipboard,
  onNavigateUp,
  onRefresh,
  onCreateFolder,
  onCreateFile,
  onUploadClick,
  onCopy,
  onCut,
  onMove,
  onPaste,
  onDelete,
  onPermanentDelete,
  onRename,
  onDuplicate,
  onSelectAll,
  onClearSelection,
  onProperties,
  canShowProperties = false,
  onImportOnenote,
  importingOnenote = false,
  onClearExternalCaches,
  clearingExternalCaches = false,
  onClearFolderBackups,
  clearingFolderBackups = false,
  isInTrashView = false,
  isInFavoritesView = false,
  onEmptyTrash,
  onRestore,
  isAdminLoggedIn = true,
  canWrite = true,
  canEmptyTrash = true,
  showTrashDelete = true,
}) {
  const touchUi = useTouchUi();
  const [moreMenu, setMoreMenu] = useState(/** @type {null | { x: number, y: number }} */ (null));
  const toolbarRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const measureRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const moreRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const [hiddenActionIds, setHiddenActionIds] = useState(/** @type {string[]} */ ([]));
  const showWriteActions = canWrite && !isInTrashView && !isInFavoritesView;
  const showTrashAdminActions = canWrite && isInTrashView;
  const showDeleteAction =
    (showWriteActions || showTrashAdminActions) && !isInFavoritesView;

  const desktopOverflowItems = [];
  if (showWriteActions) {
    desktopOverflowItems.push(
      { id: 'cut', label: '잘라내기', disabled: !hasSelection, onClick: onCut },
      { id: 'move', label: '이동', disabled: !hasSelection, onClick: onMove },
      { id: 'rename', label: '이름 변경', disabled: !canRename, onClick: onRename },
      { id: 'duplicate', label: '복제', disabled: !canRename, onClick: onDuplicate },
    );
  }
  if (showDeleteAction) {
    desktopOverflowItems.push({
      id: 'delete-permanent',
      label: '삭제(영구)',
      danger: true,
      disabled: !hasSelection,
      onClick: onPermanentDelete ?? onDelete,
    });
  }
  desktopOverflowItems.push(
    { id: 'select-all', label: '전체 선택', onClick: onSelectAll },
    { id: 'clear-selection', label: '선택 해제', disabled: !hasSelection, onClick: onClearSelection },
    { id: 'properties', label: '속성', disabled: !canShowProperties, onClick: onProperties },
  );
  if (showWriteActions && onImportOnenote) {
    desktopOverflowItems.push(
      { id: 'onenote-sep', type: 'separator', label: '' },
      {
        id: 'onenote',
        label: importingOnenote ? '가져오는 중…' : '원노트 가져오기',
        disabled: importingOnenote,
        onClick: onImportOnenote,
      },
    );
  }
  if (onClearExternalCaches) {
    desktopOverflowItems.push({
      id: 'clear-external-caches',
      label: clearingExternalCaches ? '정리 중…' : '캐시 정리',
      danger: true,
      disabled: clearingExternalCaches,
      onClick: onClearExternalCaches,
    });
  }
  if (showWriteActions && onClearFolderBackups) {
    desktopOverflowItems.push({
      id: 'clear-backups',
      label: clearingFolderBackups ? '제거 중…' : '백업 일괄 제거',
      danger: true,
      disabled: clearingFolderBackups,
      onClick: onClearFolderBackups,
    });
  }
  const desktopActions = [
    { id: 'up', kind: 'button', label: '상위', title: '상위 폴더', keep: true, onClick: onNavigateUp },
    { id: 'refresh', kind: 'button', label: '새로고침', title: 'F5', keep: true, onClick: onRefresh },
  ];
  if (showWriteActions) {
    desktopActions.push(
      { id: 'write-sep', kind: 'separator' },
      { id: 'new-folder', kind: 'button', label: '새 폴더', onClick: onCreateFolder },
      { id: 'new-file', kind: 'button', label: '새 파일', onClick: onCreateFile },
      { id: 'upload', kind: 'button', label: '업로드', onClick: onUploadClick },
      { id: 'edit-sep', kind: 'separator' },
      { id: 'copy', kind: 'button', label: '복사', disabled: !hasSelection, onClick: onCopy },
      { id: 'paste', kind: 'button', label: '붙여넣기', disabled: !hasClipboard, onClick: onPaste },
    );
  }
  if (showTrashAdminActions) {
    desktopActions.push(
      { id: 'trash-sep', kind: 'separator' },
      {
        id: 'restore',
        kind: 'button',
        label: '복원',
        disabled: !hasSelection,
        className: 'font-medium text-nas-accent',
        onClick: onRestore,
      },
    );
    if (canEmptyTrash) {
      desktopActions.push({
        id: 'empty-trash',
        kind: 'button',
        label: '휴지통 비우기',
        className: 'text-red-600',
        onClick: onEmptyTrash,
      });
    }
  }
  if (showDeleteAction && showTrashDelete && !isInTrashView) {
    desktopActions.push({
      id: 'delete',
      kind: 'button',
      label: '삭제(휴지통)',
      disabled: !hasSelection,
      className: 'text-red-600',
      onClick: onDelete,
    });
  }

  const propertiesIndex = syncedMenuItems.findIndex((item) => item.id === 'properties');
  const menuItemsThroughProperties =
    propertiesIndex >= 0 ? syncedMenuItems.slice(0, propertiesIndex + 1) : syncedMenuItems;
  const syncedLabels = new Set(
    menuItemsThroughProperties.map((item) => item.label).filter(Boolean),
  );
  const folderActionItems = desktopOverflowItems.filter(
    (item) => item.id === 'onenote' || item.id === 'clear-external-caches' || item.id === 'clear-backups',
  );
  const selectionMenuItems = touchUi
    ? []
    : desktopOverflowItems.filter((item) => item.id === 'select-all' || item.id === 'clear-selection');
  const menuItemsAfterProperties = [
    ...selectionMenuItems,
    ...(selectionMenuItems.length && folderActionItems.length
      ? [{ id: 'folder-actions-sep', type: 'separator', label: '' }]
      : []),
    ...folderActionItems,
  ];
  const hiddenActionSet = new Set(hiddenActionIds);
  const hiddenMenuItems = desktopActions
    .filter((action) => action.kind === 'button' && hiddenActionSet.has(action.id))
    .filter((action) => !action.disabled)
    .filter((action) => !syncedLabels.has(action.label))
    .map((action) => ({
      id: `hidden-${action.id}`,
      label: action.label,
      disabled: Boolean(action.disabled),
      danger: action.id === 'delete' || action.id === 'empty-trash',
      onClick: action.onClick,
    }));
  const syncedMenu = menuItemsAfterProperties.length
    ? [
        ...menuItemsThroughProperties,
        { id: 'after-properties-sep', type: 'separator', label: '' },
        ...menuItemsAfterProperties,
      ]
    : menuItemsThroughProperties;
  const desktopMenuItems = hiddenMenuItems.length
    ? [...hiddenMenuItems, { id: 'hidden-sep', type: 'separator', label: '' }, ...syncedMenu]
    : syncedMenu;
  const touchMenuItems = syncedMenu;

  useLayoutEffect(() => {
    if (touchUi) return undefined;
    const toolbar = toolbarRef.current;
    const measure = measureRef.current;
    const more = moreRef.current;
    if (!toolbar || !measure || !more) return undefined;

    const fit = () => {
      const style = getComputedStyle(toolbar);
      const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const available = toolbar.clientWidth - padding - more.offsetWidth - 4;
      const widths = new Map();
      for (const node of measure.querySelectorAll('[data-toolbar-measure]')) {
        widths.set(node.getAttribute('data-toolbar-measure'), node.getBoundingClientRect().width);
      }
      const gap = 4;
      const widthOf = (ids) => {
        let total = 0;
        ids.forEach((id, index) => {
          total += widths.get(id) || 0;
          if (index > 0) total += gap;
        });
        return total;
      };
      const visibleIds = () => {
        const hidden = new Set();
        const shown = () => desktopActions
          .filter((action) => !hidden.has(action.id))
          .filter((action, index, list) => {
            if (action.kind !== 'separator') return true;
            const before = list.slice(0, index).some((item) => item.kind === 'button');
            const after = list.slice(index + 1).some((item) => item.kind === 'button');
            return before && after;
          })
          .map((action) => action.id);
        const hideRightmost = (predicate) => {
          for (let index = desktopActions.length - 1; index >= 0; index -= 1) {
            const action = desktopActions[index];
            if (action.kind !== 'button' || hidden.has(action.id) || !predicate(action)) continue;
            hidden.add(action.id);
            return true;
          }
          return false;
        };
        while (widthOf(shown()) > available && hideRightmost((action) => !action.keep)) {
          // hide lower-priority actions from the right
        }
        while (widthOf(shown()) > available && hideRightmost((action) => action.id !== 'up')) {
          // keep 상위 if anything must remain
        }
        return [...hidden];
      };
      const nextHidden = visibleIds();
      setHiddenActionIds((current) => (
        current.length === nextHidden.length && current.every((id, index) => id === nextHidden[index])
          ? current
          : nextHidden
      ));
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [
    touchUi,
    showWriteActions,
    showTrashAdminActions,
    showDeleteAction,
    showTrashDelete,
    isInTrashView,
    canEmptyTrash,
    hasSelection,
    hasClipboard,
  ]);

  if (touchUi) {
    return (
      <div className="file-explorer-toolbar file-explorer-toolbar--touch">
        <button type="button" className="nas-btn-ghost" onClick={onRefresh} title="F5">
          새로고침
        </button>
        {showWriteActions ? (
          <>
            <button type="button" className="nas-btn-ghost" onClick={onCreateFolder}>
              새 폴더
            </button>
            <button type="button" className="nas-btn-ghost" onClick={onCreateFile}>
              새 파일
            </button>
            <button type="button" className="nas-btn-ghost" onClick={onUploadClick}>
              업로드
            </button>
          </>
        ) : null}
        <button
          type="button"
          data-menu-trigger="more"
          className={`nas-btn-ghost file-explorer-toolbar__more${moreMenu ? ' is-open' : ''}`}
          title="더보기"
          aria-label="더보기"
          aria-haspopup="menu"
          aria-expanded={Boolean(moreMenu)}
          onClick={(event) => {
            if (moreMenu) {
              setMoreMenu(null);
              return;
            }
            const rect = event.currentTarget.getBoundingClientRect();
            setMoreMenu({ x: rect.right, y: rect.bottom + 4 });
          }}
        >
          ⋯
        </button>
        {moreMenu ? (
          <ContextMenu
            x={moreMenu.x}
            y={moreMenu.y}
            items={touchMenuItems}
            onClose={() => setMoreMenu(null)}
          />
        ) : null}
      </div>
    );
  }

  const renderDesktopAction = (action, measuring = false) => {
    if (action.kind === 'separator') {
      return (
        <span
          key={action.id}
          data-toolbar-measure={measuring ? action.id : undefined}
          className="mx-1 h-4 w-px bg-nas-border"
        />
      );
    }
    return (
      <button
        key={action.id}
        type="button"
        data-toolbar-measure={measuring ? action.id : undefined}
        className={`nas-btn-ghost${action.className ? ` ${action.className}` : ''}`}
        disabled={action.disabled}
        title={action.title}
        tabIndex={measuring ? -1 : undefined}
        onClick={measuring ? undefined : action.onClick}
      >
        {action.label}
      </button>
    );
  };

  const visibleDesktopActions = desktopActions.filter((action, index, list) => {
    if (hiddenActionSet.has(action.id)) return false;
    if (action.kind !== 'separator') return true;
    const before = list.slice(0, index).some((item) => item.kind === 'button' && !hiddenActionSet.has(item.id));
    const after = list.slice(index + 1).some((item) => item.kind === 'button' && !hiddenActionSet.has(item.id));
    return before && after;
  });

  return (
    <div
      ref={toolbarRef}
      className="file-explorer-toolbar relative flex flex-wrap items-start gap-1 border-b border-nas-border px-4 py-2 [&_.nas-btn-ghost]:shrink-0 [&_.nas-btn-ghost]:whitespace-nowrap"
    >
      <div
        ref={measureRef}
        className="file-explorer-toolbar__measure"
        aria-hidden="true"
      >
        {desktopActions.map((action) => renderDesktopAction(action, true))}
      </div>
      <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 overflow-hidden">
        {visibleDesktopActions.map((action) => renderDesktopAction(action))}
      </div>
      <button
        ref={moreRef}
        type="button"
        data-menu-trigger="more"
        className={`nas-btn-ghost file-explorer-toolbar__more ml-auto${moreMenu ? ' is-open' : ''}`}
        title="더보기"
        aria-label="더보기"
        aria-haspopup="menu"
        aria-expanded={Boolean(moreMenu)}
        onClick={(event) => {
          if (moreMenu) {
            setMoreMenu(null);
            return;
          }
          const rect = event.currentTarget.getBoundingClientRect();
          setMoreMenu({ x: rect.right, y: rect.bottom + 4 });
        }}
      >
        ⋯
      </button>
      {moreMenu ? (
        <ContextMenu
          x={moreMenu.x}
          y={moreMenu.y}
          items={desktopMenuItems}
          onClose={() => setMoreMenu(null)}
        />
      ) : null}
    </div>
  );
}
