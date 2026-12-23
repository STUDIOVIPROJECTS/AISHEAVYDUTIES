import { APP_CONFIG } from '../config/app.config';
import { formatGHS, formatShortDateTime, getTierLabel } from '../lib/pricing';
import type { ExtendedCompanyProfile, Sale, StoreSettings } from '../types/pos';

interface ThermalReceiptProps {
  sale: Sale;
  settings: StoreSettings;
  companyProfile?: ExtendedCompanyProfile;
}

export function ThermalReceipt({ sale, settings, companyProfile }: ThermalReceiptProps) {
  const logoSrc =
    companyProfile?.logoUrl || companyProfile?.logoDataUrl || APP_CONFIG.brandLogoUrl;
  return (
    <div
      id="thermal-receipt-print-area"
      className="w-[302px] max-w-full mx-auto bg-white text-black font-mono text-[11px] leading-[1.35] p-3.5 border border-gray-300 shadow-sm"
    >
      {/* Store Header */}
      <div className="text-center border-b border-dashed border-gray-500 pb-2 mb-2">
        {logoSrc && (
          <img
            src={logoSrc}
            alt={settings.branchName}
            className="max-h-12 max-w-[140px] mx-auto mb-1.5 object-contain"
          />
        )}
        <div className="font-bold text-[13px] tracking-tight">
          {settings.branchName.toUpperCase()}
        </div>
        <div className="text-[10px] mt-0.5">{settings.address}</div>
        <div className="text-[10px]">Tel: {settings.phone}</div>
        {settings.tin && <div className="text-[10px]">TIN: {settings.tin}</div>}
        <div className="font-bold text-[10px] mt-1 tracking-wide">
          TAX SALES RECEIPT
        </div>
      </div>

      {/* Invoice Metadata */}
      <div className="space-y-0.5 border-b border-dashed border-gray-500 pb-2 mb-2 text-[10px]">
        <div className="flex justify-between gap-2">
          <span>INV NO:</span>
          <span className="font-bold">{sale.invoiceNumber}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>DATE:</span>
          <span>{formatShortDateTime(sale.recordedAt)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>CASHIER:</span>
          <span>{sale.cashierName}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>CUSTOMER:</span>
          <span className="text-right truncate max-w-[175px]">
            {sale.customerName}
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span>TIER:</span>
          <span>{getTierLabel(sale.customerTier).toUpperCase()}</span>
        </div>
        {sale.status === 'voided' && (
          <div className="text-center font-bold border border-black py-0.5 mt-1">
            ** VOIDED RECEIPT **
          </div>
        )}
      </div>

      {/* Item Lines */}
      <div className="border-b border-dashed border-gray-500 pb-2 mb-2">
        <div className="flex justify-between font-bold text-[10px] pb-1 border-b border-gray-300">
          <span>ITEM / QTY</span>
          <span>AMT (GHS)</span>
        </div>
        <div className="space-y-1.5 mt-1.5">
          {sale.items.map((item, idx) => (
            <div key={`${item.productId}-${idx}`}>
              <div className="font-semibold text-[10px] leading-tight">
                {item.name}
              </div>
              <div className="flex justify-between text-[10px] text-gray-800">
                <span>
                  {item.qty} {item.unitName} × {formatGHS(item.unitPrice, false)} [{item.batchNumber}]
                </span>
                <span className="font-medium tabular-nums">
                  {formatGHS(item.lineTotal, false)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Totals & Ghana Tax Breakdown */}
      <div className="space-y-0.5 border-b border-dashed border-gray-500 pb-2 mb-2 text-[10px]">
        <div className="flex justify-between">
          <span>SUBTOTAL:</span>
          <span className="tabular-nums">{formatGHS(sale.subtotal, false)}</span>
        </div>
        {sale.discountAmount > 0 && (
          <div className="flex justify-between">
            <span>DISCOUNT:</span>
            <span className="tabular-nums">-{formatGHS(sale.discountAmount, false)}</span>
          </div>
        )}
        {sale.taxMode !== 'exempt' ? (
          <>
            <div className="flex justify-between text-gray-700">
              <span>NHIL ({settings.nhilRate}%):</span>
              <span className="tabular-nums">{formatGHS(sale.nhilAmount, false)}</span>
            </div>
            <div className="flex justify-between text-gray-700">
              <span>GETFund ({settings.getfundRate}%):</span>
              <span className="tabular-nums">{formatGHS(sale.getfundAmount, false)}</span>
            </div>
            <div className="flex justify-between text-gray-700">
              <span>COVID-19 ({settings.covidRate}%):</span>
              <span className="tabular-nums">{formatGHS(sale.covidAmount, false)}</span>
            </div>
            <div className="flex justify-between text-gray-700">
              <span>VAT ({settings.vatRate}%):</span>
              <span className="tabular-nums">{formatGHS(sale.vatAmount, false)}</span>
            </div>
            <div className="text-[9px] text-gray-600">
              Tax Basis: {sale.taxMode.toUpperCase()}
            </div>
          </>
        ) : (
          <div className="flex justify-between text-gray-700">
            <span>TAX STATUS:</span>
            <span>EXEMPT</span>
          </div>
        )}
        <div className="flex justify-between font-bold text-[13px] pt-1.5 border-t border-black mt-1">
          <span>TOTAL GHS:</span>
          <span className="tabular-nums">{formatGHS(sale.total, false)}</span>
        </div>
      </div>

      {/* Payment Tender Summary */}
      <div className="space-y-0.5 border-b border-dashed border-gray-500 pb-2 mb-2 text-[10px]">
        <div className="flex justify-between font-semibold">
          <span>PAYMENT:</span>
          <span>{sale.paymentMethod.toUpperCase()}</span>
        </div>
        {sale.cashPaid > 0 && (
          <div className="flex justify-between">
            <span>CASH TENDERED:</span>
            <span className="tabular-nums">{formatGHS(sale.cashPaid, false)}</span>
          </div>
        )}
        {sale.momoPaid > 0 && (
          <div className="flex justify-between">
            <span>{sale.momoProvider || 'MOMO'}:</span>
            <span className="tabular-nums">{formatGHS(sale.momoPaid, false)}</span>
          </div>
        )}
        {sale.momoRef && (
          <div className="flex justify-between text-[9px]">
            <span>MOMO REF:</span>
            <span>{sale.momoRef}</span>
          </div>
        )}
        {sale.bankPaid > 0 && (
          <div className="flex justify-between">
            <span>BANK TRANSFER:</span>
            <span className="tabular-nums">{formatGHS(sale.bankPaid, false)}</span>
          </div>
        )}
        {(sale.balanceDue ?? 0) > 0.009 && (
          <>
            <div className="flex justify-between font-semibold pt-0.5">
              <span>AMOUNT PAID:</span>
              <span className="tabular-nums">
                {formatGHS(sale.amountPaid ?? Math.max(0, sale.total - (sale.balanceDue ?? 0)), false)}
              </span>
            </div>
            <div className="flex justify-between font-bold">
              <span>BALANCE DUE:</span>
              <span className="tabular-nums">{formatGHS(sale.balanceDue ?? 0, false)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between font-bold pt-0.5">
          <span>CHANGE DUE:</span>
          <span className="tabular-nums">{formatGHS(sale.changeDue, false)}</span>
        </div>
      </div>

      {/* Footer */}
      <div className="text-center text-[9.5px] leading-snug space-y-1 pt-0.5">
        <p>{settings.receiptFooter}</p>
        <div className="font-mono text-[9px] tracking-widest pt-1 text-gray-700">
          *{sale.invoiceNumber}*
        </div>
        <div className="text-[9px] text-gray-600">
          Powered by AIS ERP Point of Sale
        </div>
      </div>
    </div>
  );
}
