import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Check,
  FlaskConical,
  Plus,
  ScanLine,
  Search,
  Trash2,
  UserSquare2,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  fetchItemPriceMap,
  fetchMasterCatalogs,
  fetchPatients,
  lookupSavedItemPrice,
} from '../../lib/clinicService';
import { createInvestigationOrder } from '../../lib/platformService';
import { DEFAULT_CLINIC_ORG_ID, isAdminRole } from '../../lib/rbac';
import {
  getTodayIsoDate,
  type InvestigationPriority,
  type MasterImagingRecord,
  type MasterLabTestRecord,
  type PatientRecord,
} from '../../types/clinic';

export interface InvestigationOrderPrefill {
  patient?: PatientRecord | null;
  consultationId?: string;
  rxNumber?: string;
  appointmentId?: string;
  clinicalIndication?: string;
  labTestNames?: string[];
  imagingTestNames?: string[];
}

interface DraftInvestigationItem {
  key: string;
  investigationType: 'lab' | 'imaging';
  masterTestId?: string;
  code: string;
  name: string;
  categoryOrModality: string;
  sampleOrBodyPart: string;
  price: number;
  turnaroundHours: number;
  contrastRequired?: boolean;
  preparationInstructions?: string;
}

interface InvestigationOrderModalProps {
  open: boolean;
  prefill?: InvestigationOrderPrefill | null;
  onClose: () => void;
  onCreated: () => void;
}

