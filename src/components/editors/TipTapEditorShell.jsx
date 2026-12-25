import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import EditorModal from './EditorModal.jsx';
import HistoryModal from './HistoryModal.jsx';
import { useAwarenessPeerCount } from '../../hooks/useAwarenessPeerCount.js';
import { useWorkspaceSession } from '../../hooks/useWorkspaceSession.js';
import { useYjsSession } from '../../hooks/useYjsSession.js';
import { getLanWsEndpoints } from '../../sync/buildWsUrl.js';
import { loadUserDisplayName } from '../../lib/userProfile.js';
import { pickUserColor } from '../../lib/userColors.js';
import { getTiptapFileStem } from '../../lib/tiptap/document.js';
import { normalizeTiptapAssetUrls } from '../../lib/tiptap/assetUrls.js';
import {
  seedTiptapRoomFromDisk,
  setTiptapDiskRevision,
  tiptapJsonFromYDoc,
} from '../../lib/tiptap/seedRoom.js';
import {
  packTiptapFileFromSidecar,
  parseTiptapFileBase64,
  syncEmbeddedAssetsToSidecar,
} from '../../lib/tiptap/package.js';
import { persistAndCloseEditor } from '../../lib/persistOnEditorClose.js';
import {
  useEditorFileRename,
  useRegisterEditorFileRename,
} from '../../context/EditorFileRenameContext.jsx';

const TipTapEditorView = lazy(() => import('./TipTapEditorView.jsx'));

class TipTapLoadErrorBoundary extends Component {
  /** @param {{ children: import('react').ReactNode }} props */
  constructor(props) {
    super(props);
    this.state = { error: /** @type {Error | null} */ (null) };
  }

