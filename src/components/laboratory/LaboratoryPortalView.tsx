import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Barcode,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FlaskConical,
  RefreshCw,
  Search,
  TestTube2,
  UserSquare2,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import { useToast } from '../ui/ToastProvider';
import { fetchBills, fetchMasterCatalogs } from '../../lib/clinicService';
import {
  subscribeInvestigationOrders,
  transitionInvestigationOrderStatus,
} from '../../lib/platformService';
import {
  computeLabDashboardMetrics,
  LAB_FLAG_META,
  subscribeLabReports,
  subscribeLabSamples,
  transitionLabSample,
} from '../../lib/labService';
import { downloadSampleLabelPdf } from '../../lib/barcodeQr';
import { downloadLabReportPdf } from '../../lib/labReportPdf';
import {
  canPerformAction,
  getAllowedNextStatuses,
  INVESTIGATION_STATUS_META,
  isAdminRole,
} from '../../lib/rbac';
import { SampleBarcodePreview } from './SampleBarcodePreview';
import { LabSampleManagerModal } from './LabSampleManagerModal';
import { LabResultEntryModal } from './LabResultEntryModal';
import { LabVerificationModal } from './LabVerificationModal';
import type {
  BillRecord,
  InvestigationLifecycleStatus,
  InvestigationOrderRecord,
  InvestigationPriority,
  LabReportRecord,
  LabSampleRecord,
  MasterLabTestRecord,
} from '../../types/clinic';

interface LaboratoryPortalViewProps {
  onOpenOrderModal?: () => void;
}

type LabTabId = 'queue' | 'samples' | 'results' | 'verification';

const PRIORITY_BADGE: Record<InvestigationPriority, string> = {
  routine: 'bg-slate-100 text-slate-700 border-slate-200',
  urgent: 'bg-amber-50 text-amber-800 border-amber-200',
  emergency: 'bg-rose-100 text-rose-800 border-rose-300',
};

