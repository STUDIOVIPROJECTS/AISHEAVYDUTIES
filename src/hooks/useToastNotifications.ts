import { useCallback, useRef, useState } from 'react';
import type {
  ToastItem,
  ToastOptions,
  ToastTone,
} from '../components/ToastContainer';

export function useToastNotifications() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeqRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((curr) => curr.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (text: string, tone: ToastTone = 'info', options?: ToastOptions) => {
      const now = Date.now();
      const durationMs =
        options?.durationMs ?? (tone === 'error' || tone === 'warning' ? 5000 : 3800);
      const dedupeKey = options?.dedupeKey ?? `${tone}:${text}`;
      setToasts((curr) => {
        const existing = curr.find((t) => t.dedupeKey === dedupeKey);
        if (existing) {
          return curr.map((t) =>
            t.id === existing.id
              ? {
                  ...t,
                  text,
                  tone,
                  title: options?.title ?? t.title,
                  action: options?.action ?? t.action,
                  durationMs,
                  createdAt: now,
                }
              : t
          );
        }
        toastSeqRef.current += 1;
        const nextToast: ToastItem = {
          id: `toast-${toastSeqRef.current}`,
          text,
          tone,
          title: options?.title,
          action: options?.action,
          dedupeKey,
          durationMs,
          createdAt: now,
        };
        return [nextToast, ...curr].slice(0, 4);
      });
    },
    []
  );

  return { toasts, notify, dismissToast };
}