export function InvestigationOrderModal({
  open,
  prefill,
  onClose,
  onCreated,
}: InvestigationOrderModalProps) {
  const {
    user,
    effectiveRole,
    effectiveDoctorId,
    staffProfile,
    allDoctors,
    organizations,
    activeOrganization,
    clinicSettings,
  } = useAuth();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [labCatalog, setLabCatalog] = useState<MasterLabTestRecord[]>([]);
  const [imgCatalog, setImgCatalog] = useState<MasterImagingRecord[]>([]);
  const [savedPrices, setSavedPrices] = useState<Map<string, number>>(new Map());

  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [patientSearch, setPatientSearch] = useState('');
  const [referringDoctorId, setReferringDoctorId] = useState('');
  const [priority, setPriority] = useState<InvestigationPriority>('routine');
  const [targetOrgId, setTargetOrgId] = useState('');
  const [clinicalIndication, setClinicalIndication] = useState('');
  const [relevantHistory, setRelevantHistory] = useState('');
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [expectedCompletionDate, setExpectedCompletionDate] = useState('');

  const [catalogTab, setCatalogTab] = useState<'lab' | 'imaging'>('lab');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [customTestName, setCustomTestName] = useState('');
  const [selectedItems, setSelectedItems] = useState<DraftInvestigationItem[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      fetchPatients(effectiveRole, effectiveDoctorId).catch(() => [] as PatientRecord[]),
      fetchMasterCatalogs(effectiveRole).catch(() => ({
        medicines: [],
        labTests: [] as MasterLabTestRecord[],
        imaging: [] as MasterImagingRecord[],
        procedures: [],
      })),
      fetchItemPriceMap().catch(() => new Map<string, number>()),
    ])
      .then(([pats, catalogs, priceMap]) => {
        if (!active) return;
        setPatients(pats);
        setLabCatalog(catalogs.labTests.filter((t) => t.active));
        setImgCatalog(catalogs.imaging.filter((t) => t.active));
        setSavedPrices(priceMap);

        // Pre-populate patient
        if (prefill?.patient) {
          setSelectedPatientId(prefill.patient.id);
          const histParts: string[] = [];
          if (prefill.patient.chronicConditions?.length) {
            histParts.push(`Conditions: ${prefill.patient.chronicConditions.join(', ')}`);
          }
          if (prefill.patient.allergies?.length) {
            histParts.push(`Allergies: ${prefill.patient.allergies.join(', ')}`);
          }
          if (prefill.patient.bloodGroup) {
            histParts.push(`Blood Group: ${prefill.patient.bloodGroup}`);
          }
          setRelevantHistory(histParts.join(' | '));
        } else {
          setSelectedPatientId('');
          setRelevantHistory('');
        }

        // Pre-populate referring doctor
        if (effectiveRole === 'doctor') {
          setReferringDoctorId(effectiveDoctorId || user.uid);
        } else if (allDoctors.length > 0) {
          setReferringDoctorId(allDoctors[0].uid);
        } else {
          setReferringDoctorId(user.uid);
        }

        setClinicalIndication(prefill?.clinicalIndication || '');
        setSpecialInstructions('');
        setPriority('routine');
        setExpectedCompletionDate('');
        setCatalogSearch('');
        setCustomTestName('');

        // Pre-populate selected items from Rx prefill if provided
        const initialItems: DraftInvestigationItem[] = [];
        (prefill?.labTestNames || []).forEach((name, idx) => {
          const matched = catalogs.labTests.find(
            (l) => l.name.toLowerCase() === name.toLowerCase() || l.code.toLowerCase() === name.toLowerCase(),
          );
          const price =
            matched?.price ?? lookupSavedItemPrice(matched?.name || name, priceMap, 0);
          initialItems.push({
            key: `lab-${matched?.id || idx}-${name}`,
            investigationType: 'lab',
            masterTestId: matched?.id,
            code: matched?.code || `LAB-${idx + 1}`,
            name: matched?.name || name,
            categoryOrModality: matched?.category || 'Pathology',
            sampleOrBodyPart: matched?.sampleType || 'Blood / Serum',
            price,
            turnaroundHours: matched?.turnaroundHours ?? 6,
            preparationInstructions: matched?.collectionInstructions,
          });
        });

        (prefill?.imagingTestNames || []).forEach((name, idx) => {
          const matched = catalogs.imaging.find(
            (m) => m.name.toLowerCase() === name.toLowerCase() || m.code.toLowerCase() === name.toLowerCase(),
          );
          const price =
            matched?.price ?? lookupSavedItemPrice(matched?.name || name, priceMap, 0);
          initialItems.push({
            key: `img-${matched?.id || idx}-${name}`,
            investigationType: 'imaging',
            masterTestId: matched?.id,
            code: matched?.code || `IMG-${idx + 1}`,
            name: matched?.name || name,
            categoryOrModality: matched?.modality || 'X-Ray',
            sampleOrBodyPart: matched?.bodyPart || 'General',
            price,
            turnaroundHours: matched?.turnaroundHours ?? 4,
            contrastRequired: matched?.contrastRequired,
            preparationInstructions: matched?.preparationInstructions,
          });
        });

        setSelectedItems(initialItems);
        if (initialItems.length > 0 && initialItems.every((i) => i.investigationType === 'imaging')) {
          setCatalogTab('imaging');
        } else {
          setCatalogTab('lab');
        }

        // Choose default diagnostic centre
        const labCentre = organizations.find((o) => o.active && o.type === 'pathology_lab');
        const imgCentre = organizations.find((o) => o.active && o.type === 'imaging_centre');
        const preferred =
          initialItems.length > 0 && initialItems.every((i) => i.investigationType === 'imaging')
            ? imgCentre || activeOrganization || organizations[0]
            : labCentre || imgCentre || activeOrganization || organizations[0];
        setTargetOrgId(preferred?.id || DEFAULT_CLINIC_ORG_ID);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, prefill, effectiveRole, effectiveDoctorId, user.uid, allDoctors, organizations, activeOrganization]);

  const selectedPatient = useMemo(() => {
    if (prefill?.patient && prefill.patient.id === selectedPatientId) return prefill.patient;
    return patients.find((p) => p.id === selectedPatientId) || null;
  }, [patients, selectedPatientId, prefill?.patient]);

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients.slice(0, 30);
    return patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.uhid.toLowerCase().includes(q) ||
          p.mobile.toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [patients, patientSearch]);

  const diagnosticCentres = useMemo(() => {
    const activeOrgs = organizations.filter((o) => o.active);
    const hasLab = selectedItems.some((i) => i.investigationType === 'lab');
    const hasImg = selectedItems.some((i) => i.investigationType === 'imaging');
    const sorted = [...activeOrgs].sort((a, b) => {
      const score = (type: string) => {
        if (hasLab && !hasImg && type === 'pathology_lab') return 0;
        if (hasImg && !hasLab && type === 'imaging_centre') return 0;
        if (type === 'pathology_lab' || type === 'imaging_centre') return 1;
        if (type === 'clinic') return 2;
        return 3;
      };
      return score(a.type) - score(b.type) || a.name.localeCompare(b.name);
    });
    return sorted;
  }, [organizations, selectedItems]);

  const filteredLabs = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return labCatalog;
    return labCatalog.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q),
    );
  }, [labCatalog, catalogSearch]);

  const filteredImaging = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return imgCatalog;
    return imgCatalog.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        t.modality.toLowerCase().includes(q) ||
        t.bodyPart.toLowerCase().includes(q),
    );
  }, [imgCatalog, catalogSearch]);

  const toggleLabTest = (test: MasterLabTestRecord) => {
    const key = `lab-${test.id}`;
    setSelectedItems((prev) => {
      if (prev.some((i) => i.key === key)) {
        return prev.filter((i) => i.key !== key);
      }
      const price = test.price ?? lookupSavedItemPrice(test.name, savedPrices, 0);
      return [
        ...prev,
        {
          key,
          investigationType: 'lab',
          masterTestId: test.id,
          code: test.code,
          name: test.name,
          categoryOrModality: test.category,
          sampleOrBodyPart: test.sampleType,
          price,
          turnaroundHours: test.turnaroundHours || 6,
          preparationInstructions: test.collectionInstructions,
        },
      ];
    });
  };

  const toggleImagingTest = (study: MasterImagingRecord) => {
    const key = `img-${study.id}`;
    setSelectedItems((prev) => {
      if (prev.some((i) => i.key === key)) {
        return prev.filter((i) => i.key !== key);
      }
      const price = study.price ?? lookupSavedItemPrice(study.name, savedPrices, 0);
      return [
        ...prev,
        {
          key,
          investigationType: 'imaging',
          masterTestId: study.id,
          code: study.code,
          name: study.name,
          categoryOrModality: study.modality,
          sampleOrBodyPart: study.bodyPart,
          price,
          turnaroundHours: study.turnaroundHours || 4,
          contrastRequired: study.contrastRequired,
          preparationInstructions: study.preparationInstructions,
        },
      ];
    });
  };

  const addCustomInvestigation = () => {
    const trimmed = customTestName.trim();
    if (!trimmed) return;
    const type = catalogTab;
    const key = `custom-${type}-${Date.now()}`;
    const price = lookupSavedItemPrice(trimmed, savedPrices, 0);
    setSelectedItems((prev) => [
      ...prev,
      {
        key,
        investigationType: type,
        code: type === 'lab' ? 'LAB-CUST' : 'IMG-CUST',
        name: trimmed,
        categoryOrModality: type === 'lab' ? 'Custom Pathology' : 'Other',
        sampleOrBodyPart: type === 'lab' ? 'Standard Specimen' : 'Target Region',
        price,
        turnaroundHours: type === 'lab' ? 12 : 4,
      },
    ]);
    setCustomTestName('');
  };

  const totalEstimate = useMemo(
    () => selectedItems.reduce((sum, item) => sum + (Number(item.price) || 0), 0),
    [selectedItems],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedPatient) {
      setError('Please select a patient first.');
      return;
    }
    if (selectedItems.length === 0) {
      setError('Add at least one laboratory test or imaging study to create the order.');
      return;
    }

    const docRecord = allDoctors.find((d) => d.uid === referringDoctorId);
    const refDocName =
      docRecord?.displayName || staffProfile?.displayName || user.displayName || 'Clinician';
    const targetOrg =
      organizations.find((o) => o.id === targetOrgId) ||
      activeOrganization ||
      organizations[0];
    const sourceOrg = activeOrganization || organizations.find((o) => o.isDefault) || organizations[0];

    setSaving(true);
    try {
      await createInvestigationOrder(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Clinician',
          role: effectiveRole,
          organizationId: sourceOrg?.id || DEFAULT_CLINIC_ORG_ID,
        },
        {
          patient: selectedPatient,
          referringDoctorId: referringDoctorId || user.uid,
          referringDoctorName: refDocName,
          sourceOrganizationId: sourceOrg?.id || DEFAULT_CLINIC_ORG_ID,
          sourceOrganizationName:
            sourceOrg?.name || clinicSettings.clinicName || 'Clinic Script Studio',
          targetOrganizationId: targetOrg?.id || DEFAULT_CLINIC_ORG_ID,
          targetOrganizationName:
            targetOrg?.name || clinicSettings.clinicName || 'In-House Diagnostic Centre',
          consultationId: prefill?.consultationId || '',
          rxNumber: prefill?.rxNumber || '',
          appointmentId: prefill?.appointmentId || '',
          priority,
          clinicalIndication,
          relevantHistory,
          specialInstructions,
          expectedCompletionDate: expectedCompletionDate || undefined,
          items: selectedItems.map((i) => ({
            investigationType: i.investigationType,
            masterTestId: i.masterTestId,
            code: i.code,
            name: i.name,
            categoryOrModality: i.categoryOrModality,
            sampleOrBodyPart: i.sampleOrBodyPart,
            price: i.price,
            turnaroundHours: i.turnaroundHours,
            contrastRequired: i.contrastRequired,
            preparationInstructions: i.preparationInstructions,
          })),
        },
      );
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit investigation order.');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900 font-display">
              Order Laboratory &amp; Imaging Investigations
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Orders route directly to the selected diagnostic centre dashboard with zero duplicate patient registration.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Row 1: Patient & Order Routing */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <UserSquare2 className="w-4 h-4 text-teal-700" />
                  Patient Details (Auto-Populated)
                </span>
                {prefill?.rxNumber && (
                  <span className="text-[11px] font-mono text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                    Rx {prefill.rxNumber}
                  </span>
                )}
              </div>

              {selectedPatient ? (
                <div className="bg-white border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {selectedPatient.fullName}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      <span className="font-mono">{selectedPatient.uhid}</span> · {selectedPatient.age}y {selectedPatient.gender}
                      {selectedPatient.bloodGroup ? ` · ${selectedPatient.bloodGroup}` : ''}
                    </div>
                    {selectedPatient.allergies && selectedPatient.allergies.length > 0 && (
                      <div className="text-[11px] text-rose-700 mt-1">
                        Allergies: {selectedPatient.allergies.join(', ')}
                      </div>
                    )}
                  </div>
                  {!prefill?.patient && (
                    <button
                      type="button"
                      onClick={() => setSelectedPatientId('')}
                      className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 border border-slate-200 rounded-md"
                    >
                      Change
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={patientSearch}
                      onChange={(e) => setPatientSearch(e.target.value)}
                      placeholder="Search patient by name, UHID, or mobile..."
                      className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 bg-white border border-slate-200 rounded-lg">
                    {loading ? (
                      <div className="p-3 text-xs text-slate-400 text-center">Loading patients...</div>
                    ) : filteredPatients.length === 0 ? (
                      <div className="p-3 text-xs text-slate-400 text-center">No matching patients found.</div>
                    ) : (
                      filteredPatients.map((pat) => (
                        <button
                          key={pat.id}
                          type="button"
                          onClick={() => {
                            setSelectedPatientId(pat.id);
                            const hist: string[] = [];
                            if (pat.chronicConditions?.length) hist.push(`Conditions: ${pat.chronicConditions.join(', ')}`);
                            if (pat.allergies?.length) hist.push(`Allergies: ${pat.allergies.join(', ')}`);
                            setRelevantHistory(hist.join(' | '));
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-teal-50/70 flex items-center justify-between text-xs"
                        >
                          <span className="font-medium text-slate-900">{pat.fullName}</span>
                          <span className="font-mono text-slate-500">{pat.uhid}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Referring Doctor
                </label>
                <select
                  value={referringDoctorId}
                  onChange={(e) => setReferringDoctorId(e.target.value)}
                  disabled={!isAdminRole(effectiveRole) && effectiveRole === 'doctor'}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                >
                  {allDoctors.length === 0 ? (
                    <option value={user.uid}>{staffProfile?.displayName || 'Current Clinician'}</option>
                  ) : (
                    allDoctors.map((d) => (
                      <option key={d.uid} value={d.uid}>
                        {d.displayName} {d.department ? `(${d.department})` : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Priority Level
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {(['routine', 'urgent', 'emergency'] as InvestigationPriority[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={`py-1.5 text-xs font-medium rounded-lg border capitalize transition-colors ${
                        priority === p
                          ? p === 'emergency'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : p === 'urgent'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-slate-400" />
                  Preferred Diagnostic Centre / Lab / Imaging Unit
                </label>
                <select
                  value={targetOrgId}
                  onChange={(e) => setTargetOrgId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                >
                  {diagnosticCentres.length === 0 ? (
                    <option value={DEFAULT_CLINIC_ORG_ID}>
                      {clinicSettings.clinicName || 'In-House Diagnostic Centre'}
                    </option>
                  ) : (
                    diagnosticCentres.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name} ({org.orgCode} · {org.type.replace('_', ' ')})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
          </div>

          {/* Row 2: Investigation Picker (Multiple Lab + Imaging Tests in Single Order) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCatalogTab('lab')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                      catalogTab === 'lab'
                        ? 'bg-white text-teal-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    Laboratory ({labCatalog.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogTab('imaging')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                      catalogTab === 'imaging'
                        ? 'bg-white text-indigo-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ScanLine className="w-3.5 h-3.5" />
                    Imaging ({imgCatalog.length})
                  </button>
                </div>
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder={`Filter ${catalogTab === 'lab' ? 'lab tests or panels' : 'X-Ray, MRI, CT, USG'}...`}
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                {catalogTab === 'lab' ? (
                  filteredLabs.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      No active lab tests match "{catalogSearch}". Add a custom test below.
                    </div>
                  ) : (
                    filteredLabs.map((test) => {
                      const isPicked = selectedItems.some((i) => i.key === `lab-${test.id}`);
                      const price =
                        test.price ?? lookupSavedItemPrice(test.name, savedPrices, 0);
                      return (
                        <button
                          key={test.id}
                          type="button"
                          onClick={() => toggleLabTest(test)}
                          className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                            isPicked ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 flex items-center gap-2">
                              <span className="truncate">{test.name}</span>
                              {test.testKind && test.testKind !== 'individual' && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">
                                  {test.testKind}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {test.code} · {test.category} · {test.sampleType} · TAT {test.turnaroundHours}h
                              {test.parameters?.length ? ` · ${test.parameters.length} params` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            {price > 0 && (
                              <span className="text-xs font-mono text-slate-700">₹{price}</span>
                            )}
                            <span
                              className={`w-5 h-5 rounded flex items-center justify-center border ${
                                isPicked
                                  ? 'bg-teal-700 border-teal-700 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {isPicked && <Check className="w-3.5 h-3.5" />}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )
                ) : filteredImaging.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No active imaging studies match "{catalogSearch}". Add a custom study below.
                  </div>
                ) : (
                  filteredImaging.map((study) => {
                    const isPicked = selectedItems.some((i) => i.key === `img-${study.id}`);
                    const price =
                      study.price ?? lookupSavedItemPrice(study.name, savedPrices, 0);
                    return (
                      <button
                        key={study.id}
                        type="button"
                        onClick={() => toggleImagingTest(study)}
                        className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                          isPicked ? 'bg-indigo-50/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 flex items-center gap-2">
                            <span className="truncate">{study.name}</span>
                            {study.contrastRequired && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                Contrast
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {study.code} · {study.modality} · {study.bodyPart}
                            {study.turnaroundHours ? ` · TAT ${study.turnaroundHours}h` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          {price > 0 && (
                            <span className="text-xs font-mono text-slate-700">₹{price}</span>
                          )}
                          <span
                            className={`w-5 h-5 rounded flex items-center justify-center border ${
                              isPicked
                                ? 'bg-indigo-700 border-indigo-700 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {isPicked && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Add custom investigation */}
              <div className="px-3 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center gap-2">
                <input
                  type="text"
                  value={customTestName}
                  onChange={(e) => setCustomTestName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomInvestigation();
                    }
                  }}
                  placeholder={`Add custom ${catalogTab === 'lab' ? 'lab test' : 'imaging study'} outside master list...`}
                  className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                />
                <button
                  type="button"
                  onClick={addCustomInvestigation}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </button>
              </div>
            </div>

            {/* Selected Order Basket */}
            <div className="lg:col-span-5 border border-slate-200 rounded-xl flex flex-col overflow-hidden bg-slate-50/40">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Selected Investigations ({selectedItems.length})
                </span>
                {totalEstimate > 0 && (
                  <span className="text-xs font-mono font-semibold text-slate-900">
                    Est. ₹{totalEstimate.toLocaleString('en-IN')}
                  </span>
                )}
              </div>
              <div className="flex-1 max-h-64 overflow-y-auto divide-y divide-slate-200/70 p-2 space-y-1.5">
                {selectedItems.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    Select one or more tests from the catalogue to include in this order.
                  </div>
                ) : (
                  selectedItems.map((item) => (
                    <div
                      key={item.key}
                      className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 flex items-center gap-1.5">
                          <span
                            className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${
                              item.investigationType === 'lab'
                                ? 'bg-teal-50 text-teal-800'
                                : 'bg-indigo-50 text-indigo-800'
                            }`}
                          >
                            {item.investigationType}
                          </span>
                          <span className="truncate">{item.name}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {item.categoryOrModality} · {item.sampleOrBodyPart} · TAT {item.turnaroundHours}h
                          {item.price > 0 ? ` · ₹${item.price}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedItems((prev) => prev.filter((i) => i.key !== item.key))
                        }
                        className="p-1 text-slate-400 hover:text-rose-600 rounded"
                        aria-label={`Remove ${item.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Row 3: Clinical Context & Expected Completion */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Clinical Indication / Provisional Diagnosis
              </label>
              <textarea
                rows={2}
                value={clinicalIndication}
                onChange={(e) => setClinicalIndication(e.target.value)}
                placeholder="e.g. Persistent fever × 4 days, rule out dengue / anemia"
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Relevant Medical History &amp; Allergies
              </label>
              <textarea
                rows={2}
                value={relevantHistory}
                onChange={(e) => setRelevantHistory(e.target.value)}
                placeholder="Known diabetes, contrast allergy, anticoagulant use..."
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
              />
            </div>
            <div className="space-y-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Special Preparation / Collection Instructions
                </label>
                <input
                  type="text"
                  value={specialInstructions}
                  onChange={(e) => setSpecialInstructions(e.target.value)}
                  placeholder="e.g. Fasting sample, full bladder required"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1 flex items-center gap-1">
                  <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
                  Expected Completion Date (optional)
                </label>
                <input
                  type="date"
                  min={getTodayIsoDate()}
                  value={expectedCompletionDate}
                  onChange={(e) => setExpectedCompletionDate(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              Status initializes at <span className="font-medium text-slate-800">Ordered</span> and tracks through all 13 lifecycle stages.
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || selectedItems.length === 0 || !selectedPatient}
                className="px-5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg shadow-xs"
              >
                {saving
                  ? 'Routing Order...'
                  : `Submit Investigation Order (${selectedItems.length})`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
