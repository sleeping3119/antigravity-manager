import React, { useEffect, useId, useRef } from 'react';
import { AlertCircle, X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  title: string;
  wide?: boolean;
  closedBy?: 'any' | 'closerequest' | 'none';
  error?: string | null;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function ModalDialog({
  open,
  title,
  wide = false,
  closedBy = 'any',
  error,
  onClose,
  footer,
  children,
}: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, []);

  return (
    <dialog
      ref={ref}
      className={wide ? 'md-dialog md-dialog-wide' : 'md-dialog'}
      aria-labelledby={titleId}
      {...({ closedby: closedBy } as Record<string, string>)}
    >
      <div className="dialog-header">
        <h1 id={titleId} className="dialog-title">
          {title}
        </h1>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => ref.current?.close()}
          aria-label="Close dialog"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="dialog-body">
        {error ? (
          <div className="banner banner-error" role="alert">
            <AlertCircle size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        ) : null}
        {children}
      </div>
      {footer ? <div className="dialog-footer">{footer}</div> : null}
    </dialog>
  );
}
