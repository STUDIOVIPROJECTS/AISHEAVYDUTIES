import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  title?: string;
  durationMs?: number;
  action?: ToastAction;
  dedupeKey?: string;
}

export interface ToastItem {
  id: string;
  title?: string;
  text: string;
  tone: ToastTone;
  durationMs: number;
  action?: ToastAction;
  dedupeKey?: string;
  createdAt: number;
}

export type NotifyFn = (
  text: string,
  tone?: ToastTone,
  options?: ToastOptions
) => void;

const TONE_STYLES: Record<
  ToastTone,
  {
    accentBar: string;
    iconBg: string;
    iconColor: string;
    progressBar: string;
    actionText: string;
    defaultTitle: string;
  }
> = {
  success: {
    accentBar: 'bg-emerald-600',
    iconBg: 'bg-emerald-50 border-emerald-200',
    iconColor: 'text-emerald-600',
    progressBar: 'bg-emerald-500',
    actionText: 'text-emerald-700 hover:text-emerald-800',
    defaultTitle: 'Success',
  },
  info: {
    accentBar: 'bg-slate-600',
    iconBg: 'bg-slate-100 border-slate-200',
    iconColor: 'text-slate-700',
    progressBar: 'bg-slate-400',
    actionText: 'text-slate-800 hover:text-slate-950',
    defaultTitle: 'Notice',
  },
  warning: {
    accentBar: 'bg-amber-500',
    iconBg: 'bg-amber-50 border-amber-200',
    iconColor: 'text-amber-600',
    progressBar: 'bg-amber-500',
    actionText: 'text-amber-800 hover:text-amber-950',
    defaultTitle: 'Attention',
  },
  error: {
    accentBar: 'bg-red-600',
    iconBg: 'bg-red-50 border-red-200',
    iconColor: 'text-red-600',
    progressBar: 'bg-red-600',
    actionText: 'text-red-700 hover:text-red-800',
    defaultTitle: 'Error',
  },
};

function ToastIcon({ tone, className }: { tone: ToastTone; className: string }) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 className={className} />;
    case 'warning':
      return <AlertTriangle className={className} />;
    case 'error':
      return <AlertCircle className={className} />;
    default:
      return <Info className={className} />;
  }
}

interface ToastCardProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

function ToastCard({ toast, onDismiss }: ToastCardProps) {
  const [paused, setPaused] = useState(false);
  const style = TONE_STYLES[toast.tone];
  const isUrgent = toast.tone === 'error' || toast.tone === 'warning';

  useEffect(() => {
    if (toast.durationMs <= 0 || paused) return;
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, toast.durationMs);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.durationMs, toast.createdAt, paused, onDismiss]);

  return (
    <div
      role={isUrgent ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-auto relative overflow-hidden bg-white border border-gray-200 rounded-xl shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18)] flex items-start gap-3 pl-4 pr-3 py-3 animate-[toast-in_220ms_cubic-bezier(0.16,1,0.3,1)]"
    >
      {/* Left accent stripe */}
      <span
        aria-hidden="true"
        className={`absolute left-0 top-0 bottom-0 w-1 ${style.accentBar}`}
      />

      {/* Icon badge */}
      <div
        className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${style.iconBg}`}
      >
        <ToastIcon tone={toast.tone} className={`w-4 h-4 ${style.iconColor}`} />
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1 pr-1">
        <div className="text-[11px] font-bold text-slate-900 leading-tight">
          {toast.title || style.defaultTitle}
        </div>
        <p className="text-xs text-slate-600 leading-snug mt-0.5 break-words">
          {toast.text}
        </p>
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
              onDismiss(toast.id);
            }}
            className={`mt-2 inline-flex items-center text-[11px] font-bold underline underline-offset-2 cursor-pointer ${style.actionText}`}
          >
            {toast.action.label}
          </button>
        )}
      </div>

      {/* Dismiss button */}
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      {/* Auto-dismiss progress bar */}
      {toast.durationMs > 0 && (
        <span
          aria-hidden="true"
          style={{
            animationDuration: `${toast.durationMs}ms`,
            animationPlayState: paused ? 'paused' : 'running',
          }}
          className={`absolute bottom-0 left-0 right-0 h-[2px] origin-left opacity-70 animate-[toast-progress_linear_forwards] ${style.progressBar}`}
        />
      )}
    </div>
  );
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="fixed top-[60px] sm:top-4 right-3 sm:right-4 left-3 sm:left-auto z-[80] flex flex-col gap-2.5 sm:w-full sm:max-w-[380px] pointer-events-none no-print"
    >
      {toasts.map((toast) => (
        <ToastCard key={`${toast.id}-${toast.createdAt}`} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
