import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../AuthGate';
import { isAdminRole } from '../../lib/rbac';
import {
  fetchAuditLogs,
  fetchBills,
  fetchPatients,
  fetchPrescriptionDispatches,
  fetchPrescriptions,
  getEffectiveBillBalance,
  getEffectiveBillPaid,
  recordAuditLog,
} from '../../lib/clinicService';
import { exportReportToCsv, exportReportToExcel, type ExportColumn } from '../../lib/exportUtils';
import {
  getOffsetIsoDate,
  getTodayIsoDate,
  type AuditLogRecord,
  type BillRecord,
  type PatientRecord,
  type PrescriptionDispatchRecord,
  type PrescriptionRecord,
  type UserRole,
} from '../../types/clinic';

type ReportKey =
  | 'daily-revenue'
  | 'payment-methods'
  | 'daily-registrations'
  | 'monthly-registrations'
  | 'prescription-volume'
  | 'doctor-counts'
  | 'medicine-usage'
  | 'investigation-usage'
  | 'sharing-stats'
  | 'user-activity';

interface ReportDefinition {
  id: ReportKey;
  title: string;
  description: string;
  roles: UserRole[];
}

const REPORT_DEFS: ReportDefinition[] = [
  {
    id: 'daily-revenue',
    title: 'Daily Revenue Report',
    description:
      'Daily gross billing, net collections across UPI/Card/Cash, discounts, refunds issued, and pending receivables.',
    roles: ['admin', 'receptionist'],
  },
  {
    id: 'payment-methods',
    title: 'Revenue by Payment Mode',
    description:
      'Collection and refund totals grouped by UPI, Card, Cash, Insurance, and Bank Transfer.',
    roles: ['admin', 'receptionist'],
  },
  {
    id: 'daily-registrations',
    title: 'Daily Patient Registrations',
    description: 'Aggregate daily patient onboarding counts by date and gender distribution.',
    roles: ['admin', 'receptionist'],
  },
  {
    id: 'monthly-registrations',
    title: 'Monthly Patient Registrations',
    description: 'Month-over-month patient registration totals without patient-identifiable fields.',
    roles: ['admin', 'receptionist'],
  },
  {
    id: 'prescription-volume',
    title: 'Prescription Volume',
    description: 'Finalized versus draft prescription counts grouped by consultation date.',
    roles: ['admin', 'doctor'],
  },
  {
    id: 'doctor-counts',
    title: 'Doctor-wise Prescription Counts',
    description: 'Authorized prescription throughput broken down by prescribing clinician.',
    roles: ['admin'],
  },
  {
    id: 'medicine-usage',
    title: 'Medicine Usage Statistics',
    description: 'Most frequently prescribed formulary medicines across authorized prescriptions.',
    roles: ['admin', 'doctor'],
  },
  {
    id: 'investigation-usage',
    title: 'Investigation Usage Statistics',
    description: 'Aggregated laboratory tests, imaging studies, and outpatient procedures ordered.',
    roles: ['admin', 'doctor'],
  },
  {
    id: 'sharing-stats',
    title: 'Prescription Sharing Statistics',
    description: 'Dispatch status and channel utilization (WhatsApp, SMS, Email, Print).',
    roles: ['admin', 'receptionist', 'doctor'],
  },
  {
    id: 'user-activity',
    title: 'User Activity',
    description: 'Audited system events grouped by staff actor and action type.',
    roles: ['admin'],
  },
];

