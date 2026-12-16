import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FlaskConical,
  Plus,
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

interface InvestigationOrdersViewProps {
  onNewOrder: () => void;
  onOpenPatientById?: (patientId: string) => void;
}

const PRIORITY_STYLE: Record<InvestigationPriority, string> = {
  routine: 'bg-slate-100 text-slate-700 border-slate-200',
  urgent: 'bg-amber-50 text-amber-800 border-amber-200',
  emergency: 'bg-rose-50 text-rose-800 border-rose-200',
};

export function InvestigationOrdersView({
  onNewOrder,
  onOpenPatientById,
}: InvestigationOrdersViewProps) {
  const { user, effectiveRole, effectiveDoctorId, staffProfile } = useAuth();
  const [orders, setOrders] = useState<InvestigationOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'lab' | 'imaging' | 'mixed'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const unsub = subscribeInvestigationOrders(
      effectiveRole,
      {
        doctorId: effectiveRole === 'doctor' ? effectiveDoctorId : undefined,
      },
      (list) => {
        setOrders(list);
        setLoading(false);
      },
      (err) => {
        setError(err.message || 'Unable to load investigation orders.');
        setLoading(false);
      },
    );
    return () => unsub();
  }, [effectiveRole, effectiveDoctorId]);

  const metrics = useMemo(() => {
    const total = orders.length;
    const active = orders.filter(
      (o) => !['published', 'synced', 'reviewed', 'cancelled'].includes(o.status),
    ).length;
    const emergency = orders.filter(
      (o) => o.priority === 'emergency' && o.status !== 'cancelled' && o.status !== 'reviewed',
    ).length;
    const readyForReview = orders.filter(
      (o) => o.status === 'published' || o.status === 'synced',
    ).length;
    return { total, active, emergency, readyForReview };
  }, [orders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (categoryFilter !== 'all' && order.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (!q) return true;
      return (
        order.orderNumber.toLowerCase().includes(q) ||
        order.patientName.toLowerCase().includes(q) ||
        order.patientUhid.toLowerCase().includes(q) ||
        order.targetOrganizationName.toLowerCase().includes(q) ||
        order.items.some((i) => i.name.toLowerCase().includes(q))
      );
    });
  }, [orders, search, categoryFilter, statusFilter]);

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
          name: staffProfile?.displayName || user.displayName || 'Clinician',
          role: effectiveRole,
        },
        order,
        nextStatus,
        nextStatus === 'reviewed'
          ? 'Clinician reviewed published diagnostic report'
          : nextStatus === 'cancelled'
            ? 'Cancelled by ordering clinician'
            : undefined,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update order status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const canCreateOrder =
    isAdminRole(effectiveRole) || effectiveRole === 'doctor' || effectiveRole === 'nurse';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 font-display">
            Investigation Orders
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Track laboratory and radiology orders in real time across diagnostic centres from ordering through doctor review.
          </p>
        </div>
        {canCreateOrder && (
          <button
            type="button"
            onClick={onNewOrder}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Order Investigations
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Orders</div>
          <div className="text-2xl font-semibold text-slate-900 mt-1 tabular-nums">{metrics.total}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">In Progress</div>
          <div className="text-2xl font-semibold text-teal-800 mt-1 tabular-nums">{metrics.active}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Emergency Active</div>
          <div className="text-2xl font-semibold text-rose-700 mt-1 tabular-nums">{metrics.emergency}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Published / Awaiting Review</div>
          <div className="text-2xl font-semibold text-emerald-700 mt-1 tabular-nums">{metrics.readyForReview}</div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order ID, patient, UHID, test name, or centre..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | 'lab' | 'imaging' | 'mixed')}
          className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="all">All Categories</option>
          <option value="lab">Laboratory Only</option>
          <option value="imaging">Imaging Only</option>
          <option value="mixed">Combined Lab + Imaging</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
        >
          <option value="all">All Lifecycle Stages</option>
          {Object.entries(INVESTIGATION_STATUS_META).map(([statusKey, meta]) => (
            <option key={statusKey} value={statusKey}>
              {meta.label}
            </option>
          ))}
        </select>
      </div>

      {/* Orders List */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Loading live investigation orders...
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
            <div className="text-sm font-medium text-slate-700">No investigation orders found</div>
            <div className="text-xs text-slate-500">
              {canCreateOrder
                ? 'Create a lab or imaging order here or directly inside any doctor consultation.'
                : 'Orders assigned to your scope will appear automatically in real time.'}
            </div>
          </div>
        ) : (
          filtered.map((order) => {
            const statusMeta = INVESTIGATION_STATUS_META[order.status] || {
              label: order.status,
              badgeClass: 'bg-slate-100 text-slate-700',
              stepIndex: 0,
            };
            const isExpanded = expandedId === order.id;
            const allowedNext = getAllowedNextStatuses(order.status, effectiveRole, order.category);
            const doctorActions = allowedNext.filter((s) =>
              effectiveRole === 'doctor' ? s === 'reviewed' || s === 'cancelled' : true,
            );

            return (
              <div
                key={order.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                <div className="p-4 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900">
                        {order.orderNumber}
                      </span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${PRIORITY_STYLE[order.priority]}`}
                      >
                        {order.priority.toUpperCase()}
                      </span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                      {order.rxNumber && (
                        <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                          Rx {order.rxNumber}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <button
                        type="button"
                        onClick={() => onOpenPatientById?.(order.patientId)}
                        className="inline-flex items-center gap-1 font-medium text-slate-900 hover:text-teal-700"
                      >
                        <UserSquare2 className="w-3.5 h-3.5 text-slate-400" />
                        {order.patientName} ({order.patientUhid})
                      </button>
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="w-3.5 h-3.5 text-slate-400" />
                        {order.targetOrganizationName}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        Ordered {order.orderDate} · Due {order.expectedCompletionDate}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {order.items.map((item) => (
                        <span
                          key={item.itemId}
                          className="inline-flex items-center gap-1 text-xs bg-slate-50 border border-slate-200 text-slate-700 px-2 py-0.5 rounded-md"
                        >
                          {item.investigationType === 'lab' ? (
                            <FlaskConical className="w-3 h-3 text-teal-600" />
                          ) : (
                            <ScanLine className="w-3 h-3 text-indigo-600" />
                          )}
                          {item.name}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {doctorActions.slice(0, 2).map((nextSt) => (
                      <button
                        key={nextSt}
                        type="button"
                        disabled={updatingId === order.id}
                        onClick={() => void handleTransition(order, nextSt)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors disabled:opacity-50 ${
                          nextSt === 'cancelled'
                            ? 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200'
                            : 'text-teal-800 bg-teal-50 hover:bg-teal-100 border-teal-200'
                        }`}
                      >
                        {INVESTIGATION_STATUS_META[nextSt]?.label || nextSt}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : order.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg"
                    >
                      Timeline
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 space-y-3 text-xs">
                    {(order.clinicalIndication || order.relevantHistory || order.specialInstructions) && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pb-3 border-b border-slate-200">
                        <div>
                          <div className="text-[11px] font-medium text-slate-500">Clinical Indication</div>
                          <div className="text-slate-800 mt-0.5">{order.clinicalIndication || '—'}</div>
                        </div>
                        <div>
                          <div className="text-[11px] font-medium text-slate-500">Relevant History</div>
                          <div className="text-slate-800 mt-0.5">{order.relevantHistory || '—'}</div>
                        </div>
                        <div>
                          <div className="text-[11px] font-medium text-slate-500">Special Instructions</div>
                          <div className="text-slate-800 mt-0.5">{order.specialInstructions || '—'}</div>
                        </div>
                      </div>
                    )}

                    <div>
                      <div className="text-[11px] font-semibold text-slate-600 mb-2">
                        13-State Lifecycle Audit Trail
                      </div>
                      <div className="space-y-1.5">
                        {(order.statusHistory || []).map((entry, i) => (
                          <div key={`${entry.changedAt}-${i}`} className="flex items-start gap-2.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 mt-0.5 shrink-0" />
                            <div className="flex-1">
                              <span className="font-medium text-slate-900">
                                {INVESTIGATION_STATUS_META[entry.status]?.label || entry.status}
                              </span>
                              <span className="text-slate-500">
                                {' '}
                                · by {entry.changedByName} ({entry.changedByRole}) ·{' '}
                                {new Date(entry.changedAt).toLocaleString()}
                              </span>
                              {entry.note && (
                                <div className="text-slate-600 mt-0.5">{entry.note}</div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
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
