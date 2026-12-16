import React, { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate, useAuth } from './components/AuthGate';
import { Layout } from './components/Layout';
import { AdminDashboard } from './components/dashboards/AdminDashboard';
import { DoctorDashboard } from './components/dashboards/DoctorDashboard';
import { ReceptionistDashboard } from './components/dashboards/ReceptionistDashboard';
import { RoleWorkspaceDashboard } from './components/dashboards/RoleWorkspaceDashboard';
import {
  PatientFormModal,
  PatientManagement,
  PatientProfileDrawer,
} from './components/patients/PatientManagement';
import { PatientPortalView } from './components/patients/PatientPortalView';
import { PatientPortalAccessModal } from './components/patients/PatientPortalAccessModal';
import {
  PrescriptionComposerModal,
  PrescriptionHistoryView,
} from './components/prescriptions/PrescriptionWorkspace';
import { PrescriptionPrintModal } from './components/prescriptions/PrescriptionPrintModal';
import {
  DispatchQueueView,
  DispatchShareModal,
} from './components/dispatches/DispatchShareModal';
import {
  AuditLogsView,
  ClinicSettingsView,
  MasterCatalogView,
  UserManagementView,
} from './components/admin/AdminModules';
import { OrganizationsManager } from './components/admin/OrganizationsManager';
import { RolesPermissionsManager } from './components/admin/RolesPermissionsManager';
import { PrintFormatsStudio } from './components/admin/PrintFormatsStudio';
import {
  EnhancedImagingMasterView,
  EnhancedLabMasterView,
} from './components/masters/EnhancedDiagnosticMasters';
import {
  InvestigationOrderModal,
  type InvestigationOrderPrefill,
} from './components/investigations/InvestigationOrderModal';
import { InvestigationOrdersView } from './components/investigations/InvestigationOrdersView';
import { DiagnosticRequestsDashboard } from './components/investigations/DiagnosticRequestsDashboard';
import { LaboratoryPortalView } from './components/laboratory/LaboratoryPortalView';
import { BillsView } from './components/bills/BillsModule';
import {
  AppointmentFormModal,
  AppointmentsView,
} from './components/appointments/AppointmentsModule';
import { ReportsModule } from './components/reports/ReportsModule';
import { ToastProvider, useToast } from './components/ui/ToastProvider';
import { CommandPalette } from './components/ui/CommandPalette';
import { fetchPatientById, fetchPatients } from './lib/clinicService';
import {
  canAccessClinicalPrescriptions,
  getAllowedNavForRole,
  isAdminRole,
  isImagingRole,
  isLabRole,
} from './lib/rbac';
import type {
  AppointmentRecord,
  NavSection,
  PatientRecord,
  PrescriptionDispatchRecord,
  PrescriptionRecord,
} from './types/clinic';

