import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  FlaskConical,
  RefreshCw,
  ScanLine,
  Search,
  UserSquare2,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  subscribeInvestigationOrders,
  transitionInvestigationOrderStatus,
} from '../../lib/platformService';
import {
  getAllowedNextStatuses,
  INVESTIGATION_STATUS_META,
  isAdminRole,
} from '../../lib/rbac';
import type {
  InvestigationLifecycleStatus,
  InvestigationOrderRecord,
  InvestigationPriority,
} from '../../types/clinic';

interface DiagnosticRequestsDashboardProps {
  mode: 'lab' | 'imaging';
  onOpenOrderModal?: () => void;
}

const PRIORITY_BADGE: Record<InvestigationPriority, string> = {
  routine: 'bg-slate-100 text-slate-700 border-slate-200',
  urgent: 'bg-amber-50 text-amber-800 border-amber-200',
  emergency: 'bg-rose-100 text-rose-800 border-rose-300',
};

export function DiagnosticRequestsDashboard({
  mode,
  onOpenOrderModal,
}: DiagnosticRequestsDashboardProps) {
  const {
    user,
    effectiveRole,
    staffProfile,
    organizations,
    activeOrganizationId,
  } = useAuth();

  const [orders, setOrders] = useState<InvestigationOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [orgFilter, setOrgFilter] = useState<string>('all');
  const [noteByOrder, setNoteByOrder] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const isLab = mode === 'lab';
  const relevantOrgs = useMemo(
    () =>
      organizations.filter(
        (o) =>
          o.active &&
          (o.type === (isLab ? 'pathology_lab' : 'imaging_centre') || o.type === 'clinic'),
      ),
    [organizations, isLab],
  );

  // Scoped org for non-admin centre staff if they belong to a specific diagnostic centre
  const scopedOrgId = useMemo(() => {
    if (isAdminRole(effectiveRole)) {
      return orgFilter !== 'all' ? orgFilter : undefined;
    }
    const assigned = staffProfile?.organizationId || activeOrganizationId;
    const matchedOrg = organizations.find((o) => o.id === assigned);
    if (matchedOrg && matchedOrg.type === (isLab ? 'pathology_lab' : 'imaging_centre')) {
      return matchedOrg.id;
    }
    return orgFilter !== 'all' ? orgFilter : undefined;
  }, [effectiveRole, orgFilter, staffProfile?.organizationId, activeOrganizationId, organizations, isLab]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const unsub = subscribeInvestigationOrders(
      effectiveRole,
      {
        category: mode,
        targetOrganizationId: scopedOrgId,
      },
      (list) => {
        setOrders(list);
        setLoading(false);
      },
      (err) => {
        setError(err.message || `Unable to load ${mode} requests.`);
        setLoading(false);
      },
    );
    return () => unsub();
  }, [effectiveRole, mode, scopedOrgId]);

  const kpis = useMemo(() => {
    const total = orders.length;
    const newOrdered = orders.filter((o) => o.status === 'ordered').length;
    const emergency = orders.filter(
      (o) =>
        (o.priority === 'emergency' || o.priority === 'urgent') &&
        !['published', 'synced', 'reviewed', 'cancelled'].includes(o.status),
    ).length;
    const inProgress = orders.filter((o) =>
      ['accepted', 'scheduled', 'sample_collected', 'sample_received', 'processing', 'draft_report'].includes(
        o.status,
      ),
    ).length;
    const awaitingVerification = orders.filter(
      (o) => o.status === 'pending_verification' || o.status === 'verified',
    ).length;
    const published = orders.filter((o) =>
      ['published', 'synced', 'reviewed'].includes(o.status),
    ).length;

    return { total, newOrdered, emergency, inProgress, awaitingVerification, published };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (statusFilter === 'active') {
        if (['published', 'synced', 'reviewed', 'cancelled'].includes(order.status)) return false;
      } else if (statusFilter !== 'all' && order.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.patientName.toLowerCase().includes(q) ||
        order.patientUhid.toLowerCase().includes(q) ||
        order.referringDoctorName.toLowerCase().includes(q) ||
        order.items.some((i) => i.name.toLowerCase().includes(q))
      );
    });
  }, [orders, search, statusFilter]);

  const handleTransition = async (
    order: InvestigationOrderRecord,
    nextStatus: InvestigationLifecycleStatus,
  ) => {
    setUpdatingId(order.id);
    setError(null);
    try {
      await transitionInvestigationOrderStatus(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Diagnostic Staff',
          role: effectiveRole,
        },
        order,
        nextStatus,
        noteByOrder[order.id] || undefined,
      );
      setNoteByOrder((prev) => {
        const copy = { ...prev };
        delete copy[order.id];
        return copy;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transition order status.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            {isLab ? (
              <FlaskConical className="w-5 h-5 text-teal-700" />
            ) : (
              <ScanLine className="w-5 h-5 text-indigo-700" />
            )}
            <h1 className="text-xl font-semibold text-slate-900 font-display">
              {isLab ? 'Laboratory Incoming Requests' : 'Imaging & Radiology Incoming Requests'}
            </h1>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Live investigation requests routed directly from clinic consultations — patient demographics and UHID sync automatically without duplicate registration.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {relevantOrgs.length > 1 && (
            <select
              value={orgFilter}
              onChange={(e) => setOrgFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="all">All {isLab ? 'Pathology Labs' : 'Imaging Centres'}</option>
              {relevantOrgs.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.orgCode})
                </option>
              ))}
            </select>
          )}
          {onOpenOrderModal && isAdminRole(effectiveRole) && (
            <button
              type="button"
              onClick={onOpenOrderModal}
              className="px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              New Order
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Total Requests</div>
          <div className="text-xl font-semibold text-slate-900 mt-1 tabular-nums">{kpis.total}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">New Requests</div>
          <div className="text-xl font-semibold text-blue-700 mt-1 tabular-nums">{kpis.newOrdered}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Urgent / Emergency</div>
          <div className="text-xl font-semibold text-rose-700 mt-1 tabular-nums">{kpis.emergency}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">
            {isLab ? 'Collection & Processing' : 'Scheduled & Scanning'}
          </div>
          <div className="text-xl font-semibold text-teal-700 mt-1 tabular-nums">{kpis.inProgress}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Awaiting Verification</div>
          <div className="text-xl font-semibold text-amber-700 mt-1 tabular-nums">
            {kpis.awaitingVerification}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Published Reports</div>
          <div className="text-xl font-semibold text-emerald-700 mt-1 tabular-nums">{kpis.published}</div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order number, patient name, UHID, doctor, or investigation..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'active', label: 'Active Queue' },
            { id: 'ordered', label: 'New Ordered' },
            { id: 'processing', label: 'Processing' },
            { id: 'pending_verification', label: 'Awaiting Verification' },
            { id: 'published', label: 'Published' },
            { id: 'all', label: 'All' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                statusFilter === tab.id
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live Request Cards */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Listening for incoming {isLab ? 'laboratory' : 'imaging'} orders...
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
            <div className="text-sm font-medium text-slate-700">
              No {isLab ? 'laboratory' : 'imaging'} requests in this filter
            </div>
            <div className="text-xs text-slate-500">
              New investigations ordered by clinic doctors appear here automatically in real time.
            </div>
          </div>
        ) : (
          filteredOrders.map((order) => {
            const statusMeta = INVESTIGATION_STATUS_META[order.status] || {
              label: order.status,
              badgeClass: 'bg-slate-100 text-slate-700',
              stepIndex: 0,
            };
            const relevantItems = order.items.filter(
              (i) => i.investigationType === mode,
            );
            const nextStatuses = getAllowedNextStatuses(order.status, effectiveRole, order.category);

            return (
              <div
                key={order.id}
                className={`bg-white border rounded-xl p-4 space-y-3 ${
                  order.priority === 'emergency'
                    ? 'border-rose-300 ring-1 ring-rose-100'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900">
                        {order.orderNumber}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${PRIORITY_BADGE[order.priority]}`}
                      >
                        {order.priority === 'emergency' && (
                          <AlertTriangle className="w-3 h-3 inline mr-1 -mt-0.5" />
                        )}
                        {order.priority.toUpperCase()}
                      </span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded ${statusMeta.badgeClass}`}
                      >
                        Stage {Math.max(1, statusMeta.stepIndex)}/13 · {statusMeta.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                        <UserSquare2 className="w-3.5 h-3.5 text-teal-700" />
                        {order.patientName} · {order.patientAge}y {order.patientGender}
                      </span>
                      <span className="font-mono text-slate-500">{order.patientUhid}</span>
                      <span>Ref: {order.referringDoctorName}</span>
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Building2 className="w-3.5 h-3.5" />
                        {order.targetOrganizationName}
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Clock className="w-3.5 h-3.5" />
                        Ordered {order.orderDate} · Due {order.expectedCompletionDate}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Investigations Table */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                  {(relevantItems.length > 0 ? relevantItems : order.items).map((item) => (
                    <div
                      key={item.itemId}
                      className="bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2 text-xs"
                    >
                      <div className="font-medium text-slate-900 flex items-center justify-between gap-2">
                        <span className="truncate">{item.name}</span>
                        <span className="font-mono text-[11px] text-slate-500 shrink-0">
                          {item.code}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {item.categoryOrModality} · {item.sampleOrBodyPart} · TAT {item.turnaroundHours}h
                        {item.contrastRequired ? ' · Contrast Required' : ''}
                      </div>
                      {item.preparationInstructions && (
                        <div className="text-[11px] text-amber-800 mt-1">
                          Prep: {item.preparationInstructions}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {(order.clinicalIndication || order.relevantHistory || order.specialInstructions) && (
                  <div className="text-xs text-slate-600 bg-slate-50/70 border border-slate-200/70 rounded-lg px-3 py-2 flex flex-wrap gap-x-5 gap-y-1">
                    {order.clinicalIndication && (
                      <span>
                        <strong className="text-slate-700">Indication:</strong> {order.clinicalIndication}
                      </span>
                    )}
                    {order.relevantHistory && (
                      <span>
                        <strong className="text-slate-700">History/Allergies:</strong> {order.relevantHistory}
                      </span>
                    )}
                    {order.specialInstructions && (
                      <span>
                        <strong className="text-slate-700">Instructions:</strong> {order.specialInstructions}
                      </span>
                    )}
                  </div>
                )}

                {/* Lifecycle Transition Controls */}
                {nextStatuses.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                    <input
                      type="text"
                      value={noteByOrder[order.id] || ''}
                      onChange={(e) =>
                        setNoteByOrder((prev) => ({ ...prev, [order.id]: e.target.value }))
                      }
                      placeholder="Optional stage note (e.g. sample tube ID, scan room, verification remarks)..."
                      className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      {nextStatuses.map((nextSt) => {
                        const meta = INVESTIGATION_STATUS_META[nextSt];
                        const isDestructive =
                          nextSt === 'cancelled' || nextSt === 'recollection_required';
                        return (
                          <button
                            key={nextSt}
                            type="button"
                            disabled={updatingId === order.id}
                            onClick={() => void handleTransition(order, nextSt)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors disabled:opacity-50 ${
                              isDestructive
                                ? 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200'
                                : 'text-white bg-teal-700 hover:bg-teal-800 border-teal-700'
                            }`}
                          >
                            {nextSt === 'recollection_required' ? (
                              <RefreshCw className="w-3.5 h-3.5" />
                            ) : nextSt === 'verified' || nextSt === 'published' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowRight className="w-3.5 h-3.5" />
                            )}
                            Move to {meta?.label || nextSt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
