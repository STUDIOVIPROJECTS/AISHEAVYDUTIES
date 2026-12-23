import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Building2,
  CheckCircle2,
  FileText,
  Layers,
  Printer,
  Receipt,
  Smartphone,
  X,
} from 'lucide-react';
import { formatGHS, round2 } from '../lib/pricing';
import {
  loadPreferredReceiptFormat,
  savePreferredReceiptFormat,
  triggerReceiptPrint,
  type ReceiptPaperFormat,
} from '../lib/printReceipt';
import type {
  ExtendedCompanyProfile,
  MomoProvider,
  PaymentMethod,
  Sale,
  StoreSettings,
  TaxBreakdown,
} from '../types/pos';
import { A4Receipt } from './A4Receipt';
import { ThermalReceipt } from './ThermalReceipt';

interface CheckoutModalProps {
  open: boolean;
  taxBreakdown: TaxBreakdown;
  customerName: string;
  allowCredit?: boolean;
  settings: StoreSettings;
  companyProfile?: ExtendedCompanyProfile;
  completedSale: Sale | null;
  isSubmitting: boolean;
  onClose: () => void;
  onCompleteSale: (payload: {
    paymentMethod: PaymentMethod;
    cashPaid: number;
    momoPaid: number;
    momoProvider: MomoProvider;
    momoRef: string;
    bankPaid: number;
    changeDue: number;
    amountPaid?: number;
    balanceDue?: number;
  }) => void;
  onStartNewSale: () => void;
}

const CASH_DENOMINATIONS = [200, 500, 1000, 2000, 5000];

