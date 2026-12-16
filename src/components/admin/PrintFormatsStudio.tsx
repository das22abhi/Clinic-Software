import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileText,
  ImagePlus,
  Printer,
  Receipt,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { isAdminRole } from '../../lib/rbac';
import {
  fetchDocumentTemplate,
  getDefaultDocumentTemplate,
  saveDocumentTemplate,
} from '../../lib/clinicService';
import {
  deleteTemplateAsset,
  loadTemplateAssetBundle,
  readUploadedTemplateImage,
  saveTemplateAsset,
  type TemplateAssetBundle,
} from '../../lib/templateAssets';
import {
  downloadPrescriptionPdf,
  printPrescriptionOnly,
  type PrescriptionDocumentData,
} from '../../lib/prescriptionPdf';
import {
  downloadBillPdf,
  printBillOnly,
  type BillDocumentData,
} from '../../lib/billPdf';
import { PrescriptionPreviewSheet } from '../prescriptions/PrescriptionPrintModal';
import { BillPreviewSheet } from '../bills/BillsModule';
import {
  getTodayIsoDate,
  type BillRecord,
  type DocumentTemplateConfig,
  type DocumentTemplatePreset,
  type DocumentTemplateType,
  type PatientRecord,
  type PrescriptionRecord,
} from '../../types/clinic';

const PRESET_OPTIONS: Array<{
  id: DocumentTemplatePreset;
  name: string;
  description: string;
}> = [
  {
    id: 'classic-stripe',
    name: 'Classic Clinic Stripe',
    description: 'Reference letterhead with dark left bar, emblem badge, and royal-blue footer.',
  },
  {
    id: 'modern-header',
    name: 'Modern Color Banner',
    description: 'Full-width colored header banner with crisp clinic logo and clean layout.',
  },
  {
    id: 'executive-bordered',
    name: 'Executive Bordered',
    description: 'Formal double-bordered page frame with centered clinic masthead.',
  },
  {
    id: 'compact-receipt',
    name: 'Compact Slip',
    description: 'Space-efficient layout tailored for fast outpatient slips and A5 printing.',
  },
  {
    id: 'custom-letterhead',
    name: 'Uploaded Letterhead',
    description: 'Overlays clinical/bill details cleanly on your uploaded full-page letterhead image.',
  },
];

const COLOR_SWATCHES: Array<{ label: string; primary: string; accent: string }> = [
  { label: 'Classic Royal', primary: '#3f6ebc', accent: '#171b2d' },
  { label: 'Clinical Teal', primary: '#0f766e', accent: '#0f172a' },
  { label: 'Emerald Care', primary: '#047857', accent: '#1e293b' },
  { label: 'Indigo Med', primary: '#4338ca', accent: '#1e1b4b' },
  { label: 'Burgundy Exec', primary: '#9f1239', accent: '#1f2937' },
];

