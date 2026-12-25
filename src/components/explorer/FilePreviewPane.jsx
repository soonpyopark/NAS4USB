import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTouchUi } from '../../hooks/useTouchUi.js';
import { getImageMimeType } from '../../lib/media/mediaTypes.js';
import { buildMediaStreamUrl } from '../../lib/media/streamUrl.js';
import { entryExtensionOf, isSecFileName } from '../../lib/filePassword/secPaths.js';
import { readWorkspacePlainBase64 } from '../../lib/filePassword/io.js';
import { decodeTextBase64 } from '../../lib/text/textIO.js';
import { renderMarkdown } from '../../lib/text/markdown.js';
import {
  contextMenuClientPoint,
  getFilePreviewKind,
  selectedTextInPreview,
} from '../../lib/filePreview.js';
import { copyTextToClipboard } from '../../lib/shareLink.js';
import {
  snapshotCopiedTiptapSelection,
  writeCopiedTiptapClipboardPayload,
} from '../../lib/tiptap/copyClipboardHtml.js';
import ContextMenu from './ContextMenu.jsx';
import {
  folderPreviewCrumbs,
  folderPreviewParentPath,
  listFolderPreviewEntries,
} from '../../lib/folderPreview.js';
import { getBaseName, getParentPath } from '../../lib/fsPaths.js';
import { useExternalFolders } from '../../hooks/useExternalFolders.js';
import { useFolderOrder } from '../../hooks/useFolderOrder.js';
import { labelForExternalMountPath } from '../../../shared/externalFolders.js';
import { resolveComicFirstPage } from '../../lib/comicReader/firstPage.js';
import { resolvePdfFirstPage } from '../../lib/pdf/firstPage.js';
import { resolveWb4sPreview } from '../../lib/wb4s/previewWb4s.js';
import { resolveVideoFirstFrame } from '../../lib/media/videoFirstFrame.js';
import PreviewAudioPlayer from './PreviewAudioPlayer.jsx';
import PreviewSpreadsheet from './PreviewSpreadsheet.jsx';
import { sanitizePreviewHtml } from '../../lib/previewHtml.js';
import FileIcon from './FileIcon.jsx';
import RenamableFileTitle from '../common/RenamableFileTitle.jsx';
import HtmlPreviewFrame from '../editors/HtmlPreviewFrame.jsx';
import { highlightPlainTextToHtml, highlightTextInElement } from '../../lib/searchHighlight.js';
import { buildFileIndentInfo, filterCollapsedEntries } from '../../../shared/fileIndent.js';
import { formatByteSize } from '../../../shared/videoPreviewCache.js';

const PREVIEW_INDENT_STEP_PX = 20;
const PREVIEW_COLLAPSE_SLOT = 'file-preview-pane__folder-chevron-slot';

function formatPreviewDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ko-KR', { year: '2-digit', month: '2-digit', day: '2-digit' });
}

function PreviewIndentChevron({ expanded }) {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      {expanded ? (
        <path d="M4.5 7h11L10 15.5 4.5 7z" />
      ) : (
        <path d="M7 4.5v11L15.5 10 7 4.5z" />
      )}
    </svg>
  );
}

/**
 * @param {string} relativePath
 * @returns {import('../../types/nas4usb.d.ts').FsEntry}
 */
function folderStub(relativePath) {
  return {
    name: getBaseName(relativePath) || '폴더',
    relativePath,
    isDirectory: true,
    size: 0,
    modifiedAt: '',
    extension: null,
  };
}

const TipTapEditorView = lazy(() => import('../editors/TipTapEditorView.jsx'));

const TEXT_PREVIEW_LIMIT = 400_000;