export function LaboratoryPortalView({ onOpenOrderModal }: LaboratoryPortalViewProps) {
  const {
    user,
    effectiveRole,
    staffProfile,
    customRoles,
    organizations,
    clinicSettings,
  } = useAuth();
  const { notify } = useToast();

  const [activeTab, setActiveTab] = useState<LabTabId>(() =>
    effectiveRole === 'pathologist' ? 'verification' : 'queue',
  );
  const [orders, setOrders] = useState<InvestigationOrderRecord[]>([]);
  const [samples, setSamples] = useState<LabSampleRecord[]>([]);
  const [reports, setReports] = useState<LabReportRecord[]>([]);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [masterLabTests, setMasterLabTests] = useState<MasterLabTestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [verifyStatusFilter, setVerifyStatusFilter] = useState<
    'all' | 'pending_verification' | 'published' | 'rejected' | 'draft'
  >(() => (effectiveRole === 'pathologist' ? 'pending_verification' : 'all'));
  const [orgFilter, setOrgFilter] = useState<string>('all');
  const [noteByOrder, setNoteByOrder] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Modals
  const [sampleModalOrder, setSampleModalOrder] = useState<InvestigationOrderRecord | null>(null);
  const [resultModalOrder, setResultModalOrder] = useState<InvestigationOrderRecord | null>(null);
  const [verifyModalReport, setVerifyModalReport] = useState<LabReportRecord | null>(null);
  const [expandedSampleId, setExpandedSampleId] = useState<string | null>(null);

  const canVerifyReports = canPerformAction(
    effectiveRole,
    'laboratory',
    'verify',
    customRoles,
    staffProfile?.customRoleIds,
  );

  useEffect(() => {
    if (effectiveRole === 'pathologist') {
      setActiveTab('verification');
      setVerifyStatusFilter('pending_verification');
    } else if (effectiveRole === 'lab_technician') {
      setActiveTab((prev) => (prev === 'verification' ? 'results' : prev));
      setVerifyStatusFilter((prev) => (prev === 'pending_verification' ? 'published' : prev));
    }
  }, [effectiveRole]);

  const relevantOrgs = useMemo(
    () =>
      organizations.filter(
        (o) => o.active && (o.type === 'pathology_lab' || o.type === 'clinic'),
      ),
    [organizations],
  );

  const scopedOrgId = useMemo(
    () => (orgFilter !== 'all' ? orgFilter : undefined),
    [orgFilter],
  );

  useEffect(() => {
    setLoading(true);
    setError(null);

    const unsubOrders = subscribeInvestigationOrders(
      effectiveRole,
      { category: 'lab', targetOrganizationId: scopedOrgId },
      (list) => {
        setOrders(list);
        setLoading(false);
      },
      (err) => {
        setError(err.message || 'Unable to load laboratory requests.');
        setLoading(false);
      },
    );

    const unsubSamples = subscribeLabSamples(
      effectiveRole,
      scopedOrgId,
      (list) => setSamples(list),
      (err) => {
        setError((prev) => prev || err.message || 'Unable to load laboratory samples.');
      },
    );

    const unsubReports = subscribeLabReports(
      effectiveRole,
      { organizationId: scopedOrgId },
      (list) => setReports(list),
      (err) => {
        setError((prev) => prev || err.message || 'Unable to load laboratory reports.');
      },
    );

    fetchMasterCatalogs(effectiveRole)
      .then((res) => setMasterLabTests(res.labTests || []))
      .catch(() => {});

    fetchBills(effectiveRole)
      .then((res) => setBills(res || []))
      .catch(() => setBills([]));

    return () => {
      unsubOrders();
      unsubSamples();
      unsubReports();
    };
  }, [effectiveRole, scopedOrgId]);

  const metrics = useMemo(
    () => computeLabDashboardMetrics(orders, samples, reports, bills),
    [orders, samples, reports, bills],
  );

  const samplesByOrderId = useMemo(() => {
    const map = new Map<string, LabSampleRecord[]>();
    for (const s of samples) {
      const list = map.get(s.orderId) || [];
      list.push(s);
      map.set(s.orderId, list);
    }
    return map;
  }, [samples]);

  const reportsByOrderId = useMemo(() => {
    const map = new Map<string, LabReportRecord>();
    for (const r of reports) {
      if (!map.has(r.orderId)) {
        map.set(r.orderId, r);
      }
    }
    return map;
  }, [reports]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      const rpt = reportsByOrderId.get(order.id);
      if (statusFilter === 'active') {
        if (['published', 'synced', 'reviewed', 'cancelled'].includes(order.status)) return false;
        if (
          !canVerifyReports &&
          (order.status === 'pending_verification' || rpt?.status === 'pending_verification')
        ) {
          return false;
        }
      } else if (statusFilter === 'pending_collection') {
        if (
          !['ordered', 'accepted', 'scheduled', 'recollection_required'].includes(order.status)
        ) {
          return false;
        }
      } else if (statusFilter === 'in_progress') {
        if (!['processing', 'draft_report'].includes(order.status)) return false;
      } else if (statusFilter === 'pending_verification') {
        if (
          order.status !== 'pending_verification' &&
          rpt?.status !== 'pending_verification'
        ) {
          return false;
        }
      } else if (statusFilter === 'completed') {
        if (!['published', 'synced', 'reviewed'].includes(order.status)) return false;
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
  }, [orders, reportsByOrderId, search, statusFilter, canVerifyReports]);

  const filteredSamples = useMemo(() => {
    const q = search.trim().toLowerCase();
    return samples.filter((s) => {
      if (!q) return true;
      return (
        s.sampleCode.toLowerCase().includes(q) ||
        s.orderNumber.toLowerCase().includes(q) ||
        s.patientName.toLowerCase().includes(q) ||
        s.patientUhid.toLowerCase().includes(q) ||
        s.sampleType.toLowerCase().includes(q)
      );
    });
  }, [samples, search]);

  const resultEntryQueue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (['cancelled'].includes(o.status)) return false;
      const rpt = reportsByOrderId.get(o.id);
      if (
        rpt &&
        ['pending_verification', 'verified', 'published'].includes(rpt.status)
      ) {
        return false;
      }
      const needsWork =
        ['sample_collected', 'sample_received', 'processing', 'draft_report'].includes(o.status) ||
        rpt?.status === 'draft' ||
        rpt?.status === 'rejected';
      if (!needsWork) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.patientName.toLowerCase().includes(q) ||
        o.patientUhid.toLowerCase().includes(q)
      );
    });
  }, [orders, reportsByOrderId, search]);

  const reportStatusCounts = useMemo(() => {
    return {
      all: reports.length,
      pending_verification: reports.filter((r) => r.status === 'pending_verification').length,
      published: reports.filter((r) => r.status === 'published' || r.status === 'verified').length,
      rejected: reports.filter((r) => r.status === 'rejected').length,
      draft: reports.filter((r) => r.status === 'draft').length,
    };
  }, [reports]);

  const verificationReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports
      .filter((r) => {
        if (!canVerifyReports && r.status === 'pending_verification') {
          return false;
        }
        if (verifyStatusFilter === 'published') {
          if (r.status !== 'published' && r.status !== 'verified') return false;
        } else if (verifyStatusFilter !== 'all' && r.status !== verifyStatusFilter) {
          return false;
        }
        if (!q) return true;
        return (
          r.reportNumber.toLowerCase().includes(q) ||
          r.orderNumber.toLowerCase().includes(q) ||
          r.patientName.toLowerCase().includes(q) ||
          r.patientUhid.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        // Pending verification first, critical alerts prioritized
        const aPending = a.status === 'pending_verification' ? 1 : 0;
        const bPending = b.status === 'pending_verification' ? 1 : 0;
        if (aPending !== bPending) return bPending - aPending;
        if (aPending && a.hasCriticalValues !== b.hasCriticalValues) {
          return Number(b.hasCriticalValues) - Number(a.hasCriticalValues);
        }
        return (b.createdAt?.toMillis() ?? Date.now()) - (a.createdAt?.toMillis() ?? Date.now());
      });
  }, [reports, search, verifyStatusFilter, canVerifyReports]);

  const unfiledPendingVerificationOrders = useMemo(() => {
    if (!canVerifyReports) return [];
    const reportOrderIds = new Set(reports.map((r) => r.orderId));
    return orders.filter(
      (o) => o.status === 'pending_verification' && !reportOrderIds.has(o.id),
    );
  }, [orders, reports, canVerifyReports]);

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
          name: staffProfile?.displayName || user.displayName || 'Lab Staff',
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
      notify(`Order ${order.orderNumber} updated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update order status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleQuickSampleReceive = async (sample: LabSampleRecord) => {
    const linkedOrder = orders.find((o) => o.id === sample.orderId);
    setUpdatingId(sample.id);
    try {
      await transitionLabSample(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Lab Technician',
          role: effectiveRole,
        },
        sample,
        linkedOrder,
        sample.status === 'collected' ? 'received' : 'accepted',
        sample.status === 'collected' ? 'Received at laboratory desk' : 'Specimen QC accepted',
      );
      notify(`Specimen ${sample.sampleCode} updated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update specimen.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleQuickDownloadReportPdf = async (rpt: LabReportRecord) => {
    const smp = samples.find((s) => s.id === rpt.sampleId) || null;
    const org = organizations.find((o) => o.id === rpt.organizationId) || null;
    await downloadLabReportPdf({
      report: rpt,
      sample: smp,
      organization: org,
      clinicSettings,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-teal-700" />
            <h1 className="text-xl font-semibold text-slate-900 font-display">
              Laboratory Management Portal
            </h1>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Sample barcodes &amp; QR tracking, age/gender calibrated result entry, critical threshold alerts, and Pathologist digital verification.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {relevantOrgs.length > 1 && (
            <select
              value={orgFilter}
              onChange={(e) => setOrgFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="all">All Pathology Labs</option>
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
              className="px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
            >
              New Lab Order
            </button>
          )}
        </div>
      </div>

      {/* 10-Metric Laboratory Dashboard Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab('queue');
            setStatusFilter('all');
          }}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-xl p-3.5 transition-colors"
        >
          <div className="text-[11px] text-slate-500">Total Requests</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {metrics.totalRequests}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('queue');
            setStatusFilter('ordered');
          }}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-xl p-3.5 transition-colors"
        >
          <div className="text-[11px] text-slate-500">New Requests</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-blue-700 mt-1">
            {metrics.newRequests}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('queue');
            setStatusFilter('pending_collection');
          }}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-xl p-3.5 transition-colors"
        >
          <div className="text-[11px] text-slate-500">Pending Collection</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-amber-700 mt-1">
            {metrics.pendingSampleCollection}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('samples')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-xl p-3.5 transition-colors"
        >
          <div className="text-[11px] text-slate-500">Samples Collected</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-cyan-700 mt-1">
            {metrics.samplesCollected}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('results')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-xl p-3.5 transition-colors"
        >
          <div className="text-[11px] text-slate-500">Tests In Progress</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-teal-700 mt-1">
            {metrics.testsInProgress}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (canVerifyReports) {
              setActiveTab('verification');
              setVerifyStatusFilter('pending_verification');
            } else {
              setActiveTab('queue');
              setStatusFilter('pending_verification');
            }
          }}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-xl p-3.5 transition-colors"
        >
          <div className="text-[11px] text-slate-500">Awaiting Verification</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-orange-700 mt-1">
            {metrics.awaitingVerification}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('verification');
            setVerifyStatusFilter('published');
          }}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-xl p-3.5 transition-colors"
        >
          <div className="text-[11px] text-slate-500">Completed Reports</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
            {metrics.completedReports}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('verification');
            setVerifyStatusFilter('all');
          }}
          className={`text-left bg-white border rounded-xl p-3.5 transition-colors ${
            metrics.criticalResults > 0
              ? 'border-rose-300 bg-rose-50/40'
              : 'border-slate-200 hover:border-teal-300'
          }`}
        >
          <div className="text-[11px] text-slate-500">Critical Results</div>
          <div
            className={`text-xl font-semibold font-mono tabular-nums mt-1 ${
              metrics.criticalResults > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {metrics.criticalResults}
          </div>
        </button>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Pending Payments</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {metrics.pendingPaymentsCount}
          </div>
          {metrics.pendingPaymentsAmount > 0 && (
            <div className="text-[11px] font-mono tabular-nums text-amber-700 mt-0.5">
              Due: ₹{metrics.pendingPaymentsAmount.toFixed(0)}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Avg. Turnaround Time</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {metrics.avgTurnaroundHours !== null ? `${metrics.avgTurnaroundHours}h` : '—'}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Portal Tabs + Global Search */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'queue', label: `Requests Queue (${orders.length})` },
              { id: 'samples', label: `Samples & Barcodes (${samples.length})` },
              { id: 'results', label: `Result Entry (${resultEntryQueue.length})` },
              {
                id: 'verification',
                label: canVerifyReports
                  ? `Verification & Reports (${verificationReports.length})`
                  : `Published & Returned (${verificationReports.length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order ID, sample ID, patient name, UHID, or test..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
          />
        </div>
      </div>

      {/* TAB 1: Requests & Workflow Queue */}
      {activeTab === 'queue' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'active', label: 'Active Queue' },
              { id: 'ordered', label: 'New Ordered' },
              { id: 'pending_collection', label: 'Pending Collection' },
              { id: 'in_progress', label: 'In Progress' },
              { id: 'pending_verification', label: 'Awaiting Verification' },
              { id: 'completed', label: 'Completed' },
              { id: 'all', label: 'All' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  statusFilter === tab.id
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Listening for incoming laboratory orders...
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <div className="text-sm font-medium text-slate-700">
                No laboratory requests match this filter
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
              const labItems = order.items.filter((i) => i.investigationType === 'lab');
              const orderSamples = samplesByOrderId.get(order.id) || [];
              const activeSample = orderSamples.find(
                (s) => s.status !== 'rejected' && s.status !== 'recollection_requested',
              );
              const linkedReport = reportsByOrderId.get(order.id);
              const nextStatuses = getAllowedNextStatuses(
                order.status,
                effectiveRole,
                order.category,
              );

              return (
                <div
                  key={order.id}
                  className={`bg-white border rounded-xl p-4 space-y-3 ${
                    order.priority === 'emergency' || linkedReport?.hasCriticalValues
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
                        {activeSample && (
                          <span className="font-mono text-[11px] text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                            Sample: {activeSample.sampleCode}
                          </span>
                        )}
                        {linkedReport?.hasCriticalValues && (
                          <span className="text-[11px] font-semibold text-rose-800 bg-rose-100 border border-rose-300 px-2 py-0.5 rounded">
                            CRITICAL RESULT
                          </span>
                        )}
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
                        <span className="inline-flex items-center gap-1 text-slate-500 font-mono tabular-nums">
                          <Clock className="w-3.5 h-3.5" />
                          {order.orderDate} · Due {order.expectedCompletionDate}
                        </span>
                      </div>
                    </div>

                    {/* Direct Lab Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSampleModalOrder(order)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap"
                      >
                        <Barcode className="w-3.5 h-3.5 text-teal-700" />
                        {activeSample ? 'Manage Sample' : 'Collect Sample'}
                      </button>

                      {!['pending_verification', 'verified', 'published', 'synced', 'reviewed', 'cancelled'].includes(
                        order.status,
                      ) &&
                        !['pending_verification', 'verified', 'published'].includes(
                          linkedReport?.status || '',
                        ) && (
                        <button
                          type="button"
                          onClick={() => setResultModalOrder(order)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg whitespace-nowrap"
                        >
                          <TestTube2 className="w-3.5 h-3.5" />
                          {linkedReport ? 'Edit Results' : 'Enter Results'}
                        </button>
                      )}

                      {linkedReport &&
                        (linkedReport.status === 'pending_verification' && !canVerifyReports ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border text-orange-800 bg-orange-50 border-orange-200 whitespace-nowrap">
                            <Clock className="w-3.5 h-3.5" />
                            Submitted to Pathologist
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setVerifyModalReport(linkedReport)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                              linkedReport.status === 'pending_verification' && canVerifyReports
                                ? 'text-white bg-teal-700 hover:bg-teal-800 border-teal-700'
                                : 'text-slate-700 bg-white hover:bg-slate-50 border-slate-200'
                            }`}
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            {linkedReport.status === 'published'
                              ? 'View / PDF Report'
                              : canVerifyReports
                                ? 'Verify & Sign'
                                : 'View Report'}
                          </button>
                        ))}
                    </div>
                  </div>

                  {/* Ordered Lab Tests */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                    {(labItems.length > 0 ? labItems : order.items).map((item) => (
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
                        </div>
                      </div>
                    ))}
                  </div>

                  {(order.clinicalIndication || order.relevantHistory || order.specialInstructions) && (
                    <div className="text-xs text-slate-600 bg-slate-50/70 border border-slate-200/70 rounded-lg px-3 py-2 flex flex-wrap gap-x-5 gap-y-1">
                      {order.clinicalIndication && (
                        <span>
                          <strong className="text-slate-700">Indication:</strong>{' '}
                          {order.clinicalIndication}
                        </span>
                      )}
                      {order.relevantHistory && (
                        <span>
                          <strong className="text-slate-700">History:</strong> {order.relevantHistory}
                        </span>
                      )}
                      {order.specialInstructions && (
                        <span>
                          <strong className="text-slate-700">Notes:</strong>{' '}
                          {order.specialInstructions}
                        </span>
                      )}
                    </div>
                  )}

                  {nextStatuses.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                      <input
                        type="text"
                        value={noteByOrder[order.id] || ''}
                        onChange={(e) =>
                          setNoteByOrder((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        placeholder="Optional stage note..."
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        {nextStatuses
                          .filter(
                            (s) =>
                              s !== 'verified' &&
                              s !== 'published' &&
                              s !== 'pending_verification',
                          )
                          .map((nextSt) => {
                            const meta = INVESTIGATION_STATUS_META[nextSt];
                            const isDestructive =
                              nextSt === 'cancelled' || nextSt === 'recollection_required';
                            return (
                              <button
                                key={nextSt}
                                type="button"
                                disabled={updatingId === order.id}
                                onClick={() => void handleTransition(order, nextSt)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap disabled:opacity-50 ${
                                  isDestructive
                                    ? 'text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200'
                                    : 'text-slate-700 bg-white hover:bg-slate-50 border-slate-200'
                                }`}
                              >
                                {nextSt === 'recollection_required' ? (
                                  <RefreshCw className="w-3 h-3" />
                                ) : (
                                  <ArrowRight className="w-3 h-3" />
                                )}
                                {meta?.shortLabel || nextSt}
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
      )}

      {/* TAB 2: Sample Management & Barcodes */}
      {activeTab === 'samples' && (
        <div className="space-y-3">
          {filteredSamples.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <div className="text-sm font-medium text-slate-700">No laboratory specimens logged yet</div>
              <div className="text-xs text-slate-500">
                Click <strong>Collect Sample</strong> on any request in the queue to generate unique barcodes, QR labels, and custody logs.
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-3 px-4 font-medium">Sample ID</th>
                      <th className="py-3 px-4 font-medium">Patient &amp; Order</th>
                      <th className="py-3 px-4 font-medium">Specimen &amp; Tests</th>
                      <th className="py-3 px-4 font-medium">Collected</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSamples.map((smp) => {
                      const linkedOrder = orders.find((o) => o.id === smp.orderId);
                      const isExpanded = expandedSampleId === smp.id;
                      return (
                        <React.Fragment key={smp.id}>
                          <tr className="hover:bg-slate-50/70">
                            <td className="py-3 px-4">
                              <div className="font-mono font-semibold text-slate-900">
                                {smp.sampleCode}
                              </div>
                              {smp.parentSampleId && (
                                <div className="text-[10px] text-amber-700">Recollection</div>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900">{smp.patientName}</div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {smp.patientUhid} · {smp.orderNumber}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-800">{smp.sampleType}</div>
                              <div className="text-[11px] text-slate-500 truncate max-w-[240px]">
                                {smp.testNames.join(', ')}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                              <div>{smp.collectedAt ? smp.collectedAt.slice(0, 16).replace('T', ' ') : '—'}</div>
                              <div className="text-[11px] text-slate-400 font-sans">
                                {smp.collectedByName}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium capitalize ${
                                  smp.status === 'rejected' || smp.status === 'recollection_requested'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : smp.status === 'completed'
                                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                      : 'bg-slate-100 text-slate-800'
                                }`}
                              >
                                {smp.status.replace(/_/g, ' ')}
                              </span>
                              {smp.rejectionReason && (
                                <div className="text-[10px] text-rose-600 mt-0.5 max-w-[160px] truncate">
                                  {smp.rejectionReason}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSampleId(isExpanded ? null : smp.id)
                                  }
                                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
                                >
                                  {isExpanded ? 'Hide Code' : 'Barcode / QR'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void downloadSampleLabelPdf(smp)}
                                  className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
                                >
                                  Label PDF
                                </button>
                                {(smp.status === 'collected' || smp.status === 'received') && (
                                  <button
                                    type="button"
                                    disabled={updatingId === smp.id}
                                    onClick={() => void handleQuickSampleReceive(smp)}
                                    className="px-2.5 py-1 text-[11px] font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md whitespace-nowrap"
                                  >
                                    {smp.status === 'collected' ? 'Receive' : 'Accept'}
                                  </button>
                                )}
                                {linkedOrder && (
                                  <button
                                    type="button"
                                    onClick={() => setSampleModalOrder(linkedOrder)}
                                    className="px-2.5 py-1 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md whitespace-nowrap"
                                  >
                                    Custody
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr>
                              <td colSpan={6} className="p-3 bg-slate-50/70">
                                <SampleBarcodePreview sample={smp} />
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Result Entry Queue */}
      {activeTab === 'results' && (
        <div className="space-y-3">
          {resultEntryQueue.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <div className="text-sm font-medium text-slate-700">
                No pending specimen result entries right now
              </div>
              <div className="text-xs text-slate-500">
                Orders move here automatically once specimens are collected/received, or when a Pathologist returns a report for revision.
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {resultEntryQueue.map((order) => {
                const orderSamples = samplesByOrderId.get(order.id) || [];
                const activeSample = orderSamples.find(
                  (s) => s.status !== 'rejected' && s.status !== 'recollection_requested',
                );
                const rpt = reportsByOrderId.get(order.id);
                return (
                  <div
                    key={order.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {order.orderNumber}
                        </span>
                        <span className="text-[11px] font-medium text-teal-800 bg-teal-50 px-2 py-0.5 rounded">
                          {rpt?.status === 'rejected'
                            ? 'Returned by Pathologist'
                            : rpt?.status === 'draft'
                              ? 'Draft Saved'
                              : 'Ready for Result Entry'}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        {order.patientName} · {order.patientAge}y {order.patientGender}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        {order.patientUhid}
                        {activeSample ? ` · Sample ${activeSample.sampleCode}` : ''}
                      </div>
                      <div className="text-xs text-slate-700 pt-1">
                        {order.items
                          .filter((i) => i.investigationType === 'lab')
                          .map((i) => i.name)
                          .join(', ')}
                      </div>
                      {rpt?.status === 'rejected' && rpt.pathologistRemarks && (
                        <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded p-2">
                          Pathologist Note: {rpt.pathologistRemarks}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setResultModalOrder(order)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                      >
                        <TestTube2 className="w-3.5 h-3.5" />
                        {rpt ? 'Resume / Submit Results' : 'Enter Parameter Results'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Pathologist Verification & Completed Reports */}
      {activeTab === 'verification' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(canVerifyReports
              ? ([
                  {
                    id: 'pending_verification',
                    label: `Awaiting Verification (${reportStatusCounts.pending_verification})`,
                  },
                  { id: 'all', label: `All Reports (${reportStatusCounts.all})` },
                  { id: 'published', label: `Published (${reportStatusCounts.published})` },
                  { id: 'rejected', label: `Returned (${reportStatusCounts.rejected})` },
                  { id: 'draft', label: `Drafts (${reportStatusCounts.draft})` },
                ] as const)
              : ([
                  { id: 'published', label: `Published (${reportStatusCounts.published})` },
                  { id: 'rejected', label: `Returned (${reportStatusCounts.rejected})` },
                  { id: 'draft', label: `Drafts (${reportStatusCounts.draft})` },
                  {
                    id: 'all',
                    label: `All (${reportStatusCounts.published + reportStatusCounts.rejected + reportStatusCounts.draft})`,
                  },
                ] as const)
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setVerifyStatusFilter(pill.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  verifyStatusFilter === pill.id
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {canVerifyReports && unfiledPendingVerificationOrders.length > 0 && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-2 text-xs">
              <div className="font-semibold text-amber-900">
                {unfiledPendingVerificationOrders.length} order(s) marked Awaiting Verification without parameter results yet
              </div>
              <div className="flex flex-wrap gap-2">
                {unfiledPendingVerificationOrders.map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setResultModalOrder(ord)}
                    className="px-2.5 py-1 bg-white border border-amber-300 hover:bg-amber-100 rounded-md text-amber-900 font-medium"
                  >
                    {ord.orderNumber} · {ord.patientName} — Enter Results
                  </button>
                ))}
              </div>
            </div>
          )}

          {verificationReports.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <div className="text-sm font-medium text-slate-700">
                {verifyStatusFilter === 'pending_verification'
                  ? 'No laboratory reports awaiting verification right now'
                  : 'No laboratory reports match this filter'}
              </div>
              <div className="text-xs text-slate-500">
                Submitted results from Lab Technicians appear here immediately for Pathologist verification and A4 PDF publication.
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-3 px-4 font-medium">Report &amp; Order</th>
                      <th className="py-3 px-4 font-medium">Patient</th>
                      <th className="py-3 px-4 font-medium">Investigations</th>
                      <th className="py-3 px-4 font-medium">Clinical Flags</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {verificationReports.map((rpt) => {
                      const criticalCount = rpt.results.filter(
                        (r) => r.flag === 'critical_low' || r.flag === 'critical_high',
                      ).length;
                      const abnormalCount = rpt.results.filter((r) => r.flag !== 'normal').length;

                      return (
                        <tr
                          key={rpt.id}
                          className={
                            rpt.hasCriticalValues && rpt.status === 'pending_verification'
                              ? 'bg-rose-50/40'
                              : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="py-3 px-4">
                            <div className="font-mono font-semibold text-slate-900">
                              {rpt.reportNumber}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {rpt.orderNumber}
                              {rpt.sampleCode ? ` · ${rpt.sampleCode}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{rpt.patientName}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {rpt.patientUhid} · {rpt.patientAge}y {rpt.patientGender}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-slate-800 font-medium truncate max-w-[240px]">
                              {rpt.testNames.join(', ')}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Tech: {rpt.technicianName} · Ref: {rpt.referringDoctorName}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            {criticalCount > 0 ? (
                              <span className="inline-block px-2 py-0.5 text-[10px] rounded border whitespace-nowrap font-semibold text-rose-800 bg-rose-100 border-rose-300">
                                {criticalCount} CRITICAL
                              </span>
                            ) : abnormalCount > 0 ? (
                              <span
                                className={`inline-block px-2 py-0.5 text-[10px] rounded border whitespace-nowrap ${LAB_FLAG_META.high.className}`}
                              >
                                {abnormalCount} ABNORMAL
                              </span>
                            ) : (
                              <span
                                className={`inline-block px-2 py-0.5 text-[10px] rounded border whitespace-nowrap ${LAB_FLAG_META.normal.className}`}
                              >
                                ALL NORMAL
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium capitalize ${
                                rpt.status === 'published'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : rpt.status === 'pending_verification'
                                    ? 'bg-orange-50 text-orange-800 border border-orange-200'
                                    : rpt.status === 'rejected'
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {rpt.status.replace(/_/g, ' ')}
                            </span>
                            {rpt.verifiedAt && (
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {rpt.pathologistName}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setVerifyModalReport(rpt)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border whitespace-nowrap ${
                                  rpt.status === 'pending_verification' && canVerifyReports
                                    ? 'text-white bg-teal-700 hover:bg-teal-800 border-teal-700'
                                    : 'text-slate-700 bg-white hover:bg-slate-50 border-slate-200'
                                }`}
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                {rpt.status === 'published'
                                  ? 'Inspect'
                                  : canVerifyReports
                                    ? 'Verify & Sign'
                                    : 'Review'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleQuickDownloadReportPdf(rpt)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-md whitespace-nowrap"
                                title="Download A4 PDF Report"
                              >
                                <Download className="w-3 h-3 text-teal-700" />
                                PDF
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sample Management Modal */}
      <LabSampleManagerModal
        open={Boolean(sampleModalOrder)}
        order={sampleModalOrder}
        existingSamples={sampleModalOrder ? samplesByOrderId.get(sampleModalOrder.id) || [] : []}
        masterLabTests={masterLabTests}
        onClose={() => setSampleModalOrder(null)}
        onUpdated={() => {
          notify('Specimen record & barcode custody updated.');
        }}
      />

      {/* Dynamic Result Entry Modal */}
      <LabResultEntryModal
        open={Boolean(resultModalOrder)}
        order={resultModalOrder}
        sample={
          resultModalOrder
            ? (samplesByOrderId.get(resultModalOrder.id) || []).find(
                (s) => s.status !== 'rejected' && s.status !== 'recollection_requested',
              ) || null
            : null
        }
        existingReport={resultModalOrder ? reportsByOrderId.get(resultModalOrder.id) || null : null}
        masterLabTests={masterLabTests}
        onClose={() => setResultModalOrder(null)}
        onSaved={(_saved, submitted) => {
          setResultModalOrder(null);
          notify(
            submitted
              ? 'Results submitted to Pathologist verification queue.'
              : 'Draft laboratory results saved.',
          );
          if (submitted && canVerifyReports) {
            setActiveTab('verification');
            setVerifyStatusFilter('pending_verification');
          }
        }}
      />

      {/* Pathologist Verification Modal */}
      <LabVerificationModal
        open={Boolean(verifyModalReport)}
        report={verifyModalReport}
        order={
          verifyModalReport ? orders.find((o) => o.id === verifyModalReport.orderId) || null : null
        }
        sample={
          verifyModalReport
            ? samples.find((s) => s.id === verifyModalReport.sampleId) || null
            : null
        }
        onClose={() => setVerifyModalReport(null)}
        onVerified={(updated) => {
          setVerifyModalReport(updated);
          notify(`Report ${updated.reportNumber} verified & published! A4 PDF is ready.`);
        }}
        onReturned={() => {
          setVerifyModalReport(null);
          notify('Report returned to Lab Technician for review.');
        }}
      />
    </div>
  );
}
