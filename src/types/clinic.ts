import type { Timestamp } from 'firebase/firestore';

export type UserRole =
  | 'admin'
  | 'super_admin'
  | 'clinic_admin'
  | 'doctor'
  | 'receptionist'
  | 'nurse'
  | 'lab_admin'
  | 'lab_technician'
  | 'pathologist'
  | 'imaging_admin'
  | 'radiology_technician'
  | 'radiologist'
  | 'physiotherapist'
  | 'pharmacist'
  | 'patient';

export type AuthMethod = 'password' | 'google' | 'directory';

export type GenderOption = 'Male' | 'Female' | 'Other';

export type PrescriptionStatus = 'draft' | 'finalized';

export type DispatchStatus = 'pending' | 'ready' | 'shared' | 'delivered';

export type CommunicationChannel = 'none' | 'whatsapp' | 'sms' | 'email' | 'print';

export type OrganizationType =
  | 'clinic'
  | 'pathology_lab'
  | 'imaging_centre'
  | 'physiotherapy_centre'
  | 'pharmacy';

export type PermissionModule =
  | 'dashboard'
  | 'appointments'
  | 'patients'
  | 'prescriptions'
  | 'investigations'
  | 'laboratory'
  | 'imaging'
  | 'dispatches'
  | 'bills'
  | 'reports'
  | 'masters'
  | 'organizations'
  | 'users_roles'
  | 'settings'
  | 'audit_logs'
  | 'patient_portal';

export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'verify'
  | 'approve'
  | 'download'
  | 'publish'
  | 'amend';

export type PermissionMatrix = Partial<Record<PermissionModule, PermissionAction[]>>;

export type InvestigationCategory = 'lab' | 'imaging' | 'mixed';

export type InvestigationPriority = 'routine' | 'urgent' | 'emergency';

export type InvestigationLifecycleStatus =
  | 'ordered'
  | 'accepted'
  | 'scheduled'
  | 'sample_collected'
  | 'sample_received'
  | 'processing'
  | 'draft_report'
  | 'pending_verification'
  | 'verified'
  | 'published'
  | 'synced'
  | 'reviewed'
  | 'recollection_required'
  | 'cancelled';

export type NavSection =
  | 'dashboard'
  | 'appointments'
  | 'patients'
  | 'prescriptions'
  | 'investigation-orders'
  | 'lab-requests'
  | 'imaging-requests'
  | 'dispatches'
  | 'bills'
  | 'reports'
  | 'patient-portal'
  | 'users'
  | 'roles-permissions'
  | 'organizations'
  | 'clinic-settings'
  | 'communication-settings'
  | 'print-formats'
  | 'master-medicines'
  | 'master-labs'
  | 'master-imaging'
  | 'master-procedures'
  | 'audit-logs';

export type AppointmentStatus =
  | 'waitlisted'
  | 'scheduled'
  | 'checked-in'
  | 'in-consultation'
  | 'completed'
  | 'cancelled';

export type AppointmentVisitType =
  | 'OPD'
  | 'Follow-up'
  | 'Consultation'
  | 'Procedure'
  | 'Review'
  | 'Referral'
  | 'Walk-in'
  | 'Emergency';

export type AppointmentPriority = 'normal' | 'urgent' | 'emergency';

export type RecurrenceRule = 'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly';

export type ConfirmationStatus = 'pending' | 'confirmed';

export type ScheduleBlockType = 'doctor-leave' | 'clinic-holiday';

export type DocumentTemplateType = 'prescription' | 'bill';

export type DocumentTemplatePreset =
  | 'classic-stripe'
  | 'modern-header'
  | 'executive-bordered'
  | 'compact-receipt'
  | 'custom-letterhead';

export type PaperSizeOption = 'A4' | 'A5';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'insurance' | 'bank';

export type PaymentStatus = 'draft' | 'paid' | 'pending' | 'partial' | 'refunded';

/**
 * Verbatim validation constants synchronized with firebase-blueprint.json & firestore.rules
 */
export const FIELD_LIMITS = {
  idMax: 128,
  loginIdMin: 3,
  loginIdMax: 40,
  passwordMin: 6,
  displayNameMin: 2,
  displayNameMax: 100,
  fullNameMin: 2,
  fullNameMax: 120,
  mobileMin: 7,
  mobileMax: 20,
  uhidMin: 4,
  uhidMax: 32,
  rxNumberMin: 4,
  rxNumberMax: 32,
  chiefComplaintMax: 300,
  diagnosisMax: 300,
  clinicalNotesMax: 1500,
  medicinesMaxCount: 20,
  labTestsMaxCount: 15,
  imagingTestsMaxCount: 10,
  proceduresMaxCount: 10,
  summaryMax: 280,
  clinicNameMax: 120,
  addressMax: 240,
  emailMax: 160,
  codeMax: 32,
} as const;

