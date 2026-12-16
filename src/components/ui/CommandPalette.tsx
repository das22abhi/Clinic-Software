import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CalendarDays,
  ClipboardList,
  FlaskConical,
  LayoutDashboard,
  MessageSquare,
  Pill,
  Plus,
  Printer,
  Receipt,
  ScanLine,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Stethoscope,
  UserPlus,
  Users,
  UserSquare2,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { fetchPatients } from '../../lib/clinicService';
import {
  canAccessClinicalPrescriptions,
  getAllowedNavForRole,
  isAdminRole,
} from '../../lib/rbac';
import { maskMobileNumber, type NavSection, type PatientRecord } from '../../types/clinic';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (section: NavSection) => void;
  onQuickAction: (
    action: 'register-patient' | 'book-appointment' | 'new-prescription' | 'order-investigation',
  ) => void;
  onOpenPatient: (patient: PatientRecord) => void;
}

interface PaletteEntry {
  id: string;
  group: 'Quick Actions' | 'Navigate' | 'Patients';
  title: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

const NAV_COMMANDS: Array<{
  id: NavSection;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', hint: 'Overview metrics & daily queues', icon: LayoutDashboard },
  { id: 'patient-portal', label: 'Patient Health Portal', hint: 'My prescriptions, appointments & reports', icon: UserSquare2 },
  { id: 'appointments', label: 'Appointments & Queue', hint: 'Schedule, check-in, referrals & board', icon: CalendarDays },
  { id: 'patients', label: 'Patients', hint: 'Clinic roster & clinical history', icon: UserSquare2 },
  { id: 'prescriptions', label: 'Prescriptions', hint: 'Rx history, drafts & printing', icon: ClipboardList },
  { id: 'investigation-orders', label: 'Investigation Orders', hint: 'Track ordered lab & imaging studies', icon: FlaskConical },
  { id: 'lab-requests', label: 'Laboratory Requests', hint: 'Incoming pathology requests & lifecycle', icon: FlaskConical },
  { id: 'imaging-requests', label: 'Imaging Requests', hint: 'Incoming radiology & scan requests', icon: ScanLine },
  { id: 'dispatches', label: 'Dispatch Queue', hint: 'Share prescriptions via WhatsApp/SMS/Email', icon: Send },
  { id: 'bills', label: 'Bills & Invoices', hint: 'Draft bills, tariffs & receipts', icon: Receipt },
  { id: 'reports', label: 'Reports & Analytics', hint: 'Volume & activity breakdowns', icon: BarChart3 },
  { id: 'master-medicines', label: 'Medicine Master', hint: 'Formulary catalog', icon: Pill },
  { id: 'master-labs', label: 'Laboratory Master', hint: 'Structured lab tests, panels & reference ranges', icon: FlaskConical },
  { id: 'master-imaging', label: 'Imaging Master', hint: 'Radiology modalities, contrast & prep', icon: ScanLine },
  { id: 'master-procedures', label: 'Procedure Master', hint: 'Outpatient procedures', icon: Stethoscope },
  { id: 'organizations', label: 'Organisations & Centres', hint: 'Clinics, labs, imaging & pharmacy units', icon: Building2 },
  { id: 'roles-permissions', label: 'Roles & Permissions', hint: '14 profiles, custom roles & permission matrix', icon: ShieldCheck },
  { id: 'users', label: 'User Management', hint: 'Staff accounts, multi-roles & password resets', icon: Users },
  { id: 'clinic-settings', label: 'Clinic Settings', hint: 'Clinic identity & UHID format', icon: Building2 },
  { id: 'print-formats', label: 'Print & Bill Formats', hint: 'Custom Rx & invoice layouts', icon: Printer },
  { id: 'communication-settings', label: 'Communication Settings', hint: 'Dispatch templates & defaults', icon: MessageSquare },
  { id: 'audit-logs', label: 'Audit Logs', hint: 'Activity trail', icon: Shield },
];

export function CommandPalette({
  open,
  onClose,
  onNavigate,
  onQuickAction,
  onOpenPatient,
}: CommandPaletteProps) {
  const { effectiveRole, effectiveDoctorId, customRoles, staffProfile } = useAuth();
  const [query, setQuery] = useState('');
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [loadingPatients, setLoadingPatients] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const allowedNav = useMemo(
    () => getAllowedNavForRole(effectiveRole, customRoles, staffProfile?.customRoleIds),
    [effectiveRole, customRoles, staffProfile?.customRoleIds],
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);

    if (effectiveRole === 'patient') {
      setPatients([]);
      setLoadingPatients(false);
      return () => window.clearTimeout(focusTimer);
    }

    let cancelled = false;
    setLoadingPatients(true);
    fetchPatients(effectiveRole, effectiveDoctorId)
      .then((list) => {
        if (!cancelled) setPatients(list);
      })
      .catch(() => {
        if (!cancelled) setPatients([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingPatients(false);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(focusTimer);
    };
  }, [open, effectiveRole, effectiveDoctorId]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    // 1. Quick Actions
    const canRx = canAccessClinicalPrescriptions(effectiveRole);
    const quickActions: PaletteEntry[] = [
      ...(canRx
        ? [
            {
              id: 'act-rx',
              group: 'Quick Actions' as const,
              title: 'Compose New Prescription',
              subtitle: 'Open Rx composer with medicines, labs & referrals',
              icon: Plus,
              onSelect: () => {
                onClose();
                onQuickAction('new-prescription');
              },
            },
          ]
        : []),
      ...(canRx || effectiveRole === 'nurse'
        ? [
            {
              id: 'act-inv',
              group: 'Quick Actions' as const,
              title: 'Order Lab / Imaging Investigations',
              subtitle: 'Route multi-test diagnostic orders directly to lab or imaging centre',
              icon: FlaskConical,
              onSelect: () => {
                onClose();
                onQuickAction('order-investigation');
              },
            },
          ]
        : []),
      ...(isAdminRole(effectiveRole) || effectiveRole === 'doctor' || effectiveRole === 'receptionist'
        ? [
            {
              id: 'act-apt',
              group: 'Quick Actions' as const,
              title: 'Book Clinic Appointment',
              subtitle: 'Assign date, slot & sequential queue token',
              icon: CalendarDays,
              onSelect: () => {
                onClose();
                onQuickAction('book-appointment');
              },
            },
            {
              id: 'act-pat',
              group: 'Quick Actions' as const,
              title: 'Register New Patient',
              subtitle: 'Create patient UHID and demographic profile',
              icon: UserPlus,
              onSelect: () => {
                onClose();
                onQuickAction('register-patient');
              },
            },
          ]
        : []),
    ];

    quickActions.forEach((act) => {
      if (
        !q ||
        act.title.toLowerCase().includes(q) ||
        (act.subtitle || '').toLowerCase().includes(q)
      ) {
        list.push(act);
      }
    });

    // 2. Authorized Patients
    const matchedPatients = patients
      .filter((p) => {
        if (!q) return true;
        return (
          p.fullName.toLowerCase().includes(q) ||
          p.uhid.toLowerCase().includes(q) ||
          p.mobile.toLowerCase().includes(q)
        );
      })
      .slice(0, q ? 8 : 4);

    matchedPatients.forEach((pat) => {
      list.push({
        id: `pat-${pat.id}`,
        group: 'Patients',
        title: pat.fullName,
        subtitle: `${pat.uhid} · ${pat.age}y ${pat.gender}${pat.mobile ? ` · ${maskMobileNumber(pat.mobile)}` : ''}`,
        icon: UserSquare2,
        onSelect: () => {
          onClose();
          onOpenPatient(pat);
        },
      });
    });

    // 3. Navigation Sections
    NAV_COMMANDS.filter((n) => allowedNav.includes(n.id)).forEach((nav) => {
      if (!q || nav.label.toLowerCase().includes(q) || nav.hint.toLowerCase().includes(q)) {
        list.push({
          id: `nav-${nav.id}`,
          group: 'Navigate',
          title: nav.label,
          subtitle: nav.hint,
          icon: nav.icon,
          onSelect: () => {
            onClose();
            onNavigate(nav.id);
          },
        });
      }
    });

    return list;
  }, [query, patients, effectiveRole, allowedNav, onClose, onNavigate, onQuickAction, onOpenPatient]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (entries.length === 0 ? 0 : (prev + 1) % entries.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          entries.length === 0 ? 0 : (prev - 1 + entries.length) % entries.length,
        );
      } else if (e.key === 'Enter' && entries[selectedIndex]) {
        e.preventDefault();
        entries[selectedIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, entries, selectedIndex, onClose]);

  const groups: Array<PaletteEntry['group']> = ['Quick Actions', 'Patients', 'Navigate'];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-start justify-center pt-[10vh] px-4 print:hidden"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl shadow-slate-900/20 w-full max-w-xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Quick Jump Command Palette"
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200">
              <Search className="w-4 h-4 text-teal-700 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to a patient (name, UHID, mobile), page, or quick action..."
                className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="text-[11px] font-mono text-slate-500 border border-slate-200 rounded px-1.5 py-0.5 hover:bg-slate-50"
              >
                ESC
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto py-2">
              {entries.length === 0 ? (
                <div className="px-6 py-10 text-center text-sm text-slate-500">
                  {loadingPatients ? 'Searching clinic directory...' : `No matching results for "${query}".`}
                </div>
              ) : (
                groups.map((groupName) => {
                  const groupItems = entries.filter((e) => e.group === groupName);
                  if (groupItems.length === 0) return null;
                  return (
                    <div key={groupName} className="py-1">
                      <div className="px-4 py-1 text-[11px] font-medium text-slate-400">
                        {groupName}
                        {groupName === 'Patients' && loadingPatients ? ' (Loading...)' : ''}
                      </div>
                      {groupItems.map((item) => {
                        const globalIdx = entries.findIndex((e) => e.id === item.id);
                        const isSelected = globalIdx === selectedIndex;
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseEnter={() => setSelectedIndex(globalIdx)}
                            onClick={item.onSelect}
                            className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                              isSelected ? 'bg-teal-50/90 text-teal-950' : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Icon
                                className={`w-4 h-4 shrink-0 ${
                                  isSelected ? 'text-teal-700' : 'text-slate-400'
                                }`}
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-medium truncate">{item.title}</div>
                                {item.subtitle && (
                                  <div className="text-xs text-slate-500 truncate">{item.subtitle}</div>
                                )}
                              </div>
                            </div>
                            <ArrowRight
                              className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                                isSelected ? 'text-teal-700 translate-x-0.5 opacity-100' : 'opacity-0'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/80 flex items-center justify-between text-[11px] text-slate-500">
              <span>Use ↑ ↓ arrows to move · Enter to open</span>
              <span className="font-mono">Ctrl K / ⌘ K</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
