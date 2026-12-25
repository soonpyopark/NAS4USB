import {
  isExternalFolderContainerPath,
  isExternalMountRootPath,
} from '../../shared/externalFolders.js';
import { isProtectedSharedSystemPath } from '../../shared/workspacePaths.js';
import { renameFolderOrderKey } from './folderOrder.js';
import { getParentPath, joinRelativePath } from './fsPaths.js';
import { isHomesContainerPath, isMemberHomeRootPath } from './memberHomes.js';
import { syncWb4sDocumentTitleFromFileName } from '../wb4s/syncHostTitle.js';

/**
 * @param {string} relativePath
 */
export function isRenameLockedPath(relativePath) {
  return (
    isProtectedSharedSystemPath(relativePath) ||
    isHomesContainerPath(relativePath) ||
    isMemberHomeRootPath(relativePath) ||
    isExternalFolderContainerPath(relativePath) ||
    isExternalMountRootPath(relativePath)
  );
}

/**
 * @param {string} parentPath
 * @returns {Promise<import('../types/nas4usb.d.ts').FsEntry[]>}
 */
export async function listRenameSiblings(parentPath) {
  const listingPath = !parentPath || parentPath === '.' ? '.' : parentPath;
  const result = await window.nas4usb.fs.readDir(listingPath);
  return Array.isArray(result) ? result : [];
}

/**
 * @param {string} relativePath
 * @param {string} nextName
 */
export function renamedRelativePath(relativePath, nextName) {
  const parent = getParentPath(relativePath);
  return parent === '.' ? nextName : joinRelativePath(parent, nextName);
}

/**
 * @param {import('../types/nas4usb.d.ts').FsEntry[]} siblings
 * @param {string} relativePath
 * @param {string} nextName
 */
export function assertRenameNameAvailable(siblings, relativePath, nextName) {
  const taken = (siblings || []).some(
    (entry) => entry?.name === nextName && entry.relativePath !== relativePath,
  );
  if (taken) {
    throw new Error('같은 이름의 항목이 이미 있습니다.');
  }
}

/**
 * Keep custom folder order after a rename. Failures are ignored.
 * @param {string} parentPath
 * @param {string} fromName
 * @param {string} toName
 */
export async function keepFolderOrderAfterRename(parentPath, fromName, toName) {
  if (!window.nas4usb?.folderOrder?.getMap || !window.nas4usb.folderOrder.set) return;
  if (!fromName || !toName || fromName === toName) return;
  try {
    const map = await window.nas4usb.folderOrder.getMap();
    const orderParent = !parentPath || parentPath === '.' ? '.' : parentPath;
    const saved = map?.[orderParent] ?? [];
    if (!saved.length) return;
    const nextOrder = renameFolderOrderKey(saved, fromName, toName);
    await window.nas4usb.folderOrder.set({ path: orderParent, names: nextOrder });
  } catch {
    // Rename already succeeded.
  }
}

/**
 * Rename an open file. Workspace editors must pass `workspaceRename`.
 *
 * @param {{
 *   relativePath: string,
 *   fileName: string,
 *   nextName: string,
 *   workspaceRename?: (nextRelativePath: string) => Promise<{ relativePath?: string, fileName?: string } | void>,
 * }} options
 */
export async function renameOpenFileEntry({
  relativePath,
  fileName,
  nextName,
  workspaceRename,
}) {
  if (!relativePath || !nextName) {
    throw new Error('이름을 변경할 수 없습니다.');
  }
  if (isRenameLockedPath(relativePath)) {
    throw new Error('공유폴더·개인폴더·외부폴더의 이름은 바꿀 수 없습니다.');
  }
  if (nextName === fileName) {
    return { relativePath, name: fileName, previousPath: relativePath };
  }

  const parent = getParentPath(relativePath);
  const siblings = await listRenameSiblings(parent);
  assertRenameNameAvailable(siblings, relativePath, nextName);

  const nextPath = renamedRelativePath(relativePath, nextName);
  if (typeof workspaceRename === 'function') {
    const result = await workspaceRename(nextPath);
    const resolvedPath = result?.relativePath || nextPath;
    const resolvedName = result?.fileName || nextName;
    await keepFolderOrderAfterRename(parent, fileName, resolvedName);
    await syncWb4sDocumentTitleFromFileName(resolvedPath, resolvedName);
    return { relativePath: resolvedPath, name: resolvedName, previousPath: relativePath };
  }

  await window.nas4usb.fs.rename(relativePath, nextPath);
  await keepFolderOrderAfterRename(parent, fileName, nextName);
  await syncWb4sDocumentTitleFromFileName(nextPath, nextName);
  return { relativePath: nextPath, name: nextName, previousPath: relativePath };
}
