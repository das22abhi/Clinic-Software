import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowUpRight,
  Building2,
  Database,
  FlaskConical,
  MessageSquare,
  Pill,
  Printer,
  Receipt,
  RefreshCw,
  ScanLine,
  Shield,
  Stethoscope,
  Users,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  fetchAdminAggregateMetrics,
  fetchAuditLogs,
  seedClinicWorkspace,
  syncEssentialMasterCatalog,
  type AdminAggregateMetrics,
} from '../../lib/clinicService';
import type { AuditLogRecord, NavSection } from '../../types/clinic';

interface AdminDashboardProps {
  onNavigate: (section: NavSection) => void;
  onDataMutated: () => void;
  refreshKey: number;
}

const QUICK_ACCESS_ITEMS: Array<{
  section: NavSection;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { section: 'users', title: 'User Management', subtitle: 'Staff roles & access status', icon: Users },
  { section: 'clinic-settings', title: 'Clinic Settings', subtitle: 'Facility identity & UHID prefix', icon: Building2 },
  { section: 'print-formats', title: 'Print & Bill Formats', subtitle: 'Choose, upload & edit Rx / Bill layouts', icon: Printer },
  { section: 'bills', title: 'Bills & Invoices', subtitle: 'Patient billing & receipt printing', icon: Receipt },
  { section: 'master-medicines', title: 'Medicine Master', subtitle: 'Active formulary records', icon: Pill },
  { section: 'master-labs', title: 'Laboratory Master', subtitle: 'Lab test catalog & TAT', icon: FlaskConical },
  { section: 'master-imaging', title: 'Imaging Master', subtitle: 'Radiology modalities', icon: ScanLine },
  { section: 'master-procedures', title: 'Procedure Master', subtitle: 'Outpatient clinical procedures', icon: Stethoscope },
  { section: 'communication-settings', title: 'Communication Settings', subtitle: 'WhatsApp, SMS & email channels', icon: MessageSquare },
  { section: 'audit-logs', title: 'Audit Logs', subtitle: 'Immutable activity history', icon: Shield },
];

