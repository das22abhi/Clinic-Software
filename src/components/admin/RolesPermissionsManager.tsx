import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Plus,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  deleteCustomRole,
  fetchCustomRoles,
  saveCustomRole,
} from '../../lib/platformService';
import {
  ALL_PERMISSION_ACTIONS,
  ALL_PERMISSION_MODULES,
  ASSIGNABLE_ROLES,
  isAdminRole,
  ROLE_DEFINITIONS,
} from '../../lib/rbac';
import type {
  CustomRoleRecord,
  PermissionAction,
  PermissionMatrix,
  PermissionModule,
  UserRole,
} from '../../types/clinic';

export function RolesPermissionsManager({ onMutated }: { onMutated: () => void }) {
  const { user, effectiveRole, staffProfile, refreshCustomRoles } = useAuth();
  const [customRoles, setCustomRoles] = useState<CustomRoleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<'builtin' | 'custom'>('builtin');
  const [selectedBuiltIn, setSelectedBuiltIn] = useState<UserRole>('doctor');

  // Custom role modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomRoleRecord | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [baseRole, setBaseRole] = useState<UserRole>('lab_technician');
  const [permissions, setPermissions] = useState<PermissionMatrix>({});
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadRoles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchCustomRoles(effectiveRole);
      setCustomRoles(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load custom roles.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  if (!isAdminRole(effectiveRole)) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-semibold text-slate-900">Administrator Permission Required</h2>
        <p className="mt-1 text-sm text-slate-600">
          Role and permission matrix configuration is restricted to verified Administrators.
        </p>
      </div>
    );
  }

  const openEditor = (role: CustomRoleRecord | null) => {
    setEditing(role);
    if (role) {
      setName(role.name);
      setDescription(role.description || '');
      setBaseRole(role.baseRole);
      setPermissions(JSON.parse(JSON.stringify(role.permissions || {})));
      setActive(role.active);
    } else {
      const seedRole: UserRole = 'lab_technician';
      setName('');
      setDescription('');
      setBaseRole(seedRole);
      setPermissions(JSON.parse(JSON.stringify(ROLE_DEFINITIONS[seedRole].defaultPermissions)));
      setActive(true);
    }
    setModalOpen(true);
  };

  const togglePerm = (mod: PermissionModule, action: PermissionAction) => {
    setPermissions((prev) => {
      const current = new Set(prev[mod] || []);
      if (current.has(action)) current.delete(action);
      else current.add(action);
      return { ...prev, [mod]: Array.from(current) };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Custom role name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await saveCustomRole(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: effectiveRole,
        },
        editing?.id,
        { name, description, baseRole, permissions, active },
      );
      setModalOpen(false);
      setNotice(`Saved custom role "${name.trim()}". Assign it to any staff member in User Management.`);
      await Promise.all([loadRoles(), refreshCustomRoles()]);
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save custom role.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (role: CustomRoleRecord) => {
    setError(null);
    try {
      await deleteCustomRole(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: effectiveRole,
        },
        role.id,
      );
      setNotice(`Removed custom role "${role.name}".`);
      await Promise.all([loadRoles(), refreshCustomRoles()]);
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete custom role.');
    }
  };

  const builtInDef = ROLE_DEFINITIONS[selectedBuiltIn];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Roles &amp; Permission Matrix
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inspect all 14 healthcare system profiles and create custom roles with granular module- and action-level access controls.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openEditor(null)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Create Custom Role
        </button>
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

      <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setTab('builtin')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${
            tab === 'builtin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          14 System Profiles
        </button>
        <button
          type="button"
          onClick={() => setTab('custom')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md ${
            tab === 'custom' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Custom Roles ({customRoles.length})
        </button>
      </div>

      {tab === 'builtin' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-700">
              Healthcare Profiles (14)
            </div>
            <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
              {ASSIGNABLE_ROLES.map((rId) => {
                const def = ROLE_DEFINITIONS[rId];
                const isSelected = selectedBuiltIn === rId;
                return (
                  <button
                    key={rId}
                    type="button"
                    onClick={() => setSelectedBuiltIn(rId)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      isSelected ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-sm font-medium ${
                          isSelected ? 'text-teal-900' : 'text-slate-900'
                        }`}
                      >
                        {def.label}
                      </span>
                      <span className="text-[11px] text-slate-400">{def.group}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 line-clamp-2">{def.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-teal-700" />
                  <h2 className="text-base font-semibold text-slate-900">{builtInDef.label}</h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">{builtInDef.description}</p>
              </div>
              <span className="text-xs text-slate-500 font-mono">
                {builtInDef.allowedNav.length} nav modules
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 font-medium">
                    <th className="py-2.5 px-4">Module</th>
                    {ALL_PERMISSION_ACTIONS.map((a) => (
                      <th key={a.id} className="py-2.5 px-2 text-center">
                        {a.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ALL_PERMISSION_MODULES.map((m) => {
                    const granted = builtInDef.defaultPermissions[m.id] || [];
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-4 font-medium text-slate-800">{m.label}</td>
                        {ALL_PERMISSION_ACTIONS.map((a) => {
                          const has = granted.includes(a.id);
                          return (
                            <td key={a.id} className="py-2.5 px-2 text-center">
                              {has ? (
                                <span className="inline-block w-2 h-2 rounded-full bg-teal-700" title="Allowed" />
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-14 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : customRoles.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No custom roles created yet. Click <strong>Create Custom Role</strong> to define granular overrides (e.g., Senior Lab Supervisor or Billing Auditor).
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {customRoles.map((cr) => {
                const moduleCount = Object.values(cr.permissions || {}).filter(
                  (acts) => (acts || []).length > 0,
                ).length;
                return (
                  <div
                    key={cr.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/60"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{cr.name}</span>
                        <span className="text-xs text-slate-500">
                          Base: {ROLE_DEFINITIONS[cr.baseRole]?.label || cr.baseRole}
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            cr.active ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          · {cr.active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      {cr.description && (
                        <p className="mt-1 text-xs text-slate-600">{cr.description}</p>
                      )}
                      <div className="mt-1 text-[11px] font-mono text-slate-500">
                        {moduleCount} modules configured
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditor(cr)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Matrix
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(cr)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                        title="Delete custom role"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Custom Role Builder Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl my-8 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {editing ? `Edit Custom Role: ${editing.name}` : 'Create Custom Role'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure module-level and action-level permissions (`view, create, edit, verify, approve, download, publish, amend`).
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Custom Role Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Senior Lab Coordinator"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Inherit Base Profile Template
                  </label>
                  <select
                    value={baseRole}
                    onChange={(e) => {
                      const next = e.target.value as UserRole;
                      setBaseRole(next);
                      if (!editing) {
                        setPermissions(
                          JSON.parse(JSON.stringify(ROLE_DEFINITIONS[next].defaultPermissions)),
                        );
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    {ASSIGNABLE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_DEFINITIONS[r].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe scope and responsibilities"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                        <th className="py-2 px-3">Module</th>
                        {ALL_PERMISSION_ACTIONS.map((a) => (
                          <th key={a.id} className="py-2 px-2 text-center">
                            {a.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ALL_PERMISSION_MODULES.map((m) => {
                        const granted = permissions[m.id] || [];
                        return (
                          <tr key={m.id}>
                            <td className="py-2 px-3 font-medium text-slate-800">{m.label}</td>
                            {ALL_PERMISSION_ACTIONS.map((a) => (
                              <td key={a.id} className="py-2 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={granted.includes(a.id)}
                                  onChange={() => togglePerm(m.id, a.id)}
                                  className="rounded border-slate-300 text-teal-700"
                                />
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700"
                />
                Role is Active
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
                  {saving ? 'Saving...' : 'Save Custom Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
