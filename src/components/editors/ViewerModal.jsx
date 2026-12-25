import { AppModal, AppModalActions, AppModalButton } from '../common/AppModal.jsx';
import RenamableFileTitle from '../common/RenamableFileTitle.jsx';
import { useEditorFileRename } from '../../context/EditorFileRenameContext.jsx';
import { IconClose } from './EditorModalIcons.jsx';

export default function ViewerModal({
  title,
  titleSuffix,
  subtitle,
  readOnly = false,
  actions,
  onClose,
  allowClose = true,
  fullscreen = false,
  raised = false,
  hideHeader = false,
  children,
}) {
  const fileRename = useEditorFileRename();
  return (
    <AppModal
      open
      editor
      embedded={fullscreen}
      raised={raised}
      onClose={allowClose ? onClose : undefined}
    >
      {hideHeader ? null : (
        <header className="modal-editor-header">
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-baseline text-sm font-semibold text-[#323130]">
              <RenamableFileTitle
                className="truncate"
                name={title}
                enabled={Boolean(fileRename?.canRename)}
                onRename={fileRename?.requestRename}
              />
              {titleSuffix ? (
                <span className="ml-1 shrink-0 font-normal text-[#605e5c]">{titleSuffix}</span>
              ) : null}
            </p>
            {readOnly && <p className="truncate text-xs font-bold text-red-600">읽기전용</p>}
            {subtitle && <p className="truncate text-xs text-[#605e5c]">{subtitle}</p>}
          </div>

          <AppModalActions className="!mb-0 shrink-0">
            {actions}
            {allowClose && (
              <AppModalButton className="modal-btn--icon" title="닫기" aria-label="닫기" onClick={onClose}>
                <IconClose />
              </AppModalButton>
            )}
          </AppModalActions>
        </header>
      )}

      <div className="modal-editor-body">{children}</div>
    </AppModal>
  );
}
