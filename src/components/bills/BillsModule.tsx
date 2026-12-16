import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CreditCard,
  Download,
  FilePenLine,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { useToast } from '../ui/ToastProvider';
import { isAdminRole } from '../../lib/rbac';
import {
  calculateBillTotals,
  collectBillPayment,
  createBill,
  deleteBillRecord,
  fetchActiveProcedures,
  fetchBills,
  fetchDocumentTemplate,
  fetchItemPriceMap,
  fetchPatients,
  fetchSavedItemPrices,
  getDefaultDocumentTemplate,
  getEffectiveBillBalance,
  getEffectiveBillPaid,
  lookupSavedItemPrice,
  recordAuditLog,
  refundBill,
  updateBillDetails,
} from '../../lib/clinicService';
import {
  downloadBillPdf,
  printBillOnly,
  type BillDocumentData,
} from '../../lib/billPdf';
import {
  isSafeRasterDataUrl,
  loadTemplateAssetBundle,
  type TemplateAssetBundle,
} from '../../lib/templateAssets';
import {
  getTodayIsoDate,
  type BillLineItem,
  type BillRecord,
  type DocumentTemplateConfig,
  type ItemPriceCategory,
  type ItemPriceRecord,
  type MasterProcedureRecord,
  type PatientRecord,
  type PaymentMethod,
  type PaymentStatus,
} from '../../types/clinic';

const CONSULTATION_CHARGES: Array<{ label: string; price: number; category: ItemPriceCategory }> = [
  { label: 'OPD Consultation', price: 500, category: 'consultation' },
  { label: 'Specialist Consultation', price: 800, category: 'consultation' },
  { label: 'Follow-up Consultation', price: 300, category: 'consultation' },
  { label: 'Emergency Consultation', price: 1000, category: 'consultation' },
  { label: 'ECG / Vital Screening', price: 350, category: 'procedure' },
  { label: 'Dressing / Minor Procedure', price: 500, category: 'procedure' },
];

const PAYMENT_METHOD_OPTIONS: Array<{
  id: PaymentMethod;
  label: string;
  short: string;
}> = [
  { id: 'upi', label: 'UPI', short: 'UPI' },
  { id: 'card', label: 'Card', short: 'Card' },
  { id: 'cash', label: 'Cash', short: 'Cash' },
  { id: 'insurance', label: 'Insurance', short: 'Insurance' },
  { id: 'bank', label: 'Bank', short: 'Bank' },
];

