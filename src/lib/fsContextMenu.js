import { entryExtensionOf } from './filePassword/secPaths.js';
import { isHtmlExtension, isImageExtension, isPdfExtension } from './media/mediaTypes.js';
import { isTrashPath } from './trashPaths.js';
import { isExternalContentPath, isExternalMountRoot } from './externalFoldersUi.js';
import { isExternalFolderContainerPath } from '../../shared/externalFolders.js';
import { getParentPath } from './fsPaths.js';

const MENU_SHORTCUT = {
  copy: 'Ctrl+C',
  cut: 'Ctrl+X',
  paste: 'Ctrl+V',
  rename: 'F2',
  delete: 'Delete',
  permanentDelete: 'Shift+Delete',
  refresh: 'F5',
};

/**
 * @param {Array<{ type?: string } | null | undefined>} items
 */
function withMenuSeparators(items) {
  const next = [];
  for (const item of items) {
    if (!item) continue;
    if (item.type === 'separator') {
      if (!next.length || next[next.length - 1].type === 'separator') continue;
    }
    next.push(item);
  }
  if (next[next.length - 1]?.type === 'separator') next.pop();
  return next;
}

/**
 * @param {{ relativePath?: string, isDirectory?: boolean } | null | undefined} entry
 */
function pasteTargetPath(entry) {
  if (!entry?.relativePath) return null;
  return entry.isDirectory ? entry.relativePath : getParentPath(entry.relativePath);
}

/**
 * @param {{ relativePath?: string, isDirectory?: boolean, extension?: string } | null | undefined} entry
 */
function openFileMenuLabel(entry) {
  if (
    isImageExtension(entryExtensionOf(entry)) ||
    isPdfExtension(entryExtensionOf(entry)) ||
    isHtmlExtension(entryExtensionOf(entry))
  ) {
    return '바로 보기';
  }
  return '편집 열기';
}

/**
 * @param {{
 *   entry: { relativePath: string, isDirectory: boolean, extension?: string } | null,
 *   targetCount?: number,
 *   hasClipboard: boolean,
 *   isInTrashView?: boolean,
 *   onOpen: (entry: { relativePath: string, isDirectory: boolean }) => void,
 *   onOpenContainingFolder?: (entry: { relativePath: string, isDirectory: boolean }) => void,
 *   onOpenSystem?: (entry: { relativePath: string, isDirectory: boolean }) => void,
 *   onUpload?: (targetPath: string) => void,
 *   onCopy: () => void,
 *   onCut: () => void,
 *   onMove: () => void,
 *   onPaste: (targetPath: string) => void,
 *   onRename: () => void,
 *   onDuplicate: () => void,
 *   onDelete: () => void,
 *   onRestore?: () => void,
 *   onPermanentDelete?: () => void,
 *   onProperties: () => void,
 *   onDownload?: () => void,
 *   canDownload?: boolean,
 *   onSetPassword?: () => void,
 *   canSetPassword?: boolean,
 *   passwordActionLabel?: string,
 *   onExportHtml?: () => void,
 *   canExportHtml?: boolean,
 *   onExportMarkdown?: () => void,
 *   canExportMarkdown?: boolean,
 *   onExportHwpx?: () => void,
 *   canExportHwpx?: boolean,
 *   onToggleFavorite?: (favorited: boolean) => void,
 *   isFavorite?: boolean,
 *   onSetFolderColor?: (color: string) => void,
 *   folderColor?: string,
 *   canEditOpen?: boolean,
 *   isAdminLoggedIn?: boolean,
 *   canWrite?: boolean,
 * }} options
 */