export function PrintFormatsStudio() {
  const { user, effectiveRole, staffProfile, clinicSettings, allDoctors } = useAuth();
  const [activeTab, setActiveTab] = useState<DocumentTemplateType>('prescription');
  const [templates, setTemplates] = useState<Record<DocumentTemplateType, DocumentTemplateConfig>>({
    prescription: getDefaultDocumentTemplate('prescription'),
    bill: getDefaultDocumentTemplate('bill'),
  });
  const [assetsByType, setAssetsByType] = useState<
    Record<DocumentTemplateType, TemplateAssetBundle>
  >({
    prescription: { backgroundDataUrl: null, logoDataUrl: null },
    bill: { backgroundDataUrl: null, logoDataUrl: null },
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const bgInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isAdminRole(effectiveRole)) return;
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      fetchDocumentTemplate('prescription'),
      fetchDocumentTemplate('bill'),
      loadTemplateAssetBundle('prescription'),
      loadTemplateAssetBundle('bill'),
    ])
      .then(([rxTpl, billTpl, rxAssets, billAssets]) => {
        if (cancelled) return;
        setTemplates({ prescription: rxTpl, bill: billTpl });
        setAssetsByType({ prescription: rxAssets, bill: billAssets });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveRole]);

  const currentTemplate = templates[activeTab];
  const currentAssets = assetsByType[activeTab];

  const updateCurrent = (patch: Partial<DocumentTemplateConfig>) => {
    setStatusMessage(null);
    setErrorMessage(null);
    setTemplates((prev) => ({
      ...prev,
      [activeTab]: { ...prev[activeTab], ...patch },
    }));
  };

  // Sample documents for real-time studio preview & test printing
  const samplePrescriptionData = useMemo<PrescriptionDocumentData>(() => {
    const sampleDoc = allDoctors[0];
    const today = getTodayIsoDate();
    const rx: PrescriptionRecord = {
      id: 'sample_rx',
      rxNumber: 'RX-2026-10428',
      patientId: 'sample_pat',
      patientUhid: `${clinicSettings.uhidPrefix || 'CSS'}-2026-0142`,
      patientName: 'Aarav Sharma',
      doctorId: sampleDoc?.uid || user.uid,
      doctorName: sampleDoc?.displayName || 'Dr. Ananya Mehta',
      status: 'finalized',
      visitDate: today,
      chiefComplaint: 'Persistent mild headache and elevated fasting blood glucose',
      diagnosis: 'Essential Hypertension (Stage 1), Type 2 Diabetes Mellitus',
      clinicalNotes:
        'Low-sodium balanced diet, 30 min brisk walk daily. Monitor fasting blood sugar twice weekly.',
      medicines: [
        {
          name: 'Tab. Metformin SR 500mg',
          dosage: '1 Tablet',
          frequency: '1-0-1 (After meals)',
          duration: '30 Days',
          instructions: 'Take after breakfast and dinner',
        },
        {
          name: 'Tab. Telmisartan 40mg',
          dosage: '1 Tablet',
          frequency: '1-0-0 (Morning)',
          duration: '30 Days',
        },
      ],
      labTests: ['HbA1c', 'Fasting Lipid Profile', 'Serum Creatinine'],
      imagingTests: ['ECG (12-Lead)'],
      procedures: [],
      followUpDate: today,
      createdAt: null,
      updatedAt: null,
    };
    const pat: PatientRecord = {
      id: 'sample_pat',
      uhid: rx.patientUhid,
      fullName: rx.patientName,
      mobile: '+91 98765 43210',
      age: 46,
      gender: 'Male',
      registrationDate: today,
      lastVisitDate: today,
      assignedDoctorId: rx.doctorId,
      assignedDoctorName: rx.doctorName,
      registeredBy: user.uid,
      status: 'active',
    };
    return {
      prescription: rx,
      patient: pat,
      clinicSettings,
      doctorSpecialization: sampleDoc?.specialization || 'MBBS, MD (Internal Medicine)',
      doctorDepartment: sampleDoc?.department || 'General Medicine',
      doctorLicenseNumber: '37534 (WBMC)',
      template: templates.prescription,
      assets: assetsByType.prescription,
    };
  }, [allDoctors, clinicSettings, user.uid, templates.prescription, assetsByType.prescription]);

  const sampleBillData = useMemo<BillDocumentData>(() => {
    const today = getTodayIsoDate();
    const tpl = templates.bill;
    const sampleItems = [
      { description: 'Outpatient Specialist Consultation', quantity: 1, unitPrice: 800 },
      { description: '12-Lead ECG Screening', quantity: 1, unitPrice: 350 },
      { description: 'HbA1c & Fasting Glucose Panel', quantity: 1, unitPrice: 650 },
    ];
    const subtotal = 1800;
    const discountAmount = 100;
    const taxPercent = tpl.defaultTaxPercent || 0;
    const taxAmount = Math.round(((subtotal - discountAmount) * taxPercent) / 100 * 100) / 100;
    const grandTotal = subtotal - discountAmount + taxAmount;
    const bill: BillRecord = {
      id: 'sample_bill',
      billNumber: `${tpl.billPrefix || 'INV'}-2026-48210`,
      patientId: 'sample_pat',
      patientUhid: `${clinicSettings.uhidPrefix || 'CSS'}-2026-0142`,
      patientName: 'Aarav Sharma',
      patientMobile: '+91 98765 43210',
      doctorName: allDoctors[0]?.displayName || 'Dr. Ananya Mehta',
      billDate: today,
      items: sampleItems,
      subtotal,
      discountAmount,
      taxPercent,
      taxAmount,
      grandTotal,
      paymentMethod: 'upi',
      paymentStatus: 'paid',
      notes: 'Paid via UPI at front desk',
      createdBy: user.uid,
    };
    return {
      bill,
      clinicSettings,
      template: tpl,
      assets: assetsByType.bill,
    };
  }, [allDoctors, clinicSettings, user.uid, templates.bill, assetsByType.bill]);

  if (!isAdminRole(effectiveRole)) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <ShieldAlert className="w-8 h-8 text-amber-600 mx-auto mb-2" />
        <h2 className="text-base font-bold text-slate-900">Administrator Access Required</h2>
        <p className="text-sm text-slate-600 mt-1">
          Only Clinic Administrators can choose, upload, or edit Prescription and Bills formats.
        </p>
      </div>
    );
  }

  const handleUploadAsset = async (
    kind: 'background' | 'logo',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const dataUrl = await readUploadedTemplateImage(file);
      const slot = `${activeTab}-${kind}` as const;
      await saveTemplateAsset(slot, dataUrl);
      setAssetsByType((prev) => ({
        ...prev,
        [activeTab]: {
          ...prev[activeTab],
          [kind === 'background' ? 'backgroundDataUrl' : 'logoDataUrl']: dataUrl,
        },
      }));
      if (kind === 'background') {
        updateCurrent({
          hasUploadedBackground: true,
          preset: 'custom-letterhead',
        });
        setStatusMessage(
          'Letterhead image uploaded and activated in Custom Letterhead mode. Click Save Format to persist.',
        );
      } else {
        updateCurrent({ hasUploadedLogo: true });
        setStatusMessage('Clinic logo uploaded. Click Save Format to persist settings.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to upload image.');
    }
  };

  const handleRemoveAsset = async (kind: 'background' | 'logo') => {
    setErrorMessage(null);
    const slot = `${activeTab}-${kind}` as const;
    await deleteTemplateAsset(slot);
    setAssetsByType((prev) => ({
      ...prev,
      [activeTab]: {
        ...prev[activeTab],
        [kind === 'background' ? 'backgroundDataUrl' : 'logoDataUrl']: null,
      },
    }));
    if (kind === 'background') {
      updateCurrent({
        hasUploadedBackground: false,
        preset: currentTemplate.preset === 'custom-letterhead' ? 'classic-stripe' : currentTemplate.preset,
      });
    } else {
      updateCurrent({ hasUploadedLogo: false });
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const saved = await saveDocumentTemplate(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: effectiveRole,
        },
        {
          ...currentTemplate,
          hasUploadedBackground: Boolean(currentAssets.backgroundDataUrl),
          hasUploadedLogo: Boolean(currentAssets.logoDataUrl),
        },
      );
      setTemplates((prev) => ({ ...prev, [activeTab]: saved }));
      setStatusMessage(
        `${activeTab === 'prescription' ? 'Prescription' : 'Bills / Invoice'} format saved and applied across the clinic.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save format settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    const def = getDefaultDocumentTemplate(activeTab);
    updateCurrent({
      ...def,
      hasUploadedBackground: Boolean(currentAssets.backgroundDataUrl),
      hasUploadedLogo: Boolean(currentAssets.logoDataUrl),
    });
    setStatusMessage('Reset controls to default values. Click Save Format to apply.');
  };

  const handleTestPrint = () => {
    if (activeTab === 'prescription') {
      printPrescriptionOnly(samplePrescriptionData);
    } else {
      printBillOnly(sampleBillData);
    }
  };

  const handleTestDownload = () => {
    if (activeTab === 'prescription') {
      downloadPrescriptionPdf(samplePrescriptionData);
    } else {
      downloadBillPdf(sampleBillData);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Document Type Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 font-display">
            Print &amp; Bill Formats Studio
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Choose a layout preset, upload custom clinic letterheads or logos, and edit styling for Prescriptions and Bills.
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-slate-200/70 p-1 border border-slate-200">
          <button
            type="button"
            onClick={() => {
              setActiveTab('prescription');
              setStatusMessage(null);
              setErrorMessage(null);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors ${
              activeTab === 'prescription'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-4 h-4 text-teal-700" />
            Prescription Format
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('bill');
              setStatusMessage(null);
              setErrorMessage(null);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors ${
              activeTab === 'bill'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Receipt className="w-4 h-4 text-teal-700" />
            Bills / Invoice Format
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="px-4 py-3 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-800">
          {errorMessage}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Loading saved format configurations…
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Editor Controls */}
          <div className="xl:col-span-5 space-y-5">
            {/* 1. Choose Preset & Paper Size */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">1. Choose Format Preset</h3>
                <div className="inline-flex rounded-md border border-slate-200 overflow-hidden text-xs">
                  {(['A4', 'A5'] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => updateCurrent({ paperSize: sz })}
                      className={`px-2.5 py-1 font-semibold ${
                        currentTemplate.paperSize === sz
                          ? 'bg-teal-700 text-white'
                          : 'bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                {PRESET_OPTIONS.map((opt) => {
                  const selected = currentTemplate.preset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateCurrent({ preset: opt.id })}
                      className={`w-full text-left px-3.5 py-2.5 rounded-lg border transition-all ${
                        selected
                          ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600/30'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">{opt.name}</span>
                        {selected && (
                          <span className="text-[10px] font-bold uppercase text-teal-700">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{opt.description}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2. Upload Custom Letterhead & Logo */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  2. Upload Letterhead &amp; Clinic Logo
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Accepts PNG, JPG, or WebP up to 5 MB. Stored securely in local browser storage for fast high-resolution PDF rendering.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Letterhead Background Upload */}
                <div className="border border-dashed border-slate-300 rounded-lg p-3 bg-slate-50/60 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Full-Page Letterhead
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Scanned pad or designed A4/A5 background
                    </div>
                  </div>
                  {currentAssets.backgroundDataUrl ? (
                    <div className="space-y-2">
                      <img
                        src={currentAssets.backgroundDataUrl}
                        alt="Uploaded letterhead preview"
                        className="w-full h-24 object-cover rounded border border-slate-200 bg-white"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => bgInputRef.current?.click()}
                          className="flex-1 px-2 py-1 text-[11px] font-medium bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveAsset('background')}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded border border-rose-200"
                          title="Remove letterhead"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => bgInputRef.current?.click()}
                      className="w-full py-2 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-teal-800 bg-white border border-teal-300 hover:bg-teal-50 rounded-lg"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Letterhead
                    </button>
                  )}
                  <input
                    ref={bgInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleUploadAsset('background', e)}
                    className="hidden"
                  />
                </div>

                {/* Clinic Logo Upload */}
                <div className="border border-dashed border-slate-300 rounded-lg p-3 bg-slate-50/60 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">Clinic Logo</div>
                    <div className="text-[11px] text-slate-500">
                      Displayed inside emblem or top header
                    </div>
                  </div>
                  {currentAssets.logoDataUrl ? (
                    <div className="space-y-2">
                      <div className="h-24 flex items-center justify-center rounded border border-slate-200 bg-white p-2">
                        <img
                          src={currentAssets.logoDataUrl}
                          alt="Uploaded clinic logo"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          className="flex-1 px-2 py-1 text-[11px] font-medium bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveAsset('logo')}
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded border border-rose-200"
                          title="Remove logo"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="w-full py-2 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      Upload Logo
                    </button>
                  )}
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleUploadAsset('logo', e)}
                    className="hidden"
                  />
                </div>
              </div>

              {/* Custom Letterhead Margins & Opacity */}
              {(currentTemplate.preset === 'custom-letterhead' || currentAssets.backgroundDataUrl) && (
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-slate-700">Background Opacity</span>
                      <span className="font-mono text-slate-600">
                        {currentTemplate.backgroundOpacity}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      value={currentTemplate.backgroundOpacity}
                      onChange={(e) =>
                        updateCurrent({ backgroundOpacity: Number(e.target.value) || 100 })
                      }
                      className="w-full accent-teal-700"
                    />
                  </div>
                  {currentTemplate.preset === 'custom-letterhead' && (
                    <div>
                      <div className="text-xs font-semibold text-slate-700 mb-1.5">
                        Printable Area Margins (mm)
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {(
                          [
                            ['Top', 'marginTopMm', 120],
                            ['Bottom', 'marginBottomMm', 120],
                            ['Left', 'marginLeftMm', 80],
                            ['Right', 'marginRightMm', 80],
                          ] as const
                        ).map(([lbl, key, max]) => (
                          <div key={key}>
                            <label className="block text-[10px] text-slate-500 mb-0.5">{lbl}</label>
                            <input
                              type="number"
                              min={0}
                              max={max}
                              value={currentTemplate[key]}
                              onChange={(e) =>
                                updateCurrent({ [key]: Number(e.target.value) || 0 })
                              }
                              className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 3. Edit Colors, Branding & Text */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                3. Edit Colors, Header &amp; Footer Text
              </h3>

              {/* Swatches + Pickers */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_SWATCHES.map((sw) => (
                    <button
                      key={sw.label}
                      type="button"
                      onClick={() =>
                        updateCurrent({ primaryColor: sw.primary, accentColor: sw.accent })
                      }
                      className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md"
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-white shadow-xs"
                        style={{ backgroundColor: sw.primary }}
                      />
                      {sw.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Primary Color
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={currentTemplate.primaryColor}
                        onChange={(e) => updateCurrent({ primaryColor: e.target.value })}
                        className="w-8 h-8 rounded border border-slate-300 cursor-pointer"
                      />
                      <input
                        type="text"
                        value={currentTemplate.primaryColor}
                        onChange={(e) => updateCurrent({ primaryColor: e.target.value })}
                        maxLength={7}
                        className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Accent / Stripe Color
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={currentTemplate.accentColor}
                        onChange={(e) => updateCurrent({ accentColor: e.target.value })}
                        className="w-8 h-8 rounded border border-slate-300 cursor-pointer"
                      />
                      <input
                        type="text"
                        value={currentTemplate.accentColor}
                        onChange={(e) => updateCurrent({ accentColor: e.target.value })}
                        maxLength={7}
                        className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {activeTab === 'prescription'
                      ? 'Header Brand Title Override (blank = Clinic Name)'
                      : 'Document Title (e.g. TAX INVOICE / CLINIC BILL)'}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={currentTemplate.headerTitle}
                    onChange={(e) => updateCurrent({ headerTitle: e.target.value })}
                    placeholder={
                      activeTab === 'prescription'
                        ? clinicSettings.clinicName
                        : 'TAX INVOICE / CLINIC BILL'
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Header Subtitle / Tagline
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={currentTemplate.headerSubtitle}
                    onChange={(e) => updateCurrent({ headerSubtitle: e.target.value })}
                    placeholder={
                      activeTab === 'prescription'
                        ? 'Assured care for patients'
                        : 'Outpatient Consultation & Diagnostic Services'
                    }
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Footer Primary Label
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={currentTemplate.footerPrimaryLabel}
                      onChange={(e) => updateCurrent({ footerPrimaryLabel: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Footer Secondary Label
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={currentTemplate.footerSecondaryLabel}
                      onChange={(e) => updateCurrent({ footerSecondaryLabel: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Bottom Callout / Appointment Strip (blank = auto clinic phone)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={currentTemplate.appointmentCallout}
                    onChange={(e) => updateCurrent({ appointmentCallout: e.target.value })}
                    placeholder="To book an appointment / Contact Call - 8100602323"
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                {/* Bill-specific Configuration */}
                {activeTab === 'bill' && (
                  <>
                    <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-200">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-700 mb-1">
                          Currency
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          value={currentTemplate.currencySymbol}
                          onChange={(e) => updateCurrent({ currencySymbol: e.target.value })}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-700 mb-1">
                          Tax Label
                        </label>
                        <input
                          type="text"
                          maxLength={20}
                          value={currentTemplate.taxLabel}
                          onChange={(e) => updateCurrent({ taxLabel: e.target.value })}
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-700 mb-1">
                          Tax %
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          value={currentTemplate.defaultTaxPercent}
                          onChange={(e) =>
                            updateCurrent({ defaultTaxPercent: Number(e.target.value) || 0 })
                          }
                          className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-700 mb-1">
                          Bill Prefix
                        </label>
                        <input
                          type="text"
                          maxLength={12}
                          value={currentTemplate.billPrefix}
                          onChange={(e) =>
                            updateCurrent({ billPrefix: e.target.value.toUpperCase() })
                          }
                          className="w-full px-2 py-1.5 text-xs font-mono uppercase border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Receipt Terms / Footer Note
                      </label>
                      <textarea
                        rows={2}
                        maxLength={400}
                        value={currentTemplate.termsText}
                        onChange={(e) => updateCurrent({ termsText: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* 4. Section Visibility Toggles */}
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">4. Section Visibility</h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {(activeTab === 'prescription'
                  ? ([
                      ['showLeftStripe', 'Left Dark Stripe'],
                      ['showEmblem', 'Hexagon Emblem'],
                      ['showWatermark', 'Center Watermark'],
                      ['showRegNo', 'Doctor Reg. No.'],
                      ['showComplaintDiagnosis', 'Complaint & Diagnosis'],
                      ['showFollowUp', 'Follow-up Date'],
                      ['showSignature', 'Doctor Signature'],
                      ['showFooterBand', 'Footer Address Band'],
                    ] as const)
                  : ([
                      ['showLeftStripe', 'Left Accent Stripe'],
                      ['showPaidStamp', 'PAID / Status Stamp'],
                      ['showSignature', 'Authorized Signatory'],
                      ['showFooterBand', 'Footer Address Band'],
                    ] as const)
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50/50 cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(currentTemplate[key])}
                      onChange={(e) => updateCurrent({ [key]: e.target.checked })}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-500"
                    />
                    <span className="text-slate-700 font-medium">{label}</span>
                  </label>
                ))}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Sticky Live Preview & Action Bar */}
          <div className="xl:col-span-7 xl:sticky xl:top-6 space-y-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Live {activeTab === 'prescription' ? 'Prescription' : 'Bill / Invoice'} Preview (
                  {currentTemplate.paperSize})
                </div>
                <div className="text-[11px] text-slate-500">
                  Changes preview immediately. Click Save Format to publish to clinic staff.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded-lg"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={handleTestDownload}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  Test PDF
                </button>
                <button
                  type="button"
                  onClick={handleTestPrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Test Print
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg shadow-xs disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving…' : 'Save Format'}
                </button>
              </div>
            </div>

            <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 sm:p-6">
              <div
                className={`mx-auto transition-all ${
                  currentTemplate.paperSize === 'A5' ? 'max-w-[500px]' : 'max-w-[660px]'
                }`}
              >
                {activeTab === 'prescription' ? (
                  <PrescriptionPreviewSheet data={samplePrescriptionData} />
                ) : (
                  <BillPreviewSheet data={sampleBillData} />
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