export function ReportsModule({ refreshKey }: { refreshKey: number }) {
  const { user, effectiveRole, effectiveDoctorId, staffProfile } = useAuth();
  const authorizedReports = useMemo(
    () => REPORT_DEFS.filter((r) => r.roles.includes(effectiveRole)),
    [effectiveRole],
  );

  const [activeReport, setActiveReport] = useState<ReportKey>(
    authorizedReports[0]?.id || 'daily-revenue',
  );
  const [dateFrom, setDateFrom] = useState(getOffsetIsoDate(-30));
  const [dateTo, setDateTo] = useState(getTodayIsoDate());

  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [bills, setBills] = useState<BillRecord[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [dispatches, setDispatches] = useState<PrescriptionDispatchRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authorizedReports.some((r) => r.id === activeReport)) {
      setActiveReport(authorizedReports[0]?.id || 'daily-revenue');
    }
  }, [authorizedReports, activeReport]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [patList, dispList] = await Promise.all([
        fetchPatients(effectiveRole, effectiveDoctorId),
        fetchPrescriptionDispatches(effectiveRole, effectiveDoctorId),
      ]);
      setPatients(patList);
      setDispatches(dispList);

      // Strictly enforce RBAC: Receptionist NEVER queries prescriptions or admin audit logs;
      // Doctor NEVER queries operational bills.
      if (isAdminRole(effectiveRole)) {
        const [rxList, logs, billList] = await Promise.all([
          fetchPrescriptions(effectiveRole),
          fetchAuditLogs(effectiveRole, user.uid),
          fetchBills(effectiveRole),
        ]);
        setPrescriptions(rxList);
        setAuditLogs(logs);
        setBills(billList);
      } else if (effectiveRole === 'doctor') {
        const rxList = await fetchPrescriptions('doctor', effectiveDoctorId);
        setPrescriptions(rxList);
        setAuditLogs([]);
        setBills([]);
      } else {
        const billList = await fetchBills('receptionist');
        setPrescriptions([]);
        setAuditLogs([]);
        setBills(billList);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load reporting data.');
    } finally {
      setLoading(false);
    }
  }, [effectiveRole, effectiveDoctorId, user.uid]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const inRange = useCallback(
    (isoDate: string) => {
      if (!isoDate) return false;
      if (dateFrom && isoDate < dateFrom) return false;
      if (dateTo && isoDate > dateTo) return false;
      return true;
    },
    [dateFrom, dateTo],
  );

  const revenueSummary = useMemo(() => {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    let grossBilled = 0;
    let netCollected = 0;
    let upi = 0;
    let card = 0;
    let cash = 0;
    let refunds = 0;
    let pending = 0;
    let billCount = 0;

    bills
      .filter((b) => b.paymentStatus !== 'draft' && inRange(b.billDate))
      .forEach((b) => {
        const paid = getEffectiveBillPaid(b);
        const bal = getEffectiveBillBalance(b);
        const refAmt = b.paymentStatus === 'refunded' ? b.refundAmount ?? paid : 0;
        const net = Math.max(0, paid - refAmt);
        billCount += 1;
        grossBilled += b.grandTotal || 0;
        netCollected += net;
        refunds += refAmt;
        pending += bal;
        if (b.paymentMethod === 'upi') upi += net;
        else if (b.paymentMethod === 'card') card += net;
        else if (b.paymentMethod === 'cash') cash += net;
      });

    return {
      billCount,
      grossBilled: r2(grossBilled),
      netCollected: r2(netCollected),
      upi: r2(upi),
      card: r2(card),
      cash: r2(cash),
      refunds: r2(refunds),
      pending: r2(pending),
    };
  }, [bills, inRange]);

  // Compute strict PII-minimized rows & columns for the active report
  const reportOutput = useMemo<{
    columns: ExportColumn[];
    rows: Record<string, string | number>[];
    chartKey: string;
    chartLabelKey: string;
    secondaryChartKey?: string;
  }>(() => {
    const r2 = (n: number) => Math.round(n * 100) / 100;
    switch (activeReport) {
      case 'daily-revenue': {
        const map = new Map<
          string,
          {
            bills: number;
            gross: number;
            net: number;
            upi: number;
            card: number;
            cash: number;
            discounts: number;
            refunds: number;
            pending: number;
          }
        >();
        bills
          .filter((b) => b.paymentStatus !== 'draft' && inRange(b.billDate))
          .forEach((b) => {
            const cur = map.get(b.billDate) || {
              bills: 0,
              gross: 0,
              net: 0,
              upi: 0,
              card: 0,
              cash: 0,
              discounts: 0,
              refunds: 0,
              pending: 0,
            };
            const paid = getEffectiveBillPaid(b);
            const bal = getEffectiveBillBalance(b);
            const refAmt = b.paymentStatus === 'refunded' ? b.refundAmount ?? paid : 0;
            const net = Math.max(0, paid - refAmt);
            cur.bills += 1;
            cur.gross += b.grandTotal || 0;
            cur.net += net;
            cur.discounts += b.discountAmount || 0;
            cur.refunds += refAmt;
            cur.pending += bal;
            if (b.paymentMethod === 'upi') cur.upi += net;
            else if (b.paymentMethod === 'card') cur.card += net;
            else if (b.paymentMethod === 'cash') cur.cash += net;
            map.set(b.billDate, cur);
          });

        const rows = Array.from(map.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, v]) => ({
            date,
            billCount: v.bills,
            grossBilled: r2(v.gross),
            netCollected: r2(v.net),
            upiCollected: r2(v.upi),
            cardCollected: r2(v.card),
            cashCollected: r2(v.cash),
            discountsGiven: r2(v.discounts),
            refundsIssued: r2(v.refunds),
            pendingBalance: r2(v.pending),
          }));

        return {
          columns: [
            { key: 'date', label: 'Date', type: 'string' },
            { key: 'billCount', label: 'Invoices', type: 'number' },
            { key: 'grossBilled', label: 'Gross Billed', type: 'number' },
            { key: 'netCollected', label: 'Net Collected', type: 'number' },
            { key: 'upiCollected', label: 'UPI', type: 'number' },
            { key: 'cardCollected', label: 'Card', type: 'number' },
            { key: 'cashCollected', label: 'Cash', type: 'number' },
            { key: 'discountsGiven', label: 'Discounts', type: 'number' },
            { key: 'refundsIssued', label: 'Refunds', type: 'number' },
            { key: 'pendingBalance', label: 'Pending Due', type: 'number' },
          ],
          rows,
          chartLabelKey: 'date',
          chartKey: 'netCollected',
          secondaryChartKey: 'pendingBalance',
        };
      }

      case 'payment-methods': {
        const map = new Map<
          string,
          { count: number; collected: number; refunded: number; pending: number }
        >();
        bills
          .filter((b) => b.paymentStatus !== 'draft' && inRange(b.billDate))
          .forEach((b) => {
            const label = b.paymentMethod.toUpperCase();
            const cur = map.get(label) || { count: 0, collected: 0, refunded: 0, pending: 0 };
            const paid = getEffectiveBillPaid(b);
            const bal = getEffectiveBillBalance(b);
            const refAmt = b.paymentStatus === 'refunded' ? b.refundAmount ?? paid : 0;
            cur.count += 1;
            cur.collected += paid;
            cur.refunded += refAmt;
            cur.pending += bal;
            map.set(label, cur);
          });
        const rows = Array.from(map.entries())
          .sort(([, a], [, b]) => b.collected - a.collected)
          .map(([method, v]) => ({
            paymentMethod: method,
            invoiceCount: v.count,
            grossCollected: r2(v.collected),
            refundsIssued: r2(v.refunded),
            netRevenue: r2(Math.max(0, v.collected - v.refunded)),
            pendingDue: r2(v.pending),
          }));
        return {
          columns: [
            { key: 'paymentMethod', label: 'Payment Mode', type: 'string' },
            { key: 'invoiceCount', label: 'Invoices', type: 'number' },
            { key: 'grossCollected', label: 'Collected', type: 'number' },
            { key: 'refundsIssued', label: 'Refunded', type: 'number' },
            { key: 'netRevenue', label: 'Net Revenue', type: 'number' },
            { key: 'pendingDue', label: 'Pending Due', type: 'number' },
          ],
          rows,
          chartLabelKey: 'paymentMethod',
          chartKey: 'netRevenue',
          secondaryChartKey: 'pendingDue',
        };
      }

      case 'daily-registrations': {
        const map = new Map<string, { total: number; female: number; male: number; other: number }>();
        patients
          .filter((p) => inRange(p.registrationDate))
          .forEach((p) => {
            const cur = map.get(p.registrationDate) || { total: 0, female: 0, male: 0, other: 0 };
            cur.total += 1;
            if (p.gender === 'Female') cur.female += 1;
            else if (p.gender === 'Male') cur.male += 1;
            else cur.other += 1;
            map.set(p.registrationDate, cur);
          });
        const rows = Array.from(map.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, v]) => ({
            date,
            totalRegistrations: v.total,
            femaleCount: v.female,
            maleCount: v.male,
            otherCount: v.other,
          }));
        return {
          columns: [
            { key: 'date', label: 'Registration Date', type: 'string' },
            { key: 'totalRegistrations', label: 'Total Registrations', type: 'number' },
            { key: 'femaleCount', label: 'Female', type: 'number' },
            { key: 'maleCount', label: 'Male', type: 'number' },
            { key: 'otherCount', label: 'Other', type: 'number' },
          ],
          rows,
          chartLabelKey: 'date',
          chartKey: 'totalRegistrations',
        };
      }

      case 'monthly-registrations': {
        const map = new Map<string, { total: number; active: number }>();
        patients
          .filter((p) => inRange(p.registrationDate))
          .forEach((p) => {
            const month = p.registrationDate.slice(0, 7);
            const cur = map.get(month) || { total: 0, active: 0 };
            cur.total += 1;
            if (p.status === 'active') cur.active += 1;
            map.set(month, cur);
          });
        const rows = Array.from(map.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([month, v]) => ({
            month,
            totalRegistrations: v.total,
            activePatients: v.active,
          }));
        return {
          columns: [
            { key: 'month', label: 'Month (YYYY-MM)', type: 'string' },
            { key: 'totalRegistrations', label: 'Total Registrations', type: 'number' },
            { key: 'activePatients', label: 'Active Patients', type: 'number' },
          ],
          rows,
          chartLabelKey: 'month',
          chartKey: 'totalRegistrations',
        };
      }

      case 'prescription-volume': {
        const map = new Map<string, { total: number; finalized: number; draft: number }>();
        prescriptions
          .filter((rx) => inRange(rx.visitDate))
          .forEach((rx) => {
            const cur = map.get(rx.visitDate) || { total: 0, finalized: 0, draft: 0 };
            cur.total += 1;
            if (rx.status === 'finalized') cur.finalized += 1;
            else cur.draft += 1;
            map.set(rx.visitDate, cur);
          });
        const rows = Array.from(map.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, v]) => ({
            date,
            totalPrescriptions: v.total,
            finalizedCount: v.finalized,
            draftCount: v.draft,
          }));
        return {
          columns: [
            { key: 'date', label: 'Visit Date', type: 'string' },
            { key: 'totalPrescriptions', label: 'Total Prescriptions', type: 'number' },
            { key: 'finalizedCount', label: 'Finalized', type: 'number' },
            { key: 'draftCount', label: 'Drafts', type: 'number' },
          ],
          rows,
          chartLabelKey: 'date',
          chartKey: 'finalizedCount',
          secondaryChartKey: 'draftCount',
        };
      }

      case 'doctor-counts': {
        const map = new Map<string, { total: number; finalized: number; draft: number }>();
        prescriptions
          .filter((rx) => inRange(rx.visitDate))
          .forEach((rx) => {
            const cur = map.get(rx.doctorName) || { total: 0, finalized: 0, draft: 0 };
            cur.total += 1;
            if (rx.status === 'finalized') cur.finalized += 1;
            else cur.draft += 1;
            map.set(rx.doctorName, cur);
          });
        const rows = Array.from(map.entries())
          .sort(([, a], [, b]) => b.total - a.total)
          .map(([doctorName, v]) => ({
            doctorName,
            totalPrescriptions: v.total,
            finalizedCount: v.finalized,
            draftCount: v.draft,
          }));
        return {
          columns: [
            { key: 'doctorName', label: 'Doctor', type: 'string' },
            { key: 'totalPrescriptions', label: 'Total Prescriptions', type: 'number' },
            { key: 'finalizedCount', label: 'Finalized', type: 'number' },
            { key: 'draftCount', label: 'Drafts', type: 'number' },
          ],
          rows,
          chartLabelKey: 'doctorName',
          chartKey: 'totalPrescriptions',
        };
      }

      case 'medicine-usage': {
        const map = new Map<string, number>();
        prescriptions
          .filter((rx) => inRange(rx.visitDate))
          .forEach((rx) => {
            rx.medicines.forEach((m) => {
              map.set(m.name, (map.get(m.name) || 0) + 1);
            });
          });
        const totalMentions = Array.from(map.values()).reduce((sum, n) => sum + n, 0) || 1;
        const rows = Array.from(map.entries())
          .sort(([, a], [, b]) => b - a)
          .map(([medicineName, count]) => ({
            medicineName,
            prescriptionCount: count,
            sharePercent: Number(((count / totalMentions) * 100).toFixed(1)),
          }));
        return {
          columns: [
            { key: 'medicineName', label: 'Medicine Name', type: 'string' },
            { key: 'prescriptionCount', label: 'Times Prescribed', type: 'number' },
            { key: 'sharePercent', label: 'Share (%)', type: 'number' },
          ],
          rows,
          chartLabelKey: 'medicineName',
          chartKey: 'prescriptionCount',
        };
      }

      case 'investigation-usage': {
        const map = new Map<string, { category: string; count: number }>();
        const add = (name: string, category: string) => {
          const key = `${category}::${name}`;
          const cur = map.get(key) || { category, count: 0 };
          cur.count += 1;
          map.set(key, cur);
        };
        prescriptions
          .filter((rx) => inRange(rx.visitDate))
          .forEach((rx) => {
            rx.labTests.forEach((t) => add(t, 'Laboratory'));
            rx.imagingTests.forEach((t) => add(t, 'Imaging'));
            rx.procedures.forEach((t) => add(t, 'Procedure'));
          });
        const rows = Array.from(map.entries())
          .sort(([, a], [, b]) => b.count - a.count)
          .map(([key, v]) => ({
            investigationName: key.split('::')[1] || key,
            category: v.category,
            orderCount: v.count,
          }));
        return {
          columns: [
            { key: 'investigationName', label: 'Investigation / Procedure', type: 'string' },
            { key: 'category', label: 'Category', type: 'string' },
            { key: 'orderCount', label: 'Orders', type: 'number' },
          ],
          rows,
          chartLabelKey: 'investigationName',
          chartKey: 'orderCount',
        };
      }

      case 'sharing-stats': {
        const map = new Map<string, { total: number; sharedOrDelivered: number; pendingOrReady: number; totalShares: number }>();
        dispatches
          .filter((d) => inRange(d.visitDate))
          .forEach((d) => {
            const label = d.channel === 'none' ? 'Unshared' : d.channel.toUpperCase();
            const cur = map.get(label) || { total: 0, sharedOrDelivered: 0, pendingOrReady: 0, totalShares: 0 };
            cur.total += 1;
            if (d.dispatchStatus === 'shared' || d.dispatchStatus === 'delivered') cur.sharedOrDelivered += 1;
            else cur.pendingOrReady += 1;
            cur.totalShares += d.sharedCount || 0;
            map.set(label, cur);
          });
        const rows = Array.from(map.entries())
          .sort(([, a], [, b]) => b.total - a.total)
          .map(([channel, v]) => ({
            channel,
            dispatchRecords: v.total,
            completedDispatches: v.sharedOrDelivered,
            awaitingDispatch: v.pendingOrReady,
            totalSendEvents: v.totalShares,
          }));
        return {
          columns: [
            { key: 'channel', label: 'Channel', type: 'string' },
            { key: 'dispatchRecords', label: 'Dispatch Records', type: 'number' },
            { key: 'completedDispatches', label: 'Shared / Delivered', type: 'number' },
            { key: 'awaitingDispatch', label: 'Pending / Ready', type: 'number' },
            { key: 'totalSendEvents', label: 'Total Send Events', type: 'number' },
          ],
          rows,
          chartLabelKey: 'channel',
          chartKey: 'dispatchRecords',
        };
      }

      case 'user-activity': {
        const map = new Map<string, { role: string; totalEvents: number; actions: Set<string> }>();
        auditLogs
          .filter((l) => inRange(l.eventDate))
          .forEach((l) => {
            const cur = map.get(l.actorName) || { role: l.actorRole, totalEvents: 0, actions: new Set<string>() };
            cur.totalEvents += 1;
            cur.actions.add(l.action);
            map.set(l.actorName, cur);
          });
        const rows = Array.from(map.entries())
          .sort(([, a], [, b]) => b.totalEvents - a.totalEvents)
          .map(([actorName, v]) => ({
            actorName,
            actorRole: v.role,
            eventCount: v.totalEvents,
            distinctActions: v.actions.size,
          }));
        return {
          columns: [
            { key: 'actorName', label: 'Staff Member', type: 'string' },
            { key: 'actorRole', label: 'Role', type: 'string' },
            { key: 'eventCount', label: 'Audited Events', type: 'number' },
            { key: 'distinctActions', label: 'Action Types', type: 'number' },
          ],
          rows,
          chartLabelKey: 'actorName',
          chartKey: 'eventCount',
        };
      }
    }
  }, [activeReport, patients, bills, prescriptions, dispatches, auditLogs, inRange]);

  const currentDef = authorizedReports.find((r) => r.id === activeReport) || authorizedReports[0];

  const handleExport = async (format: 'csv' | 'excel') => {
    if (!currentDef || reportOutput.rows.length === 0) return;
    if (format === 'csv') {
      exportReportToCsv(currentDef.title, reportOutput.columns, reportOutput.rows);
    } else {
      exportReportToExcel(currentDef.title, reportOutput.columns, reportOutput.rows);
    }
    try {
      await recordAuditLog({
        actorId: user.uid,
        actorName: staffProfile?.displayName || user.displayName || 'Staff',
        actorRole: effectiveRole,
        action: format === 'csv' ? 'REPORT_EXPORTED_CSV' : 'REPORT_EXPORTED_EXCEL',
        resourceType: 'reports',
        resourceId: currentDef.id,
        summary: `Exported ${currentDef.title} (${dateFrom || 'all'} to ${dateTo || 'all'}, ${reportOutput.rows.length} rows)`,
      });
    } catch {
      // Non-blocking audit notification after successful client file download
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Authorized Clinical & Operational Reports
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time database aggregations filtered by date range with PII-minimized CSV and Excel export.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg self-start sm:self-auto whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Query
        </button>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Report Selector Tabs (Strictly Authorized Reports Only) */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-slate-200/60 rounded-xl">
        {authorizedReports.map((rep) => (
          <button
            key={rep.id}
            type="button"
            onClick={() => setActiveReport(rep.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              activeReport === rep.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {rep.title}
          </button>
        ))}
      </div>

      {/* Filters & Export Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{currentDef?.title}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{currentDef?.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={reportOutput.rows.length === 0}
              onClick={() => void handleExport('csv')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              disabled={reportOutput.rows.length === 0}
              onClick={() => void handleExport('excel')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-lg whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export Excel
            </button>
          </div>
        </div>

        {/* Date Filter Controls */}
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="rep-from" className="block text-xs font-medium text-slate-600 mb-1">
              From Date
            </label>
            <input
              id="rep-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            />
          </div>
          <div>
            <label htmlFor="rep-to" className="block text-xs font-medium text-slate-600 mb-1">
              To Date
            </label>
            <input
              id="rep-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
            />
          </div>
          <div className="flex items-center gap-1.5 ml-auto">
            {[
              { label: 'Last 7d', from: getOffsetIsoDate(-7), to: getTodayIsoDate() },
              { label: 'Last 30d', from: getOffsetIsoDate(-30), to: getTodayIsoDate() },
              { label: 'Last 90d', from: getOffsetIsoDate(-90), to: getTodayIsoDate() },
              { label: 'All Time', from: '', to: '' },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setDateFrom(preset.from);
                  setDateTo(preset.to);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {(activeReport === 'daily-revenue' || activeReport === 'payment-methods') && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] font-medium text-slate-500">Net Collected</div>
              <div className="text-lg font-bold font-mono tabular-nums text-teal-800 mt-0.5">
                ₹{revenueSummary.netCollected.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {revenueSummary.billCount} finalized invoices
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] font-medium text-slate-500">UPI / Card / Cash</div>
              <div className="text-xs font-mono tabular-nums text-slate-800 mt-1 space-y-0.5">
                <div>UPI: ₹{revenueSummary.upi.toLocaleString('en-IN')}</div>
                <div>
                  Card: ₹{revenueSummary.card.toLocaleString('en-IN')} · Cash: ₹
                  {revenueSummary.cash.toLocaleString('en-IN')}
                </div>
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] font-medium text-slate-500">Gross Billed</div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                ₹{revenueSummary.grossBilled.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] font-medium text-amber-700">Pending Receivables</div>
              <div className="text-lg font-bold font-mono tabular-nums text-amber-700 mt-0.5">
                ₹{revenueSummary.pending.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="text-[11px] font-medium text-rose-700">Refunds Issued</div>
              <div className="text-lg font-bold font-mono tabular-nums text-rose-700 mt-0.5">
                ₹{revenueSummary.refunds.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>
        )}

        {/* Chart Area */}
        {loading ? (
          <div className="h-64 bg-slate-100 rounded-lg animate-pulse" />
        ) : reportOutput.rows.length === 0 ? (
          <div className="h-48 flex items-center justify-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
            No authorized records found in the selected date window.
          </div>
        ) : (
          <div className="h-72 pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={reportOutput.rows.slice(0, 12)} margin={{ top: 8, right: 16, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey={reportOutput.chartLabelKey}
                  tick={{ fontSize: 11, fill: '#475569' }}
                  interval={0}
                  angle={reportOutput.rows.length > 6 ? -18 : 0}
                  textAnchor={reportOutput.rows.length > 6 ? 'end' : 'middle'}
                  height={48}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                    boxShadow: 'none',
                  }}
                />
                <Bar dataKey={reportOutput.chartKey} fill="#0F766E" radius={[4, 4, 0, 0]} maxBarSize={44} />
                {reportOutput.secondaryChartKey && (
                  <Bar
                    dataKey={reportOutput.secondaryChartKey}
                    fill="#D97706"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={44}
                  />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Tabular Breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Aggregate Data Table</h3>
          <span className="text-xs text-slate-500 tabular-nums">{reportOutput.rows.length} rows</span>
        </div>
        {loading ? (
          <div className="p-6 space-y-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-9 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : reportOutput.rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Adjust your date range to inspect aggregate metrics.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  {reportOutput.columns.map((col) => (
                    <th
                      key={col.key}
                      className={`py-2.5 px-5 ${col.type === 'number' ? 'text-right' : 'text-left'}`}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportOutput.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/60">
                    {reportOutput.columns.map((col) => (
                      <td
                        key={col.key}
                        className={`py-2.5 px-5 ${
                          col.type === 'number'
                            ? 'text-right font-mono text-xs text-slate-900 tabular-nums'
                            : 'text-slate-800'
                        }`}
                      >
                        {row[col.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* PII Minimization Safeguard */}
      <div className="bg-slate-100/80 border border-slate-200 rounded-xl px-5 py-3.5 flex items-center gap-3 text-xs text-slate-600">
        <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
        <span>
          PII-minimized reporting active: Patient names, mobile numbers, and direct contact identifiers are strictly excluded from all aggregate views, CSV exports, and Excel workbooks.
        </span>
      </div>
    </div>
  );
}
