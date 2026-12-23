import { formatGHS, formatShortDateTime, getTierLabel } from '../lib/pricing';
import type { ExtendedCompanyProfile, Sale, StoreSettings } from '../types/pos';

interface A4ReceiptProps {
  sale: Sale;
  settings: StoreSettings;
  companyProfile?: ExtendedCompanyProfile;
}

export function A4Receipt({ sale, settings, companyProfile }: A4ReceiptProps) {
  const balanceDue = Math.max(0, Number(sale.balanceDue ?? 0));
  const amountPaid =
    sale.amountPaid !== undefined
      ? Math.max(0, Number(sale.amountPaid))
      : Math.max(0, sale.total - balanceDue);

  return (
    <div
      id="a4-receipt-print-area"
      className="w-full max-w-[794px] mx-auto bg-white text-slate-900 border border-gray-200 shadow-sm p-6 sm:p-9 text-xs leading-relaxed"
    >
      {/* Top Brand Accent */}
      <div className="h-1.5 w-full bg-[#B91C1C] rounded-full mb-5" />

      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-gray-200">
        <div className="flex items-start gap-3.5">
          {companyProfile?.logoUrl || companyProfile?.logoDataUrl ? (
            <img
              src={companyProfile.logoUrl || companyProfile.logoDataUrl}
              alt={settings.branchName}
              className="w-14 h-14 object-contain rounded border border-gray-200 bg-white shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-lg bg-[#B91C1C] text-white font-extrabold text-lg flex items-center justify-center shrink-0 tracking-tight">
              AIS
            </div>
          )}
          <div className="space-y-0.5">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
              {settings.branchName}
            </h1>
            {companyProfile?.tagline && (
              <p className="text-[11px] text-slate-500 font-medium">
                {companyProfile.tagline}
              </p>
            )}
            <p className="text-[11px] text-slate-600">{settings.address}</p>
            <p className="text-[11px] text-slate-600">
              Tel: {settings.phone}
              {companyProfile?.email ? ` · ${companyProfile.email}` : ''}
            </p>
            {settings.tin && (
              <p className="text-[11px] text-slate-600 font-medium">
                TIN: {settings.tin}
              </p>
            )}
          </div>
        </div>

        <div className="sm:text-right shrink-0 space-y-1">
          <div className="text-base sm:text-lg font-extrabold tracking-wide text-[#B91C1C] uppercase">
            Tax Sales Receipt
          </div>
          <div className="text-xs font-bold text-slate-900 tabular-nums">
            {sale.invoiceNumber}
          </div>
          <div className="text-[11px] text-slate-500">
            {formatShortDateTime(sale.recordedAt)}
          </div>
          {sale.status === 'voided' ? (
            <span className="inline-block mt-1 px-2.5 py-0.5 rounded-sm bg-red-100 text-red-800 border border-red-300 text-[10px] font-bold uppercase tracking-wider">
              Voided Invoice
            </span>
          ) : balanceDue > 0.009 ? (
            <span className="inline-block mt-1 px-2.5 py-0.5 rounded-sm bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold uppercase tracking-wider">
              Partial / Credit Balance
            </span>
          ) : (
            <span className="inline-block mt-1 px-2.5 py-0.5 rounded-sm bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold uppercase tracking-wider">
              Paid in Full
            </span>
          )}
        </div>
      </div>

      {/* Bill To & Transaction Details */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-b border-gray-200 text-[11px]">
        <div className="bg-slate-50 border border-gray-200 rounded p-3 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Billed To
          </div>
          <div className="text-sm font-bold text-slate-900">{sale.customerName}</div>
          <div className="text-slate-600">
            Pricing Tier: <span className="font-semibold text-slate-800">{getTierLabel(sale.customerTier)}</span>
          </div>
        </div>
        <div className="bg-slate-50 border border-gray-200 rounded p-3 grid grid-cols-2 gap-y-1 gap-x-3">
          <span className="text-slate-500">Cashier:</span>
          <span className="font-semibold text-slate-900 text-right">{sale.cashierName}</span>
          <span className="text-slate-500">Payment Mode:</span>
          <span className="font-semibold text-slate-900 text-right uppercase">{sale.paymentMethod}</span>
          <span className="text-slate-500">Tax Basis:</span>
          <span className="font-semibold text-slate-900 text-right uppercase">{sale.taxMode}</span>
          {sale.momoRef && (
            <>
              <span className="text-slate-500">Reference:</span>
              <span className="font-mono font-semibold text-slate-900 text-right break-all">
                {sale.momoRef}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Line Items Table */}
      <div className="py-5 overflow-x-auto">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="bg-slate-100 border-y border-gray-300 text-slate-700 uppercase text-[10px] tracking-wider">
              <th className="py-2 px-2.5 text-left font-bold w-8">#</th>
              <th className="py-2 px-2.5 text-left font-bold">Item / SKU</th>
              <th className="py-2 px-2.5 text-left font-bold hidden sm:table-cell">Batch</th>
              <th className="py-2 px-2.5 text-right font-bold">Qty / Unit</th>
              <th className="py-2 px-2.5 text-right font-bold">Unit Price</th>
              <th className="py-2 px-2.5 text-right font-bold">Amount (GHS)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {sale.items.map((item, idx) => (
              <tr key={`${item.productId}-${idx}`} className="align-top">
                <td className="py-2.5 px-2.5 text-slate-500 tabular-nums">{idx + 1}</td>
                <td className="py-2.5 px-2.5">
                  <div className="font-semibold text-slate-900">{item.name}</div>
                  <div className="text-[10px] text-slate-500">{item.sku}</div>
                </td>
                <td className="py-2.5 px-2.5 text-slate-600 hidden sm:table-cell">
                  {item.batchNumber}
                </td>
                <td className="py-2.5 px-2.5 text-right text-slate-800 tabular-nums whitespace-nowrap">
                  {item.qty} {item.unitName}
                </td>
                <td className="py-2.5 px-2.5 text-right text-slate-800 tabular-nums whitespace-nowrap">
                  {formatGHS(item.unitPrice, false)}
                </td>
                <td className="py-2.5 px-2.5 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {formatGHS(item.lineTotal, false)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals & Payment Breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-3 border-t border-gray-200">
        {/* Payment Tender Details */}
        <div className="space-y-3 text-[11px]">
          <div className="border border-gray-200 rounded p-3 space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Payment Summary
            </div>
            {sale.cashPaid > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600">Cash Tendered</span>
                <span className="font-semibold tabular-nums">{formatGHS(sale.cashPaid)}</span>
              </div>
            )}
            {sale.momoPaid > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600">{sale.momoProvider || 'Mobile Money'}</span>
                <span className="font-semibold tabular-nums">{formatGHS(sale.momoPaid)}</span>
              </div>
            )}
            {sale.bankPaid > 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600">Bank Transfer</span>
                <span className="font-semibold tabular-nums">{formatGHS(sale.bankPaid)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 border-t border-gray-200 font-semibold text-slate-900">
              <span>Amount Paid</span>
              <span className="tabular-nums">{formatGHS(amountPaid)}</span>
            </div>
            {balanceDue > 0.009 && (
              <div className="flex justify-between font-bold text-amber-800">
                <span>Balance Due</span>
                <span className="tabular-nums">{formatGHS(balanceDue)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-slate-900">
              <span>Change Due</span>
              <span className="tabular-nums">{formatGHS(sale.changeDue)}</span>
            </div>
          </div>

          {(companyProfile?.momoNumber || companyProfile?.bankAccountNumber) && (
            <div className="text-[10px] text-slate-600 space-y-1 bg-slate-50 border border-gray-200 rounded p-2.5">
              {companyProfile.momoNumber && (
                <div>
                  <span className="font-semibold text-slate-800">
                    {companyProfile.momoProvider || 'MoMo'}:
                  </span>{' '}
                  {companyProfile.momoNumber}
                  {companyProfile.momoAccountName ? ` (${companyProfile.momoAccountName})` : ''}
                </div>
              )}
              {companyProfile.bankAccountNumber && (
                <div>
                  <span className="font-semibold text-slate-800">
                    {companyProfile.bankName || 'Bank'}:
                  </span>{' '}
                  {companyProfile.bankAccountNumber}
                  {companyProfile.bankAccountName ? ` (${companyProfile.bankAccountName})` : ''}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tax & Grand Total Box */}
        <div className="space-y-1.5 text-[11px]">
          <div className="flex justify-between py-0.5">
            <span className="text-slate-600">Subtotal</span>
            <span className="tabular-nums font-medium">{formatGHS(sale.subtotal)}</span>
          </div>
          {sale.discountAmount > 0 && (
            <div className="flex justify-between py-0.5 text-red-700">
              <span>Discount</span>
              <span className="tabular-nums font-medium">-{formatGHS(sale.discountAmount)}</span>
            </div>
          )}
          {sale.taxMode !== 'exempt' ? (
            <>
              <div className="flex justify-between py-0.5 text-slate-600">
                <span>NHIL ({settings.nhilRate}%)</span>
                <span className="tabular-nums">{formatGHS(sale.nhilAmount)}</span>
              </div>
              <div className="flex justify-between py-0.5 text-slate-600">
                <span>GETFund ({settings.getfundRate}%)</span>
                <span className="tabular-nums">{formatGHS(sale.getfundAmount)}</span>
              </div>
              <div className="flex justify-between py-0.5 text-slate-600">
                <span>COVID-19 Levy ({settings.covidRate}%)</span>
                <span className="tabular-nums">{formatGHS(sale.covidAmount)}</span>
              </div>
              <div className="flex justify-between py-0.5 text-slate-600">
                <span>VAT ({settings.vatRate}%)</span>
                <span className="tabular-nums">{formatGHS(sale.vatAmount)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between py-0.5 text-slate-600">
              <span>Tax Status</span>
              <span className="font-semibold">EXEMPT</span>
            </div>
          )}
          <div className="flex justify-between items-center mt-2 pt-2.5 px-3 py-2.5 rounded bg-slate-900 text-white">
            <span className="text-xs font-bold uppercase tracking-wide">Grand Total</span>
            <span className="text-lg font-extrabold tabular-nums">{formatGHS(sale.total)}</span>
          </div>
        </div>
      </div>

      {/* Signatures */}
      <div className="grid grid-cols-2 gap-10 mt-10 pt-4 text-[10px] text-slate-500">
        <div>
          <div className="border-t border-gray-400 pt-1.5 text-center font-medium">
            Customer Signature
          </div>
        </div>
        <div>
          <div className="border-t border-gray-400 pt-1.5 text-center font-medium">
            Authorized / Cashier Signature
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="mt-6 pt-4 border-t border-dashed border-gray-300 text-center text-[10.5px] text-slate-600 space-y-1">
        <p>{settings.receiptFooter}</p>
        <p className="text-[9.5px] text-slate-400 tracking-wide">
          Invoice *{sale.invoiceNumber}* · Powered by AIS ERP Point of Sale
        </p>
      </div>
    </div>
  );
}
