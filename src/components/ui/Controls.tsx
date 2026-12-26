import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Clock, X, Info, Inbox } from 'lucide-react';
import type { ToastMessage } from '../../types';

export const ToastHost: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div
      className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const Icon = t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? XCircle : Info;
        const accent = t.color
          ? `text-[${t.color}]`
          : t.kind === 'success'
            ? 'text-[var(--status-success)]'
            : t.kind === 'error'
              ? 'text-[var(--status-danger)]'
              : 'text-[var(--accent-primary)]';
        return (
          <div
            key={t.id}
            className="pointer-events-auto surface-glass rounded-2xl px-4 py-3 flex items-start gap-3 shadow-2xl border border-[var(--border-strong)] transition-transform duration-200"
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${accent}`} />
            <p className="text-sm text-[var(--text-main)] flex-1 leading-snug">{t.message}</p>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const Modal: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  widthClass?: string;
  children: React.ReactNode;
}> = ({ open, title, subtitle, onClose, widthClass = 'max-w-lg', children }) => {
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`surface-card w-full ${widthClass} max-h-[90vh] flex flex-col overflow-hidden border border-[var(--border-strong)]`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[var(--border-subtle)] shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[var(--text-main)] truncate">{title}</h2>
            {subtitle && (
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-inset)] transition-colors shrink-0"
            aria-label={`Close ${title}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ open, title, description, confirmLabel, danger = false, loading = false, onConfirm, onCancel }) => {
  return (
    <Modal open={open} title={title} onClose={onCancel} widthClass="max-w-md">
      <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{description}</p>
      <div className="flex items-center justify-end gap-2.5 mt-6">
        <button type="button" onClick={onCancel} className="btn-secondary px-4 py-2 text-sm whitespace-nowrap shrink-0">
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={`px-4 py-2 text-sm font-semibold rounded-xl transition-opacity whitespace-nowrap shrink-0 disabled:opacity-50 ${
            danger
              ? 'bg-[var(--status-danger)] text-[#0B0D12] hover:opacity-90'
              : 'btn-primary'
          }`}
        >
          {loading ? 'Processing...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
};

export const Avatar: React.FC<{
  name: string;
  filename?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}> = ({ name, filename, size = 'md' }) => {
  const [failed, setFailed] = useState(false);
  const dims =
    size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
      ? 'w-14 h-14 text-lg'
      : size === 'xl'
      ? 'w-20 h-20 text-2xl'
      : 'w-10 h-10 text-sm';

  const initials = (name || '?')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (filename && !failed) {
    return (
      <img
        src={`/api/uploads/profile/${encodeURIComponent(filename)}`}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dims} rounded-2xl object-cover shrink-0 border border-[var(--border-subtle)] bg-[var(--bg-inset)]`}
      />
    );
  }
  return (
    <div
      className={`${dims} rounded-2xl shrink-0 flex items-center justify-center font-semibold bg-[var(--accent-soft)] text-[var(--accent-primary)] border border-[var(--border-subtle)]`}
      aria-label={name}
    >
      {initials}
    </div>
  );
};

/**
 * Semantic status readout using unboxed text + icon (zero pill enclosures per design discipline).
 */
export const StatusLabel: React.FC<{ status: string }> = ({ status }) => {
  const norm = status.toLowerCase();
  if (norm === 'present' || norm === 'active' || norm === 'approved' || norm === 'verified' || norm === 'healthy') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-success)] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        {status}
      </span>
    );
  }
  if (norm === 'late' || norm === 'half-day' || norm === 'pending' || norm === 'incomplete' || norm === 'important') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-warning)] whitespace-nowrap">
        {norm === 'pending' || norm === 'late' ? (
          <Clock className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        )}
        {status}
      </span>
    );
  }
  if (norm === 'absent' || norm === 'rejected' || norm === 'deactivated' || norm === 'inactive' || norm === 'corrupted' || norm === 'urgent') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-danger)] whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        {status}
      </span>
    );
  }
  return <span className="text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap">{status}</span>;
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="py-12 px-6 text-center flex flex-col items-center justify-center gap-2.5">
    <div className="w-11 h-11 rounded-2xl bg-[var(--bg-inset)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)]">
      <Inbox className="w-5 h-5" />
    </div>
    <h3 className="text-sm font-semibold text-[var(--text-main)]">{title}</h3>
    <p className="text-xs text-[var(--text-secondary)] max-w-xs leading-relaxed">{description}</p>
    {action && <div className="mt-2">{action}</div>}
  </div>
);

export const SkeletonRows: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="space-y-3 p-4" aria-label="Loading records">
    {Array.from({ length: rows }).map((_, i) => (
      <div
        key={i}
        className="h-11 rounded-xl bg-[var(--bg-inset)] animate-pulse"
        style={{ opacity: 1 - i * 0.12 }}
      />
    ))}
  </div>
);

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-main)] [text-wrap:balance]">
        {title}
      </h1>
      {subtitle && (
        <p className="text-sm text-[var(--text-secondary)] mt-1">{subtitle}</p>
      )}
    </div>
    {actions && <div className="flex items-center gap-2.5 shrink-0 flex-wrap">{actions}</div>}
  </div>
);
