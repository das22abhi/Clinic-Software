import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FlaskConical,
  Pill,
  ScanLine,
  ShieldCheck,
  UserSquare2,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { useToast } from '../ui/ToastProvider';
import { subscribeInvestigationOrders } from '../../lib/platformService';
import { subscribeLabReports } from '../../lib/labService';
import { LabVerificationModal } from '../laboratory/LabVerificationModal';
import {
  canPerformAction,
  INVESTIGATION_STATUS_META,
  isAdminRole,
  isImagingRole,
  isLabRole,
  ROLE_DEFINITIONS,
} from '../../lib/rbac';
import type {
  InvestigationOrderRecord,
  LabReportRecord,
  NavSection,
} from '../../types/clinic';

interface RoleWorkspaceDashboardProps {
  onNavigate: (section: NavSection) => void;
  onNewInvestigationOrder?: () => void;
}

export function RoleWorkspaceDashboard({
  onNavigate,
  onNewInvestigationOrder,
}: RoleWorkspaceDashboardProps) {
  const { effectiveRole, staffProfile, customRoles, activeOrganization } = useAuth();
  const { notify } = useToast();
  const [orders, setOrders] = useState<InvestigationOrderRecord[]>([]);
  const [labReports, setLabReports] = useState<LabReportRecord[]>([]);
  const [verifyReport, setVerifyReport] = useState<LabReportRecord | null>(null);
  const [loading, setLoading] = useState(true);

  const roleDef = ROLE_DEFINITIONS[effectiveRole];
  const isLab = isLabRole(effectiveRole);
  const canVerifyLabReports = canPerformAction(
    effectiveRole,
    'laboratory',
    'verify',
    customRoles,
    staffProfile?.customRoleIds,
  );
  const category = isLab
    ? 'lab'
    : isImagingRole(effectiveRole)
      ? 'imaging'
      : undefined;

  useEffect(() => {
    setLoading(true);
    const unsubOrders = subscribeInvestigationOrders(
      effectiveRole,
      {
        category,
      },
      (list) => {
        setOrders(list);
        setLoading(false);
      },
      () => {
        setOrders([]);
        setLoading(false);
      },
    );

    let unsubReports: (() => void) | null = null;
    if (isLab) {
      unsubReports = subscribeLabReports(
        effectiveRole,
        {},
        (list) => setLabReports(list),
        () => setLabReports([]),
      );
    } else {
      setLabReports([]);
    }

    return () => {
      unsubOrders();
      if (unsubReports) unsubReports();
    };
  }, [effectiveRole, category, isLab]);

  const pendingVerificationReports = useMemo(
    () =>
      labReports
        .filter((r) => r.status === 'pending_verification')
        .sort((a, b) => {
          if (a.hasCriticalValues !== b.hasCriticalValues) {
            return Number(b.hasCriticalValues) - Number(a.hasCriticalValues);
          }
          return (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now());
        }),
    [labReports],
  );

  const techRevisionReports = useMemo(
    () =>
      labReports
        .filter((r) => r.status === 'rejected' || r.status === 'draft')
        .sort((a, b) => (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now())),
    [labReports],
  );

  const stats = useMemo(() => {
    const newCount = orders.filter((o) => o.status === 'ordered').length;
    const activeCount = orders.filter(
      (o) => !['published', 'synced', 'reviewed', 'cancelled'].includes(o.status),
    ).length;
    const verificationOrderIds = new Set([
      ...orders
        .filter((o) => o.status === 'pending_verification' || o.status === 'verified')
        .map((o) => o.id),
      ...pendingVerificationReports.map((r) => r.orderId),
    ]);
    const verificationCount = isLab
      ? verificationOrderIds.size
      : orders.filter(
          (o) => o.status === 'pending_verification' || o.status === 'draft_report',
        ).length;
    const completedCount = orders.filter((o) =>
      ['published', 'synced', 'reviewed'].includes(o.status),
    ).length;
    return { newCount, activeCount, verificationCount, completedCount };
  }, [orders, pendingVerificationReports, isLab]);

  const quickActions = useMemo<
    Array<{ label: string; desc: string; icon: React.ComponentType<{ className?: string }>; action: () => void }>
  >(() => {
    if (isLabRole(effectiveRole)) {
      return [
        {
          label: 'Open Laboratory Portal',
          desc: 'Sample barcodes & QR custody, dynamic result entry, and Pathologist report verification',
          icon: FlaskConical,
          action: () => onNavigate('lab-requests'),
        },
        ...(effectiveRole === 'lab_admin'
          ? [
              {
                label: 'Manage Laboratory Master',
                desc: 'Configure test parameters, reference ranges, critical thresholds & pricing',
                icon: ClipboardList,
                action: () => onNavigate('master-labs'),
              },
            ]
          : []),
        {
          label: 'Patient Directory',
          desc: 'Look up UHID, age, gender & allergy context without re-registration',
          icon: UserSquare2,
          action: () => onNavigate('patients'),
        },
      ];
    }

    if (isImagingRole(effectiveRole)) {
      return [
        {
          label: 'Open Imaging Request Queue',
          desc: 'Schedule X-Ray, CT, MRI, Ultrasound & Doppler studies',
          icon: ScanLine,
          action: () => onNavigate('imaging-requests'),
        },
        ...(effectiveRole === 'imaging_admin'
          ? [
              {
                label: 'Manage Imaging Master',
                desc: 'Configure modalities, contrast requirements, prep instructions & pricing',
                icon: ClipboardList,
                action: () => onNavigate('master-imaging'),
              },
            ]
          : []),
        {
          label: 'Patient Directory',
          desc: 'Review patient demographics, UHID & allergy profile before contrast scans',
          icon: UserSquare2,
          action: () => onNavigate('patients'),
        },
      ];
    }

    if (effectiveRole === 'pharmacist') {
      return [
        {
          label: 'Prescription Dispatch Queue',
          desc: 'Review finalized prescriptions ready for dispensing & sharing',
          icon: Pill,
          action: () => onNavigate('dispatches'),
        },
        {
          label: 'Medicine Master Catalogue',
          desc: 'Browse formulary strengths, forms & generics',
          icon: ClipboardList,
          action: () => onNavigate('master-medicines'),
        },
        {
          label: 'Billing & Invoices',
          desc: 'Review pharmacy & outpatient bills',
          icon: Activity,
          action: () => onNavigate('bills'),
        },
      ];
    }

    if (effectiveRole === 'physiotherapist') {
      return [
        {
          label: 'Appointments & Therapy Queue',
          desc: 'Manage scheduled physiotherapy sessions and follow-ups',
          icon: CalendarDays,
          action: () => onNavigate('appointments'),
        },
        {
          label: 'Patient Records',
          desc: 'View patient clinical history and referral notes',
          icon: UserSquare2,
          action: () => onNavigate('patients'),
        },
        {
          label: 'Investigation Orders',
          desc: 'Review ordered imaging & diagnostic investigations',
          icon: ClipboardList,
          action: () => onNavigate('investigation-orders'),
        },
      ];
    }

    // Nurse default
    return [
      {
        label: 'Live Appointment Queue',
        desc: 'Check-in patients, monitor waiting list & consultation status',
        icon: CalendarDays,
        action: () => onNavigate('appointments'),
      },
      {
        label: 'Investigation Orders',
        desc: 'Track ordered laboratory & radiology studies for clinic patients',
        icon: FlaskConical,
        action: () => onNavigate('investigation-orders'),
      },
      ...(onNewInvestigationOrder
        ? [
            {
              label: 'Order Investigation',
              desc: 'Create a diagnostic order on behalf of attending clinician',
              icon: Activity,
              action: onNewInvestigationOrder,
            },
          ]
        : []),
    ];
  }, [effectiveRole, onNavigate, onNewInvestigationOrder]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-md">
            <ShieldCheck className="w-3.5 h-3.5" />
            {roleDef?.label || effectiveRole} Workspace
          </div>
          <h1 className="text-xl font-semibold text-slate-900 font-display mt-2">
            Welcome, {staffProfile?.displayName || 'Team Member'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">{roleDef?.description}</p>
        </div>
        {activeOrganization && (
          <div className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs">
            <Building2 className="w-4 h-4 text-teal-700 shrink-0" />
            <div>
              <div className="font-semibold text-slate-900">{activeOrganization.name}</div>
              <div className="text-slate-500">
                {activeOrganization.orgCode} · {activeOrganization.type.replace('_', ' ')}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Live Diagnostic KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">New Requests</div>
          <div className="text-2xl font-semibold text-blue-700 mt-1 tabular-nums">
            {loading ? '—' : stats.newCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Active In Progress</div>
          <div className="text-2xl font-semibold text-teal-800 mt-1 tabular-nums">
            {loading ? '—' : stats.activeCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Awaiting Verification</div>
          <div className="text-2xl font-semibold text-amber-700 mt-1 tabular-nums">
            {loading ? '—' : stats.verificationCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Published / Completed</div>
          <div className="text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">
            {loading ? '—' : stats.completedCount}
          </div>
        </div>
      </div>

      {/* Role Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {quickActions.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.action}
              className="text-left bg-white border border-slate-200 hover:border-teal-300 hover:shadow-xs rounded-xl p-4 transition-all group"
            >
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-teal-700 group-hover:translate-x-0.5 transition-all" />
              </div>
              <div className="text-sm font-semibold text-slate-900 mt-3">{card.label}</div>
              <div className="text-xs text-slate-500 mt-1 leading-relaxed">{card.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Pathologist Verification Queue (Visible strictly to Pathologists, Lab Admins, and Admins) */}
      {(effectiveRole === 'pathologist' ||
        effectiveRole === 'lab_admin' ||
        isAdminRole(effectiveRole)) && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Reports Awaiting Pathologist Verification ({pendingVerificationReports.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Submitted by laboratory technicians and ready for clinical review, digital signature, and publication.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lab-requests')}
              className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
            >
              Open Verification Portal →
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingVerificationReports.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No laboratory reports awaiting verification right now.
              </div>
            ) : (
              pendingVerificationReports.slice(0, 8).map((rpt) => (
                <div
                  key={rpt.id}
                  className={`px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                    rpt.hasCriticalValues ? 'bg-rose-50/40' : ''
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900">
                        {rpt.reportNumber}
                      </span>
                      <span className="font-mono text-slate-500">{rpt.orderNumber}</span>
                      {rpt.hasCriticalValues && (
                        <span className="px-2 py-0.5 text-[10px] font-semibold rounded border text-rose-800 bg-rose-100 border-rose-300">
                          CRITICAL
                        </span>
                      )}
                    </div>
                    <div className="text-slate-800 font-medium mt-0.5">
                      {rpt.patientName} ({rpt.patientUhid}) · {rpt.testNames.join(', ')}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      Submitted by Tech: {rpt.technicianName} · Ref: {rpt.referringDoctorName}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVerifyReport(rpt)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {canVerifyLabReports ? 'Verify & Sign' : 'Review Report'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Lab Technician Drafts & Returned Reports */}
      {effectiveRole === 'lab_technician' && techRevisionReports.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Draft &amp; Returned Lab Reports ({techRevisionReports.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Draft entries or reports returned by a Pathologist needing result entry or revision before verification.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lab-requests')}
              className="text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
            >
              Open Result Entry →
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {techRevisionReports.slice(0, 6).map((rpt) => (
              <div
                key={rpt.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {rpt.reportNumber}
                    </span>
                    <span className="font-mono text-slate-500">{rpt.orderNumber}</span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded border ${
                        rpt.status === 'rejected'
                          ? 'text-rose-800 bg-rose-50 border-rose-200'
                          : 'text-slate-700 bg-slate-100 border-slate-200'
                      }`}
                    >
                      {rpt.status === 'rejected' ? 'RETURNED BY PATHOLOGIST' : 'DRAFT'}
                    </span>
                  </div>
                  <div className="text-slate-800 font-medium mt-0.5">
                    {rpt.patientName} ({rpt.patientUhid}) · {rpt.testNames.join(', ')}
                  </div>
                  {rpt.status === 'rejected' && rpt.pathologistRemarks && (
                    <div className="text-rose-700 mt-0.5">
                      Pathologist Note: {rpt.pathologistRemarks}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('lab-requests')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap"
                >
                  Open in Result Entry
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Live Orders Preview */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Recent {isLabRole(effectiveRole) ? 'Laboratory' : isImagingRole(effectiveRole) ? 'Imaging' : 'Diagnostic'} Queue
          </h2>
          <button
            type="button"
            onClick={() =>
              onNavigate(
                isLabRole(effectiveRole)
                  ? 'lab-requests'
                  : isImagingRole(effectiveRole)
                    ? 'imaging-requests'
                    : 'investigation-orders',
              )
            }
            className="text-xs font-medium text-teal-700 hover:text-teal-900"
          >
            View All →
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          {loading ? (
            <div className="p-6 text-center text-xs text-slate-400">Loading queue...</div>
          ) : orders.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No active investigation requests right now.
            </div>
          ) : (
            orders.slice(0, 6).map((order) => {
              const meta = INVESTIGATION_STATUS_META[order.status];
              return (
                <div
                  key={order.id}
                  className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{order.orderNumber}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="font-medium text-slate-800">{order.patientName}</span>
                    <span className="text-slate-500 ml-1.5">({order.patientUhid})</span>
                    <div className="text-slate-500 mt-0.5">
                      {order.items.map((i) => i.name).join(', ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded font-medium ${meta?.badgeClass || 'bg-slate-100 text-slate-700'}`}>
                      {meta?.label || order.status}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <LabVerificationModal
        open={Boolean(verifyReport)}
        report={verifyReport}
        order={verifyReport ? orders.find((o) => o.id === verifyReport.orderId) || null : null}
        onClose={() => setVerifyReport(null)}
        onVerified={(updated) => {
          setVerifyReport(updated);
          notify(`Report ${updated.reportNumber} verified & published!`);
        }}
        onReturned={() => {
          setVerifyReport(null);
          notify('Report returned to Lab Technician for review.');
        }}
      />
    </div>
  );
}