  /** @param {Error} error */
  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-red-700">
          <p>문서를 표시하지 못했습니다. 창을 닫고 다시 열어 주세요.</p>
          <p className="max-w-lg text-xs text-slate-500">
            {this.state.error instanceof Error ? this.state.error.message : String(this.state.error)}
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * @param {{
 *   relativePath: string,
 *   fileName: string,
 *   syncInfo: object | null,
 *   onClose: () => void,
 *   allowClose?: boolean,
 *   fullscreen?: boolean,
 *   shareMode?: 'view' | 'edit' | null,
 *   readOnly?: boolean,
 *   onOpenFile?: (entry: object) => void | Promise<boolean>,
 *   linkHash?: string,
 *   highlightQuery?: string,
 *   openLocation?: { paragraph?: number } | null,
 * }} props
 */
export default function TipTapEditorShell({
  relativePath,
  fileName,
  syncInfo,
  onClose,
  allowClose = true,
  fullscreen = false,
  raised = false,
  readOnly: shareReadOnly = false,
  onOpenFile,
  linkHash = '',
  highlightQuery = '',
  openLocation = null,
}) {
  const workspace = useWorkspaceSession(relativePath);
  const collaborationEnabled = syncInfo != null;
  const { doc, provider, status, synced, roomId } = useYjsSession(relativePath, syncInfo, {
    syncReady: true,
  });

  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [initialContent, setInitialContent] = useState(
    /** @type {import('@tiptap/core').JSONContent | null} */ (null),
  );
  const [contentReady, setContentReady] = useState(false);
  const [roomReady, setRoomReady] = useState(false);
  const [collabUser, setCollabUser] = useState({ name: '사용자', color: '#2563eb' });
  const [showHistory, setShowHistory] = useState(false);
  const [exportingHtml, setExportingHtml] = useState(false);
  const [importingHtml, setImportingHtml] = useState(false);
  const [importingHwpx, setImportingHwpx] = useState(false);
  const [importingOnenote, setImportingOnenote] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingHwpx, setExportingHwpx] = useState(false);
  const [printing, setPrinting] = useState(false);
  const htmlImportInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const hwpxImportInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const onenoteImportInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));

  const editorRef = useRef(/** @type {import('@tiptap/core').Editor | null} */ (null));
  const diskRevisionRef = useRef('');
  const closingRef = useRef(false);
  const seededRef = useRef(false);
  const [editorEpoch, setEditorEpoch] = useState(0);

  useEffect(() => {
    if (!workspace.ready || !doc) return undefined;

    let cancelled = false;
    setContentReady(false);
    setRoomReady(false);
    editorRef.current = null;
    seededRef.current = false;

    async function bootstrap() {
      try {
        const base64 = await workspace.readBinary();
        let nextDiskRevision = '';
        try {
          const statInfo = await window.nas4usb.fs.stat(relativePath);
          nextDiskRevision = statInfo?.modifiedAt ?? '';
        } catch {
          // optional
        }

        if (cancelled) return;

        const parsed = await parseTiptapFileBase64(base64);
        await syncEmbeddedAssetsToSidecar(relativePath, parsed.embeddedAssets);

        diskRevisionRef.current = nextDiskRevision;
        setInitialContent(normalizeTiptapAssetUrls(parsed.content, relativePath));
        setContentReady(true);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load TipTap document');
        }
      }
    }

    bootstrap();

    return () => {
      cancelled = true;
    };
  }, [doc, relativePath, workspace.ready, workspace.sessionId]);

  useEffect(() => {
    let active = true;
    loadUserDisplayName().then((name) => {
      if (!active) return;
      const displayName = name || '사용자';
      setCollabUser({
        name: displayName,
        color: pickUserColor(displayName),
      });
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!doc || !contentReady || !initialContent) return;
    if (collaborationEnabled && !synced) {
      // First connect still waits. After the room is seeded, keep the editor
      // mounted — flipping roomReady off on every websocket resync destroyed
      // live edits and re-seeded the file-open snapshot.
      if (!seededRef.current) setRoomReady(false);
      return;
    }

    if (collaborationEnabled && !seededRef.current) {
      seedTiptapRoomFromDisk(doc, initialContent, {
        diskRevision: diskRevisionRef.current,
      });
      seededRef.current = true;
    } else if (!collaborationEnabled) {
      seededRef.current = true;
    }

    setRoomReady(true);
  }, [collaborationEnabled, contentReady, doc, initialContent, synced]);

  const handleEditorReady = useCallback((editor) => {
    editorRef.current = editor;
    setEditorEpoch((value) => value + 1);
  }, []);

  const persistLive = useCallback(
    async ({ archive = true, silent = false } = {}) => {
      if (shareReadOnly) return false;
      if (!workspace.ready) return false;
      const editor = editorRef.current;
      // HTML source mode is a draft surface — silent autosave must not flush/close it.
      // Explicit save (⌘S) / close still call flushHtmlSource below.
      if (silent && editor?.isHtmlSourceMode) return false;
      if (editor && typeof editor.flushHtmlSource === 'function') {
        const flushed = await editor.flushHtmlSource();
        if (flushed === false) {
          throw new Error('HTML을 적용하지 못했습니다.');
        }
      }
      let documentJson = null;
      try {
        documentJson = editor?.getJSON?.() || null;
      } catch {
        documentJson = null;
      }
      if (!documentJson) documentJson = tiptapJsonFromYDoc(doc);
      if (!documentJson) return false;
      if (!silent) setSaving(true);
      try {
        const title = getTiptapFileStem(fileName);
        const base64 = await packTiptapFileFromSidecar({
          title,
          exportedAt: new Date().toISOString(),
          content: documentJson,
          tiptapRelativePath: relativePath,
        });
        await workspace.writeBinary(base64);
        setInitialContent(documentJson);
        if (archive) {
          await workspace.commit();
          try {
            const statInfo = await window.nas4usb.fs.stat(relativePath);
            const nextDiskRevision = statInfo?.modifiedAt ?? '';
            diskRevisionRef.current = nextDiskRevision;
            if (doc) setTiptapDiskRevision(doc, nextDiskRevision);
          } catch {
            // optional
          }
        }
        return true;
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : '편집 내용을 저장하지 못했습니다.');
        throw err;
      } finally {
        if (!silent) setSaving(false);
      }
    },
    [doc, fileName, relativePath, shareReadOnly, workspace],
  );

  const handleSave = useCallback(async () => {
    try {
      await persistLive({ archive: true });
    } catch {
      // error already shown
    }
  }, [persistLive]);

  const fileRename = useEditorFileRename();
  useRegisterEditorFileRename(async (nextName) => {
    if (!fileRename) throw new Error('이름을 변경할 수 없습니다.');
    if (!shareReadOnly) {
      if (!workspace.ready) {
        throw new Error('편집기를 준비한 뒤 이름을 바꿀 수 있습니다.');
      }
      const saved = await persistLive({ archive: true });
      if (saved === false) {
        throw new Error('편집 내용을 저장한 뒤 이름을 바꿀 수 있습니다.');
      }
    }
    await fileRename.renameOpenFile(nextName, (nextPath) => workspace.rename(nextPath));
  }, !shareReadOnly);

  useEffect(() => {
    if (!roomReady || shareReadOnly) return undefined;
    const editor = editorRef.current;
    if (!editor) return undefined;

    let timer = 0;
    const clearSilentPersistTimer = () => {
      window.clearTimeout(timer);
      timer = 0;
    };
    editor.clearSilentPersistTimer = clearSilentPersistTimer;

    const schedule = () => {
      if (closingRef.current || editor.isHtmlSourceMode) {
        clearSilentPersistTimer();
        return;
      }
      clearSilentPersistTimer();
      timer = window.setTimeout(() => {
        if (closingRef.current || editor.isHtmlSourceMode) return;
        void persistLive({ archive: false, silent: true }).catch(() => {});
      }, 3000);
    };

    editor.on('update', schedule);
    return () => {
      editor.off('update', schedule);
      clearSilentPersistTimer();
      if (editor.clearSilentPersistTimer === clearSilentPersistTimer) {
        delete editor.clearSilentPersistTimer;
      }
    };
  }, [editorEpoch, persistLive, roomReady, shareReadOnly]);

  const handleRestoreHistory = useCallback(
    async (base64) => {
      const parsed = await parseTiptapFileBase64(base64);
      // Merge ZIP assets into the sidecar. Do not wipe first — an incomplete
      // history ZIP would drop video/audio/file attachments still on disk.
      await syncEmbeddedAssetsToSidecar(relativePath, parsed.embeddedAssets);
      const normalized = normalizeTiptapAssetUrls(parsed.content, relativePath);

      let nextDiskRevision = '';
      try {
        const statInfo = await window.nas4usb.fs.stat(relativePath);
        nextDiskRevision = statInfo?.modifiedAt ?? '';
      } catch {
        // optional
      }

      if (collaborationEnabled && doc) {
        seedTiptapRoomFromDisk(doc, normalized, {
          diskRevision: nextDiskRevision,
          force: true,
        });
      } else if (editorRef.current) {
        editorRef.current.commands.setContent(normalized);
      }

      diskRevisionRef.current = nextDiskRevision;
      await workspace.writeBinary(base64);
    },
    [collaborationEnabled, doc, relativePath, workspace],
  );

  const transferBusy =
    exportingHtml ||
    exportingPdf ||
    exportingHwpx ||
    printing ||
    importingHtml ||
    importingHwpx ||
    importingOnenote;

  const handleImportHtml = useCallback(() => {
    if (transferBusy || !editorRef.current) return;
    htmlImportInputRef.current?.click();
  }, [transferBusy]);

  const handleImportHwpx = useCallback(() => {
    if (transferBusy || !editorRef.current) return;
    hwpxImportInputRef.current?.click();
  }, [transferBusy]);

  const handleImportOnenote = useCallback(() => {
    if (transferBusy || !editorRef.current) return;
    onenoteImportInputRef.current?.click();
  }, [transferBusy]);

  const handleImportOnenotePicked = useCallback(
    async (event) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = '';
      if (!file || !editorRef.current) return;

      if (!editorRef.current.isEmpty) {
        const { showAppChoice } = await import('../../lib/nativeDialog.js');
        const choice = await showAppChoice({
          title: '원노트 가져오기',
          body: '현재 문서를 원노트의 첫 페이지로 바꿀까요? 나머지 페이지는 같은 폴더에 저장됩니다.',
          primaryLabel: '가져오기',
          cancelLabel: '취소',
        });
        if (choice !== 'primary') return;
      }

      setImportingOnenote(true);
      setLoadError(null);
      try {
        const { readFileAsBase64, getParentPath, joinRelativePath, resolveUniqueName } = await import(
          '../../lib/fsPaths.js'
        );
        const { importHtmlIntoEditor } = await import('../../lib/tiptap/importHtml.js');
        const { createTiptapUploadFile } = await import('../../lib/tiptap/uploadFile.js');
        const { packOnenotePageToTiptap, onenoteAssetsToFiles, promoteOnenoteEmbeddedFiles } =
          await import('../../lib/tiptap/importOnenote.js');
        const { packageAssetUrlToFileName } = await import('../../lib/tiptap/assetUrls.js');
        const { parseTiptapFileBase64, syncEmbeddedAssetsToSidecar } = await import(
          '../../lib/tiptap/package.js'
        );

        const { convertOnenoteFile } = await import('../../lib/onenote/convertOnenote.js');
        const base64 = await readFileAsBase64(file);
        const converted = await convertOnenoteFile({ base64, fileName: file.name });
        const pages = converted?.pages;
        if (!Array.isArray(pages) || pages.length === 0) {
          throw new Error('원노트에서 페이지를 찾지 못했습니다.');
        }

        const uploadFile = createTiptapUploadFile(relativePath);
        const first = pages[0];
        let html = first.html || '';
        const sourceAssets = first.assets || [];
        const files = onenoteAssetsToFiles(sourceAssets);
        /** @type {{ fileName: string, originalSrc?: string }[]} */
        const rewrittenAssets = [];
        for (let i = 0; i < sourceAssets.length; i += 1) {
          const asset = sourceAssets[i];
          const uploaded = files[i];
          if (!asset || !uploaded) continue;
          try {
            const url = await uploadFile(uploaded);
            if (asset.originalSrc) html = html.split(asset.originalSrc).join(url);
            rewrittenAssets.push({
              ...asset,
              fileName: packageAssetUrlToFileName(url) || asset.fileName,
            });
          } catch {
            rewrittenAssets.push(asset);
          }
        }
        html = promoteOnenoteEmbeddedFiles(html, rewrittenAssets);
        await importHtmlIntoEditor(editorRef.current, html, {
          uploadFile,
          destTiptapPath: relativePath,
        });

        const parent = getParentPath(relativePath);
        let existingNames = [];
        try {
          existingNames = (await window.nas4usb.fs.readDir(parent)).map((entry) => entry.name);
        } catch {
          existingNames = [];
        }
        /** @type {{ path: string, level: number }[]} */
        const levelEntries = [{ path: relativePath, level: first.level || 0 }];
        /** @type {string[]} */
        const writtenNames = [];
        const currentName = relativePath.split('/').pop();
        if (currentName) writtenNames.push(currentName);
        for (let index = 1; index < pages.length; index += 1) {
          const packed = await packOnenotePageToTiptap(pages[index], index);
          const name = resolveUniqueName(existingNames, packed.fileName);
          existingNames.push(name);
          writtenNames.push(name);
          const pagePath = joinRelativePath(parent, name);
          await window.nas4usb.fs.writeFile(pagePath, packed.base64);
          try {
            const parsed = await parseTiptapFileBase64(packed.base64);
            await syncEmbeddedAssetsToSidecar(pagePath, parsed.embeddedAssets);
          } catch {
            // ZIP 안에 첨부만 있어도 열 때 다시 풀어집니다.
          }
          levelEntries.push({ path: pagePath, level: packed.level || 0 });
        }
        try {
          const leftover = existingNames.filter((name) => !writtenNames.includes(name));
          await window.nas4usb.folderOrder?.set?.({
            path: parent,
            names: [...writtenNames, ...leftover],
          });
        } catch {
          // 순서를 못 저장해도 파일은 이미 만들어졌습니다.
        }
        if (window.nas4usb.folderColors?.setLevels) {
          try {
            await window.nas4usb.folderColors.setLevels({ entries: levelEntries });
          } catch {
            // 단계는 나중에 우클릭으로 맞출 수 있습니다.
          }
        }

        if (converted?.warnings?.length) {
          setLoadError(converted.warnings.join('\n'));
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : '원노트 가져오기에 실패했습니다.');
      } finally {
        setImportingOnenote(false);
      }
    },
    [relativePath],
  );

  const handleImportHtmlPicked = useCallback(
    async (event) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = '';
      if (!file || !editorRef.current) return;

      if (!editorRef.current.isEmpty) {
        const { showAppChoice } = await import('../../lib/nativeDialog.js');
        const choice = await showAppChoice({
          title: 'HTML 가져오기',
          body: '현재 문서 내용을 선택한 HTML로 바꿀까요?',
          primaryLabel: '바꾸기',
          cancelLabel: '취소',
        });
        if (choice !== 'primary') return;
      }

      setImportingHtml(true);
      setLoadError(null);
      try {
        const { importHtmlIntoEditor } = await import('../../lib/tiptap/importHtml.js');
        const { createTiptapUploadFile } = await import('../../lib/tiptap/uploadFile.js');
        await importHtmlIntoEditor(editorRef.current, file, {
          uploadFile: createTiptapUploadFile(relativePath),
          destTiptapPath: relativePath,
        });
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'HTML 가져오기에 실패했습니다.');
      } finally {
        setImportingHtml(false);
      }
    },
    [relativePath],
  );

  const handleImportHwpxPicked = useCallback(
    async (event) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = '';
      if (!file || !editorRef.current) return;

      if (!editorRef.current.isEmpty) {
        const { showAppChoice } = await import('../../lib/nativeDialog.js');
        const choice = await showAppChoice({
          title: 'HWPX 가져오기',
          body: '현재 문서 내용을 선택한 HWPX로 바꿀까요?',
          primaryLabel: '바꾸기',
          cancelLabel: '취소',
        });
        if (choice !== 'primary') return;
      }

      setImportingHwpx(true);
      setLoadError(null);
      try {
        const { importHwpxIntoEditor } = await import('../../lib/tiptap/importHwpx.js');
        const { createTiptapUploadFile } = await import('../../lib/tiptap/uploadFile.js');
        await importHwpxIntoEditor(editorRef.current, file, {
          uploadFile: createTiptapUploadFile(relativePath),
          destTiptapPath: relativePath,
        });
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'HWPX 가져오기에 실패했습니다.');
      } finally {
        setImportingHwpx(false);
      }
    },
    [relativePath],
  );

  const handleExportHtml = useCallback(async () => {
    if (transferBusy || !editorRef.current) return;
    setExportingHtml(true);
    setLoadError(null);
    try {
      const { exportLiveTiptapContentAsHtml } = await import('../../lib/tiptap/exportHtml.jsx');
      const saved = await exportLiveTiptapContentAsHtml(
        relativePath,
        fileName,
        editorRef.current,
      );
      if (!saved) return;
      const { showAppAlert } = await import('../../lib/nativeDialog.js');
      await showAppAlert({
        title: 'HTML로 내보내기',
        body: `내보냈습니다.\n${saved.absolutePath ?? saved.fileName}`,
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'HTML로 내보내기에 실패했습니다.');
    } finally {
      setExportingHtml(false);
    }
  }, [fileName, relativePath, transferBusy]);

  const handleExportHwpx = useCallback(async () => {
    if (transferBusy || !editorRef.current) return;
    setExportingHwpx(true);
    setLoadError(null);
    try {
      const { exportLiveTiptapContentAsHwpx } = await import('../../lib/tiptap/exportHwpx.js');
      const saved = await exportLiveTiptapContentAsHwpx(
        relativePath,
        fileName,
        editorRef.current,
      );
      if (!saved) return;
      const { showAppAlert } = await import('../../lib/nativeDialog.js');
      await showAppAlert({
        title: 'HWPX로 내보내기',
        body: `내보냈습니다.\n${saved.absolutePath ?? saved.fileName}`,
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'HWPX로 내보내기에 실패했습니다.');
    } finally {
      setExportingHwpx(false);
    }
  }, [fileName, relativePath, transferBusy]);

  const handleExportPdf = useCallback(async () => {
    if (transferBusy || !editorRef.current) return;
    setExportingPdf(true);
    setLoadError(null);
    try {
      const { exportLiveTiptapContentAsPdf } = await import('../../lib/tiptap/exportPdf.js');
      const saved = await exportLiveTiptapContentAsPdf(
        relativePath,
        fileName,
        editorRef.current,
      );
      if (!saved) return;
      const { showAppAlert } = await import('../../lib/nativeDialog.js');
      await showAppAlert({
        title: 'PDF로 내보내기',
        body: `내보냈습니다.\n${saved.absolutePath ?? saved.fileName}`,
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'PDF로 내보내기에 실패했습니다.');
    } finally {
      setExportingPdf(false);
    }
  }, [fileName, relativePath, transferBusy]);

  const handlePrint = useCallback(async () => {
    if (transferBusy || !editorRef.current) return;
    setPrinting(true);
    setLoadError(null);
    try {
      const { printLiveTiptapContent } = await import('../../lib/tiptap/exportPdf.js');
      await printLiveTiptapContent(relativePath, fileName, editorRef.current);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '인쇄에 실패했습니다.');
    } finally {
      setPrinting(false);
    }
  }, [fileName, relativePath, transferBusy]);

  const handleClose = useCallback(async () => {
    const canFlush = Boolean(
      !shareReadOnly && contentReady && (editorRef.current || doc),
    );
    await persistAndCloseEditor({
      closingRef,
      persist: canFlush ? () => persistLive({ archive: false }) : undefined,
      cleanup: () => {
        editorRef.current = null;
      },
      closeWorkspace: () => workspace.close(),
      onClose,
    });
  }, [contentReady, doc, onClose, persistLive, shareReadOnly, workspace]);

  const peerCount = useAwarenessPeerCount(provider);
  const lanEndpoints = getLanWsEndpoints(syncInfo, roomId).join(' · ');
  const isLoading = workspace.loading || !doc || !contentReady || initialContent == null;
  const waitingSync = collaborationEnabled && contentReady && !roomReady;
  const readOnly = shareReadOnly || waitingSync;
  const displayStatus = collaborationEnabled ? status : 'connected';
  const displaySynced = collaborationEnabled ? synced && roomReady : true;

  return (
    <>
      <EditorModal
        title={fileName}
        subtitle={`TipTap · ${relativePath} · room ${roomId} · ${lanEndpoints}`}
        status={displayStatus}
        synced={displaySynced}
        peerCount={peerCount}
        saving={saving}
        saveDisabled={readOnly}
        hideSave={shareReadOnly}
        hideHistory={shareReadOnly}
        onShowHistory={() => setShowHistory(true)}
        onExportHtml={isLoading || shareReadOnly ? undefined : handleExportHtml}
        exportingHtml={exportingHtml}
        onExportHwpx={isLoading || shareReadOnly ? undefined : handleExportHwpx}
        exportingHwpx={exportingHwpx}
        onImportHtml={isLoading || shareReadOnly ? undefined : handleImportHtml}
        importingHtml={importingHtml}
        onImportHwpx={isLoading || shareReadOnly ? undefined : handleImportHwpx}
        importingHwpx={importingHwpx}
        onImportOnenote={isLoading || shareReadOnly ? undefined : handleImportOnenote}
        importingOnenote={importingOnenote}
        onExportPdf={isLoading || shareReadOnly ? undefined : handleExportPdf}
        exportingPdf={exportingPdf}
        onPrint={isLoading ? undefined : handlePrint}
        printing={printing}
        onSave={handleSave}
        onClose={handleClose}
        allowClose={allowClose}
        fullscreen={fullscreen}
        raised={raised}
      >
        {(workspace.error || loadError) && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
            {workspace.error || loadError}
          </div>
        )}

        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-nas-muted">
          {shareReadOnly
            ? 'TipTap · 공유(보기 전용) · 편집·저장 불가'
            : waitingSync
              ? status === 'connecting'
                ? 'TipTap · 재연결 중… Y.js 동기화 후 편집 가능'
                : 'TipTap · Y.js 동기화 후 편집 가능 · LAN 실시간 협업'
              : collaborationEnabled
                ? "TipTap · 전체 서식 툴바 · '/' 블록 · 표/이미지 · 원격 커서 · Ctrl+F 검색 · Ctrl+S 저장"
                : "TipTap · 전체 서식 툴바 · '/' 블록 · 표/이미지 · Ctrl+F 검색 · Ctrl+S 저장"}
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col">
          {(isLoading || waitingSync) && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white text-sm text-nas-muted">
              {waitingSync && !isLoading
                ? 'Y.js 동기화 후 편집할 수 있습니다…'
                : '파일 로드 및 Y.js 세션 준비 중…'}
            </div>
          )}

          {contentReady && initialContent && roomReady && (
            <TipTapLoadErrorBoundary>
              <Suspense
                fallback={
                  <div className="flex flex-1 items-center justify-center text-sm text-nas-muted">
                    TipTap 모듈 로드 중…
                  </div>
                }
              >
                <TipTapEditorView
                  relativePath={relativePath}
                  initialContent={initialContent}
                  collaboration={
                    collaborationEnabled && doc && provider
                      ? { doc, provider, user: collabUser }
                      : null
                  }
                  readOnly={readOnly}
                  onReady={handleEditorReady}
                  onSave={handleSave}
                  syncInfo={syncInfo}
                  onOpenFile={onOpenFile}
                  initialLinkHash={linkHash}
                  highlightQuery={highlightQuery}
                  openLocation={openLocation}
                />
              </Suspense>
            </TipTapLoadErrorBoundary>
          )}
        </div>
      </EditorModal>

      <input
        ref={htmlImportInputRef}
        type="file"
        accept=".html,.htm,text/html"
        hidden
        onChange={handleImportHtmlPicked}
      />
      <input
        ref={hwpxImportInputRef}
        type="file"
        accept=".hwpx,application/haansofthwpx"
        hidden
        onChange={handleImportHwpxPicked}
      />
      <input
        ref={onenoteImportInputRef}
        type="file"
        accept=".one,.onepkg"
        hidden
        onChange={handleImportOnenotePicked}
      />

      <HistoryModal
        open={showHistory}
        onClose={() => setShowHistory(false)}
        relativePath={relativePath}
        fileName={fileName}
        extension="tiptap"
        onRestored={handleRestoreHistory}
      />
    </>
  );
}
