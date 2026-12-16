import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Edit3,
  FlaskConical,
  Layers,
  Plus,
  ScanLine,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { fetchMasterCatalogs, syncEssentialMasterCatalog } from '../../lib/clinicService';
import {
  saveEnhancedImagingMaster,
  saveEnhancedLabMasterTest,
  STRUCTURED_LAB_TEMPLATES,
} from '../../lib/platformService';
import {
  canManageImagingMaster,
  canManageLabMaster,
  IMAGING_MODALITIES,
} from '../../lib/rbac';
import type {
  LabParameterResultType,
  LabTestParameterDef,
  MasterImagingRecord,
  MasterLabTestRecord,
} from '../../types/clinic';

export function EnhancedLabMasterView({ onMutated }: { onMutated: () => void }) {
  const { user, effectiveRole, staffProfile, activeOrganizationId } = useAuth();
  const [items, setItems] = useState<MasterLabTestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'individual' | 'panel' | 'package'>('all');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MasterLabTestRecord | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Biochemistry');
  const [sampleType, setSampleType] = useState('Serum (SST)');
  const [turnaroundHours, setTurnaroundHours] = useState('6');
  const [price, setPrice] = useState('450');
  const [testKind, setTestKind] = useState<'individual' | 'panel' | 'package'>('individual');
  const [description, setDescription] = useState('');
  const [collectionInstructions, setCollectionInstructions] = useState('');
  const [includedCodesText, setIncludedCodesText] = useState('');
  const [parameters, setParameters] = useState<LabTestParameterDef[]>([]);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadLabs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const catalogs = await fetchMasterCatalogs(effectiveRole);
      setItems(catalogs.labTests);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load laboratory test master.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole]);

  useEffect(() => {
    void loadLabs();
  }, [loadLabs]);

  const canEdit = canManageLabMaster(effectiveRole);

  const openEditor = (test: MasterLabTestRecord | null) => {
    setEditing(test);
    if (test) {
      setCode(test.code);
      setName(test.name);
      setCategory(test.category || 'Biochemistry');
      setSampleType(test.sampleType || 'Serum');
      setTurnaroundHours(String(test.turnaroundHours ?? 6));
      setPrice(String(test.price ?? 0));
      setTestKind(test.testKind || 'individual');
      setDescription(test.description || '');
      setCollectionInstructions(test.collectionInstructions || '');
      setIncludedCodesText((test.includedTestCodes || []).join(', '));
      setParameters(test.parameters ? JSON.parse(JSON.stringify(test.parameters)) : []);
      setActive(test.active);
    } else {
      setCode(`LAB-${String(items.length + 101)}`);
      setName('');
      setCategory('Biochemistry');
      setSampleType('Serum (SST)');
      setTurnaroundHours('6');
      setPrice('450');
      setTestKind('individual');
      setDescription('');
      setCollectionInstructions('');
      setIncludedCodesText('');
      setParameters([
        {
          code: 'RES',
          name: '',
          unit: '',
          resultType: 'numeric',
          refLow: undefined,
          refHigh: undefined,
        },
      ]);
      setActive(true);
    }
    setModalOpen(true);
  };

  const addParameterRow = () => {
    setParameters((prev) => [
      ...prev,
      {
        code: `P${prev.length + 1}`,
        name: '',
        unit: '',
        resultType: 'numeric',
      },
    ]);
  };

  const updateParam = (idx: number, patch: Partial<LabTestParameterDef>) => {
    setParameters((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const cleanedParams = parameters.filter((p) => p.name.trim().length > 0);
      await saveEnhancedLabMasterTest(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Lab Admin',
          role: effectiveRole,
        },
        editing?.id,
        {
          code,
          name,
          category,
          sampleType,
          turnaroundHours: Number(turnaroundHours) || 6,
          price: Number(price) || 0,
          testKind,
          description,
          collectionInstructions,
          includedTestCodes: includedCodesText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          parameters: cleanedParams,
          organizationId: activeOrganizationId,
          active,
        },
      );
      setModalOpen(false);
      setNotice(`Saved laboratory test "${name.trim()}" (${cleanedParams.length} structured parameter(s)).`);
      await loadLabs();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save lab test.');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedStructuredPanels = async () => {
    setImporting(true);
    setError(null);
    setNotice(null);
    try {
      const existingByCode = new Map(items.map((i) => [i.code.toUpperCase(), i]));
      let addedOrUpdated = 0;
      const actor = {
        uid: user.uid,
        name: staffProfile?.displayName || user.displayName || 'Administrator',
        role: effectiveRole,
      };
      for (const tpl of STRUCTURED_LAB_TEMPLATES) {
        const match = existingByCode.get(tpl.code.toUpperCase());
        await saveEnhancedLabMasterTest(actor, match?.id, {
          ...tpl,
          active: true,
          organizationId: activeOrganizationId,
        });
        addedOrUpdated += 1;
      }
      await loadLabs();
      onMutated();
      setNotice(
        `Configured ${addedOrUpdated} structured diagnostic panels (CBC, HbA1c, Lipid Profile, Thyroid Profile, KFT) with validated reference ranges & critical thresholds.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load structured panels.');
    } finally {
      setImporting(false);
    }
  };

  const handleImportEssential = async () => {
    setImporting(true);
    setError(null);
    try {
      const res = await syncEssentialMasterCatalog(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: effectiveRole,
        },
        'labs',
      );
      await loadLabs();
      onMutated();
      setNotice(`Added ${res.addedCount} essential laboratory tests (${res.skippedCount} already existed).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import essential lab tests.');
    } finally {
      setImporting(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((t) => {
      const k = t.testKind || 'individual';
      if (kindFilter !== 'all' && k !== kindFilter) return false;
      if (!q) return true;
      return (
        t.code.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.sampleType.toLowerCase().includes(q)
      );
    });
  }, [items, search, kindFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Laboratory Test Master
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure individual tests, panels, and health packages with measurement units, age/gender reference ranges, critical thresholds, pricing, and turnaround times.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleSeedStructuredPanels()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              Seed Structured Panels
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImportEssential()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Database className="w-4 h-4 text-slate-500" />
              Essential List
            </button>
            <button
              type="button"
              onClick={() => openEditor(null)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Lab Test
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code, test name, sample..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div className="inline-flex p-1 bg-slate-100 rounded-lg">
              {(['all', 'individual', 'panel', 'package'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize ${
                    kindFilter === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {filtered.length} tests
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No laboratory tests found. Click <strong>Seed Structured Panels</strong> or <strong>Add Lab Test</strong>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Code</th>
                  <th className="py-2.5 px-4">Test / Panel Name</th>
                  <th className="py-2.5 px-4">Sample &amp; Category</th>
                  <th className="py-2.5 px-4">Parameters</th>
                  <th className="py-2.5 px-4">Price / TAT</th>
                  <th className="py-2.5 px-4">Status</th>
                  {canEdit && <th className="py-2.5 px-5 text-right">Configure</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {t.code}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 flex items-center gap-2">
                        <span>{t.name}</span>
                        {t.testKind && t.testKind !== 'individual' && (
                          <span className="text-[11px] font-medium text-indigo-700 capitalize">
                            ({t.testKind})
                          </span>
                        )}
                      </div>
                      {t.collectionInstructions && (
                        <div className="text-[11px] text-slate-500 truncate max-w-xs">
                          {t.collectionInstructions}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div>{t.category}</div>
                      <div className="text-slate-400">{t.sampleType}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700">
                      {t.parameters && t.parameters.length > 0 ? (
                        <span className="text-teal-800 font-medium">
                          {t.parameters.length} param(s)
                        </span>
                      ) : (
                        <span className="text-slate-400">Basic</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      <div>{t.price ? `₹${t.price}` : '—'}</div>
                      <div className="text-slate-400">{t.turnaroundHours}h TAT</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span className={t.active ? 'text-emerald-700' : 'text-slate-400'}>
                        {t.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => openEditor(t)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Enhanced Lab Test & Parameter Builder Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FlaskConical className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  {editing ? `Edit Lab Test: ${editing.name}` : 'Configure Laboratory Test / Panel'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Test Code</label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Test Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Complete Blood Count (CBC)"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Test Kind</label>
                  <select
                    value={testKind}
                    onChange={(e) => setTestKind(e.target.value as 'individual' | 'panel' | 'package')}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="individual">Individual Test</option>
                    <option value="panel">Test Panel</option>
                    <option value="package">Health Check-up Package</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Biochemistry / Hematology"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sample Type</label>
                  <input
                    type="text"
                    value={sampleType}
                    onChange={(e) => setSampleType(e.target.value)}
                    placeholder="EDTA Blood / Serum / Urine"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Test Price (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expected TAT (Hours)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={720}
                    value={turnaroundHours}
                    onChange={(e) => setTurnaroundHours(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Sample Collection Instructions
                  </label>
                  <input
                    type="text"
                    value={collectionInstructions}
                    onChange={(e) => setCollectionInstructions(e.target.value)}
                    placeholder="e.g. 10–12h fasting required; 3 mL SST tube"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Clinical Description
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Scope & clinical indication"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {testKind === 'package' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Included Test Codes (comma-separated, e.g. LAB-CBC, LAB-LIPID, LAB-HBA1C)
                  </label>
                  <input
                    type="text"
                    value={includedCodesText}
                    onChange={(e) => setIncludedCodesText(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              )}

              {/* Structured Parameters & Reference Ranges */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-teal-700" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        Test Parameters, Reference Ranges &amp; Critical Thresholds
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Powers dynamic lab result entry, automatic High/Low/Critical flagging, and historical trend analytics.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={addParameterRow}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-white border border-teal-200 hover:bg-teal-50 rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Parameter
                  </button>
                </div>

                {parameters.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    No structured parameters configured yet. Click <strong>Add Parameter</strong> to define measurable fields.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {parameters.map((p, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-white border border-slate-200 rounded-lg space-y-2"
                      >
                        <div className="grid grid-cols-12 gap-2">
                          <input
                            type="text"
                            value={p.code}
                            onChange={(e) => updateParam(idx, { code: e.target.value.toUpperCase() })}
                            placeholder="Code"
                            className="col-span-2 px-2 py-1.5 text-xs font-mono border border-slate-200 rounded"
                          />
                          <input
                            type="text"
                            value={p.name}
                            onChange={(e) => updateParam(idx, { name: e.target.value })}
                            placeholder="Parameter Name (e.g. Haemoglobin)"
                            className="col-span-4 px-2 py-1.5 text-xs border border-slate-200 rounded"
                          />
                          <input
                            type="text"
                            value={p.unit}
                            onChange={(e) => updateParam(idx, { unit: e.target.value })}
                            placeholder="Unit (g/dL)"
                            className="col-span-2 px-2 py-1.5 text-xs border border-slate-200 rounded"
                          />
                          <select
                            value={p.resultType}
                            onChange={(e) =>
                              updateParam(idx, { resultType: e.target.value as LabParameterResultType })
                            }
                            className="col-span-3 px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                          >
                            <option value="numeric">Numerical</option>
                            <option value="qualitative">Qualitative (+/-)</option>
                            <option value="categorical">Categorical</option>
                            <option value="text">Free Text</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => setParameters((prev) => prev.filter((_, i) => i !== idx))}
                            className="col-span-1 flex items-center justify-center text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {p.resultType === 'numeric' ? (
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            <input
                              type="number"
                              step="any"
                              value={p.refLow ?? ''}
                              onChange={(e) =>
                                updateParam(idx, {
                                  refLow: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              placeholder="Ref Low"
                              className="px-2 py-1 text-xs font-mono border border-slate-200 rounded"
                            />
                            <input
                              type="number"
                              step="any"
                              value={p.refHigh ?? ''}
                              onChange={(e) =>
                                updateParam(idx, {
                                  refHigh: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              placeholder="Ref High"
                              className="px-2 py-1 text-xs font-mono border border-slate-200 rounded"
                            />
                            <input
                              type="number"
                              step="any"
                              value={p.criticalLow ?? ''}
                              onChange={(e) =>
                                updateParam(idx, {
                                  criticalLow:
                                    e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              placeholder="Critical Low"
                              className="px-2 py-1 text-xs font-mono border border-red-200 bg-red-50/30 rounded"
                            />
                            <input
                              type="number"
                              step="any"
                              value={p.criticalHigh ?? ''}
                              onChange={(e) =>
                                updateParam(idx, {
                                  criticalHigh:
                                    e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              placeholder="Critical High"
                              className="px-2 py-1 text-xs font-mono border border-red-200 bg-red-50/30 rounded"
                            />
                            <input
                              type="text"
                              value={p.refText || ''}
                              onChange={(e) => updateParam(idx, { refText: e.target.value })}
                              placeholder="Ref note (optional)"
                              className="px-2 py-1 text-xs border border-slate-200 rounded"
                            />
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={p.refText || ''}
                              onChange={(e) => updateParam(idx, { refText: e.target.value })}
                              placeholder="Expected / Normal reference (e.g. Negative / Non-Reactive)"
                              className="px-2 py-1 text-xs border border-slate-200 rounded"
                            />
                            <input
                              type="text"
                              value={(p.allowedOptions || []).join(', ')}
                              onChange={(e) =>
                                updateParam(idx, {
                                  allowedOptions: e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="Allowed options (comma-separated)"
                              className="px-2 py-1 text-xs border border-slate-200 rounded"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />
                Test is Active and available for doctor ordering
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                >
                  {saving ? 'Saving...' : 'Save Lab Test'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export function EnhancedImagingMasterView({ onMutated }: { onMutated: () => void }) {
  const { user, effectiveRole, staffProfile, activeOrganizationId } = useAuth();
  const [items, setItems] = useState<MasterImagingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalityFilter, setModalityFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MasterImagingRecord | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [modality, setModality] = useState('X-Ray');
  const [bodyPart, setBodyPart] = useState('');
  const [description, setDescription] = useState('');
  const [contrastRequired, setContrastRequired] = useState(false);
  const [preparationInstructions, setPreparationInstructions] = useState('');
  const [turnaroundHours, setTurnaroundHours] = useState('4');
  const [price, setPrice] = useState('800');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadImaging = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const catalogs = await fetchMasterCatalogs(effectiveRole);
      setItems(catalogs.imaging);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load imaging master.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole]);

  useEffect(() => {
    void loadImaging();
  }, [loadImaging]);

  const canEdit = canManageImagingMaster(effectiveRole);

  const openEditor = (item: MasterImagingRecord | null) => {
    setEditing(item);
    if (item) {
      setCode(item.code);
      setName(item.name);
      setModality(item.modality || 'X-Ray');
      setBodyPart(item.bodyPart || '');
      setDescription(item.description || '');
      setContrastRequired(Boolean(item.contrastRequired));
      setPreparationInstructions(item.preparationInstructions || '');
      setTurnaroundHours(String(item.turnaroundHours ?? 4));
      setPrice(String(item.price ?? 0));
      setActive(item.active);
    } else {
      setCode(`IMG-${String(items.length + 101)}`);
      setName('');
      setModality('X-Ray');
      setBodyPart('');
      setDescription('');
      setContrastRequired(false);
      setPreparationInstructions('');
      setTurnaroundHours('4');
      setPrice('800');
      setActive(true);
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await saveEnhancedImagingMaster(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Imaging Admin',
          role: effectiveRole,
        },
        editing?.id,
        {
          code,
          name,
          modality,
          bodyPart,
          description,
          contrastRequired,
          preparationInstructions,
          turnaroundHours: Number(turnaroundHours) || 4,
          price: Number(price) || 0,
          organizationId: activeOrganizationId,
          active,
        },
      );
      setModalOpen(false);
      setNotice(`Saved imaging study "${name.trim()}" (${modality}).`);
      await loadImaging();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save imaging procedure.');
    } finally {
      setSaving(false);
    }
  };

  const handleImportEssential = async () => {
    setImporting(true);
    setError(null);
    try {
      const res = await syncEssentialMasterCatalog(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: effectiveRole,
        },
        'imaging',
      );
      await loadImaging();
      onMutated();
      setNotice(`Added ${res.addedCount} essential imaging studies (${res.skippedCount} already existed).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import essential imaging catalog.');
    } finally {
      setImporting(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (modalityFilter !== 'all' && i.modality !== modalityFilter) return false;
      if (!q) return true;
      return (
        i.code.toLowerCase().includes(q) ||
        i.name.toLowerCase().includes(q) ||
        i.modality.toLowerCase().includes(q) ||
        i.bodyPart.toLowerCase().includes(q)
      );
    });
  }, [items, search, modalityFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Imaging &amp; Radiology Master
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure X-Ray, MRI, CT Scan, Ultrasound, Doppler, Mammography, DEXA, ECG, EMG, and NCV studies with contrast protocols, prep instructions, and pricing.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImportEssential()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Database className="w-4 h-4 text-slate-500" />
              Essential List
            </button>
            <button
              type="button"
              onClick={() => openEditor(null)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Imaging Study
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search study, modality, body region..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <select
              value={modalityFilter}
              onChange={(e) => setModalityFilter(e.target.value)}
              className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-700"
            >
              <option value="all">All Modalities</option>
              {IMAGING_MODALITIES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {filtered.length} studies
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No imaging studies found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Code</th>
                  <th className="py-2.5 px-4">Investigation Name</th>
                  <th className="py-2.5 px-4">Modality &amp; Region</th>
                  <th className="py-2.5 px-4">Contrast &amp; Prep</th>
                  <th className="py-2.5 px-4">Price / TAT</th>
                  <th className="py-2.5 px-4">Status</th>
                  {canEdit && <th className="py-2.5 px-5 text-right">Configure</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    <td className="py-3 px-5 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {item.code}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{item.name}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="font-medium text-slate-800">{item.modality}</div>
                      <div className="text-slate-400">{item.bodyPart}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div>{item.contrastRequired ? 'Contrast Required' : 'Non-Contrast'}</div>
                      {item.preparationInstructions && (
                        <div className="text-[11px] text-slate-400 truncate max-w-xs">
                          {item.preparationInstructions}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      <div>{item.price ? `₹${item.price}` : '—'}</div>
                      <div className="text-slate-400">{item.turnaroundHours ?? 4}h TAT</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span className={item.active ? 'text-emerald-700' : 'text-slate-400'}>
                        {item.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {canEdit && (
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => openEditor(item)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ScanLine className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  {editing ? `Edit Study: ${editing.name}` : 'Add Imaging / Radiology Study'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Study Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. MRI Brain with Contrast"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Modality</label>
                  <select
                    value={modality}
                    onChange={(e) => setModality(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    {IMAGING_MODALITIES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Body Region
                  </label>
                  <input
                    type="text"
                    value={bodyPart}
                    onChange={(e) => setBodyPart(e.target.value)}
                    placeholder="e.g. Brain, Chest, Abdomen, Spine"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expected TAT (Hours)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={720}
                    value={turnaroundHours}
                    onChange={(e) => setTurnaroundHours(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Patient Preparation Instructions
                </label>
                <input
                  type="text"
                  value={preparationInstructions}
                  onChange={(e) => setPreparationInstructions(e.target.value)}
                  placeholder="e.g. 6h fasting; full bladder; check serum creatinine if contrast"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex flex-wrap gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={contrastRequired}
                    onChange={(e) => setContrastRequired(e.target.checked)}
                  />
                  Contrast Required (Triggers Allergy Check)
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                  />
                  Active Study
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                >
                  {saving ? 'Saving...' : 'Save Study'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
