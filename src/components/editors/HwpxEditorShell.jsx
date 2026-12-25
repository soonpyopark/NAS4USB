import { useCallback, useEffect, useRef, useState } from 'react';
import EditorModal from './EditorModal.jsx';
import HistoryModal from './HistoryModal.jsx';
import { useYjsSession } from '../../hooks/useYjsSession.js';
import { useAwarenessPeerCount } from '../../hooks/useAwarenessPeerCount.js';
import { useWorkspaceSession } from '../../hooks/useWorkspaceSession.js';
import { bindRhwpEditor } from '../../sync/adapters/rhwpAdapter.js';
import { setTextDiskRevision } from '../../sync/adapters/textEditorAdapter.js';
import { getLanWsEndpoints } from '../../sync/buildWsUrl.js';
import { loadRhwpModule } from '../../lib/rhwp/loadRhwp.js';
import { persistAndCloseEditor } from '../../lib/persistOnEditorClose.js';
import {
  useEditorFileRename,
  useRegisterEditorFileRename,
} from '../../context/EditorFileRenameContext.jsx';

const RHWP_VERSION = '0.9.2';
const MOUNT_TIMEOUT_MS = 200_000;

export default function HwpxEditorShell({
  relativePath,
  fileName,
  syncInfo,
  onClose,
  allowClose = true,
  fullscreen = false,
  raised = false,
  readOnly: shareReadOnly = false,
}) {
  const workspace = useWorkspaceSession(relativePath);
  const { doc, status, synced, roomId, provider } = useYjsSession(relativePath, syncInfo, {
    syncReady: true,
  });
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState('');
  const [contentReady, setContentReady] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const [editorHandle, setEditorHandle] = useState(null);
  const [bound, setBound] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingMarkdown, setExportingMarkdown] = useState(false);
  const [importingMarkdown, setImportingMarkdown] = useState(false);
  const [printing, setPrinting] = useState(false);
  const mountRef = useRef(null);
  const unbindRef = useRef(null);
  const markdownImportInputRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const hwpxBase64Ref = useRef('');
  const diskRevisionRef = useRef('');
  const editorHandleRef = useRef(null);
  const closingRef = useRef(false);

  useEffect(() => {
    if (!workspace.ready) return undefined;

    let cancelled = false;
    setContentReady(false);
    setEditorReady(false);
    setEditorHandle(null);
    setLoadError(null);
    setLoadingStatus('');

    async function loadContent() {
      try {
        const base64 = await workspace.readBinary();
        let nextDiskRevision = '';
        try {
          const statInfo = await window.nas4usb.fs.stat(relativePath);
          nextDiskRevision = statInfo?.modifiedAt ?? '';
        } catch {
          // diskRevision is optional; load should still succeed.
        }

        if (cancelled) return;
        hwpxBase64Ref.current = base64;
        diskRevisionRef.current = nextDiskRevision;
        setContentReady(true);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load HWPX');
        }
      }
    }

    loadContent();

    return () => {
      cancelled = true;
    };
  }, [workspace.ready, workspace.sessionId, workspace.readBinary, relativePath]);

  useEffect(() => {
    if (!contentReady) return undefined;

    let cancelled = false;
    let mountAttempts = 0;
    let retryTimer = null;

    async function mountEditor() {
      if (cancelled || !mountRef.current) return;

      setLoadingStatus('rhwp-studio 초기화 중…');

      try {
        const rhwp = await loadRhwpModule();
        if (cancelled || !mountRef.current) return;
        if (!rhwp) {
          throw new Error('@rhwp/core 코어를 불러오지 못했습니다.');
        }

        mountRef.current.innerHTML = '';
        const mountPromise = rhwp.mount(mountRef.current, {
          fileName,
          relativePath,
          hwpxBase64: hwpxBase64Ref.current,
          onLoadError: (err) => {
            if (!cancelled) setLoadError(err.message);
          },
          onStudioStatus: (text) => {
            if (!cancelled && text) setLoadingStatus(text);
          },
        });

        let timeoutId = null;
        const timeoutPromise = new Promise((_, reject) => {
          timeoutId = window.setTimeout(() => {
            reject(
              new Error(
                'HWPX 로드 시간이 초과되었습니다. 문서가 크거나 rhwp-studio 초기화가 지연되었을 수 있습니다. 탭을 닫았다가 다시 열어 주세요.',
              ),
            );
          }, MOUNT_TIMEOUT_MS);
        });

        let editor;
        try {
          editor = await Promise.race([mountPromise, timeoutPromise]);
        } finally {
          if (timeoutId) window.clearTimeout(timeoutId);
        }
        if (cancelled) {
          editor.destroy?.();
          return;
        }

        setEditorHandle(editor);
        setEditorReady(true);
        setLoadingStatus('');
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to mount rhwp');
        }
      }
    }

    function tryMount() {
      if (cancelled) return;
      if (mountRef.current) {
        void mountEditor();
        return;
      }
      mountAttempts += 1;
      if (mountAttempts > 40) {
        setLoadError('rhwp 마운트 영역을 준비하지 못했습니다.');
        return;
      }
      retryTimer = window.setTimeout(tryMount, 50);
    }

    tryMount();

    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      unbindRef.current?.();
      unbindRef.current = null;
      setEditorHandle((current) => {
        current?.destroy?.();
        return null;
      });
    };
  }, [contentReady, fileName, relativePath]);

  useEffect(() => {
    editorHandleRef.current = editorHandle;
  }, [editorHandle]);

  useEffect(() => {
    if (!editorReady || !doc || !editorHandle) return undefined;

    unbindRef.current?.();
    unbindRef.current = bindRhwpEditor(doc, editorHandle, {
      initialBase64: hwpxBase64Ref.current,
      synced: true,
      provider,
      diskRevision: diskRevisionRef.current,
      readOnly: shareReadOnly,
    });
    setBound(true);

    return () => {
      unbindRef.current?.();
      unbindRef.current = null;
      editorHandle.setEditable?.(false);
      setBound(false);
    };
  }, [editorReady, doc, editorHandle, provider, shareReadOnly]);

  const persistLive = async ({ archive = true } = {}) => {
    const handle = editorHandleRef.current;
    if (shareReadOnly) return false;
    if (!workspace.ready || !handle) return false;
    setSaving(true);
    try {
      const base64 = handle.exportHwpxBase64
        ? await handle.exportHwpxBase64()
        : handle.getHwpxBase64?.() ?? hwpxBase64Ref.current;
      await workspace.writeBinary(base64);
      hwpxBase64Ref.current = base64;
      if (archive) {
        await workspace.commit();
        try {
          const statInfo = await window.nas4usb.fs.stat(relativePath);
          setTextDiskRevision(doc, 'documentBase64', statInfo?.modifiedAt ?? '');
        } catch {
          // ignore optional revision update
        }
      }
      return true;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '편집 내용을 저장하지 못했습니다.');
      throw err;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    try {
      await persistLive({ archive: true });
    } catch {
      // error already shown
    }
  };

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

  const readLiveHwpxBase64 = useCallback(async () => {
    const handle = editorHandleRef.current;
    if (handle?.exportHwpxBase64) {
      return handle.exportHwpxBase64();
    }
    if (handle?.getHwpxBase64) {
      return handle.getHwpxBase64();
    }
    return hwpxBase64Ref.current;
  }, []);

  const handleExportMarkdown = useCallback(async () => {
    if (exportingPdf || exportingMarkdown || importingMarkdown || printing) return;
    setExportingMarkdown(true);
    setLoadError(null);
    try {
      const { exportHwpxBase64AsMarkdown } = await import('../../lib/hwpx/exportHwpxAsMarkdown.js');
      const saved = await exportHwpxBase64AsMarkdown(fileName, await readLiveHwpxBase64());
      if (!saved) return;
      const { showAppAlert } = await import('../../lib/nativeDialog.js');
      await showAppAlert({
        title: 'Markdown으로 내보내기',
        body: `내보냈습니다.\n${saved.absolutePath ?? saved.fileName}`,
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Markdown으로 내보내기에 실패했습니다.');
    } finally {
      setExportingMarkdown(false);
    }
  }, [exportingMarkdown, exportingPdf, fileName, importingMarkdown, printing, readLiveHwpxBase64]);

  const handleImportMarkdown = useCallback(() => {
    if (shareReadOnly || exportingPdf || exportingMarkdown || importingMarkdown || printing) return;
    markdownImportInputRef.current?.click();
  }, [exportingMarkdown, exportingPdf, importingMarkdown, printing, shareReadOnly]);

  const handleImportMarkdownPicked = useCallback(
    async (event) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = '';
      if (!file || shareReadOnly) return;
      if (exportingPdf || exportingMarkdown || importingMarkdown || printing) return;

      const { showAppChoice } = await import('../../lib/nativeDialog.js');
      const choice = await showAppChoice({
        title: 'Markdown 가져오기',
        body: '현재 HWPX 내용을 선택한 Markdown으로 바꿀까요?\n(KORDOC으로 HWPX로 변환합니다.)',
        primaryLabel: '바꾸기',
        cancelLabel: '취소',
      });
      if (choice !== 'primary') return;

      setImportingMarkdown(true);
      setLoadError(null);
      try {
        const markdown = await file.text();
        const { convertMarkdownToHwpxBase64 } = await import('../../lib/text/exportMarkdownAsHwpx.js');
        const nextBase64 = await convertMarkdownToHwpxBase64(markdown);
        const handle = editorHandleRef.current;
        if (!handle?.setHwpxBase64) {
          throw new Error('HWPX 편집기가 아직 준비되지 않았습니다.');
        }
        await handle.setHwpxBase64(nextBase64, 'import');
        hwpxBase64Ref.current = nextBase64;
        await workspace.writeBinary(nextBase64);
        try {
          const statInfo = await window.nas4usb.fs.stat(relativePath);
          diskRevisionRef.current = statInfo?.modifiedAt ?? '';
          if (doc) setTextDiskRevision(doc, 'documentBase64', diskRevisionRef.current);
        } catch {
          // diskRevision is optional
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Markdown 가져오기에 실패했습니다.');
      } finally {
        setImportingMarkdown(false);
      }
    },
    [
      doc,
      exportingMarkdown,
      exportingPdf,
      importingMarkdown,
      printing,
      relativePath,
      shareReadOnly,
      workspace,
    ],
  );

  const handleExportPdf = useCallback(async () => {
    if (exportingPdf || exportingMarkdown || importingMarkdown || printing) return;
    setExportingPdf(true);
    setLoadError(null);
    try {
      const mod = await import('../../lib/hwpx/exportHwpxDocument.js');
      let pages = [];
      try {
        pages = (await editorHandleRef.current?.exportPageSvgs?.()) ?? [];
      } catch {
        pages = [];
      }
      const saved =
        pages.length > 0
          ? await mod.exportHwpxPagesAsPdf(pages, fileName)
          : await mod.exportHwpxBase64AsPdf(await readLiveHwpxBase64(), fileName);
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
  }, [exportingMarkdown, exportingPdf, fileName, importingMarkdown, printing, readLiveHwpxBase64]);

  const handlePrint = useCallback(async () => {
    if (exportingPdf || exportingMarkdown || importingMarkdown || printing) return;
    setPrinting(true);
    setLoadError(null);
    try {
      const mod = await import('../../lib/hwpx/exportHwpxDocument.js');
      let pages = [];
      try {
        pages = (await editorHandleRef.current?.exportPageSvgs?.()) ?? [];
      } catch {
        pages = [];
      }
      if (pages.length > 0) {
        await mod.printHwpxPages(pages, fileName);
        return;
      }
      await mod.printHwpxBase64(await readLiveHwpxBase64(), fileName);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '인쇄에 실패했습니다.');
    } finally {
      setPrinting(false);
    }
  }, [exportingMarkdown, exportingPdf, fileName, importingMarkdown, printing, readLiveHwpxBase64]);

  const handleClose = async () => {
    const canFlush = Boolean(!shareReadOnly && editorHandleRef.current && editorReady);
    await persistAndCloseEditor({
      closingRef,
      persist: canFlush ? () => persistLive({ archive: false }) : undefined,
      cleanup: () => {
        unbindRef.current?.();
        unbindRef.current = null;
      },
      closeWorkspace: () => workspace.close(),
      onClose,
    });
  };

  // Restore already overwrote the file on disk (and archived the pre-restore state) —
  // push the restored bytes into the live rhwp handle + Y.doc snapshot, mirroring handleSave.
  const handleRestoreHistory = async (base64) => {
    await editorHandle?.setHwpxBase64?.(base64, 'restore');
    hwpxBase64Ref.current = base64;
    await workspace.writeBinary(base64);
    try {
      const statInfo = await window.nas4usb.fs.stat(relativePath);
      diskRevisionRef.current = statInfo?.modifiedAt ?? '';
      if (doc) setTextDiskRevision(doc, 'documentBase64', diskRevisionRef.current);
    } catch {
      // diskRevision is optional
    }
  };

  const peerCount = useAwarenessPeerCount(provider);
  const remotePeerCount = peerCount != null ? Math.max(0, peerCount - 1) : null;
  const lanEndpoints = getLanWsEndpoints(syncInfo, roomId).join(' · ');
  const isLoading = !loadError && (workspace.loading || !contentReady || !editorReady);
  const waitingSync = editorReady && Boolean(editorHandle) && Boolean(doc) && !bound;

  return (
    <>
      <EditorModal
        title={fileName}
        subtitle={`HWPX · room ${roomId} · ${lanEndpoints}`}
        status={status}
        synced={synced}
        peerCount={peerCount}
        saving={saving}
        saveDisabled={shareReadOnly || waitingSync}
        hideSave={shareReadOnly}
        hideHistory={shareReadOnly}
        onShowHistory={() => setShowHistory(true)}
        onImportMarkdown={
          isLoading || shareReadOnly ? undefined : handleImportMarkdown
        }
        importingMarkdown={importingMarkdown}
        onExportMarkdown={isLoading ? undefined : handleExportMarkdown}
        exportingMarkdown={exportingMarkdown}
        onExportPdf={isLoading ? undefined : handleExportPdf}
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
            ? `rhwp ${RHWP_VERSION} · 공유(보기 전용) · 편집·저장 불가`
            : loadError
              ? 'rhwp 로드 실패'
              : editorHandle
                ? waitingSync
                  ? `rhwp ${RHWP_VERSION} · rhwp-studio · Y.js 연결 중…`
                  : remotePeerCount != null && remotePeerCount > 0
                    ? `rhwp ${RHWP_VERSION} · rhwp-studio · LAN 협업 편집 (협업자 ${remotePeerCount}명 · room ${roomId})`
                    : `rhwp ${RHWP_VERSION} · rhwp-studio · HWPX LAN 협업 편집 · room ${roomId} · 작성 내용 저장 시 HWPX 유지`
                : `rhwp ${RHWP_VERSION} · rhwp-studio 초기화 중…`}
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col">
          {isLoading && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/80 text-sm text-nas-muted">
              <span>{loadingStatus || 'HWPX 로드 및 rhwp-studio 마운트 중…'}</span>
              <span className="text-xs text-slate-400">
                WASM 초기화·문서 렌더링 중입니다. 큰 문서는 최대 3분까지 걸릴 수 있습니다.
              </span>
            </div>
          )}

          <div ref={mountRef} className="min-h-0 flex-1 overflow-hidden" />
        </div>
      </EditorModal>

      <input
        ref={markdownImportInputRef}
        type="file"
        accept=".md,.markdown,text/markdown,text/x-markdown"
        hidden
        onChange={handleImportMarkdownPicked}
      />

      <HistoryModal
        open={showHistory}
        onClose={() => setShowHistory(false)}
        relativePath={relativePath}
        fileName={fileName}
        extension="hwpx"
        onRestored={handleRestoreHistory}
      />
    </>
  );
}
