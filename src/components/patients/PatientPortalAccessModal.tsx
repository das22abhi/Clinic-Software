import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../AuthGate';
import {
  linkPatientGoogleUid,
  provisionPatientPortalLogin,
  updatePatientExtendedProfile,
} from '../../lib/platformService';
import { isValidLoginId, normalizeLoginId } from '../../lib/firebase';
import type { PatientRecord } from '../../types/clinic';

function genTempPw(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint32Array(10);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join('');
}

interface PatientPortalAccessModalProps {
  patient: PatientRecord | null;
  onClose: () => void;
  onUpdated: () => void;
}

export function PatientPortalAccessModal({
  patient,
  onClose,
  onUpdated,
}: PatientPortalAccessModalProps) {
  const { user, effectiveRole, staffProfile } = useAuth();
  const [tab, setTab] = useState<'profile' | 'portal'>('profile');

  // Extended clinical & communication fields
  const [email, setEmail] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [allergiesText, setAllergiesText] = useState('');
  const [chronicText, setChronicText] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [prefPortal, setPrefPortal] = useState(true);
  const [prefEmail, setPrefEmail] = useState(true);
  const [prefSms, setPrefSms] = useState(true);
  const [prefWhatsapp, setPrefWhatsapp] = useState(false);

  // Portal login provisioning fields
  const [portalMode, setPortalMode] = useState<'password' | 'google'>('password');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [googleUid, setGoogleUid] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [issuedCreds, setIssuedCreds] = useState<{ loginId: string; password: string } | null>(null);

  useEffect(() => {
    if (!patient) return;
    setEmail(patient.email || '');
    setBloodGroup(patient.bloodGroup || '');
    setAllergiesText((patient.allergies || []).join(', '));
    setChronicText((patient.chronicConditions || []).join(', '));
    setEmergencyContact(patient.emergencyContact || '');
    setPrefPortal(patient.communicationPrefs?.portal ?? true);
    setPrefEmail(patient.communicationPrefs?.email ?? true);
    setPrefSms(patient.communicationPrefs?.sms ?? true);
    setPrefWhatsapp(patient.communicationPrefs?.whatsapp ?? false);

    const suggestedId =
      patient.portalLoginId ||
      `pt.${patient.uhid.toLowerCase().replace(/[^a-z0-9]+/g, '')}`.slice(0, 32);
    setLoginId(suggestedId);
    setPassword(genTempPw());
    setGoogleUid('');
    setError(null);
    setSuccess(null);
    setIssuedCreds(null);
  }, [patient]);

  if (!patient) return null;

  const actor = {
    uid: user.uid,
    name: staffProfile?.displayName || user.displayName || 'Staff',
    role: effectiveRole,
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await updatePatientExtendedProfile(actor, patient.id, {
        email,
        bloodGroup,
        allergies: allergiesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        chronicConditions: chronicText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        emergencyContact,
        communicationPrefs: {
          portal: prefPortal,
          email: prefEmail,
          sms: prefSms,
          whatsapp: prefWhatsapp,
        },
      });
      setSuccess('Patient clinical profile and communication preferences updated.');
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save patient profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleProvisionPortal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);
    setIssuedCreds(null);
    try {
      if (portalMode === 'password') {
        const cleanId = normalizeLoginId(loginId);
        if (!isValidLoginId(cleanId)) {
          throw new Error('Login ID must be 3–40 chars (letters, numbers, dot, underscore, hyphen).');
        }
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        const res = await provisionPatientPortalLogin(actor, patient, cleanId, password);
        setIssuedCreds({ loginId: res.portalLoginId, password });
        setSuccess(`Patient Portal login created and linked to ${patient.uhid}.`);
      } else {
        if (!googleUid.trim()) {
          throw new Error('Enter the patient’s Google Firebase Auth UID to link.');
        }
        await linkPatientGoogleUid(actor, patient, googleUid.trim());
        setSuccess(`Linked Google Sign-In UID to ${patient.uhid}.`);
      }
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to provision Patient Portal login.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg my-8 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Clinical Identity &amp; Patient Portal Access
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {patient.fullName} · <span className="font-mono">{patient.uhid}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setTab('profile');
                setError(null);
                setSuccess(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md ${
                tab === 'profile' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Clinical Profile &amp; Prefs
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('portal');
                setError(null);
                setSuccess(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md ${
                tab === 'portal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Patient Portal Sign-In
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 space-y-1.5">
              <div className="flex items-start gap-2 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{success}</span>
              </div>
              {issuedCreds && (
                <div className="pl-6 font-mono text-[11px] flex items-center justify-between gap-2">
                  <span>
                    ID: {issuedCreds.loginId} · Password: {issuedCreds.password}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(
                        `Patient Portal Login\nUHID: ${patient.uhid}\nUser ID: ${issuedCreds.loginId}\nPassword: ${issuedCreds.password}`,
                      );
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-emerald-300 rounded text-emerald-900"
                  >
                    <Copy className="w-3 h-3" /> Copy
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === 'profile' ? (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="patient@example.com"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Blood Group
                  </label>
                  <select
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    <option value="">Not Specified</option>
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Known Allergies (comma-separated — shown in Radiology &amp; Rx)
                </label>
                <input
                  type="text"
                  value={allergiesText}
                  onChange={(e) => setAllergiesText(e.target.value)}
                  placeholder="e.g. Penicillin, Iodine Contrast, Sulfa"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Chronic Conditions / Medical History (comma-separated)
                </label>
                <input
                  type="text"
                  value={chronicText}
                  onChange={(e) => setChronicText(e.target.value)}
                  placeholder="e.g. Type 2 Diabetes, Hypertension"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Emergency Contact
                </label>
                <input
                  type="text"
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  placeholder="Name & phone number"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <div className="text-xs font-medium text-slate-700">
                  Report Notification Preferences
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefPortal}
                      onChange={(e) => setPrefPortal(e.target.checked)}
                    />
                    In-Portal Alerts
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefEmail}
                      onChange={(e) => setPrefEmail(e.target.checked)}
                    />
                    Email Notifications
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefSms}
                      onChange={(e) => setPrefSms(e.target.checked)}
                    />
                    SMS Alerts
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={prefWhatsapp}
                      onChange={(e) => setPrefWhatsapp(e.target.checked)}
                    />
                    WhatsApp Alerts
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                >
                  {saving ? 'Saving...' : 'Save Clinical Profile'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleProvisionPortal} className="space-y-4">
              {patient.portalLoginId && (
                <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    Current Patient Portal ID:{' '}
                    <strong className="font-mono">{patient.portalLoginId}</strong>
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setPortalMode('password')}
                  className={`py-1.5 text-xs font-medium rounded-md ${
                    portalMode === 'password' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Staff-Issued Login ID
                </button>
                <button
                  type="button"
                  onClick={() => setPortalMode('google')}
                  className={`py-1.5 text-xs font-medium rounded-md ${
                    portalMode === 'google' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Link Google Sign-In UID
                </button>
              </div>

              {portalMode === 'password' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Patient Portal Login ID
                    </label>
                    <input
                      type="text"
                      required
                      value={loginId}
                      onChange={(e) => setLoginId(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-slate-700">
                        Temporary Password
                      </label>
                      <button
                        type="button"
                        onClick={() => setPassword(genTempPw())}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700"
                      >
                        <RefreshCw className="w-3 h-3" /> Regenerate
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Patient Google Firebase UID
                  </label>
                  <input
                    type="text"
                    required
                    value={googleUid}
                    onChange={(e) => setGoogleUid(e.target.value)}
                    placeholder="Paste UID shown when patient signs in with Google"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                >
                  <KeyRound className="w-4 h-4" />
                  {saving ? 'Provisioning...' : 'Issue Portal Access'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