function formatMoney(amount: number, symbol: string): string {
  const safeAmt = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${safeAmt.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function BillPreviewSheet({ data }: { data: BillDocumentData }) {
  const { bill, clinicSettings, assets } = data;
  const tpl = data.template || getDefaultDocumentTemplate('bill');

  const primaryColor = tpl.primaryColor || '#3f6ebc';
  const accentColor = tpl.accentColor || '#171b2d';
  const currency = tpl.currencySymbol.trim() || '₹';
  const taxLabel = tpl.taxLabel.trim() || 'GST';
  const clinicName = clinicSettings.clinicName || 'Clinic Script Studio';
  const docTitle = tpl.headerTitle.trim() || 'TAX INVOICE / CLINIC BILL';
  const docSubtitle =
    tpl.headerSubtitle.trim() ||
    clinicSettings.senderLabel ||
    'Outpatient Consultation & Diagnostic Services';
  const footerPrimaryLabel = tpl.footerPrimaryLabel.trim() || 'Clinic Address';
  const footerSecondaryLabel = tpl.footerSecondaryLabel.trim() || 'Billing Desk';
  const callout =
    tpl.appointmentCallout.trim() ||
    (clinicSettings.phone
      ? `Billing & Appointments Helpline: ${clinicSettings.phone}`
      : `${clinicName} — Official Billing Receipt`);

  const bgUrl = isSafeRasterDataUrl(assets?.backgroundDataUrl) ? assets!.backgroundDataUrl : null;
  const logoUrl = isSafeRasterDataUrl(assets?.logoDataUrl) ? assets!.logoDataUrl : null;

  const isClassic = tpl.preset === 'classic-stripe';
  const isModern = tpl.preset === 'modern-header';
  const isExecutive = tpl.preset === 'executive-bordered';
  const isCompact = tpl.preset === 'compact-receipt';
  const isCustomLetterhead = tpl.preset === 'custom-letterhead';

  const statusTone =
    bill.paymentStatus === 'paid'
      ? 'border-emerald-700 text-emerald-700'
      : bill.paymentStatus === 'partial'
        ? 'border-amber-700 text-amber-700'
        : bill.paymentStatus === 'draft'
          ? 'border-indigo-700 text-indigo-700'
          : 'border-rose-700 text-rose-700';
  const stampLabel =
    bill.paymentStatus === 'draft'
      ? 'DRAFT BILL'
      : bill.paymentStatus === 'refunded'
        ? 'REFUNDED'
        : bill.paymentStatus;
  const effectivePaid = getEffectiveBillPaid(bill);
  const effectiveBalance = getEffectiveBillBalance(bill);

  const pageMmW = tpl.paperSize === 'A5' ? 148 : 210;
  const pageMmH = tpl.paperSize === 'A5' ? 210 : 297;
  const customPadStyle: React.CSSProperties | undefined = isCustomLetterhead
    ? {
        paddingTop: `${(tpl.marginTopMm / pageMmH) * 100}%`,
        paddingBottom: `${(tpl.marginBottomMm / pageMmH) * 100}%`,
        paddingLeft: `${(tpl.marginLeftMm / pageMmW) * 100}%`,
        paddingRight: `${(tpl.marginRightMm / pageMmW) * 100}%`,
      }
    : undefined;

  return (
    <div className="relative bg-white text-slate-900 w-full aspect-[210/297] min-h-[680px] shadow-sm border border-slate-200 overflow-hidden flex flex-col">
      {bgUrl && (
        <img
          src={bgUrl}
          alt="Uploaded bill letterhead"
          className="absolute inset-0 w-full h-full object-cover z-0 pointer-events-none"
          style={{ opacity: tpl.backgroundOpacity / 100 }}
        />
      )}

      {isClassic && tpl.showLeftStripe && (
        <div
          className="absolute top-0 bottom-0 left-0 w-[6.5%] z-10 pointer-events-none border-r-4"
          style={{ backgroundColor: accentColor, borderRightColor: primaryColor }}
          aria-hidden="true"
        />
      )}

      {isExecutive && (
        <div
          className="absolute inset-3 pointer-events-none z-10 border-2"
          style={{
            borderColor: accentColor,
            boxShadow: `inset 0 0 0 4px #fff, inset 0 0 0 5px ${primaryColor}`,
          }}
          aria-hidden="true"
        />
      )}

      {isCompact && (
        <div className="h-2 w-full shrink-0 z-20" style={{ backgroundColor: primaryColor }} />
      )}

      {isModern && (
        <div
          className="relative z-20 px-6 py-4 text-white flex items-center justify-between gap-4 border-b-4"
          style={{ backgroundColor: primaryColor, borderBottomColor: accentColor }}
        >
          <div className="flex items-center gap-3 min-w-0">
            {logoUrl && (
              <img
                src={logoUrl}
                alt="Clinic logo"
                className="w-11 h-11 object-contain bg-white rounded p-1 shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="text-base font-extrabold truncate">{clinicName}</div>
              <div className="text-[11px] text-white/90 truncate">{docSubtitle}</div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-sm font-extrabold uppercase tracking-wide">{docTitle}</div>
            <div className="text-[10px] font-mono text-white/90 mt-0.5">
              {bill.billNumber} · {bill.billDate}
            </div>
          </div>
        </div>
      )}

      <div
        className={`relative z-10 flex-1 flex flex-col ${
          isCustomLetterhead
            ? ''
            : isClassic
              ? 'pt-7 pb-18 pl-[12%] pr-7'
              : isModern
                ? 'pt-5 pb-16 px-6 sm:px-8'
                : isExecutive
                  ? 'pt-8 pb-16 px-8 sm:px-10'
                  : 'pt-4 pb-12 px-5 sm:px-6'
        }`}
        style={customPadStyle}
      >
        {/* Inline Header */}
        {!isModern && !isCustomLetterhead && (
          <header
            className="flex items-start justify-between gap-4 pb-3 mb-4 border-b-2"
            style={{ borderBottomColor: primaryColor }}
          >
            <div className="flex items-center gap-3 min-w-0">
              {logoUrl && (
                <img src={logoUrl} alt="Clinic logo" className="w-11 h-11 object-contain shrink-0" />
              )}
              <div className="min-w-0">
                <h1
                  className="text-base sm:text-lg font-extrabold uppercase tracking-tight truncate"
                  style={{ color: accentColor }}
                >
                  {clinicName}
                </h1>
                <p className="text-[11px] text-slate-600 truncate">{docSubtitle}</p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-sm font-extrabold uppercase" style={{ color: primaryColor }}>
                {docTitle}
              </div>
              <div className="text-[10px] font-mono text-slate-700 mt-0.5">
                Bill #: {bill.billNumber}
              </div>
              <div className="text-[10px] text-slate-500">Date: {bill.billDate}</div>
            </div>
          </header>
        )}

        {isCustomLetterhead && (
          <div className="flex items-center justify-between gap-3 mb-3">
            <div className="text-sm font-extrabold uppercase" style={{ color: primaryColor }}>
              {docTitle}
            </div>
            <div className="text-[10px] font-mono text-slate-600">
              {bill.billNumber} · {bill.billDate}
            </div>
          </div>
        )}

        {/* Patient & Payment Summary Box */}
        <div className="grid grid-cols-2 gap-4 bg-slate-50/90 border border-slate-200 rounded-lg p-3 mb-4 text-[11px]">
          <div>
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Billed To
            </div>
            <div className="font-bold text-slate-900 text-xs">{bill.patientName}</div>
            <div className="text-slate-600">
              UHID: <span className="font-mono">{bill.patientUhid}</span> · {bill.patientMobile}
            </div>
            {bill.doctorName && (
              <div className="text-slate-600">Doctor: {bill.doctorName}</div>
            )}
          </div>
          <div className="text-right">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Payment Summary
            </div>
            <div className="text-slate-700">
              Method: <strong className="uppercase">{bill.paymentMethod}</strong>
              {bill.paymentReference && (
                <span className="font-mono text-[10px] text-slate-500 ml-1">
                  ({bill.paymentReference})
                </span>
              )}
            </div>
            <div className="text-slate-700">
              Status:{' '}
              <strong className="uppercase">{stampLabel}</strong>
            </div>
            {bill.rxNumber && (
              <div className="text-slate-600 font-mono text-[10px]">Rx: {bill.rxNumber}</div>
            )}
            {bill.appointmentToken && (
              <div className="text-slate-600 font-mono text-[10px]">
                Token: {bill.appointmentToken}
              </div>
            )}
            <div className="text-slate-500 font-mono text-[10px]">Date: {bill.billDate}</div>
          </div>
        </div>

        {/* Itemized Table */}
        <table className="w-full text-left border-collapse text-[11px]">
          <thead>
            <tr className="text-white text-[10px]" style={{ backgroundColor: primaryColor }}>
              <th className="py-1.5 px-2 w-7 text-center font-semibold">#</th>
              <th className="py-1.5 px-2 font-semibold">Description / Service</th>
              <th className="py-1.5 px-2 w-12 text-right font-semibold">Qty</th>
              <th className="py-1.5 px-2 w-24 text-right font-semibold">Unit Price</th>
              <th className="py-1.5 px-2 w-24 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {bill.items.map((item, idx) => (
              <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/70' : ''}>
                <td className="py-2 px-2 text-center text-slate-500">{idx + 1}</td>
                <td className="py-2 px-2 text-slate-900 font-medium">{item.description}</td>
                <td className="py-2 px-2 text-right text-slate-700">{item.quantity}</td>
                <td className="py-2 px-2 text-right text-slate-700 font-mono">
                  {formatMoney(item.unitPrice, currency)}
                </td>
                <td className="py-2 px-2 text-right font-semibold text-slate-900 font-mono">
                  {formatMoney(item.quantity * item.unitPrice, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals + Stamp */}
        <div className="mt-4 flex items-start justify-between gap-4">
          <div className="pt-1">
            {(tpl.showPaidStamp ||
              bill.paymentStatus === 'draft' ||
              bill.paymentStatus === 'refunded') && (
              <div
                className={`inline-block px-4 py-1 border-2 rounded font-extrabold text-xs uppercase tracking-widest ${statusTone}`}
              >
                {stampLabel}
              </div>
            )}
          </div>
          <div className="w-60 text-[11px] space-y-1">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono text-slate-900">{formatMoney(bill.subtotal, currency)}</span>
            </div>
            {bill.discountAmount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span className="truncate pr-2">
                  Discount{bill.discountReason ? ` (${bill.discountReason})` : ''}
                </span>
                <span className="font-mono text-slate-900 shrink-0">
                  - {formatMoney(bill.discountAmount, currency)}
                </span>
              </div>
            )}
            {(bill.taxPercent > 0 || bill.taxAmount > 0) && (
              <div className="flex justify-between text-slate-600">
                <span>
                  {taxLabel} ({bill.taxPercent}%)
                </span>
                <span className="font-mono text-slate-900">
                  {formatMoney(bill.taxAmount, currency)}
                </span>
              </div>
            )}
            <div
              className="flex justify-between items-center px-2.5 py-1.5 rounded text-white font-bold text-xs mt-1"
              style={{ backgroundColor: primaryColor }}
            >
              <span>Grand Total</span>
              <span className="font-mono">{formatMoney(bill.grandTotal, currency)}</span>
            </div>
            {(bill.paymentStatus === 'partial' || bill.paymentStatus === 'pending') && (
              <div className="pt-1 space-y-0.5 text-[10px]">
                <div className="flex justify-between text-slate-600">
                  <span>Amount Paid</span>
                  <span className="font-mono text-slate-900">
                    {formatMoney(effectivePaid, currency)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-amber-700">
                  <span>Balance Due</span>
                  <span className="font-mono">{formatMoney(effectiveBalance, currency)}</span>
                </div>
              </div>
            )}
            {bill.paymentStatus === 'refunded' && (bill.refundAmount || 0) > 0 && (
              <div className="pt-1 text-[10px] text-rose-700">
                <div className="flex justify-between font-bold">
                  <span>Refunded ({(bill.refundMethod || bill.paymentMethod).toUpperCase()})</span>
                  <span className="font-mono">{formatMoney(bill.refundAmount || 0, currency)}</span>
                </div>
                {(bill.refundReason || bill.refundDate) && (
                  <div className="text-right text-[9.5px] text-rose-600 mt-0.5">
                    {bill.refundDate ? `${bill.refundDate} · ` : ''}
                    {bill.refundReason}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {bill.notes && (
          <div className="mt-3 text-[11px] text-slate-700">
            <strong className="text-slate-600">Notes: </strong>
            {bill.notes}
          </div>
        )}

        {tpl.termsText.trim() && (
          <div className="mt-2.5 text-[10px] text-slate-500 italic">{tpl.termsText.trim()}</div>
        )}

        {tpl.showSignature && (
          <div className="mt-auto pt-6 flex justify-end">
            <div className="w-44 text-right">
              <div className="border-t border-slate-500 pt-1 text-[11px] font-bold text-slate-900">
                Authorized Signatory
              </div>
              <div className="text-[10px] text-slate-500">{clinicName}</div>
            </div>
          </div>
        )}
      </div>

      {/* Footer Band */}
      {!isCustomLetterhead && tpl.showFooterBand && (
        <div
          className={`relative z-20 px-6 py-2.5 text-[10px] ${
            isClassic || isModern
              ? 'text-white'
              : 'text-slate-600 border-t bg-white/95 text-center'
          }`}
          style={
            isClassic
              ? { backgroundColor: primaryColor }
              : isModern
                ? { backgroundColor: accentColor }
                : { borderTopColor: primaryColor }
          }
        >
          <div className="truncate">
            <strong>{footerPrimaryLabel}: </strong>
            {clinicSettings.address || clinicName}
          </div>
          <div className="truncate opacity-90">
            <strong>{footerSecondaryLabel}: </strong>
            {callout}
          </div>
        </div>
      )}
    </div>
  );
}

export function BillPrintModal({
  bill,
  template,
  assets,
  onClose,
}: {
  bill: BillRecord | null;
  template: DocumentTemplateConfig;
  assets: TemplateAssetBundle;
  onClose: () => void;
}) {
  const { user, effectiveRole, staffProfile, clinicSettings } = useAuth();
  if (!bill || effectiveRole === 'doctor') return null;

  const docData: BillDocumentData = {
    bill,
    clinicSettings,
    template,
    assets,
  };

  const logAudit = (action: 'BILL_PRINTED' | 'BILL_PDF_EXPORTED') => {
    void recordAuditLog({
      actorId: user.uid,
      actorName: staffProfile?.displayName || user.displayName || 'Staff',
      actorRole: effectiveRole,
      action,
      resourceType: 'bills',
      resourceId: bill.id,
      summary: `${action === 'BILL_PRINTED' ? 'Printed' : 'Downloaded PDF for'} ${bill.billNumber} (${bill.patientUhid})`,
    }).catch(() => {});
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-slate-100 border border-slate-200 rounded-xl w-full max-w-3xl my-6 flex flex-col max-h-[92vh] overflow-hidden shadow-xl">
        <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Bill Preview — {bill.billNumber}
            </h2>
            <p className="text-xs text-slate-500">
              Active {template.paperSize} format ({template.preset.replace('-', ' ')}). Prints strictly the clinic bill only.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                downloadBillPdf(docData);
                logAudit('BILL_PDF_EXPORTED');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-slate-600" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => {
                printBillOnly(docData);
                logAudit('BILL_PRINTED');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Print Bill
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              aria-label="Close bill preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="p-4 sm:p-6 overflow-y-auto flex-1">
          <div className="max-w-[680px] mx-auto">
            <BillPreviewSheet data={docData} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function BillsView() {
  const { user, effectiveRole, staffProfile, allDoctors, clinicSettings } = useAuth();
  const { notify } = useToast();
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [procedures, setProcedures] = useState<MasterProcedureRecord[]>([]);
  const [savedPricesList, setSavedPricesList] = useState<ItemPriceRecord[]>([]);
  const [billTemplate, setBillTemplate] = useState<DocumentTemplateConfig>(() =>
    getDefaultDocumentTemplate('bill'),
  );
  const [billAssets, setBillAssets] = useState<TemplateAssetBundle>({
    backgroundDataUrl: null,
    logoDataUrl: null,
  });
  const [itemPriceMap, setItemPriceMap] = useState<Map<string, number>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'receivables' | PaymentStatus>('all');
  const [dateScope, setDateScope] = useState<'all' | 'today'>('all');
  const [previewBill, setPreviewBill] = useState<BillRecord | null>(null);
  const [showBillModal, setShowBillModal] = useState(false);
  const [editingBill, setEditingBill] = useState<BillRecord | null>(null);
  const [collectingBill, setCollectingBill] = useState<BillRecord | null>(null);
  const [refundingBill, setRefundingBill] = useState<BillRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Create / Edit form state
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [billDate, setBillDate] = useState(getTodayIsoDate());
  const [items, setItems] = useState<BillLineItem[]>([
    { description: 'OPD Consultation', quantity: 1, unitPrice: 500, category: 'consultation' },
  ]);
  const [quickAddTab, setQuickAddTab] = useState<'consultation' | 'procedures' | 'tariffs'>(
    'consultation',
  );
  const [discountMode, setDiscountMode] = useState<'flat' | 'percent'>('flat');
  const [discountInput, setDiscountInput] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [taxPercent, setTaxPercent] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('paid');
  const [amountPaidInput, setAmountPaidInput] = useState('0');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');

  // Collect pending payment modal state
  const [collectAmount, setCollectAmount] = useState('0');
  const [collectMethod, setCollectMethod] = useState<PaymentMethod>('upi');
  const [collectRef, setCollectRef] = useState('');
  const [collectNotes, setCollectNotes] = useState('');

  // Refund modal state
  const [refundAmountInput, setRefundAmountInput] = useState('0');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('upi');
  const [refundReason, setRefundReason] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [billRows, patientRows, tpl, assets, savedPrices, procList, savedPriceRecords] =
        await Promise.all([
          fetchBills(effectiveRole),
          fetchPatients(effectiveRole, user.uid),
          fetchDocumentTemplate('bill'),
          loadTemplateAssetBundle('bill'),
          fetchItemPriceMap(),
          fetchActiveProcedures(effectiveRole),
          fetchSavedItemPrices(),
        ]);
      setBills(billRows);
      setPatients(patientRows);
      setBillTemplate(tpl);
      setBillAssets(assets);
      setItemPriceMap(savedPrices);
      setProcedures(procList);
      setSavedPricesList(savedPriceRecords);
      setTaxPercent(String(tpl.defaultTaxPercent || 0));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load clinic bills.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (effectiveRole === 'doctor') return;
    void loadData();
  }, [effectiveRole, user.uid]);

  if (effectiveRole === 'doctor') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <Receipt className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <h2 className="text-base font-semibold text-slate-900">Operational Billing Desk</h2>
        <p className="text-sm text-slate-600 mt-1">
          Bills and payment receipts are managed by Clinic Administrators and Receptionists.
        </p>
      </div>
    );
  }

  const currency = billTemplate.currencySymbol || '₹';
  const todayIso = getTodayIsoDate();

  const filteredBills = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return bills.filter((b) => {
      if (dateScope === 'today' && b.billDate !== todayIso) return false;
      if (statusFilter === 'receivables') {
        if (b.paymentStatus !== 'pending' && b.paymentStatus !== 'partial') return false;
      } else if (statusFilter !== 'all' && b.paymentStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.billNumber.toLowerCase().includes(q) ||
        (b.rxNumber || '').toLowerCase().includes(q) ||
        (b.appointmentToken || '').toLowerCase().includes(q) ||
        (b.paymentReference || '').toLowerCase().includes(q) ||
        b.patientName.toLowerCase().includes(q) ||
        b.patientUhid.toLowerCase().includes(q) ||
        b.patientMobile.toLowerCase().includes(q)
      );
    });
  }, [bills, searchTerm, statusFilter, dateScope, todayIso]);

  const metrics = useMemo(() => {
    let todayNetCollected = 0;
    let todayUpi = 0;
    let todayCard = 0;
    let todayCash = 0;
    let todayRefunded = 0;
    let totalCollected = 0;
    let totalRefunded = 0;
    let pendingBalance = 0;
    let pendingCount = 0;
    let draftCount = 0;
    let todayCount = 0;

    for (const b of bills) {
      const paid = getEffectiveBillPaid(b);
      const bal = getEffectiveBillBalance(b);
      const refAmt = b.paymentStatus === 'refunded' ? b.refundAmount ?? paid : 0;
      const net = Math.max(0, paid - refAmt);

      if (b.billDate === todayIso) {
        todayCount += 1;
        if (b.paymentStatus !== 'draft') {
          todayNetCollected += net;
          todayRefunded += refAmt;
          if (b.paymentMethod === 'upi') todayUpi += net;
          else if (b.paymentMethod === 'card') todayCard += net;
          else if (b.paymentMethod === 'cash') todayCash += net;
        }
      }

      if (b.paymentStatus === 'draft') {
        draftCount += 1;
      } else {
        totalCollected += net;
        totalRefunded += refAmt;
        if (b.paymentStatus === 'pending' || b.paymentStatus === 'partial') {
          pendingBalance += bal;
          pendingCount += 1;
        }
      }
    }

    return {
      total: bills.length,
      todayCount,
      todayNetCollected,
      todayUpi,
      todayCard,
      todayCash,
      todayRefunded,
      totalCollected,
      totalRefunded,
      pendingBalance,
      pendingCount,
      draftCount,
    };
  }, [bills, todayIso]);

  const computedDiscountAmount = useMemo(() => {
    const rawSubtotal = items.reduce(
      (sum, it) => sum + Math.max(1, Number(it.quantity) || 1) * Math.max(0, Number(it.unitPrice) || 0),
      0,
    );
    const val = Math.max(0, Number(discountInput) || 0);
    if (discountMode === 'percent') {
      const pct = Math.min(100, val);
      return Math.round(((rawSubtotal * pct) / 100) * 100) / 100;
    }
    return Math.min(rawSubtotal, val);
  }, [items, discountInput, discountMode]);

  const draftTotals = useMemo(
    () =>
      calculateBillTotals(
        items,
        computedDiscountAmount,
        Number(taxPercent) || 0,
      ),
    [items, computedDiscountAmount, taxPercent],
  );

  const partialBalancePreview = useMemo(() => {
    const paid = Math.min(draftTotals.grandTotal, Math.max(0, Number(amountPaidInput) || 0));
    return Math.max(0, Math.round((draftTotals.grandTotal - paid) * 100) / 100);
  }, [draftTotals.grandTotal, amountPaidInput]);

  const openCreateModal = () => {
    setActionError(null);
    setEditingBill(null);
    const firstPatient = patients[0];
    setSelectedPatientId(firstPatient?.id || '');
    const assignedDoc = allDoctors.find((d) => d.uid === firstPatient?.assignedDoctorId);
    setDoctorName(firstPatient?.assignedDoctorName || allDoctors[0]?.displayName || '');
    setBillDate(getTodayIsoDate());
    const defaultFee =
      assignedDoc?.consultationFee && assignedDoc.consultationFee > 0
        ? assignedDoc.consultationFee
        : lookupSavedItemPrice(
            'OPD Consultation',
            itemPriceMap,
            clinicSettings.defaultConsultationFee ?? 500,
          );
    setItems([
      {
        description: 'OPD Consultation',
        quantity: 1,
        unitPrice: defaultFee,
        category: 'consultation',
      },
    ]);
    setDiscountMode('flat');
    setDiscountInput('0');
    setDiscountReason('');
    setTaxPercent(String(billTemplate.defaultTaxPercent || 0));
    setPaymentMethod('upi');
    setPaymentStatus('paid');
    setAmountPaidInput('0');
    setPaymentReference('');
    setNotes('');
    setQuickAddTab('consultation');
    setShowBillModal(true);
  };

  const openEditModal = (bill: BillRecord) => {
    setActionError(null);
    setEditingBill(bill);
    setSelectedPatientId(bill.patientId);
    setDoctorName(bill.doctorName || '');
    setBillDate(bill.billDate);
    setItems(
      bill.items.length > 0
        ? bill.items.map((it) => ({
            ...it,
            unitPrice:
              it.unitPrice > 0
                ? it.unitPrice
                : lookupSavedItemPrice(it.description, itemPriceMap, 0),
          }))
        : [
            {
              description: 'OPD Consultation',
              quantity: 1,
              unitPrice: lookupSavedItemPrice(
                'OPD Consultation',
                itemPriceMap,
                clinicSettings.defaultConsultationFee ?? 500,
              ),
              category: 'consultation',
            },
          ],
    );
    setDiscountMode('flat');
    setDiscountInput(String(bill.discountAmount || 0));
    setDiscountReason(bill.discountReason || '');
    setTaxPercent(String(bill.taxPercent ?? billTemplate.defaultTaxPercent ?? 0));
    setPaymentMethod(bill.paymentMethod || 'upi');
    setPaymentStatus(bill.paymentStatus === 'draft' ? 'paid' : bill.paymentStatus);
    setAmountPaidInput(String(getEffectiveBillPaid(bill)));
    setPaymentReference(bill.paymentReference || '');
    setNotes(
      bill.paymentStatus === 'draft' && (bill.notes || '').startsWith('Auto-drafted from')
        ? ''
        : bill.notes || '',
    );
    setQuickAddTab('consultation');
    setShowBillModal(true);
  };

  const openCollectModal = (bill: BillRecord) => {
    setActionError(null);
    setCollectingBill(bill);
    const due = getEffectiveBillBalance(bill);
    setCollectAmount(String(due));
    setCollectMethod(bill.paymentMethod || 'upi');
    setCollectRef(bill.paymentReference || '');
    setCollectNotes(bill.notes || '');
  };

  const openRefundModal = (bill: BillRecord) => {
    setActionError(null);
    setRefundingBill(bill);
    const paid = getEffectiveBillPaid(bill) || bill.grandTotal;
    setRefundAmountInput(String(paid));
    setRefundMethod(bill.paymentMethod || 'upi');
    setRefundReason('');
  };

  const handlePatientSelect = (pid: string) => {
    setSelectedPatientId(pid);
    const pat = patients.find((p) => p.id === pid);
    if (pat?.assignedDoctorName) {
      setDoctorName(pat.assignedDoctorName);
    }
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const actor = {
      uid: user.uid,
      name: staffProfile?.displayName || user.displayName || 'Staff',
      role: effectiveRole,
    };

    const explicitPaid =
      paymentStatus === 'partial' ? Math.max(0, Number(amountPaidInput) || 0) : undefined;

    if (editingBill) {
      setSaving(true);
      try {
        const updated = await updateBillDetails(actor, editingBill, {
          items,
          discountAmount: computedDiscountAmount,
          discountReason,
          taxPercent: Number(taxPercent) || 0,
          paymentMethod,
          paymentStatus,
          amountPaid: explicitPaid,
          paymentReference,
          notes,
        });
        setBills((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        void Promise.all([fetchItemPriceMap(), fetchSavedItemPrices()]).then(([m, list]) => {
          setItemPriceMap(m);
          setSavedPricesList(list);
        });
        setShowBillModal(false);
        setEditingBill(null);
        setPreviewBill(updated);
        notify(`Saved bill ${updated.billNumber} (${updated.paymentStatus.toUpperCase()}).`);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Unable to save bill updates.');
      } finally {
        setSaving(false);
      }
      return;
    }

    const patient = patients.find((p) => p.id === selectedPatientId) || patients[0];
    if (!patient) {
      setActionError('Register a patient first before creating a bill.');
      return;
    }
    setSaving(true);
    try {
      const created = await createBill(actor, patient, {
        billPrefix: billTemplate.billPrefix,
        doctorName,
        billDate,
        items,
        discountAmount: computedDiscountAmount,
        discountReason,
        taxPercent: Number(taxPercent) || 0,
        paymentMethod,
        paymentStatus,
        amountPaid: explicitPaid,
        paymentReference,
        notes,
      });
      setBills((prev) => [created, ...prev]);
      void Promise.all([fetchItemPriceMap(), fetchSavedItemPrices()]).then(([m, list]) => {
        setItemPriceMap(m);
        setSavedPricesList(list);
      });
      setShowBillModal(false);
      setPreviewBill(created);
      notify(`Created invoice ${created.billNumber} for ${patient.fullName}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to create bill.');
    } finally {
      setSaving(false);
    }
  };

  const handleCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectingBill) return;
    setActionError(null);
    setSaving(true);
    try {
      const updated = await collectBillPayment(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Staff',
          role: effectiveRole,
        },
        collectingBill,
        {
          addedAmount: Math.max(0, Number(collectAmount) || 0),
          paymentMethod: collectMethod,
          paymentReference: collectRef,
          notes: collectNotes,
        },
      );
      setBills((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      setCollectingBill(null);
      notify(
        `Collected ${formatMoney(Number(collectAmount) || 0, currency)} via ${collectMethod.toUpperCase()} on ${updated.billNumber}.`,
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to record payment collection.');
    } finally {
      setSaving(false);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundingBill) return;
    setActionError(null);
    setSaving(true);
    try {
      const updated = await refundBill(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Staff',
          role: effectiveRole,
        },
        refundingBill,
        {
          refundAmount: Math.max(0, Number(refundAmountInput) || 0),
          refundMethod,
          refundReason: refundReason.trim() || 'Patient refund requested',
        },
      );
      setBills((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      setRefundingBill(null);
      notify(
        `Refunded ${formatMoney(updated.refundAmount || 0, currency)} via ${refundMethod.toUpperCase()} for ${updated.billNumber}.`,
        'info',
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to process refund.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBill = async (bill: BillRecord) => {
    setActionError(null);
    try {
      await deleteBillRecord(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Admin',
          role: effectiveRole,
        },
        bill,
      );
      setBills((prev) => prev.filter((b) => b.id !== bill.id));
      setConfirmDeleteId(null);
      notify(`Deleted bill ${bill.billNumber}.`, 'info');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete bill.');
    }
  };

  const appendLineItem = (
    description: string,
    defaultPrice: number,
    category: ItemPriceCategory,
  ) => {
    const savedPrice = lookupSavedItemPrice(description, itemPriceMap, defaultPrice);
    setItems((prev) => [
      ...prev,
      { description, quantity: 1, unitPrice: savedPrice, category },
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-display">
            Billing, Payments &amp; Invoices
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Automatic invoices from prescriptions and check-outs, UPI/Card/Cash collections, discounts, refunds, and pending receivables.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg shadow-sm whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Bill / Invoice
        </button>
      </div>

      {actionError && (
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-800 flex items-center justify-between">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-500 hover:text-rose-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Daily Revenue & Receivables KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => {
            setDateScope((prev) => (prev === 'today' ? 'all' : 'today'));
            setStatusFilter('all');
          }}
          className={`text-left bg-white border rounded-xl p-4 transition-colors ${
            dateScope === 'today'
              ? 'border-teal-500 ring-1 ring-teal-500/20'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Today&apos;s Net Revenue</span>
            <span className="font-mono tabular-nums text-slate-700">{metrics.todayCount} bills</span>
          </div>
          <div className="text-2xl font-bold text-teal-800 mt-1 font-mono tabular-nums">
            {formatMoney(metrics.todayNetCollected, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums truncate">
            UPI {formatMoney(metrics.todayUpi, currency)} · Card {formatMoney(metrics.todayCard, currency)} · Cash {formatMoney(metrics.todayCash, currency)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDateScope('all');
            setStatusFilter('receivables');
          }}
          className={`text-left bg-white border rounded-xl p-4 transition-colors ${
            statusFilter === 'receivables'
              ? 'border-amber-500 ring-1 ring-amber-500/20'
              : 'border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-amber-800">
            <span>Pending Receivables</span>
            <span className="font-mono tabular-nums">{metrics.pendingCount} open</span>
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-1 font-mono tabular-nums">
            {formatMoney(metrics.pendingBalance, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5">
            Click to collect pending &amp; partial dues
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setDateScope('all');
            setStatusFilter('draft');
          }}
          className={`text-left bg-white border rounded-xl p-4 transition-colors ${
            statusFilter === 'draft'
              ? 'border-indigo-500 ring-1 ring-indigo-500/20'
              : 'border-indigo-200 hover:border-indigo-400'
          }`}
        >
          <div className="text-xs font-medium text-indigo-700">Draft Bills (Auto-Rx)</div>
          <div className="text-2xl font-bold text-indigo-900 mt-1 font-mono tabular-nums">
            {metrics.draftCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5">
            Awaiting price review &amp; finalization
          </div>
        </button>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Net Collected</span>
            <span className="font-mono tabular-nums">{metrics.total} total</span>
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
            {formatMoney(metrics.totalCollected, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums">
            Refunded: {formatMoney(metrics.totalRefunded, currency)}
          </div>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search Bill #, Rx #, Token, Patient, UHID, or Payment Ref…"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDateScope((prev) => (prev === 'today' ? 'all' : 'today'))}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                dateScope === 'today'
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              Today Only
            </button>
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'draft', label: `Draft${metrics.draftCount > 0 ? ` (${metrics.draftCount})` : ''}` },
                { id: 'receivables', label: `Due (${metrics.pendingCount})` },
                { id: 'pending', label: 'Pending' },
                { id: 'partial', label: 'Partial' },
                { id: 'paid', label: 'Paid' },
                { id: 'refunded', label: 'Refunded' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                  statusFilter === tab.id
                    ? tab.id === 'draft'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                      : tab.id === 'refunded'
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : 'bg-teal-50 border-teal-300 text-teal-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading clinic bills…</div>
        ) : filteredBills.length === 0 ? (
          <div className="p-12 text-center">
            <Receipt className="w-9 h-9 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">No bills match this filter</p>
            <p className="text-xs text-slate-500 mt-1">
              Invoices are generated automatically on prescriptions and appointment check-out, or click &quot;New Bill / Invoice&quot;.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <th className="py-3 px-4">Invoice &amp; Ref</th>
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Charges / Items</th>
                  <th className="py-3 px-4 text-right">Amount &amp; Due</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredBills.map((bill) => {
                  const isDraft = bill.paymentStatus === 'draft';
                  const isRefunded = bill.paymentStatus === 'refunded';
                  const canEditBill = isAdminRole(effectiveRole) || isDraft;
                  const canCollect =
                    bill.paymentStatus === 'pending' || bill.paymentStatus === 'partial';
                  const canRefund =
                    bill.paymentStatus === 'paid' || bill.paymentStatus === 'partial';
                  const unpricedCount = bill.items.filter((it) => it.unitPrice <= 0).length;
                  const paidAmt = getEffectiveBillPaid(bill);
                  const balDue = getEffectiveBillBalance(bill);

                  return (
                    <tr
                      key={bill.id}
                      className={
                        isDraft
                          ? 'bg-indigo-50/25 hover:bg-indigo-50/50'
                          : isRefunded
                            ? 'bg-rose-50/20 hover:bg-rose-50/40'
                            : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {bill.billNumber}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {bill.billDate}
                          {bill.autoGenerated ? ' · Auto' : ''}
                        </div>
                        {(bill.rxNumber || bill.appointmentToken) && (
                          <div className="text-[11px] font-mono text-indigo-700 mt-0.5">
                            {[
                              bill.rxNumber ? `Rx ${bill.rxNumber}` : '',
                              bill.appointmentToken ? `Token ${bill.appointmentToken}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{bill.patientName}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {bill.patientUhid}
                          {bill.doctorName ? ` · ${bill.doctorName}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-[240px]">
                        <div className="truncate">
                          {bill.items.map((it) => it.description).join(', ')}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {bill.items.length} item{bill.items.length === 1 ? '' : 's'}
                          {bill.discountAmount > 0 && (
                            <span className="ml-1.5 text-teal-700 font-mono">
                              · Disc -{formatMoney(bill.discountAmount, currency)}
                            </span>
                          )}
                          {isDraft && unpricedCount > 0 && (
                            <span className="ml-1.5 text-amber-700 font-medium">
                              · {unpricedCount} unpriced
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <div className="font-semibold text-slate-900">
                          {formatMoney(bill.grandTotal, currency)}
                        </div>
                        {canCollect && (
                          <div className="text-[11px] text-amber-700 font-medium">
                            Due {formatMoney(balDue, currency)}
                            {paidAmt > 0 ? ` · Paid ${formatMoney(paidAmt, currency)}` : ''}
                          </div>
                        )}
                        {isRefunded && (
                          <div className="text-[11px] text-rose-700 font-medium">
                            Refunded {formatMoney(bill.refundAmount || paidAmt, currency)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div
                          className={`text-xs font-semibold uppercase ${
                            bill.paymentStatus === 'paid'
                              ? 'text-emerald-700'
                              : bill.paymentStatus === 'partial'
                                ? 'text-amber-700'
                                : bill.paymentStatus === 'draft'
                                  ? 'text-indigo-700'
                                  : 'text-rose-700'
                          }`}
                        >
                          {bill.paymentStatus}
                        </div>
                        <div className="text-[11px] text-slate-500 uppercase mt-0.5">
                          {isDraft
                            ? 'Awaiting review'
                            : isRefunded
                              ? `Via ${(bill.refundMethod || bill.paymentMethod).toUpperCase()}`
                              : bill.paymentMethod}
                          {bill.paymentReference ? ` · ${bill.paymentReference}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                          {canEditBill && (
                            <button
                              type="button"
                              onClick={() => openEditModal(bill)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                                isDraft
                                  ? 'text-white bg-indigo-700 hover:bg-indigo-800'
                                  : 'text-slate-700 bg-white border border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              <FilePenLine className="w-3.5 h-3.5" />
                              {isDraft ? 'Review & Price' : 'Edit'}
                            </button>
                          )}
                          {canCollect && (
                            <button
                              type="button"
                              onClick={() => openCollectModal(bill)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
                              title="Collect pending or partial balance"
                            >
                              <Wallet className="w-3.5 h-3.5" />
                              Collect
                            </button>
                          )}
                          {canRefund && (
                            <button
                              type="button"
                              onClick={() => openRefundModal(bill)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-md whitespace-nowrap"
                              title="Issue Refund"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Refund
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPreviewBill(bill)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            PDF / Print
                          </button>
                          {isAdminRole(effectiveRole) &&
                            (confirmDeleteId === bill.id ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteBill(bill)}
                                className="px-2 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(bill.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md"
                                title="Delete Bill"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Review & Edit Bill Modal */}
      {showBillModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveBill}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl my-6 shadow-xl overflow-hidden flex flex-col max-h-[92vh]"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingBill
                    ? editingBill.paymentStatus === 'draft'
                      ? `Review & Finalize Draft Bill — ${editingBill.billNumber}`
                      : `Edit Bill — ${editingBill.billNumber}`
                    : 'Create Clinic Bill / Invoice'}
                </h3>
                <p className="text-xs text-slate-500">
                  {editingBill
                    ? `${editingBill.patientName} (${editingBill.patientUhid})${editingBill.rxNumber ? ` · Linked to ${editingBill.rxNumber}` : ''}`
                    : `Prefix: ${billTemplate.billPrefix} · Default ${billTemplate.taxLabel}: ${billTemplate.defaultTaxPercent}%`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowBillModal(false);
                  setEditingBill(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {editingBill?.paymentStatus === 'draft' && (
                <div className="px-3.5 py-2.5 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-900">
                  All medicines, lab tests, imaging studies, and procedures prescribed by{' '}
                  <strong>{editingBill.doctorName || 'the doctor'}</strong> are pre-filled below. Saved tariffs are applied automatically.
                </div>
              )}

              {!editingBill && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Patient
                    </label>
                    <select
                      value={selectedPatientId}
                      onChange={(e) => handlePatientSelect(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      <option value="">Select registered patient…</option>
                      {patients.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName} ({p.uhid}) — {p.mobile}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Bill Date
                    </label>
                    <input
                      type="date"
                      value={billDate}
                      onChange={(e) => setBillDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Consulting Doctor (Optional)
                    </label>
                    <input
                      type="text"
                      value={doctorName}
                      onChange={(e) => setDoctorName(e.target.value)}
                      placeholder="Dr. Name"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>
              )}

              {/* Consultation & Procedure Quick-Add Catalog */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Consultation, Procedure &amp; Service Charges ({items.length})
                  </label>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'consultation', label: 'Consultations' },
                        { id: 'procedures', label: `Procedures (${procedures.length})` },
                        { id: 'tariffs', label: `Saved Prices (${savedPricesList.length})` },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setQuickAddTab(t.id)}
                        className={`px-2 py-1 text-[11px] font-medium rounded border whitespace-nowrap ${
                          quickAddTab === t.id
                            ? 'bg-teal-50 border-teal-300 text-teal-800'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) => [
                          ...prev,
                          { description: '', quantity: 1, unitPrice: 0, category: 'service' },
                        ])
                      }
                      className="ml-1 text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Row
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 mb-3 max-h-24 overflow-y-auto p-2 bg-slate-50 border border-slate-200 rounded-lg">
                  {quickAddTab === 'consultation' &&
                    CONSULTATION_CHARGES.map((svc) => {
                      const effectivePrice = lookupSavedItemPrice(
                        svc.label,
                        itemPriceMap,
                        svc.price,
                      );
                      return (
                        <button
                          key={svc.label}
                          type="button"
                          onClick={() => appendLineItem(svc.label, effectivePrice, svc.category)}
                          className="px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-teal-50 text-slate-700 rounded border border-slate-200 hover:border-teal-300"
                        >
                          + {svc.label} ({currency}
                          {effectivePrice})
                        </button>
                      );
                    })}

                  {quickAddTab === 'procedures' &&
                    (procedures.length === 0 ? (
                      <span className="text-xs text-slate-500">
                        No active procedures in Procedure Master yet.
                      </span>
                    ) : (
                      procedures.slice(0, 24).map((proc) => {
                        const label = `Procedure: ${proc.name}`;
                        const saved = lookupSavedItemPrice(label, itemPriceMap, 500);
                        return (
                          <button
                            key={proc.id}
                            type="button"
                            onClick={() => appendLineItem(label, saved, 'procedure')}
                            className="px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-teal-50 text-slate-700 rounded border border-slate-200 hover:border-teal-300"
                          >
                            + {proc.name} ({currency}
                            {saved})
                          </button>
                        );
                      })
                    ))}

                  {quickAddTab === 'tariffs' &&
                    (savedPricesList.length === 0 ? (
                      <span className="text-xs text-slate-500">
                        Prices saved on bills automatically build your tariff catalog here.
                      </span>
                    ) : (
                      savedPricesList.slice(0, 30).map((tp) => (
                        <button
                          key={tp.id}
                          type="button"
                          onClick={() =>
                            appendLineItem(tp.canonicalName, tp.unitPrice, tp.category)
                          }
                          className="px-2.5 py-1 text-[11px] font-medium bg-white hover:bg-teal-50 text-slate-700 rounded border border-slate-200 hover:border-teal-300"
                        >
                          + {tp.canonicalName} ({currency}
                          {tp.unitPrice})
                        </button>
                      ))
                    ))}
                </div>

                <div className="grid grid-cols-12 gap-2 px-1 pb-1 text-[11px] font-semibold text-slate-500 uppercase">
                  <div className="col-span-6">Description</div>
                  <div className="col-span-2 text-right">Qty</div>
                  <div className="col-span-3 text-right">Unit Price ({currency})</div>
                  <div className="col-span-1" />
                </div>

                <div className="space-y-2">
                  {items.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        placeholder="Consultation, procedure, medicine, or test"
                        value={item.description}
                        onChange={(e) => {
                          const nextDesc = e.target.value;
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, description: nextDesc } : row,
                            ),
                          );
                        }}
                        onBlur={(e) => {
                          const savedPrice = lookupSavedItemPrice(e.target.value, itemPriceMap, 0);
                          if (savedPrice > 0 && item.unitPrice === 0) {
                            setItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, unitPrice: savedPrice } : row,
                              ),
                            );
                          }
                        }}
                        className="col-span-6 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={item.quantity}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                : row,
                            ),
                          )
                        }
                        className="col-span-2 px-2 py-1.5 text-sm border border-slate-300 rounded-lg text-right font-mono"
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={item.unitPrice}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, unitPrice: Math.max(0, Number(e.target.value) || 0) }
                                : row,
                            ),
                          )
                        }
                        className={`col-span-3 px-2 py-1.5 text-sm border rounded-lg text-right font-mono ${
                          item.unitPrice === 0
                            ? 'border-amber-400 bg-amber-50/40'
                            : 'border-slate-300'
                        }`}
                      />
                      <button
                        type="button"
                        disabled={items.length <= 1}
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                        aria-label="Remove line item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Payment Method Quick-Select (UPI, Card, Cash + More) */}
              <div className="pt-3 border-t border-slate-200 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Payment Mode
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {PAYMENT_METHOD_OPTIONS.map((opt) => {
                      const active = paymentMethod === opt.id;
                      const Icon =
                        opt.id === 'upi'
                          ? Smartphone
                          : opt.id === 'card'
                            ? CreditCard
                            : Banknote;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPaymentMethod(opt.id)}
                          className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                            active
                              ? 'bg-teal-700 border-teal-700 text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Discount, Tax, Status & Payment Reference */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700">Discount</label>
                      <div className="inline-flex rounded border border-slate-200 overflow-hidden text-[10px] font-semibold">
                        <button
                          type="button"
                          onClick={() => setDiscountMode('flat')}
                          className={`px-1.5 py-0.5 ${
                            discountMode === 'flat'
                              ? 'bg-slate-900 text-white'
                              : 'bg-white text-slate-600'
                          }`}
                        >
                          {currency}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiscountMode('percent')}
                          className={`px-1.5 py-0.5 ${
                            discountMode === 'percent'
                              ? 'bg-slate-900 text-white'
                              : 'bg-white text-slate-600'
                          }`}
                        >
                          %
                        </button>
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={discountMode === 'percent' ? 100 : undefined}
                      step="0.01"
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Discount Reason
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={discountReason}
                      onChange={(e) => setDiscountReason(e.target.value)}
                      placeholder="Senior citizen / Staff"
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {billTemplate.taxLabel} (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      value={taxPercent}
                      onChange={(e) => setTaxPercent(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Bill Status
                    </label>
                    <select
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                      className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg"
                    >
                      <option value="draft">Draft (Not Finalized)</option>
                      <option value="paid">Paid in Full</option>
                      <option value="partial">Partial Payment</option>
                      <option value="pending">Pending (Due Later)</option>
                    </select>
                  </div>
                </div>

                {paymentStatus === 'partial' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-amber-50/70 border border-amber-200 rounded-lg">
                    <div>
                      <label className="block text-xs font-semibold text-amber-900 mb-1">
                        Amount Collected Now ({currency})
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={draftTotals.grandTotal}
                        step="0.01"
                        value={amountPaidInput}
                        onChange={(e) => setAmountPaidInput(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-sm bg-white border border-amber-300 rounded-lg font-mono"
                      />
                    </div>
                    <div className="flex flex-col justify-center">
                      <span className="text-xs font-medium text-amber-800">
                        Remaining Balance Due
                      </span>
                      <span className="text-lg font-bold font-mono text-amber-900 tabular-nums">
                        {formatMoney(partialBalancePreview, currency)}
                      </span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Payment Reference / UTR / Card Last 4 (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={64}
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="e.g. UPI-432901 / VISA 4242"
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Remarks / Notes (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Insurance note or balance remarks"
                      className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="space-x-4 text-xs text-slate-600 font-mono tabular-nums">
                  <span>Subtotal: {formatMoney(draftTotals.subtotal, currency)}</span>
                  {draftTotals.discountAmount > 0 && (
                    <span>Discount: -{formatMoney(draftTotals.discountAmount, currency)}</span>
                  )}
                  {draftTotals.taxAmount > 0 && (
                    <span>
                      {billTemplate.taxLabel}: {formatMoney(draftTotals.taxAmount, currency)}
                    </span>
                  )}
                </div>
                <div className="text-base font-bold text-slate-900 font-mono tabular-nums">
                  Grand Total: {formatMoney(draftTotals.grandTotal, currency)}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowBillModal(false);
                  setEditingBill(null);
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-60"
              >
                {saving
                  ? 'Saving Bill…'
                  : editingBill
                    ? paymentStatus === 'draft'
                      ? 'Save Draft & Preview'
                      : 'Finalize & Preview Bill'
                    : 'Save & Preview Bill'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Collect Pending / Partial Payment Modal */}
      {collectingBill && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCollectSubmit}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Collect Pending Balance</h3>
                <p className="text-xs text-slate-500 font-mono">
                  {collectingBill.billNumber} · {collectingBill.patientName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectingBill(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
                <div>
                  <div className="text-slate-500">Total</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5">
                    {formatMoney(collectingBill.grandTotal, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Paid</div>
                  <div className="font-mono font-semibold text-emerald-700 mt-0.5">
                    {formatMoney(getEffectiveBillPaid(collectingBill), currency)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Balance Due</div>
                  <div className="font-mono font-bold text-amber-700 mt-0.5">
                    {formatMoney(getEffectiveBillBalance(collectingBill), currency)}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Amount Receiving Now ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  max={getEffectiveBillBalance(collectingBill)}
                  step="0.01"
                  value={collectAmount}
                  onChange={(e) => setCollectAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Payment Mode
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['upi', 'card', 'cash'] as PaymentMethod[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setCollectMethod(mode)}
                      className={`py-2 text-xs font-semibold uppercase rounded-lg border ${
                        collectMethod === mode
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Payment Reference / UTR (Optional)
                </label>
                <input
                  type="text"
                  maxLength={64}
                  value={collectRef}
                  onChange={(e) => setCollectRef(e.target.value)}
                  placeholder="UPI Txn ID or Card approval code"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCollectingBill(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-60"
              >
                {saving ? 'Recording…' : 'Record Collection'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Process Refund Modal */}
      {refundingBill && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleRefundSubmit}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-rose-900">Issue Bill Refund</h3>
                <p className="text-xs text-slate-500 font-mono">
                  {refundingBill.billNumber} · {refundingBill.patientName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRefundingBill(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900">
                Collected amount: <strong className="font-mono">{formatMoney(getEffectiveBillPaid(refundingBill) || refundingBill.grandTotal, currency)}</strong>. Refunded invoices are recorded in daily revenue reports and audit logs.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Refund Amount ({currency})
                </label>
                <input
                  type="number"
                  min={0}
                  max={getEffectiveBillPaid(refundingBill) || refundingBill.grandTotal}
                  step="0.01"
                  value={refundAmountInput}
                  onChange={(e) => setRefundAmountInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Refund Method
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['upi', 'card', 'cash'] as PaymentMethod[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setRefundMethod(mode)}
                      className={`py-2 text-xs font-semibold uppercase rounded-lg border ${
                        refundMethod === mode
                          ? 'bg-rose-700 border-rose-700 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Refund Reason
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Cancelled visit, duplicate charge, or test not performed"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundingBill(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg disabled:opacity-60"
              >
                {saving ? 'Processing…' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}

      <BillPrintModal
        bill={previewBill}
        template={billTemplate}
        assets={billAssets}
        onClose={() => setPreviewBill(null)}
      />
    </div>
  );
}