export function buildEntryContextMenuItems({
  entry,
  targetCount = entry ? 1 : 0,
  hasClipboard,
  isInTrashView = false,
  onOpen,
  onOpenContainingFolder,
  onOpenSystem,
  onUpload,
  onCopy,
  onCut,
  onMove,
  onPaste,
  onRename,
  onDuplicate,
  onDelete,
  onRestore,
  onPermanentDelete,
  onProperties,
  onDownload,
  canDownload = false,
  onSetPassword,
  canSetPassword = false,
  passwordActionLabel = '비밀번호 설정',
  onExportHtml,
  canExportHtml = false,
  onExportMarkdown,
  canExportMarkdown = false,
  onExportHwpx,
  canExportHwpx = false,
  onToggleFavorite,
  isFavorite = false,
  onSetFolderColor,
  folderColor = '',
  canEditOpen = true,
  isAdminLoggedIn = true,
  canWrite = true,
}) {
  const containingFolderItems =
    !entry?.isDirectory && onOpenContainingFolder
      ? [
          {
            id: 'open-folder',
            label: '폴더 열기',
            disabled: !entry,
            onClick: () => entry && onOpenContainingFolder(entry),
          },
        ]
      : [];

  const showTrashMenu = Boolean(entry && isTrashPath(entry.relativePath));

  if (showTrashMenu) {
    if (!canWrite) {
      return [];
    }

    return withMenuSeparators([
      {
        id: 'restore',
        label: '복원',
        disabled: targetCount === 0,
        onClick: () => onRestore?.(),
      },
      { id: 'trash-delete-sep', type: 'separator', label: '' },
      {
        id: 'permanent-delete',
        label: '삭제(영구)',
        shortcut: MENU_SHORTCUT.permanentDelete,
        danger: true,
        disabled: targetCount === 0,
        onClick: () => onPermanentDelete?.(),
      },
      { id: 'trash-properties-sep', type: 'separator', label: '' },
      {
        id: 'properties',
        label: '속성',
        disabled: targetCount !== 1,
        onClick: onProperties,
      },
    ]);
  }

  if (!canWrite) {
    if (entry?.isDirectory) {
      return withMenuSeparators([
        {
          id: 'open',
          label: '폴더 열기',
          disabled: !entry,
          onClick: () => entry && onOpen(entry),
        },
        {
          id: 'open-system',
          label: '시스템으로 열기',
          disabled: !entry || !onOpenSystem,
          onClick: () => entry && onOpenSystem?.(entry),
        },
        { id: 'readonly-folder-sep', type: 'separator', label: '' },
        {
          id: 'properties',
          label: '속성',
          disabled: targetCount !== 1,
          onClick: onProperties,
        },
      ]);
    }

    return withMenuSeparators([
      ...containingFolderItems,
      {
        id: 'open',
        label: openFileMenuLabel(entry),
        disabled: !entry || !canEditOpen,
        onClick: () => entry && onOpen(entry),
      },
      {
        id: 'open-system',
        label: '시스템으로 열기',
        disabled: !entry || entry.isDirectory || !onOpenSystem,
        onClick: () => entry && onOpenSystem?.(entry),
      },
      { id: 'readonly-file-sep', type: 'separator', label: '' },
      onDownload && canDownload
        ? {
            id: 'download',
            label: '다운로드',
            onClick: () => onDownload?.(),
          }
        : null,
      onExportHtml && canExportHtml
        ? {
            id: 'export-html',
            label: 'HTML로 내보내기',
            onClick: () => onExportHtml?.(),
          }
        : null,
      canExportMarkdown && onExportMarkdown
        ? {
            id: 'export-markdown',
            label: 'Markdown으로 내보내기',
            onClick: () => onExportMarkdown?.(),
          }
        : null,
      canExportHwpx && onExportHwpx
        ? {
            id: 'export-hwpx',
            label: 'HWPX로 내보내기',
            onClick: () => onExportHwpx?.(),
          }
        : null,
      { id: 'readonly-properties-sep', type: 'separator', label: '' },
      {
        id: 'properties',
        label: '속성',
        disabled: targetCount !== 1,
        onClick: onProperties,
      },
    ]);
  }

  const pasteTarget = pasteTargetPath(entry);
  const externalMountRoot = entry ? isExternalMountRoot(entry.relativePath) : false;
  const externalContainer = entry ? isExternalFolderContainerPath(entry.relativePath) : false;
  const externalContent = entry ? isExternalContentPath(entry.relativePath) : false;
  const sharedItems = [
    { id: 'edit-sep', type: 'separator', label: '' },
    { id: 'copy', label: '복사', shortcut: MENU_SHORTCUT.copy, disabled: targetCount === 0 || externalMountRoot, onClick: onCopy },
    { id: 'cut', label: '잘라내기', shortcut: MENU_SHORTCUT.cut, disabled: targetCount === 0 || externalMountRoot, onClick: onCut },
    { id: 'move', label: '이동', disabled: targetCount === 0 || externalMountRoot, onClick: onMove },
    {
      id: 'paste',
      label: '붙여넣기',
      shortcut: MENU_SHORTCUT.paste,
      disabled: !hasClipboard || !pasteTarget || externalContainer,
      onClick: () => pasteTarget && onPaste(pasteTarget),
    },
    { id: 'name-sep', type: 'separator', label: '' },
    {
      id: 'rename',
      label: '이름 변경',
      shortcut: MENU_SHORTCUT.rename,
      disabled: targetCount !== 1 || externalMountRoot,
      onClick: onRename,
    },
    {
      id: 'duplicate',
      label: '복제',
      disabled: targetCount !== 1 || externalMountRoot,
      onClick: onDuplicate,
    },
    { id: 'delete-sep', type: 'separator', label: '' },
    // External container/mounts: disconnect in settings only. External contents: permanent delete only.
    ...(externalMountRoot
      ? []
      : externalContent
        ? [
            {
              id: 'permanent-delete',
              label: '삭제(영구)',
              shortcut: MENU_SHORTCUT.permanentDelete,
              danger: true,
              disabled: targetCount === 0,
              onClick: () => onPermanentDelete?.(),
            },
          ]
        : [
            {
              id: 'delete',
              label: '삭제(휴지통)',
              shortcut: MENU_SHORTCUT.delete,
              danger: true,
              disabled: targetCount === 0,
              onClick: onDelete,
            },
            { id: 'permanent-sep', type: 'separator', label: '' },
            {
              id: 'permanent-delete',
              label: '삭제(영구)',
              shortcut: MENU_SHORTCUT.permanentDelete,
              danger: true,
              disabled: targetCount === 0,
              onClick: () => onPermanentDelete?.(),
            },
          ]),
    { id: 'properties-sep', type: 'separator', label: '' },
    ...(onToggleFavorite && isAdminLoggedIn
      ? [
          {
            id: 'favorite',
            label: isFavorite ? '즐겨찾기 해제' : '즐겨찾기 추가',
            disabled: targetCount !== 1 || externalMountRoot,
            onClick: () => onToggleFavorite(!isFavorite),
          },
        ]
      : []),
    ...(entry?.isDirectory && onSetFolderColor
      ? [
          {
            id: 'folder-color',
            type: 'swatches',
            label: '폴더 색',
            value: folderColor,
            disabled: targetCount !== 1 || externalMountRoot || externalContainer,
            onSelect: (color) => onSetFolderColor(color),
          },
        ]
      : []),
    {
      id: 'properties',
      label: '속성',
      disabled: targetCount !== 1,
      onClick: onProperties,
    },
  ];

  if (entry?.isDirectory) {
    return withMenuSeparators([
      {
        id: 'open',
        label: '폴더 열기',
        disabled: !entry,
        onClick: () => entry && onOpen(entry),
      },
      {
        id: 'open-system',
        label: '시스템으로 열기',
        disabled: !entry || !onOpenSystem || externalContainer,
        onClick: () => entry && onOpenSystem?.(entry),
      },
      !externalContainer && onUpload
        ? {
            id: 'upload',
            label: '업로드',
            disabled: !entry,
            onClick: () => entry && onUpload?.(entry.relativePath),
          }
        : null,
      onDownload && canDownload && !externalContainer
        ? {
            id: 'download',
            label: '다운로드',
            onClick: () => onDownload?.(),
          }
        : null,
      ...sharedItems,
    ]);
  }

  return withMenuSeparators([
    ...containingFolderItems,
    {
      id: 'open',
      label: openFileMenuLabel(entry),
      disabled: !entry || !canEditOpen,
      onClick: () => entry && onOpen(entry),
    },
    {
      id: 'open-system',
      label: '시스템으로 열기',
      disabled: !entry || entry.isDirectory || !onOpenSystem,
      onClick: () => entry && onOpenSystem?.(entry),
    },
    { id: 'file-export-sep', type: 'separator', label: '' },
    onDownload && canDownload
      ? {
          id: 'download',
          label: '다운로드',
          onClick: () => onDownload?.(),
        }
      : null,
    onExportHtml && canExportHtml
      ? {
          id: 'export-html',
          label: 'HTML로 내보내기',
          onClick: () => onExportHtml?.(),
        }
      : null,
    canExportMarkdown && onExportMarkdown
      ? {
          id: 'export-markdown',
          label: 'Markdown으로 내보내기',
          onClick: () => onExportMarkdown?.(),
        }
      : null,
    canExportHwpx && onExportHwpx
      ? {
          id: 'export-hwpx',
          label: 'HWPX로 내보내기',
          onClick: () => onExportHwpx?.(),
        }
      : null,
    onSetPassword && canSetPassword
      ? {
          id: 'set-password',
          label: passwordActionLabel,
          onClick: () => onSetPassword?.(),
        }
      : null,
    ...sharedItems,
  ]);
}