export function CheckoutModal({
  open,
  taxBreakdown,
  customerName,
  allowCredit = false,
  settings,
  companyProfile,
  completedSale,
  isSubmitting,
  onClose,
  onCompleteSale,
  onStartNewSale,
}: CheckoutModalProps) {
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [cashInput, setCashInput] = useState('');
  const [momoInput, setMomoInput] = useState('');
  const [momoProvider, setMomoProvider] = useState<MomoProvider>('MTN MoMo');
  const [momoRef, setMomoRef] = useState('');
  const [bankInput, setBankInput] = useState('');
  const [isCreditSale, setIsCreditSale] = useState(false);
  const [receiptFormat, setReceiptFormat] = useState<ReceiptPaperFormat>(() =>
    loadPreferredReceiptFormat()
  );
  const pendingAutoPrintRef = useRef<ReceiptPaperFormat | null>(null);

  const totalDue = taxBreakdown.total;

  const changeReceiptFormat = (next: ReceiptPaperFormat) => {
    setReceiptFormat(next);
    savePreferredReceiptFormat(next);
  };

  useEffect(() => {
    if (open && !completedSale) {
      setMethod('cash');
      setCashInput(totalDue.toFixed(2));
      setMomoInput('0.00');
      setBankInput('0.00');
      setMomoProvider('MTN MoMo');
      setMomoRef('');
      setIsCreditSale(false);
      setReceiptFormat(loadPreferredReceiptFormat());
      pendingAutoPrintRef.current = null;
    }
  }, [open, completedSale, totalDue]);

  useEffect(() => {
    if (open && completedSale && pendingAutoPrintRef.current) {
      const formatToPrint = pendingAutoPrintRef.current;
      pendingAutoPrintRef.current = null;
      triggerReceiptPrint(formatToPrint);
    }
  }, [open, completedSale]);

  const cashAmount = useMemo(() => {
    if (method === 'momo' || method === 'bank') return 0;
    const val = parseFloat(cashInput);
    return Number.isNaN(val) ? 0 : Math.max(0, round2(val));
  }, [method, cashInput]);

  const momoAmount = useMemo(() => {
    if (method === 'cash' || method === 'bank') return 0;
    const val = parseFloat(momoInput);
    return Number.isNaN(val) ? 0 : Math.max(0, round2(val));
  }, [method, momoInput]);

  const bankAmount = useMemo(() => {
    if (method !== 'bank') return 0;
    const val = parseFloat(bankInput);
    return Number.isNaN(val) ? 0 : Math.max(0, round2(val));
  }, [method, bankInput]);

  const totalTendered = round2(cashAmount + momoAmount + bankAmount);
  const balanceRemaining = round2(Math.max(0, totalDue - totalTendered));
  const changeDue = round2(Math.max(0, totalTendered - totalDue));
  const amountPaid = round2(Math.min(totalDue, totalTendered));
  const canConfirm =
    totalDue > 0 &&
    !isSubmitting &&
    (balanceRemaining <= 0.009 || (allowCredit && isCreditSale));

  const selectMethod = (next: PaymentMethod) => {
    setMethod(next);
    if (next === 'cash') {
      setCashInput(totalDue.toFixed(2));
      setMomoInput('0.00');
      setBankInput('0.00');
    } else if (next === 'momo') {
      setCashInput('0.00');
      setMomoInput(totalDue.toFixed(2));
      setBankInput('0.00');
    } else if (next === 'bank') {
      setCashInput('0.00');
      setMomoInput('0.00');
      setBankInput(totalDue.toFixed(2));
    } else if (next === 'split') {
      const half = round2(totalDue / 2);
      const rest = round2(totalDue - half);
      setCashInput(half.toFixed(2));
      setMomoInput(rest.toFixed(2));
      setBankInput('0.00');
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-2.5 sm:p-4">
      <div
        className={`bg-white border border-gray-200 rounded-md shadow-xl w-full overflow-hidden flex flex-col max-h-[94dvh] ${
          completedSale
            ? receiptFormat === 'a4'
              ? 'max-w-[860px]'
              : 'max-w-[460px]'
            : 'max-w-[640px]'
        }`}
      >
        {/* Header */}
        <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between gap-2 no-print shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {completedSale ? (
              <CheckCircle2 className="w-4 h-4 text-red-600 shrink-0" />
            ) : (
              <Banknote className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <h2 className="text-sm font-semibold truncate">
              {completedSale
                ? `Sale Completed · ${completedSale.invoiceNumber}`
                : 'Checkout & Split Payment'}
            </h2>
          </div>
          <button
            type="button"
            onClick={completedSale ? onStartNewSale : onClose}
            className="text-slate-500 hover:text-slate-900 p-1 rounded cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Receipt View */}
        {completedSale ? (
          <>
            {/* Paper Format Switcher */}
            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2 no-print shrink-0">
              <span className="text-[11px] font-semibold text-slate-600">
                Receipt Paper Format
              </span>
              <div className="inline-flex rounded border border-gray-300 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => changeReceiptFormat('80mm')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    receiptFormat === '80mm'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-700 hover:bg-gray-50'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>80mm</span>
                </button>
                <button
                  type="button"
                  onClick={() => changeReceiptFormat('a4')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border-l border-gray-300 transition-colors cursor-pointer ${
                    receiptFormat === 'a4'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-700 hover:bg-gray-50'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>A4</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto bg-[#F3F4F6] p-3 sm:p-4">
              {receiptFormat === 'a4' ? (
                <A4Receipt
                  sale={completedSale}
                  settings={settings}
                  companyProfile={companyProfile}
                />
              ) : (
                <ThermalReceipt
                  sale={completedSale}
                  settings={settings}
                  companyProfile={companyProfile}
                />
              )}
            </div>

            <div className="px-4 py-3 bg-white border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 no-print shrink-0">
              <button
                type="button"
                onClick={onStartNewSale}
                className="px-4 py-2 rounded border border-gray-300 text-xs font-medium text-slate-700 hover:bg-gray-50 cursor-pointer"
              >
                New Sale
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    changeReceiptFormat('80mm');
                    triggerReceiptPrint('80mm');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold cursor-pointer ${
                    receiptFormat === '80mm'
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-white border border-gray-300 hover:bg-gray-50 text-slate-800'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print 80mm</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    changeReceiptFormat('a4');
                    triggerReceiptPrint('a4');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold cursor-pointer ${
                    receiptFormat === 'a4'
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-white border border-gray-300 hover:bg-gray-50 text-slate-800'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print A4</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          /* Payment Entry View */
          <>
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Total Payable Strip */}
              <div className="bg-slate-50 border border-gray-200 rounded p-3 flex flex-wrap items-center justify-between gap-2 sm:gap-4">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-500">Customer</div>
                  <div className="text-sm font-semibold text-slate-900 truncate">{customerName}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    Subtotal {formatGHS(taxBreakdown.subtotal)} · Tax {formatGHS(taxBreakdown.totalTax)}
                    {taxBreakdown.discountAmount > 0
                      ? ` · Disc -${formatGHS(taxBreakdown.discountAmount)}`
                      : ''}
                  </div>
                </div>
                <div className="text-left sm:text-right shrink-0">
                  <div className="text-[11px] font-medium text-slate-500">Amount Due</div>
                  <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {formatGHS(totalDue)}
                  </div>
                </div>
              </div>

              {/* Payment Method Selector */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'cash', label: 'Cash', icon: Banknote },
                    { id: 'momo', label: 'Mobile Money', icon: Smartphone },
                    { id: 'split', label: 'Split Cash+MoMo', icon: Layers },
                    { id: 'bank', label: 'Bank Transfer', icon: Building2 },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = method === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectMethod(item.id)}
                      className={`p-2.5 rounded border text-xs font-medium flex flex-col items-center gap-1 transition-colors cursor-pointer ${
                        active
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-white border-gray-300 text-slate-700 hover:bg-gray-50'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="whitespace-nowrap">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Cash Section */}
              {(method === 'cash' || method === 'split') && (
                <div className="border border-gray-200 rounded p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="cash-tender-input"
                      className="text-xs font-semibold text-slate-800"
                    >
                      Cash Tendered (GHS)
                    </label>
                    {method === 'split' && (
                      <button
                        type="button"
                        onClick={() => {
                          const rem = Math.max(0, round2(totalDue - momoAmount));
                          setCashInput(rem.toFixed(2));
                        }}
                        className="text-[11px] font-medium text-red-700 hover:underline cursor-pointer"
                      >
                        Fill remaining ({formatGHS(Math.max(0, totalDue - momoAmount))})
                      </button>
                    )}
                  </div>
                  <input
                    id="cash-tender-input"
                    type="number"
                    min={0}
                    step="0.01"
                    value={cashInput}
                    onChange={(e) => setCashInput(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded font-mono text-base font-semibold text-slate-900 tabular-nums"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCashInput(totalDue.toFixed(2))}
                      className="px-3 py-2 sm:px-2.5 sm:py-1 rounded bg-gray-100 hover:bg-gray-200 border border-gray-300 text-xs sm:text-[11px] font-mono font-medium text-slate-800 cursor-pointer"
                    >
                      Exact
                    </button>
                    {CASH_DENOMINATIONS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashInput(amt.toFixed(2))}
                        className="px-3 py-2 sm:px-2.5 sm:py-1 rounded bg-gray-100 hover:bg-gray-200 border border-gray-300 text-xs sm:text-[11px] font-mono font-medium text-slate-800 cursor-pointer"
                      >
                        {amt.toLocaleString('en-GH')}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Mobile Money Section */}
              {(method === 'momo' || method === 'split') && (
                <div className="border border-gray-200 rounded p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="momo-tender-input"
                      className="text-xs font-semibold text-slate-800"
                    >
                      Mobile Money Amount (GHS)
                    </label>
                    {method === 'split' && (
                      <button
                        type="button"
                        onClick={() => {
                          const rem = Math.max(0, round2(totalDue - cashAmount));
                          setMomoInput(rem.toFixed(2));
                        }}
                        className="text-[11px] font-medium text-red-700 hover:underline cursor-pointer"
                      >
                        Fill remaining ({formatGHS(Math.max(0, totalDue - cashAmount))})
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      id="momo-tender-input"
                      type="number"
                      min={0}
                      step="0.01"
                      value={momoInput}
                      onChange={(e) => setMomoInput(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-300 rounded font-mono text-base font-semibold text-slate-900 tabular-nums"
                    />
                    <select
                      value={momoProvider}
                      onChange={(e) => setMomoProvider(e.target.value as MomoProvider)}
                      aria-label="Mobile Money network"
                      className="w-full px-3 py-2 border border-gray-300 rounded text-xs font-medium text-slate-800 bg-white"
                    >
                      <option value="MTN MoMo">MTN MoMo</option>
                      <option value="Telecel Cash">Telecel Cash</option>
                      <option value="AirtelTigo Money">AirtelTigo Money</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={momoRef}
                    onChange={(e) => setMomoRef(e.target.value)}
                    placeholder="MoMo Transaction ID / Reference (optional)"
                    maxLength={60}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded font-mono text-xs text-slate-800"
                  />
                </div>
              )}

              {/* Bank Transfer Section */}
              {method === 'bank' && (
                <div className="border border-gray-200 rounded p-3 space-y-2">
                  <label
                    htmlFor="bank-tender-input"
                    className="text-xs font-semibold text-slate-800 block"
                  >
                    Bank Transfer Amount (GHS)
                  </label>
                  <input
                    id="bank-tender-input"
                    type="number"
                    min={0}
                    step="0.01"
                    value={bankInput}
                    onChange={(e) => setBankInput(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded font-mono text-base font-semibold text-slate-900 tabular-nums"
                  />
                  <input
                    type="text"
                    value={momoRef}
                    onChange={(e) => setMomoRef(e.target.value)}
                    placeholder="Bank Slip / Transfer Reference (optional)"
                    maxLength={60}
                    className="w-full px-3 py-1.5 border border-gray-300 rounded font-mono text-xs text-slate-800"
                  />
                </div>
              )}

              {/* Live Tender Summary */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="bg-gray-50 border border-gray-200 rounded p-2.5 text-center">
                  <div className="text-[11px] text-slate-500">Total Tendered</div>
                  <div className="font-mono text-sm font-bold tabular-nums text-slate-900 mt-0.5">
                    {formatGHS(totalTendered)}
                  </div>
                </div>
                <div
                  className={`border rounded p-2.5 text-center ${
                    balanceRemaining > 0.009
                      ? 'bg-red-50 border-red-200 text-red-800'
                      : 'bg-gray-50 border-gray-200 text-slate-700'
                  }`}
                >
                  <div className="text-[11px]">Balance Due</div>
                  <div className="font-mono text-sm font-bold tabular-nums mt-0.5">
                    {formatGHS(balanceRemaining)}
                  </div>
                </div>
                <div className="bg-red-50 border border-red-200 rounded p-2.5 text-center text-red-900">
                  <div className="text-[11px]">Change Due</div>
                  <div className="font-mono text-sm font-bold tabular-nums mt-0.5">
                    {formatGHS(changeDue)}
                  </div>
                </div>
              </div>
              {/* Optional Credit / Partial Payment Toggle for Named Customers */}
              {allowCredit && balanceRemaining > 0.009 && (
                <label className="flex items-start gap-2.5 p-3 rounded border border-amber-200 bg-amber-50/70 text-xs text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isCreditSale}
                    onChange={(e) => setIsCreditSale(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400"
                  />
                  <span>
                    <strong className="font-semibold">Record remaining {formatGHS(balanceRemaining)} as customer debt</strong>
                    <span className="block text-[11px] text-amber-800/80 mt-0.5">
                      Logs this invoice under Debtors for Day and on the customer&apos;s balance.
                    </span>
                  </span>
                </label>
              )}
            </div>

            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded border border-gray-300 bg-white text-xs font-medium text-slate-700 hover:bg-gray-50 cursor-pointer"
                >
                  Cancel
                </button>
                <div
                  className="inline-flex rounded border border-gray-300 bg-white overflow-hidden"
                  role="group"
                  aria-label="Receipt format"
                >
                  <button
                    type="button"
                    onClick={() => changeReceiptFormat('80mm')}
                    className={`px-2.5 py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                      receiptFormat === '80mm'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-gray-50'
                    }`}
                  >
                    80mm
                  </button>
                  <button
                    type="button"
                    onClick={() => changeReceiptFormat('a4')}
                    className={`px-2.5 py-2 text-[11px] font-semibold border-l border-gray-300 transition-colors cursor-pointer ${
                      receiptFormat === 'a4'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-gray-50'
                    }`}
                  >
                    A4
                  </button>
                </div>
              </div>
              <button
                type="button"
                disabled={!canConfirm}
                onClick={() => {
                  pendingAutoPrintRef.current = receiptFormat;
                  onCompleteSale({
                    paymentMethod: method,
                    cashPaid: cashAmount,
                    momoPaid: momoAmount,
                    momoProvider: momoAmount > 0 ? momoProvider : '',
                    momoRef: momoRef.trim(),
                    bankPaid: bankAmount,
                    changeDue,
                    amountPaid,
                    balanceDue: balanceRemaining,
                  });
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded bg-red-600 hover:bg-red-700 disabled:bg-gray-300 disabled:text-gray-500 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>
                  {isSubmitting
                    ? 'Processing Sale...'
                    : `Complete & Print ${receiptFormat === 'a4' ? 'A4' : '80mm'}`}
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