export function AdminDashboard({ onNavigate, onDataMutated, refreshKey }: AdminDashboardProps) {
  const { user, staffProfile, refreshSettings, refreshStaffDirectory } = useAuth();
  const [metrics, setMetrics] = useState<AdminAggregateMetrics | null>(null);
  const [recentLogs, setRecentLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [catalogNotice, setCatalogNotice] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<'all' | 'patients' | 'prescriptions' | 'appointments' | 'bills' | 'staff'>('all');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [agg, logs] = await Promise.all([
        fetchAdminAggregateMetrics(),
        fetchAuditLogs('admin', user.uid),
      ]);
      setMetrics(agg);
      setRecentLogs(logs.slice(0, 30));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [user.uid]);

  const filteredLogs = useMemo(() => {
    if (logFilter === 'all') return recentLogs.slice(0, 8);
    return recentLogs
      .filter((log) => {
        const rt = (log.resourceType || '').toLowerCase();
        if (logFilter === 'staff') return rt.includes('staff') || rt.includes('user');
        return rt.includes(logFilter);
      })
      .slice(0, 8);
  }, [recentLogs, logFilter]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, refreshKey]);

  const handleSeedStarterData = async () => {
    setSeeding(true);
    setError(null);
    try {
      await seedClinicWorkspace(user);
      await Promise.all([refreshSettings(), refreshStaffDirectory(), loadDashboard()]);
      onDataMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize clinic dataset.');
    } finally {
      setSeeding(false);
    }
  };

  const handleLoadEssentialCatalog = async () => {
    setSyncingCatalog(true);
    setError(null);
    setCatalogNotice(null);
    try {
      const res = await syncEssentialMasterCatalog(
        {
          uid: user.uid,
          name: staffProfile?.displayName || user.displayName || 'Administrator',
          role: 'admin',
        },
        'all',
      );
      await loadDashboard();
      onDataMutated();
      setCatalogNotice(
        res.addedCount > 0
          ? `Added ${res.addedCount} essential medicines, lab tests, imaging studies, and procedures.`
          : 'All essential medicines and clinical tests are already loaded.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import essential clinical catalog.');
    } finally {
      setSyncingCatalog(false);
    }
  };

  const isDatabaseEmpty =
    metrics !== null &&
    metrics.totalPatients === 0 &&
    metrics.totalPrescriptions === 0 &&
    metrics.activeMedicines === 0;

  const showCatalogImportAction =
    metrics !== null &&
    !isDatabaseEmpty &&
    (metrics.activeMedicines < 60 ||
      metrics.activeLabTests < 40 ||
      metrics.activeImaging < 20 ||
      metrics.activeProcedures < 18);

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Administrator Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Authorized clinic-wide operational counts, master catalog coverage, and communication throughput.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Metrics
          </button>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Open Reports
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 break-words">{error}</div>
        </div>
      )}

      {/* Explicit User-Triggered Initialization Banner (Only when DB is empty) */}
      {isDatabaseEmpty && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="p-2.5 bg-teal-50 text-teal-700 rounded-lg shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Initialize Clinic Script Studio Database
              </h2>
              <p className="mt-1 text-sm text-slate-600 max-w-2xl">
                Your Firestore database is live and currently empty. Load a starter clinical dataset (doctors, receptionists, master catalogs, patients, prescriptions, and dispatch records) to explore real queries across all roles, or add records manually.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSeedStarterData()}
            disabled={seeding}
            className="px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {seeding ? 'Populating Database...' : 'Load Starter Clinic Data'}
          </button>
        </div>
      )}

      {/* Primary Aggregate Metrics (Real Firestore Counts) */}
      <section aria-label="Core clinical and staff metrics">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {loading || !metrics
            ? Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
                  <div className="h-3.5 w-24 bg-slate-100 rounded animate-pulse" />
                  <div className="h-7 w-16 bg-slate-200 rounded animate-pulse" />
                </div>
              ))
            : [
                { label: 'Total Registered Patients', value: metrics.totalPatients, section: 'patients' as NavSection },
                { label: 'Active Doctors', value: metrics.activeDoctors, section: 'users' as NavSection },
                { label: 'Active Receptionists', value: metrics.activeReceptionists, section: 'users' as NavSection },
                { label: 'Total Prescriptions', value: metrics.totalPrescriptions, section: 'prescriptions' as NavSection },
                { label: 'Generated Today', value: metrics.prescriptionsToday, section: 'prescriptions' as NavSection },
                { label: 'Draft Prescriptions', value: metrics.draftPrescriptions, section: 'prescriptions' as NavSection },
              ].map((stat) => (
                <button
                  key={stat.label}
                  type="button"
                  onClick={() => onNavigate(stat.section)}
                  className="group interactive-card text-left bg-white border border-slate-200 hover:border-teal-600/50 rounded-xl p-5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-medium text-slate-500">{stat.label}</div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-teal-700 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
                  </div>
                  <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                    {stat.value.toLocaleString()}
                  </div>
                </button>
              ))}
        </div>
      </section>

      {/* Master Catalog Coverage + Communication Statistics */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Active Master Records</h2>
              <span className="text-xs text-slate-500">Live formulary &amp; diagnostic counts</span>
            </div>
            {showCatalogImportAction && (
              <button
                type="button"
                onClick={() => void handleLoadEssentialCatalog()}
                disabled={syncingCatalog}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 disabled:opacity-60 rounded-lg whitespace-nowrap"
              >
                <Database className="w-3.5 h-3.5" />
                {syncingCatalog ? 'Importing...' : 'Load Essential Medicines & Tests'}
              </button>
            )}
          </div>
          {catalogNotice && (
            <div className="mb-4 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
              {catalogNotice}
            </div>
          )}
          {loading || !metrics ? (
            <div className="grid grid-cols-2 gap-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-6 gap-y-5">
              {[
                { label: 'Active Medicine Records', value: metrics.activeMedicines, target: 'master-medicines' as NavSection },
                { label: 'Active Laboratory Tests', value: metrics.activeLabTests, target: 'master-labs' as NavSection },
                { label: 'Active Imaging Investigations', value: metrics.activeImaging, target: 'master-imaging' as NavSection },
                { label: 'Active Procedures', value: metrics.activeProcedures, target: 'master-procedures' as NavSection },
              ].map((item) => {
                const maxMaster = Math.max(
                  1,
                  metrics.activeMedicines,
                  metrics.activeLabTests,
                  metrics.activeImaging,
                  metrics.activeProcedures,
                );
                const pct = Math.max(4, Math.round((item.value / maxMaster) * 100));
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => onNavigate(item.target)}
                    className="group text-left pb-3 border-b border-slate-100 hover:border-teal-600/40 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-500 group-hover:text-slate-700 transition-colors">
                        {item.label}
                      </span>
                      <ArrowUpRight className="w-3 h-3 text-slate-300 group-hover:text-teal-700 transition-colors shrink-0" />
                    </div>
                    <div className="mt-1.5 text-xl font-semibold text-slate-900 font-mono tabular-nums">
                      {item.value.toLocaleString()}
                    </div>
                    <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: pct / 100 }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                        style={{ transformOrigin: 'left' }}
                        className="h-full bg-teal-600/80 rounded-full"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-base font-semibold text-slate-900">Communication Statistics</h2>
            <button
              type="button"
              onClick={() => onNavigate('dispatches')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              View Dispatch Queue
            </button>
          </div>
          {loading || !metrics ? (
            <div className="space-y-3">
              <div className="h-12 bg-slate-100 rounded animate-pulse" />
              <div className="h-12 bg-slate-100 rounded animate-pulse" />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-3 gap-4 pb-4 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Total Dispatches</div>
                  <div className="mt-1 text-xl font-semibold text-slate-900 font-mono tabular-nums">
                    {metrics.commTotalDispatches}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Shared / Delivered</div>
                  <div className="mt-1 text-xl font-semibold text-emerald-700 font-mono tabular-nums">
                    {metrics.commSharedCount}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Pending / Ready</div>
                  <div className="mt-1 text-xl font-semibold text-amber-700 font-mono tabular-nums">
                    {metrics.commPendingCount}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                {(
                  [
                    ['WhatsApp', metrics.commByChannel.whatsapp, 'bg-emerald-600'],
                    ['SMS', metrics.commByChannel.sms, 'bg-sky-600'],
                    ['Email', metrics.commByChannel.email, 'bg-indigo-600'],
                    ['Print', metrics.commByChannel.print, 'bg-slate-600'],
                  ] as Array<[string, number, string]>
                ).map(([label, count, barColor]) => {
                  const maxCh = Math.max(
                    1,
                    metrics.commByChannel.whatsapp,
                    metrics.commByChannel.sms,
                    metrics.commByChannel.email,
                    metrics.commByChannel.print,
                  );
                  const ratio = count === 0 ? 0 : Math.max(0.08, count / maxCh);
                  return (
                    <div key={label} className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">{label}</span>
                        <span className="font-semibold text-slate-900 font-mono tabular-nums">
                          {count}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: ratio }}
                          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                          style={{ transformOrigin: 'left' }}
                          className={`h-full rounded-full ${barColor}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Quick Access to All 8 Administrative Modules */}
      <section aria-label="Quick access modules">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-slate-900">Quick Access</h2>
          <span className="text-xs text-slate-500">Administration & Master Data</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {QUICK_ACCESS_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.section}
                type="button"
                onClick={() => onNavigate(item.section)}
                className="group interactive-card text-left bg-white border border-slate-200 hover:border-teal-600/50 rounded-xl p-4 flex items-start gap-3"
              >
                <Icon className="w-4 h-4 text-slate-400 group-hover:text-teal-700 shrink-0 mt-0.5 transition-colors" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 group-hover:text-teal-800 truncate">
                    {item.title}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 truncate">{item.subtitle}</div>
                </div>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-teal-700 group-hover:translate-x-0.5 transition-all shrink-0 mt-0.5" />
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Audit Activity with Live Category Filter */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900">Recent Audit Activity</h2>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'patients', label: 'Patients' },
                  { id: 'prescriptions', label: 'Rx' },
                  { id: 'appointments', label: 'Queue' },
                  { id: 'bills', label: 'Bills' },
                  { id: 'staff', label: 'Staff' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLogFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    logFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('audit-logs')}
            className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
          >
            View All Logs
          </button>
        </div>
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-9 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {logFilter === 'all'
              ? 'No audit events recorded yet. Actions across patients, prescriptions, and settings appear here automatically.'
              : 'No recent events in this category.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">Date</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-6">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-6 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {log.eventDate}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="font-medium text-slate-900">{log.actorName}</span>
                      <span className="text-xs text-slate-400"> · {log.actorRole}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-6 text-slate-600 max-w-md truncate">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