/**
 * @param {{
 *   targetPath: string,
 *   hasClipboard: boolean,
 *   isInTrashView?: boolean,
 *   isInFavoritesView?: boolean,
 *   onCreateFolder: () => void,
 *   onCreateFile: () => void,
 *   onUpload: () => void,
 *   onPaste: (targetPath: string) => void,
 *   onRefresh: () => void,
 *   onEmptyTrash?: () => void,
 *   isAdminLoggedIn?: boolean,
 *   canWrite?: boolean,
 * }} options
 */
export function buildBackgroundContextMenuItems({
  targetPath,
  hasClipboard,
  isInTrashView = false,
  isInFavoritesView = false,
  onCreateFolder,
  onCreateFile,
  onUpload,
  onPaste,
  onRefresh,
  onEmptyTrash,
  isAdminLoggedIn = true,
  canWrite = true,
}) {
  if (isInFavoritesView) {
    return [{ id: 'refresh', label: '새로고침', shortcut: MENU_SHORTCUT.refresh, onClick: onRefresh }];
  }

  const showTrashMenu = isTrashPath(targetPath);

  if (showTrashMenu) {
    if (!canWrite) {
      return [{ id: 'refresh', label: '새로고침', shortcut: MENU_SHORTCUT.refresh, onClick: onRefresh }];
    }
    return [
      {
        id: 'empty-trash',
        label: '휴지통 비우기',
        danger: true,
        onClick: () => onEmptyTrash?.(),
      },
      { id: 'refresh', label: '새로고침', shortcut: MENU_SHORTCUT.refresh, onClick: onRefresh },
    ];
  }

  if (!canWrite) {
    return [{ id: 'refresh', label: '새로고침', shortcut: MENU_SHORTCUT.refresh, onClick: onRefresh }];
  }

  return [
    { id: 'newfolder', label: '새 폴더', onClick: onCreateFolder },
    { id: 'newfile', label: '새 파일', onClick: onCreateFile },
    { id: 'upload', label: '업로드', onClick: onUpload },
    {
      id: 'paste',
      label: '붙여넣기',
      shortcut: MENU_SHORTCUT.paste,
      disabled: !hasClipboard,
      onClick: () => onPaste(targetPath),
    },
    { id: 'refresh', label: '새로고침', shortcut: MENU_SHORTCUT.refresh, onClick: onRefresh },
  ];
}