function ClinicWorkspace() {
  const { effectiveRole, effectiveDoctorId, customRoles, staffProfile } = useAuth();
  const { notify } = useToast();
  const [activeSection, setActiveSection] = useState<NavSection>(() =>
    effectiveRole === 'patient' ? 'patient-portal' : 'dashboard',
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const [commandOpen, setCommandOpen] = useState(false);

  // Global modals state
  const [patientModalOpen, setPatientModalOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<PatientRecord | null>(null);
  const [knownPatients, setKnownPatients] = useState<PatientRecord[]>([]);
  const [profilePatient, setProfilePatient] = useState<PatientRecord | null>(null);
  const [portalAccessPatient, setPortalAccessPatient] = useState<PatientRecord | null>(null);

  const [appointmentModalOpen, setAppointmentModalOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<AppointmentRecord | null>(null);
  const [appointmentInitialPatient, setAppointmentInitialPatient] = useState<PatientRecord | null>(null);

  const [rxModalOpen, setRxModalOpen] = useState(false);
  const [rxInitialPatient, setRxInitialPatient] = useState<PatientRecord | null>(null);
  const [rxAppointment, setRxAppointment] = useState<AppointmentRecord | null>(null);
  const [rxEditingDraft, setRxEditingDraft] = useState<PrescriptionRecord | null>(null);
  const [printingRx, setPrintingRx] = useState<{
    prescription: PrescriptionRecord;
    patient?: PatientRecord | null;
    initialShowShare?: boolean;
  } | null>(null);

  const [investigationModalOpen, setInvestigationModalOpen] = useState(false);
  const [investigationPrefill, setInvestigationPrefill] =
    useState<InvestigationOrderPrefill | null>(null);

  const [sharingDispatch, setSharingDispatch] = useState<PrescriptionDispatchRecord | null>(null);

  const canClinicalRx = canAccessClinicalPrescriptions(effectiveRole);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  // Load authorized patient list whenever PatientFormModal opens (for UHID & duplicate checks)
  const openRegisterPatient = useCallback(async () => {
    try {
      const list = await fetchPatients(effectiveRole, effectiveDoctorId);
      setKnownPatients(list);
    } catch {
      setKnownPatients([]);
    }
    setEditingPatient(null);
    setPatientModalOpen(true);
  }, [effectiveRole, effectiveDoctorId]);

  const openEditPatient = useCallback(
    async (patient: PatientRecord) => {
      try {
        const list = await fetchPatients(effectiveRole, effectiveDoctorId);
        setKnownPatients(list);
      } catch {
        setKnownPatients([patient]);
      }
      setEditingPatient(patient);
      setPatientModalOpen(true);
    },
    [effectiveRole, effectiveDoctorId],
  );

  const openBookAppointment = useCallback((initialPatient?: PatientRecord) => {
    setEditingAppointment(null);
    setAppointmentInitialPatient(initialPatient || null);
    setAppointmentModalOpen(true);
  }, []);

  const openEditAppointment = useCallback((appointment: AppointmentRecord) => {
    setEditingAppointment(appointment);
    setAppointmentInitialPatient(null);
    setAppointmentModalOpen(true);
  }, []);

  const openPatientHistoryById = useCallback(async (patientId: string) => {
    try {
      const pat = await fetchPatientById(patientId);
      if (pat) setProfilePatient(pat);
    } catch {
      // Silently ignore lookup errors if patient was removed
    }
  }, []);

  const openNewPrescription = useCallback(
    (patient?: PatientRecord, appointment?: AppointmentRecord | null) => {
      if (!canAccessClinicalPrescriptions(effectiveRole)) return;
      setRxInitialPatient(patient || null);
      setRxAppointment(appointment || null);
      setRxEditingDraft(null);
      setRxModalOpen(true);
    },
    [effectiveRole],
  );

  const openResumeDraft = useCallback(
    (draft: PrescriptionRecord) => {
      if (!canAccessClinicalPrescriptions(effectiveRole)) return;
      setRxInitialPatient(null);
      setRxAppointment(null);
      setRxEditingDraft(draft);
      setRxModalOpen(true);
    },
    [effectiveRole],
  );

  const openPrintPrescription = useCallback(
    (prescription: PrescriptionRecord, patient?: PatientRecord | null, initialShowShare = false) => {
      if (!canAccessClinicalPrescriptions(effectiveRole)) return;
      setPrintingRx({ prescription, patient: patient || null, initialShowShare });
    },
    [effectiveRole],
  );

  const openOrderInvestigation = useCallback((prefill?: InvestigationOrderPrefill | null) => {
    setInvestigationPrefill(prefill || null);
    setInvestigationModalOpen(true);
  }, []);

  // Keep activeSection valid and close restricted modals whenever role changes
  useEffect(() => {
    if (!canAccessClinicalPrescriptions(effectiveRole)) {
      setRxModalOpen(false);
      setRxAppointment(null);
      setRxEditingDraft(null);
      setPrintingRx(null);
    }
    const allowed = getAllowedNavForRole(effectiveRole, customRoles, staffProfile?.customRoleIds);
    if (effectiveRole === 'patient') {
      setActiveSection('patient-portal');
    } else if (!allowed.includes(activeSection)) {
      setActiveSection(allowed[0] || 'dashboard');
    }
  }, [effectiveRole, customRoles, staffProfile?.customRoleIds, activeSection]);

  // Global keyboard shortcut: Ctrl+K / Cmd+K opens Quick Jump Command Palette
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const primaryAction =
    effectiveRole === 'patient'
      ? undefined
      : effectiveRole === 'doctor'
        ? activeSection === 'investigation-orders'
          ? { label: 'Order Investigations', onClick: () => openOrderInvestigation() }
          : { label: 'New Prescription', onClick: () => openNewPrescription() }
        : isLabRole(effectiveRole)
          ? { label: 'Lab Requests', onClick: () => setActiveSection('lab-requests') }
          : isImagingRole(effectiveRole)
            ? { label: 'Imaging Requests', onClick: () => setActiveSection('imaging-requests') }
            : activeSection === 'investigation-orders'
              ? { label: 'Order Investigations', onClick: () => openOrderInvestigation() }
              : activeSection === 'appointments'
                ? { label: 'Book Appointment', onClick: () => openBookAppointment() }
                : isAdminRole(effectiveRole) || effectiveRole === 'receptionist'
                  ? { label: 'Register Patient', onClick: () => void openRegisterPatient() }
                  : { label: 'Order Investigations', onClick: () => openOrderInvestigation() };

  const renderContent = () => {
    switch (activeSection) {
      case 'dashboard':
        if (isAdminRole(effectiveRole)) {
          return (
            <AdminDashboard
              onNavigate={setActiveSection}
              onDataMutated={triggerRefresh}
              refreshKey={refreshKey}
            />
          );
        }
        if (effectiveRole === 'doctor') {
          return (
            <DoctorDashboard
              onNavigate={setActiveSection}
              onNewPrescription={openNewPrescription}
              onResumeDraft={openResumeDraft}
              onPrintPrescription={(rx) => openPrintPrescription(rx)}
              onRegisterPatient={() => void openRegisterPatient()}
              onBookAppointment={() => openBookAppointment()}
              onOpenPatientProfile={setProfilePatient}
              onOpenPatientHistoryById={(patId) => void openPatientHistoryById(patId)}
              refreshKey={refreshKey}
            />
          );
        }
        if (effectiveRole === 'receptionist') {
          return (
            <ReceptionistDashboard
              onNavigate={setActiveSection}
              onRegisterPatient={() => void openRegisterPatient()}
              onBookAppointment={() => openBookAppointment()}
              onEditPatient={(p) => void openEditPatient(p)}
              onShareDispatch={setSharingDispatch}
              refreshKey={refreshKey}
            />
          );
        }
        if (effectiveRole === 'patient') {
          return <PatientPortalView />;
        }
        return (
          <RoleWorkspaceDashboard
            onNavigate={setActiveSection}
            onNewInvestigationOrder={
              effectiveRole === 'nurse' ? () => openOrderInvestigation() : undefined
            }
          />
        );

      case 'patient-portal':
        return <PatientPortalView />;

      case 'appointments':
        return (
          <AppointmentsView
            onBookAppointment={openBookAppointment}
            onEditAppointment={openEditAppointment}
            onOpenPatientHistory={(patId) => void openPatientHistoryById(patId)}
            onStartConsultation={
              canClinicalRx ? (pat, apt) => openNewPrescription(pat, apt) : undefined
            }
            onResumePrescription={canClinicalRx ? openResumeDraft : undefined}
            onPrintPrescription={
              canClinicalRx ? (rx, pat) => openPrintPrescription(rx, pat) : undefined
            }
            refreshKey={refreshKey}
          />
        );

      case 'patients':
        return (
          <PatientManagement
            onRegisterPatient={() => void openRegisterPatient()}
            onBookAppointment={openBookAppointment}
            onEditPatient={(p) => void openEditPatient(p)}
            onOpenProfile={setProfilePatient}
            onNewPrescription={canClinicalRx ? openNewPrescription : undefined}
            onOpenPortalAccess={(pat) => setPortalAccessPatient(pat)}
            onOrderInvestigation={(pat) => openOrderInvestigation({ patient: pat })}
            refreshKey={refreshKey}
          />
        );

      case 'prescriptions':
        return (
          <PrescriptionHistoryView
            onNewPrescription={() => openNewPrescription()}
            onResumeDraft={openResumeDraft}
            onPrintPrescription={(rx) => openPrintPrescription(rx)}
            onSendPrescription={(rx) => openPrintPrescription(rx, null, true)}
            refreshKey={refreshKey}
          />
        );

      case 'investigation-orders':
        return (
          <InvestigationOrdersView
            onNewOrder={() => openOrderInvestigation()}
            onOpenPatientById={(patId) => void openPatientHistoryById(patId)}
          />
        );

      case 'lab-requests':
        return (
          <LaboratoryPortalView
            onOpenOrderModal={() => openOrderInvestigation()}
          />
        );

      case 'imaging-requests':
        return (
          <DiagnosticRequestsDashboard
            mode="imaging"
            onOpenOrderModal={() => openOrderInvestigation()}
          />
        );

      case 'dispatches':
        return (
          <DispatchQueueView
            onShareDispatch={setSharingDispatch}
            refreshKey={refreshKey}
          />
        );

      case 'bills':
        return <BillsView />;

      case 'reports':
        return <ReportsModule refreshKey={refreshKey} />;

      case 'organizations':
        return <OrganizationsManager onMutated={triggerRefresh} />;

      case 'roles-permissions':
        return <RolesPermissionsManager onMutated={triggerRefresh} />;

      case 'users':
        return <UserManagementView onMutated={triggerRefresh} />;

      case 'clinic-settings':
        return <ClinicSettingsView mode="clinic" onSaved={triggerRefresh} />;

      case 'print-formats':
        return <PrintFormatsStudio />;

      case 'communication-settings':
        return <ClinicSettingsView mode="communication" onSaved={triggerRefresh} />;

      case 'master-medicines':
        return <MasterCatalogView type="medicines" onMutated={triggerRefresh} />;

      case 'master-labs':
        return <EnhancedLabMasterView onMutated={triggerRefresh} />;

      case 'master-imaging':
        return <EnhancedImagingMasterView onMutated={triggerRefresh} />;

      case 'master-procedures':
        return <MasterCatalogView type="procedures" onMutated={triggerRefresh} />;

      case 'audit-logs':
        return <AuditLogsView refreshKey={refreshKey} />;
    }
  };

  return (
    <Layout
      activeSection={activeSection}
      onNavigate={setActiveSection}
      onOpenCommandPalette={effectiveRole !== 'patient' ? () => setCommandOpen(true) : undefined}
      primaryAction={primaryAction}
    >
      {renderContent()}

      {/* Global Quick Jump Command Palette (Ctrl/Cmd + K) */}
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onNavigate={setActiveSection}
        onQuickAction={(action) => {
          if (action === 'register-patient') void openRegisterPatient();
          else if (action === 'book-appointment') openBookAppointment();
          else if (action === 'new-prescription') openNewPrescription();
          else if (action === 'order-investigation') openOrderInvestigation();
        }}
        onOpenPatient={(pat) => setProfilePatient(pat)}
      />

      {/* Patient Registration / Update Modal with Duplicate Detection */}
      <PatientFormModal
        open={patientModalOpen}
        editingPatient={editingPatient}
        existingPatients={knownPatients}
        onClose={() => setPatientModalOpen(false)}
        onSaved={() => {
          triggerRefresh();
          notify(editingPatient ? 'Patient record updated.' : 'Patient registered successfully.');
        }}
        onOpenExistingProfile={(pat) => setProfilePatient(pat)}
      />

      {/* Extended Patient Clinical Profile & Portal Credentials Modal */}
      <PatientPortalAccessModal
        patient={portalAccessPatient}
        onClose={() => setPortalAccessPatient(null)}
        onUpdated={() => {
          triggerRefresh();
          notify('Patient profile & portal access updated.');
        }}
      />

      {/* Investigation Order Modal (Multi-Lab / Imaging Routing) */}
      <InvestigationOrderModal
        open={investigationModalOpen}
        prefill={investigationPrefill}
        onClose={() => {
          setInvestigationModalOpen(false);
          setInvestigationPrefill(null);
        }}
        onCreated={() => {
          triggerRefresh();
          notify('Investigation order routed directly to the diagnostic centre dashboard.');
        }}
      />

      {/* Appointment Booking / Rescheduling Modal */}
      <AppointmentFormModal
        open={appointmentModalOpen}
        editingAppointment={editingAppointment}
        initialPatient={appointmentInitialPatient}
        onClose={() => setAppointmentModalOpen(false)}
        onSaved={() => {
          triggerRefresh();
          notify(editingAppointment ? 'Appointment updated.' : 'Appointment added to queue.');
        }}
        onRegisterPatient={() => void openRegisterPatient()}
      />

      {/* Authorized Patient Profile Drawer (Full Previous Clinical History + Appointments) */}
      <PatientProfileDrawer
        patient={profilePatient}
        onClose={() => setProfilePatient(null)}
        onEditPatient={(p) => void openEditPatient(p)}
        onBookAppointment={openBookAppointment}
        onNewPrescription={canClinicalRx ? openNewPrescription : undefined}
        onResumeDraft={canClinicalRx ? openResumeDraft : undefined}
        onPrintPrescription={
          canClinicalRx ? (rx, pat) => openPrintPrescription(rx, pat) : undefined
        }
        onShareDispatch={(d) => setSharingDispatch(d)}
        onOpenPortalAccess={(pat) => setPortalAccessPatient(pat)}
        onOrderInvestigation={(pat) => openOrderInvestigation({ patient: pat })}
      />

      {/* Clinical Prescription Composer (Admin & Doctor Only) */}
      {canClinicalRx && (
        <PrescriptionComposerModal
          open={rxModalOpen}
          initialPatient={rxInitialPatient}
          appointment={rxAppointment}
          editingDraft={rxEditingDraft}
          onClose={() => {
            setRxModalOpen(false);
            setRxAppointment(null);
          }}
          onSaved={() => {
            triggerRefresh();
            notify('Prescription saved — draft bill & referrals synced.');
          }}
          onSavedAndPrint={(rx, pat) => openPrintPrescription(rx, pat)}
          onOrderInvestigations={(prefill) => openOrderInvestigation(prefill)}
        />
      )}

      {/* Clinical Prescription Print Preview & Direct Share (Admin & Doctor Only) */}
      {canClinicalRx && (
        <PrescriptionPrintModal
          prescription={printingRx?.prescription || null}
          patient={printingRx?.patient || null}
          initialShowShare={printingRx?.initialShowShare}
          onClose={() => setPrintingRx(null)}
        />
      )}

      {/* Authorized Prescription Sharing Modal (Operational Only) */}
      <DispatchShareModal
        dispatch={sharingDispatch}
        onClose={() => setSharingDispatch(null)}
        onShared={() => {
          triggerRefresh();
          notify('Prescription dispatch updated.');
        }}
      />
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthGate>
          <ClinicWorkspace />
        </AuthGate>
      </ToastProvider>
    </ErrorBoundary>
  );
}
