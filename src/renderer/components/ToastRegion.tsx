import React, { useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  text: string;
  kind: 'info' | 'error';
}

interface ToastItemProps {
  toast: ToastMessage;
  onDismiss: (id: string, focusNext: boolean) => void;
}

function ToastItem({ toast, onDismiss }: ToastItemProps) {
  const ref = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const dismissDelay = toast.kind === 'error' ? 7500 : 4500;

  useEffect(() => {
    const scheduleDismiss = () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        if (ref.current && ref.current.contains(document.activeElement)) {
          // Pause auto-dismiss while focus is inside the toast (modern-web-guidance)
          return;
        }
        onDismiss(toast.id, false);
      }, dismissDelay);
    };

    scheduleDismiss();
    const el = ref.current;
    const onFocusIn = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      if (el && !el.contains(e.relatedTarget as Node | null)) {
        scheduleDismiss();
      }
    };

    el?.addEventListener('focusin', onFocusIn);
    el?.addEventListener('focusout', onFocusOut);

    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      el?.removeEventListener('focusin', onFocusIn);
      el?.removeEventListener('focusout', onFocusOut);
    };
  }, [toast.id, dismissDelay, onDismiss]);

  return (
    <div
      ref={ref}
      id={`toast-${toast.id}`}
      className={toast.kind === 'error' ? 'toast-item toast-error' : 'toast-item'}
    >
      {toast.kind === 'error' ? (
        <AlertCircle size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
      ) : (
        <CheckCircle2 size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
      )}
      <span style={{ flex: 1 }}>{toast.text}</span>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id, true)}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastRegion({
  toasts,
  onDismiss,
  liveAnnouncement,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
  liveAnnouncement: string;
}) {
  const regionRef = useRef<
    (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null
  >(null);

  useEffect(() => {
    const el = regionRef.current;
    if (!el) return;
    try {
      if (toasts.length > 0) {
        if (typeof el.showPopover === 'function' && !el.matches(':popover-open')) {
          el.showPopover();
        }
      } else if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) {
        el.hidePopover();
      }
    } catch {
      // ignore if unsupported or already in target state
    }
  }, [toasts.length]);

  const handleDismiss = (id: string, userInitiated: boolean) => {
    if (userInitiated && regionRef.current) {
      const idx = toasts.findIndex((t) => t.id === id);
      const nextToast = toasts[idx + 1] ?? toasts[idx - 1];
      if (nextToast) {
        window.requestAnimationFrame(() => {
          const btn = regionRef.current?.querySelector<HTMLButtonElement>(
            `#toast-${CSS.escape(nextToast.id)} button`,
          );
          btn?.focus();
        });
      }
    }
    onDismiss(id);
  };

  return (
    <>
      <p className="sr-only">Screen reader announcements</p>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
      <div
        ref={regionRef}
        role="region"
        aria-label="Notifications"
        {...({ popover: 'manual' } as Record<string, string>)}
        className="toast-region"
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={handleDismiss} />
        ))}
      </div>
    </>
  );
}