/**
 * @param {{
 *   entry: import('../../types/nas4usb.d.ts').FsEntry | null,
 *   open: boolean,
 *   canView?: boolean,
 *   onClose: () => void,
 *   onOpenFull?: (entry: import('../../types/nas4usb.d.ts').FsEntry) => void,
 *   onRenameTitle?: (entry: import('../../types/nas4usb.d.ts').FsEntry) => void,
 *   onPreview?: (entry: import('../../types/nas4usb.d.ts').FsEntry) => void,
 *   previewAnchorPath?: string | null,
 *   currentPath?: string | null,
 *   folderColorMap?: Record<string, string>,
 *   nameBoldMap?: Record<string, boolean>,
 *   fileLevelMap?: Record<string, number>,
 *   fileCollapsedMap?: Record<string, boolean>,
 *   onToggleCollapse?: (entry: import('../../types/nas4usb.d.ts').FsEntry, nextCollapsed?: boolean) => void,
 *   highlightQuery?: string,
 *   split?: boolean,
 *   paneWidth?: number,
 * }} props
 */
export default function FilePreviewPane({
  entry,
  open,
  split = false,
  paneWidth = 420,
  canView = true,
  highlightQuery = '',
  onClose,
  onOpenFull,
  onRenameTitle,
  onPreview,
  previewAnchorPath = null,
  currentPath = null,
  folderColorMap = {},
  nameBoldMap = {},
  fileLevelMap = {},
  fileCollapsedMap = {},
  onToggleCollapse,
}) {
  const kind = getFilePreviewKind(entry);
  const locked = Boolean(entry && isSecFileName(entry.relativePath || entry.name));
  const touchUi = useTouchUi();
  const { folderOrderMap } = useFolderOrder();
  const externalFolders = useExternalFolders();
  const listingPath = entry?.isDirectory
    ? entry.relativePath
    : getParentPath(entry?.relativePath ?? '.');
  const parentPath = !entry
    ? null
    : entry.isDirectory
      ? folderPreviewParentPath(entry.relativePath, previewAnchorPath)
      : listingPath;
  const crumbs = folderPreviewCrumbs(previewAnchorPath, listingPath, externalFolders);
  const titleName =
    labelForExternalMountPath(entry?.relativePath, externalFolders) || entry?.name || '미리보기';
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [html, setHtml] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [pageCount, setPageCount] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [tiptapContent, setTiptapContent] = useState(null);
  const [tiptapResolveFileUrl, setTiptapResolveFileUrl] = useState(null);
  const [wb4sMeta, setWb4sMeta] = useState(
    /** @type {import('../../lib/wb4s/previewWb4s.js').Wb4sPreviewMeta | null} */ (null),
  );
  const [wb4sSource, setWb4sSource] = useState(
    /** @type {'stored' | 'generated' | 'meta' | ''} */ (''),
  );
  const [spreadsheetSheets, setSpreadsheetSheets] = useState(
    /** @type {import('@fortune-sheet/core').Sheet[]} */ ([]),
  );
  const [folderEntries, setFolderEntries] = useState(
    /** @type {import('../../types/nas4usb.d.ts').FsEntry[]} */ ([]),
  );
  const [folderCounts, setFolderCounts] = useState({ folders: 0, files: 0, total: 0, truncated: false });
  const [folderLoading, setFolderLoading] = useState(false);
  const [folderError, setFolderError] = useState('');
  const markdownHighlightRef = useRef(/** @type {HTMLElement | null} */ (null));
  const paneRef = useRef(/** @type {HTMLElement | null} */ (null));
  const tiptapEditorRef = useRef(/** @type {import('@tiptap/core').Editor | null} */ (null));
  const tiptapResolveFileUrlRef = useRef(tiptapResolveFileUrl);
  tiptapResolveFileUrlRef.current = tiptapResolveFileUrl;
  const [copyMenu, setCopyMenu] = useState(
    /** @type {{ x: number, y: number, text: string, html?: string } | null} */ (null),
  );
  const folderIndentInfo = useMemo(
    () => buildFileIndentInfo(folderEntries, fileLevelMap, fileCollapsedMap),
    [folderEntries, fileLevelMap, fileCollapsedMap],
  );
  const visibleFolderEntries = useMemo(
    () => filterCollapsedEntries(folderEntries, fileLevelMap, fileCollapsedMap),
    [folderEntries, fileLevelMap, fileCollapsedMap],
  );

  useEffect(() => {
    let cancelled = false;
    /** @type {(() => void | Promise<void>) | null} */
    let revoke = null;

    setLoading(Boolean(open && entry && kind && kind !== 'folder' && canView && !locked));
    setError('');
    setText('');
    setHtml('');
    setImageUrl('');
    setPageCount(0);
    setTruncated(false);
    setTiptapContent(null);
    setTiptapResolveFileUrl(null);
    setWb4sMeta(null);
    setWb4sSource('');
    setSpreadsheetSheets([]);
    tiptapEditorRef.current = null;

    if (!open || !entry || !kind || kind === 'folder' || !canView || locked) {
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      try {
        if (kind === 'image') {
          const locked = isSecFileName(entry.relativePath);
          if (locked) {
            const { base64ToBytes } = await import('../../lib/bytes.js');
            const plain = await readWorkspacePlainBase64(entry.relativePath);
            const url = URL.createObjectURL(
              new Blob([base64ToBytes(plain)], { type: getImageMimeType(entryExtensionOf(entry)) }),
            );
            revoke = () => URL.revokeObjectURL(url);
            if (!cancelled) setImageUrl(url);
          } else if (!cancelled) {
            setImageUrl(buildMediaStreamUrl(entry.relativePath));
          }
        } else if (kind === 'hwpx') {
          const { parseHwpxBase64 } = await import('../../lib/hwpx/hwpxIO.js');
          const plain = await readWorkspacePlainBase64(entry.relativePath);
          const parsed = await parseHwpxBase64(plain);
          if (!cancelled) setHtml(sanitizePreviewHtml(parsed.html) || '<p>(빈 문서)</p>');
        } else if (kind === 'spreadsheet') {
          const { getSpreadsheetKind, parseSpreadsheetBase64 } = await import('../../lib/xlsx/xlsxIO.js');
          const plain = await readWorkspacePlainBase64(entry.relativePath);
          const parsed = await parseSpreadsheetBase64(plain, {
            kind: getSpreadsheetKind(entry.name || entry.relativePath),
          });
          if (!cancelled) setSpreadsheetSheets(parsed.sheets);
        } else if (kind === 'text' || kind === 'markdown' || kind === 'html') {
          const plain = await readWorkspacePlainBase64(entry.relativePath);
          let next = decodeTextBase64(plain);
          if (kind !== 'html' && next.length > TEXT_PREVIEW_LIMIT) {
            next = next.slice(0, TEXT_PREVIEW_LIMIT);
            if (!cancelled) setTruncated(true);
          }
          if (!cancelled) {
            if (kind === 'markdown') setHtml(renderMarkdown(next));
            else setText(next);
          }
        } else if (kind === 'tiptap') {
          const { base64ToBytes } = await import('../../lib/bytes.js');
          const { parseTiptapFileBase64, readSidecarAssets } = await import('../../lib/tiptap/package.js');
          const { packageAssetUrlToFileName, normalizeTiptapAssetUrls, assetFileNameFromAnyUrl } =
            await import('../../lib/tiptap/assetUrls.js');
          const { guessMimeFromFileName } = await import('../../../shared/mediaTypes.js');
          const plain = await readWorkspacePlainBase64(entry.relativePath);
          const parsed = await parseTiptapFileBase64(plain);
          const sidecar = await readSidecarAssets(entry.relativePath);
          /** @type {string[]} */
          const blobUrls = [];
          const blobUrlByFileName = new Map();
          const addAsset = (fileName, base64) => {
            if (!fileName || !base64 || blobUrlByFileName.has(fileName)) return;
            const blob = new Blob([base64ToBytes(base64)], { type: guessMimeFromFileName(fileName) });
            const blobUrl = URL.createObjectURL(blob);
            blobUrls.push(blobUrl);
            blobUrlByFileName.set(fileName, blobUrl);
          };
          for (const asset of parsed.embeddedAssets) {
            addAsset(packageAssetUrlToFileName(asset.path) ?? asset.path, asset.base64);
          }
          for (const asset of sidecar) {
            addAsset(asset.fileName, asset.base64);
          }
          revoke = () => {
            for (const url of blobUrls) URL.revokeObjectURL(url);
          };
          if (!cancelled) {
            setTiptapResolveFileUrl(() => async (url) => {
              const fileName =
                packageAssetUrlToFileName(url) || assetFileNameFromAnyUrl(url, entry.relativePath);
              if (fileName && blobUrlByFileName.has(fileName)) {
                return blobUrlByFileName.get(fileName);
              }
              return url;
            });
            setTiptapContent(normalizeTiptapAssetUrls(parsed.content, entry.relativePath));
          }
        } else if (kind === 'comic' || kind === 'pdf') {
          const first =
            kind === 'pdf'
              ? await resolvePdfFirstPage(entry.relativePath)
              : await resolveComicFirstPage(entry.relativePath, entryExtensionOf(entry));
          revoke = first.revoke;
          if (!cancelled) {
            setImageUrl(first.url);
            setPageCount(first.pageCount);
            if (!first.url) setError('표시할 페이지가 없습니다.');
          }
        } else if (kind === 'wb4s') {
          const plain = await readWorkspacePlainBase64(entry.relativePath);
          const preview = await resolveWb4sPreview(decodeTextBase64(plain));
          if (!cancelled) {
            setImageUrl(preview.imageUrl);
            setWb4sMeta(preview.meta);
            setWb4sSource(preview.source);
          }
        } else if (kind === 'video') {
          const first = await resolveVideoFirstFrame(entry.relativePath);
          revoke = first.revoke;
          if (!cancelled) setImageUrl(first.url);
        }
        if (!cancelled) setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '미리보기를 불러오지 못했습니다.');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      void revoke?.();
    };
  }, [open, entry?.relativePath, kind, canView, locked]);

  useEffect(() => {
    let cancelled = false;
    setFolderEntries([]);
    setFolderCounts({ folders: 0, files: 0, total: 0, truncated: false });
    setFolderError('');
    if (!open || !entry || kind !== 'folder' || !canView) {
      setFolderLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setFolderLoading(true);
    (async () => {
      try {
        const result = await listFolderPreviewEntries(entry.relativePath, folderOrderMap);
        if (cancelled) return;
        setFolderEntries(result.entries);
        setFolderCounts({
          folders: result.folders,
          files: result.files,
          total: result.total,
          truncated: result.truncated,
        });
        setFolderLoading(false);
      } catch (err) {
        if (!cancelled) {
          setFolderError(err instanceof Error ? err.message : '폴더를 불러오지 못했습니다.');
          setFolderLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, entry?.relativePath, kind, canView, folderOrderMap]);

  useEffect(() => {
    if (!open || loading) return;
    if (kind === 'markdown' || kind === 'hwpx') {
      const root = markdownHighlightRef.current;
      if (root) highlightTextInElement(root, highlightQuery);
      return;
    }
    if (kind === 'text' && highlightQuery.trim()) {
      window.requestAnimationFrame(() => {
        document
          .querySelector('.file-preview-pane mark.nas-search-hit--active')
          ?.scrollIntoView({ block: 'center', inline: 'nearest' });
      });
    }
  }, [highlightQuery, html, kind, loading, open, text]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const handlePreviewContextMenu = useCallback((event) => {
    event.preventDefault();
    event.stopPropagation();
    const point = contextMenuClientPoint(event);
    const editor = tiptapEditorRef.current;
    if (kind === 'tiptap' && editor && !editor.isDestroyed) {
      const payload = snapshotCopiedTiptapSelection(editor.view, entry?.relativePath || '');
      if (payload) {
        setCopyMenu({ x: point.x, y: point.y, text: payload.text, html: payload.html });
        return;
      }
    }
    const text = selectedTextInPreview(paneRef.current);
    if (!text.trim()) {
      setCopyMenu(null);
      return;
    }
    setCopyMenu({ x: point.x, y: point.y, text });
  }, [entry?.relativePath, kind]);

  useEffect(() => {
    if (!open) setCopyMenu(null);
  }, [open, entry?.relativePath]);


  return (
    <div
      className={`${split ? 'file-preview-split' : 'file-preview-overlay'}${
        open ? ' file-preview-overlay--open' : ''
      }`}
      aria-hidden={!open}
      style={split && open ? { width: paneWidth } : undefined}
    >
      <aside
        ref={paneRef}
        className="file-preview-pane"
        aria-label="미리보기"
        inert={open ? undefined : true}
        onContextMenu={handlePreviewContextMenu}
      >
        <header className="file-preview-pane__header">
          <p className="file-preview-pane__title" title={titleName}>
            <RenamableFileTitle
              className="file-preview-pane__title-name"
              name={titleName}
              enabled={Boolean(entry && typeof onRenameTitle === 'function')}
              onRename={() => {
                if (entry) onRenameTitle?.(entry);
              }}
            />
            {entry && !entry.isDirectory ? (
              <span className="file-preview-pane__title-meta">{formatByteSize(entry.size)}</span>
            ) : null}
          </p>
          <div className="file-preview-pane__actions">
            {entry && typeof onOpenFull === 'function' && !(entry.isDirectory && entry.relativePath === currentPath) ? (
              <button
                type="button"
                className="file-preview-pane__btn-primary"
                onClick={() => onOpenFull(entry)}
              >
                {entry.isDirectory ? '폴더 열기' : '열기'}
              </button>
            ) : null}
            {touchUi && parentPath && typeof onPreview === 'function' ? (
              <button
                type="button"
                className="nas-btn-ghost file-preview-pane__btn"
                onClick={() => onPreview(folderStub(parentPath))}
                title="상위"
                aria-label="상위 폴더"
              >
                ↑
              </button>
            ) : null}
            {touchUi ? (
              <button type="button" className="nas-btn-ghost file-preview-pane__btn" onClick={onClose} title="닫기">
                ✕
              </button>
            ) : null}
          </div>
        </header>
        {open && entry && crumbs.length > 0 ? (
          <nav className="file-preview-pane__crumbs" aria-label="미리보기 경로">
            {crumbs.map((crumb, index) => (
              <span key={crumb.path} className="file-preview-pane__crumb">
                {index > 0 ? <span className="file-preview-pane__crumb-sep">/</span> : null}
                {(index === crumbs.length - 1 && kind === 'folder') || typeof onPreview !== 'function' ? (
                  <span className="file-preview-pane__crumb-current">{crumb.name}</span>
                ) : (
                  <button
                    type="button"
                    className="file-preview-pane__crumb-btn"
                    onClick={() => onPreview(folderStub(crumb.path))}
                  >
                    {crumb.name}
                  </button>
                )}
              </span>
            ))}
          </nav>
        ) : null}

        <div className="file-preview-pane__body">
          {!entry ? (
            <p className="file-preview-pane__empty">미리볼 항목을 선택하세요.</p>
          ) : !canView ? (
            <p className="file-preview-pane__empty">이 항목을 열람할 권한이 없습니다.</p>
          ) : locked ? (
            <p className="file-preview-pane__empty">
              비밀번호가 설정된 파일입니다. 내용을 보려면 [열기(편집)]를 누르세요.
            </p>
          ) : !kind ? (
            <p className="file-preview-pane__empty">이 형식은 아직 미리볼 수 없습니다.</p>
          ) : kind === 'folder' ? (
            folderLoading ? (
              <p className="file-preview-pane__empty">불러오는 중…</p>
            ) : folderError ? (
              <p className="file-preview-pane__empty">{folderError}</p>
            ) : (
              <div className="file-preview-pane__folder">
                {folderEntries.length === 0 ? (
                  <>
                    <p className="file-preview-pane__folder-meta">
                      {`폴더 ${folderCounts.folders.toLocaleString('ko-KR')}개 · 파일 ${folderCounts.files.toLocaleString('ko-KR')}개`}
                    </p>
                    <p className="file-preview-pane__empty">폴더가 비어 있습니다.</p>
                  </>
                ) : (
                  <>
                    <div className="file-preview-pane__folder-head">
                      <span
                        className="file-preview-pane__folder-name"
                        title={`이름(폴더 ${folderCounts.folders.toLocaleString('ko-KR')}개 · 파일 ${folderCounts.files.toLocaleString('ko-KR')}개)`}
                      >
                        {`이름(폴더 ${folderCounts.folders.toLocaleString('ko-KR')}개 · 파일 ${folderCounts.files.toLocaleString('ko-KR')}개)`}
                      </span>
                      <span className="file-preview-pane__folder-date">수정한 날짜</span>
                      <span className="file-preview-pane__folder-size">크기</span>
                    </div>
                    <ul className="file-preview-pane__folder-list">
                      {visibleFolderEntries.map((child) => {
                        const indent = child.isDirectory
                          ? null
                          : folderIndentInfo[child.relativePath];
                        const indentLevel = indent?.level || 0;
                        const hasChildren = Boolean(indent?.hasChildren);
                        const collapsed = Boolean(indent?.collapsed);
                        return (
                          <li key={child.relativePath}>
                            <div
                              className="file-preview-pane__folder-item"
                              role="button"
                              tabIndex={0}
                              onClick={() => onPreview?.(child)}
                              onDoubleClick={() => onOpenFull?.(child)}
                              onKeyDown={(event) => {
                                if (event.key !== 'Enter' && event.key !== ' ') return;
                                event.preventDefault();
                                onPreview?.(child);
                              }}
                            >
                              <span
                                className="file-preview-pane__folder-main"
                                style={
                                  indentLevel > 0
                                    ? { paddingLeft: `${indentLevel * PREVIEW_INDENT_STEP_PX}px` }
                                    : undefined
                                }
                              >
                                {hasChildren ? (
                                  <button
                                    type="button"
                                    className={`${PREVIEW_COLLAPSE_SLOT} is-button`}
                                    title={collapsed ? '하위 파일 펼치기' : '하위 파일 접기'}
                                    aria-label={collapsed ? '하위 파일 펼치기' : '하위 파일 접기'}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      onToggleCollapse?.(child, !collapsed);
                                    }}
                                  >
                                    <PreviewIndentChevron expanded={!collapsed} />
                                  </button>
                                ) : (
                                  <span className={PREVIEW_COLLAPSE_SLOT} aria-hidden="true" />
                                )}
                                <FileIcon
                                  entry={child}
                                  folderColor={folderColorMap[child.relativePath]}
                                  nameBold={Boolean(nameBoldMap[child.relativePath])}
                                  className="h-5 w-5 shrink-0"
                                />
                                <span
                                  className={`file-preview-pane__folder-name${
                                    nameBoldMap[child.relativePath] ? ' is-bold' : ''
                                  }`}
                                  title={child.name}
                                >
                                  {child.name}
                                </span>
                              </span>
                              <span className="file-preview-pane__folder-date">
                                {formatPreviewDate(child.modifiedAt)}
                              </span>
                              <span className="file-preview-pane__folder-size">
                                {child.isDirectory ? '—' : formatByteSize(child.size)}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
                {folderCounts.truncated ? (
                  <p className="file-preview-pane__caption file-preview-pane__folder-more">
                    앞 {folderEntries.length.toLocaleString('ko-KR')}개만 표시합니다. 전체를 보려면
                    폴더를 여세요.
                  </p>
                ) : null}
              </div>
            )
          ) : loading ? (
            <p className="file-preview-pane__empty">불러오는 중…</p>
          ) : error ? (
            <p className="file-preview-pane__empty">{error}</p>
          ) : kind === 'image' || kind === 'comic' || kind === 'pdf' || kind === 'video' ? (
            <div className="file-preview-pane__media">
              {imageUrl ? (
                <img src={imageUrl} alt={entry.name} className="file-preview-pane__image" />
              ) : null}
              {(kind === 'comic' || kind === 'pdf') && pageCount > 0 ? (
                <p className="file-preview-pane__caption">첫 페이지 · 모두 {pageCount}페이지</p>
              ) : null}
              {kind === 'video' && imageUrl ? (
                <p className="file-preview-pane__caption">첫 화면</p>
              ) : null}
            </div>
          ) : kind === 'audio' ? (
            <PreviewAudioPlayer
              key={entry.relativePath}
              src={buildMediaStreamUrl(entry.relativePath)}
              name={entry.name}
            />
          ) : kind === 'wb4s' ? (
            <div className="file-preview-pane__media">
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt={wb4sMeta?.title || entry.name}
                  className="file-preview-pane__image file-preview-pane__image--wb4s"
                />
              ) : (
                <div className="file-preview-pane__wb4s-meta">
                  <p className="file-preview-pane__wb4s-title">{wb4sMeta?.title || '제목 없음'}</p>
                  <p className="file-preview-pane__caption">
                    획 {(wb4sMeta?.pathCount ?? 0).toLocaleString('ko-KR')} · 이미지{' '}
                    {(wb4sMeta?.imageCount ?? 0).toLocaleString('ko-KR')} · 텍스트{' '}
                    {(wb4sMeta?.textCount ?? 0).toLocaleString('ko-KR')} · 표{' '}
                    {(wb4sMeta?.tableCount ?? 0).toLocaleString('ko-KR')}
                  </p>
                </div>
              )}
            </div>
          ) : kind === 'text' ? (
            <pre
              className="file-preview-pane__text"
              dangerouslySetInnerHTML={{
                __html: highlightPlainTextToHtml(text || '(빈 파일)', highlightQuery),
              }}
            />
          ) : kind === 'html' ? (
            <div className="file-preview-pane__html">
              <HtmlPreviewFrame
                html={text}
                relativePath={entry.relativePath}
                title={entry.name}
                className="min-h-0 w-full flex-1 border-0 bg-white"
                highlightQuery={highlightQuery}
                onContextMenu={handlePreviewContextMenu}
              />
            </div>
          ) : kind === 'markdown' ? (
            <div
              ref={markdownHighlightRef}
              className="markdown-preview file-preview-pane__rich"
              dangerouslySetInnerHTML={{ __html: html || '<p>(빈 문서)</p>' }}
            />
          ) : kind === 'hwpx' ? (
            <div
              ref={markdownHighlightRef}
              className="markdown-preview file-preview-pane__rich file-preview-pane__hwpx"
              dangerouslySetInnerHTML={{ __html: html || '<p>(빈 문서)</p>' }}
            />
          ) : kind === 'spreadsheet' ? (
            <PreviewSpreadsheet key={entry.relativePath} sheets={spreadsheetSheets} />
          ) : kind === 'tiptap' && tiptapContent && tiptapResolveFileUrl ? (
            <Suspense
              fallback={<p className="file-preview-pane__empty">문서 준비 중…</p>}
            >
              <TipTapEditorView
                key={entry.relativePath}
                relativePath={entry.relativePath}
                initialContent={tiptapContent}
                collaboration={null}
                readOnly
                resolveFileUrl={tiptapResolveFileUrl}
                highlightQuery={highlightQuery}
                onReady={(editor) => {
                  tiptapEditorRef.current = editor;
                }}
                openLinkedAsOverlay={false}
                onOpenFile={(next) => {
                  onOpenFull?.({
                    name: next.name || next.fileName || next.relativePath.split('/').pop() || next.relativePath,
                    relativePath: next.relativePath,
                    isDirectory: false,
                    size: 0,
                    modifiedAt: '',
                    extension: next.extension ?? null,
                    linkHash: next.linkHash,
                  });
                }}
              />
            </Suspense>
          ) : null}
          {truncated ? (
            <p className="file-preview-pane__caption">앞부분만 표시합니다. 전체를 보려면 여세요.</p>
          ) : null}
        </div>
      </aside>
      {copyMenu ? (
        <ContextMenu
          x={copyMenu.x}
          y={copyMenu.y}
          items={[
            {
              id: 'copy-preview-text',
              label: '본문 복사하기',
              onClick: () => {
                if (copyMenu.html) {
                  void writeCopiedTiptapClipboardPayload(
                    { html: copyMenu.html, text: copyMenu.text },
                    tiptapResolveFileUrlRef.current || undefined,
                  ).catch((err) => {
                    console.warn('[preview] copy with formatting failed', err);
                    void copyTextToClipboard(copyMenu.text);
                  });
                  return;
                }
                void copyTextToClipboard(copyMenu.text);
              },
            },
          ]}
          onClose={() => setCopyMenu(null)}
        />
      ) : null}
    </div>
  );
}
