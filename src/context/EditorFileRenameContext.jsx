import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import RenameDialog from '../components/explorer/RenameDialog.jsx';
import { isRenameLockedPath, renameOpenFileEntry } from '../lib/renameEntry.js';

const EditorFileRenameContext = createContext(null);

/**
 * @param {{
 *   relativePath: string,
 *   fileName: string,
 *   enabled?: boolean,
 *   onRenamed?: (entry: { relativePath: string, name: string, previousPath?: string }) => void,
 *   children: import('react').ReactNode,
 * }} props
 */
export function EditorFileRenameProvider({
  relativePath,
  fileName,
  enabled = true,
  onRenamed,
  children,
}) {
  const handlerRef = useRef(
    /** @type {null | ((nextName: string) => Promise<void>)} */ (null),
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const canRename = Boolean(enabled && relativePath && fileName && !isRenameLockedPath(relativePath));

  const registerHandler = useCallback((handler) => {
    handlerRef.current = handler;
    return () => {
      if (handlerRef.current === handler) handlerRef.current = null;
    };
  }, []);

  const renameOpenFile = useCallback(
    async (nextName, workspaceRename) => {
      const result = await renameOpenFileEntry({
        relativePath,
        fileName,
        nextName,
        workspaceRename,
      });
      onRenamed?.(result);
      return result;
    },
    [fileName, onRenamed, relativePath],
  );

  const requestRename = useCallback(() => {
    if (!canRename) return;
    setDialogOpen(true);
  }, [canRename]);

  const confirmRename = useCallback(
    async (nextName) => {
      if (handlerRef.current) {
        await handlerRef.current(nextName);
        return;
      }
      await renameOpenFile(nextName);
    },
    [renameOpenFile],
  );

  const value = useMemo(
    () => ({
      canRename,
      fileName,
      relativePath,
      requestRename,
      registerHandler,
      renameOpenFile,
    }),
    [canRename, fileName, registerHandler, relativePath, renameOpenFile, requestRename],
  );

  return (
    <EditorFileRenameContext.Provider value={value}>
      {children}
      <RenameDialog
        open={dialogOpen}
        entry={dialogOpen ? { name: fileName, isDirectory: false } : null}
        onClose={() => setDialogOpen(false)}
        onConfirm={confirmRename}
        raised
      />
    </EditorFileRenameContext.Provider>
  );
}

export function useEditorFileRename() {
  return useContext(EditorFileRenameContext);
}

/**
 * Workspace / PDF shells register the live rename implementation.
 * @param {(nextName: string) => Promise<void>} handler
 * @param {boolean} [active]
 */
export function useRegisterEditorFileRename(handler, active = true) {
  const context = useEditorFileRename();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!context || !active) return undefined;
    const wrapped = (nextName) => handlerRef.current(nextName);
    return context.registerHandler(wrapped);
  }, [active, context]);
}
