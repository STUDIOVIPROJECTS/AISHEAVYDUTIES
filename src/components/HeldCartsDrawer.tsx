import { Clock, PauseCircle, RotateCcw, Trash2, X } from 'lucide-react';
import { formatGHS, formatShortTime } from '../lib/pricing';
import type { HeldCart } from '../types/pos';

interface HeldCartsDrawerProps {
  open: boolean;
  heldCarts: HeldCart[];
  onClose: () => void;
  onRestore: (held: HeldCart) => void;
  onDiscard: (heldId: string) => void;
}

export function HeldCartsDrawer({
  open,
  heldCarts,
  onClose,
  onRestore,
  onDiscard,
}: HeldCartsDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end no-print">
      <div
        className="absolute inset-0 bg-slate-950/50"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative w-full max-w-[420px] bg-white border-l border-gray-200 shadow-2xl flex flex-col h-full pb-safe">
        <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-2.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <PauseCircle className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-semibold">
              Held Carts ({heldCarts.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-500 hover:text-slate-900 w-9 h-9 -mr-1.5 flex items-center justify-center rounded-lg hover:bg-gray-100 cursor-pointer"
            aria-label="Close Held Carts drawer"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#F3F4F6]">
          {heldCarts.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded p-8 text-center">
              <PauseCircle className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <div className="text-sm font-medium text-slate-700">
                No held carts right now
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Press <kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-300 rounded font-mono text-[10px]">F2</kbd> during billing to park a cart while serving the next customer.
              </p>
            </div>
          ) : (
            heldCarts.map((held) => (
              <div
                key={held.id}
                className="bg-white border border-gray-200 rounded p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {held.label}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                      <span>{held.customerName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatShortTime(held.heldAt)}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatGHS(held.total)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {held.items.length} line{held.items.length === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>

                {held.note && (
                  <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded px-2 py-1">
                    {held.note}
                  </div>
                )}

                <div className="text-[11px] text-slate-600 divide-y divide-gray-100 border-t border-gray-100 pt-1.5">
                  {held.items.slice(0, 3).map((item, idx) => (
                    <div
                      key={`${item.productId}-${idx}`}
                      className="py-0.5 flex justify-between gap-2"
                    >
                      <span className="truncate">
                        {item.qty}× {item.name}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatGHS(item.lineTotal, false)}
                      </span>
                    </div>
                  ))}
                  {held.items.length > 3 && (
                    <div className="text-[10px] text-slate-400 pt-0.5">
                      +{held.items.length - 3} more item(s)
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => onDiscard(held.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-gray-300 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={() => onRestore(held)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore to Cart
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