export const PATTERNS = {
  id: /^[a-zA-Z0-9_-]+$/,
  loginId: /^[a-z0-9._-]+$/,
  code: /^[A-Z0-9-]+$/,
  uhid: /^[A-Z0-9-]+$/,
  clinicCode: /^[A-Z0-9_-]+$/,
  uhidPrefix: /^[A-Z0-9]+$/,
  mobile: /^[0-9+\-\s]+$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
} as const;

export interface OrganizationServiceItem {
  code: string;
  name: string;
  category: string;
  price: number;
  turnaroundHours?: number;
}

export interface OrganizationRecord {
  id: string;
  orgCode: string;
  name: string;
  type: OrganizationType;
  logoUrl: string;
  registrationNumber: string;
  address: string;
  phone: string;
  email: string;
  operatingHours: string;
  services: OrganizationServiceItem[];
  active: boolean;
  isDefault?: boolean;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CustomRoleRecord {
  id: string;
  name: string;
  description: string;
  baseRole: UserRole;
  permissions: PermissionMatrix;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StaffRoleRecord {
  id: string;
  uid: string;
  displayName: string;
  role: UserRole;
  roles?: UserRole[];
  customRoleIds?: string[];
  organizationId?: string;
  organizationIds?: string[];
  specialization: string;
  department: string;
  qualification?: string;
  registrationNumber?: string;
  active: boolean;
  loginId?: string;
  authMethod?: AuthMethod;
  patientId?: string;
  dailyAppointmentLimit?: number;
  consultationFee?: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StaffPrivateRecord {
  id: string;
  uid: string;
  email: string;
  mobile: string;
  licenseNumber: string;
  updatedAt?: Timestamp | null;
}

export interface ClinicSettingsRecord {
  id: string;
  clinicName: string;
  clinicCode: string;
  uhidPrefix: string;
  address: string;
  phone: string;
  email: string;
  whatsappEnabled: boolean;
  smsEnabled: boolean;
  emailEnabled: boolean;
  autoDispatchOnFinalize: boolean;
  senderLabel: string;
  defaultDailyAppointmentLimit?: number;
  avgConsultationMinutes?: number;
  defaultConsultationFee?: number;
  autoConfirmAppointments?: boolean;
  autoGenerateInvoiceOnCheckout?: boolean;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface PatientCommunicationPrefs {
  portal: boolean;
  email: boolean;
  sms: boolean;
  whatsapp: boolean;
}

export interface PatientRecord {
  id: string;
  uhid: string;
  fullName: string;
  mobile: string;
  age: number;
  gender: GenderOption;
  registrationDate: string; // YYYY-MM-DD
  lastVisitDate: string; // YYYY-MM-DD
  assignedDoctorId: string;
  assignedDoctorName: string;
  registeredBy: string;
  status: 'active' | 'inactive';
  organizationId?: string;
  email?: string;
  bloodGroup?: string;
  allergies?: string[];
  chronicConditions?: string[];
  emergencyContact?: string;
  portalUserId?: string;
  portalLoginId?: string;
  communicationPrefs?: PatientCommunicationPrefs;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PrescriptionMedicineItem {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions?: string;
}

export interface PrescriptionRecord {
  id: string;
  rxNumber: string;
  patientId: string;
  patientUhid: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  status: PrescriptionStatus;
  visitDate: string; // YYYY-MM-DD
  chiefComplaint: string;
  diagnosis: string;
  clinicalNotes: string;
  medicines: PrescriptionMedicineItem[];
  labTests: string[];
  imagingTests: string[];
  procedures: string[];
  followUpDate: string; // YYYY-MM-DD or ''
  referralDepartment?: string;
  referralDoctor?: string;
  referralDoctorId?: string;
  referralNotes?: string;
  referralAppointmentId?: string;
  referralAppointmentToken?: string;
  appointmentId?: string;
  appointmentToken?: string;
  organizationId?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PrescriptionDispatchRecord {
  id: string;
  prescriptionId: string;
  rxNumber: string;
  patientId: string;
  patientUhid: string;
  patientName: string;
  patientMobile: string;
  doctorId: string;
  doctorName: string;
  visitDate: string; // YYYY-MM-DD
  dispatchStatus: DispatchStatus;
  channel: CommunicationChannel;
  sharedCount: number;
  sharedBy: string;
  sharedDate: string; // YYYY-MM-DD or ''
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MasterMedicineRecord {
  id: string;
  code: string;
  name: string;
  genericName: string;
  form: string;
  strength: string;
  category: string;
  active: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type LabParameterResultType = 'numeric' | 'text' | 'qualitative' | 'categorical';

export interface LabReferenceRangeRule {
  gender: 'All' | 'Male' | 'Female';
  minAge: number;
  maxAge: number;
  low?: number;
  high?: number;
  text?: string;
}

export interface LabTestParameterDef {
  code: string;
  name: string;
  unit: string;
  resultType: LabParameterResultType;
  refLow?: number;
  refHigh?: number;
  refText?: string;
  criticalLow?: number;
  criticalHigh?: number;
  genderRanges?: LabReferenceRangeRule[];
  allowedOptions?: string[];
}

export interface MasterLabTestRecord {
  id: string;
  code: string;
  name: string;
  category: string;
  sampleType: string;
  turnaroundHours: number;
  active: boolean;
  description?: string;
  collectionInstructions?: string;
  testKind?: 'individual' | 'panel' | 'package';
  includedTestCodes?: string[];
  price?: number;
  organizationId?: string;
  parameters?: LabTestParameterDef[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MasterImagingRecord {
  id: string;
  code: string;
  name: string;
  modality: string;
  bodyPart: string;
  active: boolean;
  description?: string;
  contrastRequired?: boolean;
  preparationInstructions?: string;
  turnaroundHours?: number;
  price?: number;
  organizationId?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MasterProcedureRecord {
  id: string;
  code: string;
  name: string;
  department: string;
  durationMinutes: number;
  active: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface InvestigationOrderItem {
  itemId: string;
  investigationType: 'lab' | 'imaging';
  masterTestId?: string;
  code: string;
  name: string;
  categoryOrModality: string;
  sampleOrBodyPart: string;
  price: number;
  turnaroundHours: number;
  status: InvestigationLifecycleStatus;
  contrastRequired?: boolean;
  preparationInstructions?: string;
}

export interface InvestigationStatusHistoryEntry {
  status: InvestigationLifecycleStatus;
  changedAt: string; // ISO string
  changedBy: string;
  changedByName: string;
  changedByRole: UserRole;
  note?: string;
}

export interface InvestigationOrderRecord {
  id: string;
  orderNumber: string; // INV-YYYY-XXXXX
  patientId: string;
  patientUhid: string;
  patientName: string;
  patientAge: number;
  patientGender: GenderOption;
  patientMobile: string;
  referringDoctorId: string;
  referringDoctorName: string;
  sourceOrganizationId: string;
  sourceOrganizationName: string;
  targetOrganizationId: string;
  targetOrganizationName: string;
  consultationId: string;
  rxNumber: string;
  appointmentId: string;
  category: InvestigationCategory;
  priority: InvestigationPriority;
  clinicalIndication: string;
  relevantHistory: string;
  specialInstructions: string;
  orderDate: string; // YYYY-MM-DD
  expectedCompletionDate: string; // YYYY-MM-DD
  status: InvestigationLifecycleStatus;
  items: InvestigationOrderItem[];
  statusHistory: InvestigationStatusHistoryEntry[];
  billId?: string;
  billNumber?: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  eventDate: string; // YYYY-MM-DD
  organizationId?: string;
  createdAt?: Timestamp | null;
}

export interface DocumentTemplateConfig {
  id: DocumentTemplateType;
  templateType: DocumentTemplateType;
  preset: DocumentTemplatePreset;
  paperSize: PaperSizeOption;
  primaryColor: string;
  accentColor: string;
  headerTitle: string;
  headerSubtitle: string;
  footerPrimaryLabel: string;
  footerSecondaryLabel: string;
  appointmentCallout: string;
  termsText: string;
  currencySymbol: string;
  taxLabel: string;
  defaultTaxPercent: number;
  billPrefix: string;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  backgroundOpacity: number;
  hasUploadedBackground: boolean;
  hasUploadedLogo: boolean;
  showLeftStripe: boolean;
  showEmblem: boolean;
  showWatermark: boolean;
  showRegNo: boolean;
  showComplaintDiagnosis: boolean;
  showFollowUp: boolean;
  showSignature: boolean;
  showFooterBand: boolean;
  showPaidStamp: boolean;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface BillLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  category?: ItemPriceCategory;
}

export interface BillRecord {
  id: string;
  billNumber: string;
  patientId: string;
  patientUhid: string;
  patientName: string;
  patientMobile: string;
  doctorName: string;
  billDate: string; // YYYY-MM-DD
  items: BillLineItem[];
  subtotal: number;
  discountAmount: number;
  discountReason?: string;
  taxPercent: number;
  taxAmount: number;
  grandTotal: number;
  amountPaid?: number;
  balanceDue?: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentReference?: string;
  refundAmount?: number;
  refundReason?: string;
  refundDate?: string;
  refundMethod?: PaymentMethod;
  notes: string;
  prescriptionId?: string;
  rxNumber?: string;
  appointmentId?: string;
  appointmentToken?: string;
  autoGenerated?: boolean;
  organizationId?: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type ItemPriceCategory =
  | 'consultation'
  | 'medicine'
  | 'lab'
  | 'imaging'
  | 'procedure'
  | 'service';

export interface ItemPriceRecord {
  id: string;
  itemKey: string;
  canonicalName: string;
  category: ItemPriceCategory;
  unitPrice: number;
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface AppointmentRecord {
  id: string;
  tokenNumber: string;
  patientId: string;
  patientUhid: string;
  patientName: string;
  patientMobile: string;
  doctorId: string;
  doctorName: string;
  department: string;
  appointmentDate: string; // YYYY-MM-DD
  timeSlot: string;
  visitType: AppointmentVisitType;
  status: AppointmentStatus;
  priority?: AppointmentPriority;
  isWalkIn?: boolean;
  checkedInAt?: string;
  consultStartedAt?: string;
  checkedOutAt?: string;
  estimatedWaitMinutes?: number;
  confirmationStatus?: ConfirmationStatus;
  confirmationChannel?: CommunicationChannel;
  confirmedAt?: string;
  recurrenceRule?: RecurrenceRule;
  recurrenceSeriesId?: string;
  billId?: string;
  billNumber?: string;
  reason: string;
  prescriptionId: string;
  rxNumber: string;
  referredByName?: string;
  referredFromRx?: string;
  organizationId?: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ScheduleBlockRecord {
  id: string;
  blockType: ScheduleBlockType;
  doctorId: string; // '' for clinic-holiday
  doctorName: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  title: string;
  notes: string;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type LabSampleStatus =
  | 'pending_collection'
  | 'collected'
  | 'received'
  | 'accepted'
  | 'rejected'
  | 'recollection_requested'
  | 'in_testing'
  | 'completed';

export interface LabSampleHistoryEntry {
  status: LabSampleStatus;
  changedAt: string; // ISO string
  changedBy: string;
  changedByName: string;
  note?: string;
}

export interface LabSampleRecord {
  id: string;
  sampleCode: string; // SMP-YYYY-XXXXX
  barcodeValue: string;
  qrPayload: string;
  orderId: string;
  orderNumber: string;
  patientId: string;
  patientUhid: string;
  patientName: string;
  patientAge: number;
  patientGender: GenderOption;
  organizationId: string;
  organizationName: string;
  sampleType: string;
  collectionInstructions: string;
  testNames: string[];
  status: LabSampleStatus;
  collectedAt: string; // ISO or ''
  collectedById: string;
  collectedByName: string;
  receivedAt: string; // ISO or ''
  receivedById: string;
  receivedByName: string;
  acceptedAt: string; // ISO or ''
  acceptedByName: string;
  rejectionReason: string;
  parentSampleId: string;
  history: LabSampleHistoryEntry[];
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type LabResultFlag =
  | 'normal'
  | 'low'
  | 'high'
  | 'critical_low'
  | 'critical_high'
  | 'abnormal';

export interface LabResultRow {
  rowId: string;
  testCode: string;
  testName: string;
  parameterCode: string;
  parameterName: string;
  resultType: LabParameterResultType;
  observedValue: string;
  unit: string;
  refLow?: number;
  refHigh?: number;
  refRangeDisplay: string;
  criticalLow?: number;
  criticalHigh?: number;
  allowedOptions?: string[];
  flag: LabResultFlag;
  remarks: string;
}

export type LabReportStatus = 'draft' | 'pending_verification' | 'verified' | 'published' | 'rejected';

export interface LabReportRecord {
  id: string;
  reportNumber: string; // LABRPT-YYYY-XXXXX
  orderId: string;
  orderNumber: string;
  sampleId: string;
  sampleCode: string;
  patientId: string;
  patientUhid: string;
  patientName: string;
  patientAge: number;
  patientGender: GenderOption;
  referringDoctorId: string;
  referringDoctorName: string;
  organizationId: string;
  organizationName: string;
  consultationId: string;
  rxNumber: string;
  testCategory: string;
  testNames: string[];
  results: LabResultRow[];
  hasCriticalValues: boolean;
  hasAbnormalValues: boolean;
  technicianId: string;
  technicianName: string;
  technicianRemarks: string;
  pathologistId: string;
  pathologistName: string;
  pathologistQualification: string;
  pathologistRegNumber: string;
  pathologistSignature: string;
  pathologistRemarks: string;
  verifiedAt: string; // ISO or ''
  publishedAt: string; // ISO or ''
  status: LabReportStatus;
  version: number;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getOffsetIsoDate(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function maskMobileNumber(mobile: string): string {
  const cleaned = mobile.replace(/\s+/g, '');
  if (cleaned.length <= 4) return cleaned;
  return `${cleaned.slice(0, 3)}••••${cleaned.slice(-4)}`;
}
