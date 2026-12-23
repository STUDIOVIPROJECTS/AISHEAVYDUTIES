export type ReceiptPaperFormat = '80mm' | 'a4';

const RECEIPT_FORMAT_KEY = 'ais-receipt-paper-format';
const PRINT_STYLE_ID = 'ais-dynamic-page-size';

export function loadPreferredReceiptFormat(): ReceiptPaperFormat {
  try {
    const saved = window.localStorage.getItem(RECEIPT_FORMAT_KEY);
    return saved === 'a4' ? 'a4' : '80mm';
  } catch {
    return '80mm';
  }
}

export function savePreferredReceiptFormat(format: ReceiptPaperFormat): void {
  try {
    window.localStorage.setItem(RECEIPT_FORMAT_KEY, format);
  } catch {
    // ignore storage errors
  }
}

/**
 * Injects an @page rule matching the chosen paper format (80mm thermal or A4 portrait)
 * right before invoking the browser print dialog.
 */
export function triggerReceiptPrint(format: ReceiptPaperFormat): void {
  savePreferredReceiptFormat(format);

  if (typeof document !== 'undefined') {
    let styleEl = document.getElementById(PRINT_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = PRINT_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent =
      format === 'a4'
        ? '@page { size: A4 portrait; margin: 10mm; }'
        : '@page { size: 80mm auto; margin: 0mm; }';
  }

  window.setTimeout(() => {
    window.print();
  }, 80);
}
