import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { fetchStaffRoles } from '../../lib/clinicService';
import { fetchOrganizations, saveOrganization } from '../../lib/platformService';
import { isAdminRole, ORGANIZATION_TYPE_META } from '../../lib/rbac';
import type {
  OrganizationRecord,
  OrganizationServiceItem,
  OrganizationType,
  StaffRoleRecord,
} from '../../types/clinic';

const ORG_TYPES: OrganizationType[] = [
  'clinic',
  'pathology_lab',
  'imaging_centre',
  'physiotherapy_centre',
  'pharmacy',
];

export function OrganizationsManager({ onMutated }: { onMutated: () => void }) {
  const { user, effectiveRole, staffProfile, refreshOrganizations } = useAuth();
  const [orgs, setOrgs] = useState<OrganizationRecord[]>([]);
  const [staff, setStaff] = useState<StaffRoleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'all' | OrganizationType>('all');
  const [search, setSearch] = useState('');

  // Editor modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<OrganizationRecord | null>(null);
  const [orgCode, setOrgCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<OrganizationType>('pathology_lab');
  const [logoUrl, setLogoUrl] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [operatingHours, setOperatingHours] = useState('Mon–Sat 08:00–20:00');
  const [services, setServices] = useState<OrganizationServiceItem[]>([]);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // New service inline row
  const [svcCode, setSvcCode] = useState('');
  const [svcName, setSvcName] = useState('');
  const [svcPrice, setSvcPrice] = useState('');
  const [svcTat, setSvcTat] = useState('6');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [orgList, staffList] = await Promise.all([
        fetchOrganizations(effectiveRole),
        fetchStaffRoles(effectiveRole),
      ]);
      setOrgs(orgList);
      setStaff(staffList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load organisations.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!isAdminRole(effectiveRole)) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">Administrator Permission Required</h2>
        <p className="mt-1 text-sm text-slate-600">
          Organisation and diagnostic centre configuration is restricted to Super Admins and Clinic Admins.
        </p>
      </div>
    );
  }

  const openEditor = (org: OrganizationRecord | null) => {
    setEditing(org);
    if (org) {
      setOrgCode(org.orgCode);
      setName(org.name);
      setType(org.type);
      setLogoUrl(org.logoUrl || '');
      setRegistrationNumber(org.registrationNumber || '');
      setAddress(org.address || '');
      setPhone(org.phone || '');
      setEmail(org.email || '');
      setOperatingHours(org.operatingHours || 'Mon–Sat 08:00–20:00');
      setServices(org.services || []);
      setActive(org.active);
    } else {
      const prefix = ORGANIZATION_TYPE_META.pathology_lab.codePrefix;
      setOrgCode(`${prefix}-${String(orgs.length + 101)}`);
      setName('');
      setType('pathology_lab');
      setLogoUrl('');
      setRegistrationNumber('');
      setAddress('');
      setPhone('');
      setEmail('');
      setOperatingHours('Mon–Sat 07:30–20:00');
      setServices([]);
      setActive(true);
    }
    setSvcCode('');
    setSvcName('');
    setSvcPrice('');
    setSvcTat('6');
    setModalOpen(true);
  };

  const handleAddService = () => {
    if (!svcName.trim()) return;
    setServices((prev) => [
      ...prev,
      {
        code: (svcCode.trim() || `SVC-${prev.length + 1}`).toUpperCase(),
        name: svcName.trim(),
        category: type,
        price: Math.max(0, Number(svcPrice) || 0),
        turnaroundHours: Math.max(0, Number(svcTat) || 6),
      },
    ]);
    setSvcCode('');
    setSvcName('');
    setSvcPrice('');
    setSvcTat('6');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Organisation name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveOrganization(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: effectiveRole,
        },
        editing?.id,
        {
          orgCode,
          name,
          type,
          logoUrl,
          registrationNumber,
          address,
          phone,
          email,
          operatingHours,
          services,
          active,
        },
      );
      setModalOpen(false);
      setNotice(
        `${editing ? 'Updated' : 'Created'} ${ORGANIZATION_TYPE_META[saved.type].label}: ${saved.name} (${saved.orgCode}).`,
      );
      await Promise.all([loadData(), refreshOrganizations()]);
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save organisation.');
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orgs.filter((o) => {
      if (typeFilter !== 'all' && o.type !== typeFilter) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.orgCode.toLowerCase().includes(q) ||
        o.registrationNumber.toLowerCase().includes(q) ||
        o.address.toLowerCase().includes(q)
      );
    });
  }, [orgs, typeFilter, search]);

  const countAssociatedStaff = (orgId: string) =>
    staff.filter(
      (s) =>
        s.active &&
        (s.organizationId === orgId || (s.organizationIds || []).includes(orgId)),
    ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Organisations &amp; Diagnostic Centres
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure Clinics, Pathology Laboratories, Imaging Centres, Physiotherapy Centres, and Pharmacies with isolated tenant boundaries and shared investigation routing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openEditor(null)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Add Organisation
        </button>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {ORG_TYPES.map((ot) => {
          const meta = ORGANIZATION_TYPE_META[ot];
          const count = orgs.filter((o) => o.type === ot && o.active).length;
          return (
            <button
              key={ot}
              type="button"
              onClick={() => setTypeFilter((prev) => (prev === ot ? 'all' : ot))}
              className={`text-left p-4 bg-white border rounded-xl transition-colors ${
                typeFilter === ot
                  ? 'border-teal-600 ring-1 ring-teal-600/20'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="text-xs font-medium text-slate-500">{meta.label}</div>
              <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {count}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">Active units</div>
            </button>
          );
        })}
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
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, code, reg no..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-teal-700" />
            <span>Strict org isolation active</span>
            <span className="text-slate-300">|</span>
            <span className="font-mono tabular-nums">{filtered.length} centres</span>
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-20 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No organisations match the current filter. Click <strong>Add Organisation</strong> to onboard a Pathology Lab, Imaging Centre, Physiotherapy unit, or Pharmacy.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((org) => {
              const meta = ORGANIZATION_TYPE_META[org.type];
              const staffCount = countAssociatedStaff(org.id);
              return (
                <div
                  key={org.id}
                  className="p-5 hover:bg-slate-50/60 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Building2 className="w-4 h-4 text-teal-700 shrink-0" />
                      <span className="font-semibold text-slate-900">{org.name}</span>
                      <span className="font-mono text-xs text-slate-500">{org.orgCode}</span>
                      <span className={`px-2 py-0.5 text-[11px] font-medium border rounded ${meta.accentClass}`}>
                        {meta.label}
                      </span>
                      {org.isDefault && (
                        <span className="text-[11px] font-medium text-teal-800">Primary Clinic</span>
                      )}
                      <span
                        className={`text-xs font-medium ${
                          org.active ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        · {org.active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      {org.registrationNumber && (
                        <span>
                          Reg: <span className="font-mono text-slate-800">{org.registrationNumber}</span>
                        </span>
                      )}
                      {org.phone && <span>{org.phone}</span>}
                      {org.email && <span>{org.email}</span>}
                      {org.operatingHours && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {org.operatingHours}
                        </span>
                      )}
                    </div>
                    {org.address && <p className="text-xs text-slate-500">{org.address}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <div className="text-xs text-slate-600 flex items-center gap-3">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        {staffCount} staff
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {(org.services || []).length} services
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditor(org)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Configure
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Organisation Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {editing ? `Edit ${editing.name}` : 'Onboard Healthcare Organisation'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Register a Clinic, Pathology Lab, Imaging Centre, Physiotherapy Centre, or Pharmacy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Organisation Type
                  </label>
                  <select
                    value={type}
                    onChange={(e) => {
                      const next = e.target.value as OrganizationType;
                      setType(next);
                      if (!editing) {
                        setOrgCode(
                          `${ORGANIZATION_TYPE_META[next].codePrefix}-${String(orgs.length + 101)}`,
                        );
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    {ORG_TYPES.map((ot) => (
                      <option key={ot} value={ot}>
                        {ORGANIZATION_TYPE_META[ot].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Unique Org Code
                  </label>
                  <input
                    type="text"
                    required
                    value={orgCode}
                    onChange={(e) => setOrgCode(e.target.value.toUpperCase())}
                    placeholder="LAB-101"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Registration Number
                  </label>
                  <input
                    type="text"
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="NABL / Clinical Reg #"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Organisation Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Meridian Central Pathology Lab"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Operating Hours
                  </label>
                  <input
                    type="text"
                    value={operatingHours}
                    onChange={(e) => setOperatingHours(e.target.value)}
                    placeholder="Mon–Sat 07:00–20:00"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98000 00000"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="lab@centre.org"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Logo URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Full street address, suite, city"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              {/* Centre Service Catalogue & Pricing */}
              <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/50">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Available Services &amp; Centre Pricing
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Optional centre-specific service pricing and expected turnaround hours.
                    </p>
                  </div>
                  <span className="text-xs font-mono text-slate-500">{services.length} items</span>
                </div>

                <div className="grid grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={svcCode}
                    onChange={(e) => setSvcCode(e.target.value.toUpperCase())}
                    placeholder="Code"
                    className="col-span-2 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
                  />
                  <input
                    type="text"
                    value={svcName}
                    onChange={(e) => setSvcName(e.target.value)}
                    placeholder="Service name (e.g. MRI Brain)"
                    className="col-span-5 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md"
                  />
                  <input
                    type="number"
                    min={0}
                    value={svcPrice}
                    onChange={(e) => setSvcPrice(e.target.value)}
                    placeholder="Price"
                    className="col-span-2 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
                  />
                  <input
                    type="number"
                    min={0}
                    value={svcTat}
                    onChange={(e) => setSvcTat(e.target.value)}
                    placeholder="TAT (h)"
                    className="col-span-1 px-2 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={handleAddService}
                    className="col-span-2 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-md"
                  >
                    Add
                  </button>
                </div>

                {services.length > 0 && (
                  <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg max-h-40 overflow-y-auto">
                    {services.map((s, idx) => (
                      <div
                        key={`${s.code}-${idx}`}
                        className="px-3 py-2 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-slate-500 mr-2">{s.code}</span>
                          <span className="font-medium text-slate-900">{s.name}</span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums text-slate-600">
                          <span>₹{s.price}</span>
                          <span>{s.turnaroundHours || 0}h</span>
                          <button
                            type="button"
                            onClick={() => setServices((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
                  className="rounded border-slate-300 text-teal-700"
                />
                Organisation is Active and available for routing investigation orders
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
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
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Organisation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
