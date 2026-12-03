import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CalendarDays,
  Copy,
  Database,
  Download,
  FileSignature,
  FileSpreadsheet,
  History,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { SignatureField } from '../components/SignatureField';
import { type BackupPayload, useSchool } from '../context/SchoolContext';
import {
  DEFAULT_GRADING_SCALE,
  DEFAULT_LOGO_URL,
  type GradeRule,
} from '../types/school';
import { getClassInchargeKey } from '../utils/calculations';
import {
  deleteLocalBackupSnapshot,
  downloadJsonFile,
  listLocalBackupSnapshots,
  saveLocalBackupSnapshot,
  type LocalBackupSnapshot,
} from '../utils/localBackup';

export const SettingsView: React.FC = () => {
  const {
    user,
    isAdmin,
    workspaceOwnerId,
    availableWorkspaces,
    switchWorkspace,
    settings,
    classes,
    students,
    subjects,
    examinations,
    markSheets,
    updateSettings,
    addAuthorizedTeacher,
    removeAuthorizedTeacher,
    exportBackupJson,
    restoreBackupJson,
    exportAllMarksBackupJson,
    restoreAllMarksJson,
    seedStarterSchoolData,
    showToast,
  } = useSchool();

  const [schoolName, setSchoolName] = useState(settings.schoolName);
  const [headTeacherName, setHeadTeacherName] = useState(settings.headTeacherName);
  const [examInchargeName, setExamInchargeName] = useState(settings.examInchargeName || '');
  const [certificateIssueDate, setCertificateIssueDate] = useState(
    settings.certificateIssueDate || new Date().toISOString().slice(0, 10)
  );
  const [headTeacherSignature, setHeadTeacherSignature] = useState(
    settings.headTeacherSignature || ''
  );
  const [examInchargeSignature, setExamInchargeSignature] = useState(
    settings.examInchargeSignature || ''
  );
  const [classInchargeNames, setClassInchargeNames] = useState<Record<string, string>>(
    settings.classInchargeNames || {}
  );
  const [classInchargeSignatures, setClassInchargeSignatures] = useState<Record<string, string>>(
    settings.classInchargeSignatures || {}
  );
  const [defaultSession, setDefaultSession] = useState(settings.defaultSession);
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl || DEFAULT_LOGO_URL);
  const [passPercentage, setPassPercentage] = useState(String(settings.passPercentage));
  const [gradingScale, setGradingScale] = useState<GradeRule[]>(settings.gradingScale);
  const [saving, setSaving] = useState(false);

  // Authorized Teacher RBAC state
  const [teacherUidInput, setTeacherUidInput] = useState('');
  const [teacherNameInput, setTeacherNameInput] = useState('');
  const [updatingTeam, setUpdatingTeam] = useState(false);

  // Logo Upload, Backup / Restore & Stress Test
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const marksRestoreInputRef = useRef<HTMLInputElement | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoringMarksOnly, setRestoringMarksOnly] = useState(false);
  const [runningStressTest, setRunningStressTest] = useState(false);
  const [snapshots, setSnapshots] = useState<LocalBackupSnapshot[]>([]);
  const [confirmSnapshotId, setConfirmSnapshotId] = useState<string | null>(null);

  useEffect(() => {
    setSnapshots(listLocalBackupSnapshots(workspaceOwnerId));
  }, [workspaceOwnerId]);

  useEffect(() => {
    setSchoolName(settings.schoolName);
    setHeadTeacherName(settings.headTeacherName);
    setExamInchargeName(settings.examInchargeName || '');
    setCertificateIssueDate(
      settings.certificateIssueDate || new Date().toISOString().slice(0, 10)
    );
    setHeadTeacherSignature(settings.headTeacherSignature || '');
    setExamInchargeSignature(settings.examInchargeSignature || '');
    setClassInchargeNames(settings.classInchargeNames || {});
    setClassInchargeSignatures(settings.classInchargeSignatures || {});
    setDefaultSession(settings.defaultSession);
    setLogoUrl(settings.logoUrl || DEFAULT_LOGO_URL);
    setPassPercentage(String(settings.passPercentage));
    setGradingScale(
      settings.gradingScale.length > 0 ? settings.gradingScale : DEFAULT_GRADING_SCALE
    );
  }, [settings]);

  const optimizeLogoImage = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the selected image file.'));
      reader.onload = () => {
        const src = String(reader.result || '');
        const img = new Image();
        img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
        img.onload = () => {
          const MAX_DIM = 256;
          let width = img.naturalWidth || MAX_DIM;
          let height = img.naturalHeight || MAX_DIM;
          if (width > MAX_DIM || height > MAX_DIM) {
            const scale = Math.min(MAX_DIM / width, MAX_DIM / height);
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas rendering is unavailable in this browser.'));
            return;
          }

          // Preserve transparency first as PNG if it fits comfortably under the 180KB budget
          ctx.clearRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const pngData = canvas.toDataURL('image/png');
          if (pngData.length <= 180000) {
            resolve(pngData);
            return;
          }

          // Fallback to clean white-backed JPEG for large photographs/emblems
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const jpgData = canvas.toDataURL('image/jpeg', 0.86);
          if (jpgData.length <= 195000) {
            resolve(jpgData);
            return;
          }
          resolve(canvas.toDataURL('image/jpeg', 0.7));
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    });

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isAdmin) return;

    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, JPG, WebP, or SVG).', 'error');
      return;
    }

    setUploadingLogo(true);
    try {
      const optimizedDataUrl = await optimizeLogoImage(file);
      setLogoUrl(optimizedDataUrl);
      await updateSettings({
        schoolName: schoolName.trim() || settings.schoolName,
        headTeacherName: headTeacherName.trim(),
        examInchargeName: examInchargeName.trim(),
        certificateIssueDate: certificateIssueDate.trim(),
        headTeacherSignature,
        examInchargeSignature,
        classInchargeNames,
        classInchargeSignatures,
        defaultSession: defaultSession.trim() || '2026-2027',
        logoUrl: optimizedDataUrl,
        passPercentage: Math.max(0, Math.min(100, Number(passPercentage) || 40)),
        gradingScale,
      });
      showToast('School logo uploaded and saved across Result Cards and Award Lists.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to upload logo', 'error');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleResetLogo = async () => {
    if (!isAdmin) return;
    setUploadingLogo(true);
    try {
      setLogoUrl(DEFAULT_LOGO_URL);
      await updateSettings({
        schoolName: schoolName.trim() || settings.schoolName,
        headTeacherName: headTeacherName.trim(),
        examInchargeName: examInchargeName.trim(),
        certificateIssueDate: certificateIssueDate.trim(),
        headTeacherSignature,
        examInchargeSignature,
        classInchargeNames,
        classInchargeSignatures,
        defaultSession: defaultSession.trim() || '2026-2027',
        logoUrl: DEFAULT_LOGO_URL,
        passPercentage: Math.max(0, Math.min(100, Number(passPercentage) || 40)),
        gradingScale,
      });
      showToast('Restored default school crest.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to reset logo', 'error');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    try {
      await updateSettings({
        schoolName: schoolName.trim(),
        headTeacherName: headTeacherName.trim(),
        examInchargeName: examInchargeName.trim(),
        certificateIssueDate: certificateIssueDate.trim(),
        headTeacherSignature,
        examInchargeSignature,
        classInchargeNames,
        classInchargeSignatures,
        defaultSession: defaultSession.trim() || '2026-2027',
        logoUrl: logoUrl.trim() || DEFAULT_LOGO_URL,
        passPercentage: Math.max(0, Math.min(100, Number(passPercentage) || 40)),
        gradingScale,
      });
      showToast('School profile, certificate issue date, class incharges & signatures saved.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherUidInput.trim()) return;
    setUpdatingTeam(true);
    try {
      await addAuthorizedTeacher(teacherUidInput.trim(), teacherNameInput.trim() || 'Teacher');
      setTeacherUidInput('');
      setTeacherNameInput('');
      showToast('Authorized teacher granted Marks Entry access across workspace.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add teacher', 'error');
    } finally {
      setUpdatingTeam(false);
    }
  };

  const handleRemoveTeacher = async (uid: string) => {
    setUpdatingTeam(true);
    try {
      await removeAuthorizedTeacher(uid);
      showToast('Teacher access revoked.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke access', 'error');
    } finally {
      setUpdatingTeam(false);
    }
  };

  const handleDownloadBackup = () => {
    const payload = exportBackupJson();
    downloadJsonFile(`GHS_School_Backup_${new Date().toISOString().slice(0, 10)}.json`, payload);
    const saved = saveLocalBackupSnapshot(workspaceOwnerId, payload, 'manual');
    if (saved) setSnapshots(listLocalBackupSnapshots(workspaceOwnerId));
    showToast('Complete database JSON backup downloaded and saved to local recovery snapshots.');
  };

  const handleDownloadAllMarksBackup = () => {
    const payload = exportAllMarksBackupJson();
    downloadJsonFile(`GHS_All_Marks_Backup_${new Date().toISOString().slice(0, 10)}.json`, payload);
    showToast(
      `Downloaded marks backup (${payload.markSheets.length} sheet${payload.markSheets.length === 1 ? '' : 's'} across ${payload.examinations.length} exam${payload.examinations.length === 1 ? '' : 's'}).`
    );
  };

  const handleSaveInstantSnapshot = () => {
    const payload = exportBackupJson();
    const saved = saveLocalBackupSnapshot(workspaceOwnerId, payload, 'manual');
    if (!saved) {
      showToast('Browser storage is full. Please download the JSON backup file instead.', 'error');
      return;
    }
    setSnapshots(listLocalBackupSnapshots(workspaceOwnerId));
    showToast('Instant recovery snapshot saved in this browser.');
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.classes)) {
        throw new Error('Invalid backup JSON file format.');
      }
      const safety = saveLocalBackupSnapshot(
        workspaceOwnerId,
        exportBackupJson(),
        'auto-before-restore'
      );
      if (safety) setSnapshots(listLocalBackupSnapshots(workspaceOwnerId));

      const summary = await restoreBackupJson(parsed);
      showToast(
        `Backup restored: ${summary.classes} classes, ${summary.subjects} subjects, ${summary.students} students, ${summary.examinations} exams, and ${summary.markSheets} Marks Entry sheets.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Restore failed', 'error');
    } finally {
      setRestoring(false);
      e.target.value = '';
    }
  };

  const handleRestoreMarksOnlyFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoringMarksOnly(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const safety = saveLocalBackupSnapshot(
        workspaceOwnerId,
        exportBackupJson(),
        'auto-before-restore'
      );
      if (safety) setSnapshots(listLocalBackupSnapshots(workspaceOwnerId));

      const res = await restoreAllMarksJson(parsed);
      showToast(
        `Marks restored: ${res.entriesRestored} entries across ${res.sheetsRestored} sheet${res.sheetsRestored === 1 ? '' : 's'} in ${res.examsRestored} exam${res.examsRestored === 1 ? '' : 's'}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Marks restore failed', 'error');
    } finally {
      setRestoringMarksOnly(false);
    }
  };

  const handleRestoreSnapshot = async (snap: LocalBackupSnapshot) => {
    if (!isAdmin) return;
    setRestoring(true);
    try {
      const safety = saveLocalBackupSnapshot(
        workspaceOwnerId,
        exportBackupJson(),
        'auto-before-restore'
      );
      const summary = await restoreBackupJson(snap.payload);
      setConfirmSnapshotId(null);
      if (safety) setSnapshots(listLocalBackupSnapshots(workspaceOwnerId));
      showToast(
        `Snapshot restored: ${summary.classes} classes, ${summary.students} students, and ${summary.markSheets} mark sheets.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Snapshot restore failed', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleDeleteSnapshot = (snapshotId: string) => {
    setSnapshots(deleteLocalBackupSnapshot(workspaceOwnerId, snapshotId));
    if (confirmSnapshotId === snapshotId) setConfirmSnapshotId(null);
    showToast('Recovery snapshot removed.');
  };

  const handleRun500StudentTest = async () => {
    if (!isAdmin) return;
    setRunningStressTest(true);
    try {
      // 4 sections * 125 students = 500 students in batched Firestore writes!
      await seedStarterSchoolData(125);
      showToast('Bulk stress test completed: 500 students + 2 classes + Midterm marks created!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Stress test failed', 'error');
    } finally {
      setRunningStressTest(false);
    }
  };

  const handleCopyUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      showToast('Copied your User ID to clipboard.');
    } catch {
      showToast('Copy your User ID manually from the field.', 'info');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Settings &amp; Security</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Configure school details, editable grading criteria, Admin/Teacher permissions, and database backup &amp; restore.
          </p>
        </div>
        <PWAInstallButton />
      </div>

      {/* School Profile & Grading Criteria Form */}
      <form onSubmit={handleSaveSettings} className="space-y-6">
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-900">School Profile</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                School Name (displayed on Award Lists &amp; Result Cards)
              </label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Head Teacher&apos;s Name (Signature Line)
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={headTeacherName}
                onChange={(e) => setHeadTeacherName(e.target.value)}
                placeholder="e.g., Muhammad Murtaza"
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Default Academic Session
              </label>
              <input
                type="text"
                required
                disabled={!isAdmin}
                value={defaultSession}
                onChange={(e) => setDefaultSession(e.target.value)}
                placeholder="2026-2027"
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Minimum Pass Percentage (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                disabled={!isAdmin}
                value={passPercentage}
                onChange={(e) => setPassPercentage(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono-num disabled:bg-slate-50"
              />
            </div>

            <div className="md:col-span-2 pt-2 border-t border-slate-100">
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                School Logo (displayed on Result Cards, Award Lists &amp; Sidebar)
              </label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-20 h-20 rounded-xl border border-slate-300 bg-white p-1.5 flex items-center justify-center overflow-hidden shrink-0">
                  <img
                    src={logoUrl || DEFAULT_LOGO_URL}
                    alt="School Logo Preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO_URL;
                    }}
                  />
                </div>

                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={handleLogoFileChange}
                      className="hidden"
                    />
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          disabled={uploadingLogo}
                          onClick={() => logoInputRef.current?.click()}
                          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <Upload className="w-4 h-4" />
                          {uploadingLogo ? 'Uploading Logo...' : 'Upload School Logo'}
                        </button>
                        {logoUrl !== DEFAULT_LOGO_URL && (
                          <button
                            type="button"
                            disabled={uploadingLogo}
                            onClick={handleResetLogo}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reset to Default Crest
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      Supports PNG, JPG, WebP, or SVG. Automatically resized for crisp printing on Result Cards and saved immediately.
                    </span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Certificates Issue Date, Class Incharge Names & Official Signatures */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSignature className="w-5 h-5 text-[#0F5132]" />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Certificates Issue Date, Class Incharge Names &amp; Signatures
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Configure the Certificate Issue Date, Head Teacher &amp; Exam In-Charge signatures, and each Class Incharge&apos;s name &amp; signature for Performance Certificates, Result Cards, and Gazettes.
                </p>
              </div>
            </div>
            {isAdmin && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Dates & Signatures'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Performance Certificate Date of Issue
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <CalendarDays className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    disabled={!isAdmin}
                    value={certificateIssueDate}
                    onChange={(e) => setCertificateIssueDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono-num disabled:bg-slate-50"
                  />
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setCertificateIssueDate(new Date().toISOString().slice(0, 10))}
                    className="px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    Today
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Exam In-Charge / Controller Name
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={examInchargeName}
                onChange={(e) => setExamInchargeName(e.target.value)}
                placeholder="e.g., Sir Muhammad Tariq"
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
              />
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
              <SignatureField
                label={`Head Teacher / Principal Signature${
                  headTeacherName.trim() ? ` (${headTeacherName.trim()})` : ''
                }`}
                value={headTeacherSignature}
                disabled={!isAdmin}
                onChange={setHeadTeacherSignature}
                onError={(msg) => showToast(msg, 'error')}
              />
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60">
              <SignatureField
                label={`Exam In-Charge Signature${
                  examInchargeName.trim() ? ` (${examInchargeName.trim()})` : ''
                }`}
                value={examInchargeSignature}
                disabled={!isAdmin}
                onChange={setExamInchargeSignature}
                onError={(msg) => showToast(msg, 'error')}
              />
            </div>
          </div>

          {/* Class & Section Incharge Names and Signatures */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Class Incharge Names &amp; Teacher Signatures (Class-Wise)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Assign the Class Incharge teacher name and digital signature for each class/section. They appear automatically on Performance Certificates, Student Result Cards, and Gazette sheets.
              </p>
            </div>

            {classes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-xs text-slate-600">
                Create your school classes in the <strong>Classes</strong> module first to assign Class Incharge names and signatures here.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {classes.flatMap((cls) => {
                  const secs = cls.sections && cls.sections.length > 0 ? cls.sections : ['A'];
                  return secs.map((sec) => {
                    const key = getClassInchargeKey(cls.id, sec);
                    const currentName =
                      classInchargeNames[key] ?? classInchargeNames[cls.id] ?? '';
                    const currentSig =
                      classInchargeSignatures[key] ?? classInchargeSignatures[cls.id] ?? '';
                    return (
                      <div
                        key={key}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#0F5132]">
                            {cls.name} — Section {sec}
                          </span>
                          <span className="text-[11px] text-slate-500 font-mono-num">
                            {cls.academicSession}
                          </span>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Class Incharge Name
                          </label>
                          <input
                            type="text"
                            disabled={!isAdmin}
                            value={currentName}
                            onChange={(e) => {
                              const val = e.target.value;
                              setClassInchargeNames((prev) => ({
                                ...prev,
                                [key]: val,
                              }));
                            }}
                            placeholder={`Incharge name for ${cls.name} (${sec})`}
                            className="w-full px-3 py-2 min-h-[40px] rounded-lg border border-slate-300 bg-white text-xs sm:text-sm disabled:bg-slate-100"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Teacher / Class Incharge Signature
                          </label>
                          <SignatureField
                            compact
                            label={`${cls.name} (${sec}) Incharge Signature`}
                            value={currentSig}
                            disabled={!isAdmin}
                            onChange={(nextSig) =>
                              setClassInchargeSignatures((prev) => ({
                                ...prev,
                                [key]: nextSig,
                              }))
                            }
                            onError={(msg) => showToast(msg, 'error')}
                          />
                        </div>
                      </div>
                    );
                  });
                })}
              </div>
            )}
          </div>
        </section>

        {/* Editable Grading Criteria */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Grade &amp; Position Criteria
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Grades are evaluated automatically from highest minimum percentage to lowest. Class positions calculate automatically from Grand Total Obtained Marks.
              </p>
            </div>
            {isAdmin && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGradingScale(DEFAULT_GRADING_SCALE)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Defaults
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setGradingScale((prev) => [
                      ...prev,
                      { grade: 'F', minPercentage: 0, remarks: 'Needs Improvement' },
                    ])
                  }
                  disabled={gradingScale.length >= 10}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Tier
                </button>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3 w-24">Grade</th>
                  <th className="py-2.5 px-3 w-36">Min Percentage (%)</th>
                  <th className="py-2.5 px-3">Default Result Card Remark</th>
                  {isAdmin && <th className="py-2.5 px-3 w-16 text-right">Remove</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {gradingScale.map((rule, idx) => (
                  <tr key={idx}>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={rule.grade}
                        onChange={(e) =>
                          setGradingScale((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, grade: e.target.value } : r))
                          )
                        }
                        className="w-20 px-2.5 py-2 rounded-lg border border-slate-300 text-sm font-bold text-center disabled:bg-slate-50"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={!isAdmin}
                        value={rule.minPercentage}
                        onChange={(e) =>
                          setGradingScale((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, minPercentage: Number(e.target.value) || 0 } : r
                            )
                          )
                        }
                        className="w-28 px-2.5 py-2 rounded-lg border border-slate-300 text-sm font-mono-num disabled:bg-slate-50"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        disabled={!isAdmin}
                        value={rule.remarks}
                        onChange={(e) =>
                          setGradingScale((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, remarks: e.target.value } : r))
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
                      />
                    </td>
                    {isAdmin && (
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          disabled={gradingScale.length <= 1}
                          onClick={() =>
                            setGradingScale((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {isAdmin && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save School & Grading Settings'}
              </button>
            </div>
          )}
        </section>
      </form>

      {/* Role & Access Security (Admin vs Authorized Teachers) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#0F5132]" />
          <h2 className="text-base font-bold text-slate-900">
            Access Control &amp; Multi-Device Sync
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
            <p className="font-semibold text-slate-700">Your Account</p>
            <p className="text-slate-600">
              Role:{' '}
              <strong className="text-[#0F5132]">
                {isAdmin
                  ? user?.email?.toLowerCase() === 'murtazaestscience@gmail.com'
                    ? 'MurtazaES-03457670878 (Administrator)'
                    : 'Administrator (Full School Access)'
                  : 'Authorized Teacher (Marks Entry)'}
              </strong>
            </p>
            <p className="text-slate-600">Signed in as: {user?.email || 'Not signed in'}</p>
            <div className="pt-1 flex items-center gap-2">
              <span className="text-slate-500">Your User ID:</span>
              <code className="font-mono-num text-[11px] bg-white border border-slate-200 px-2 py-0.5 rounded truncate max-w-[180px]">
                {user?.uid}
              </code>
              <button
                type="button"
                onClick={handleCopyUid}
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 cursor-pointer"
                title="Copy User ID"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {availableWorkspaces.length > 1 && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <p className="font-semibold text-slate-700">Active School Workspace</p>
              <select
                value={workspaceOwnerId}
                onChange={(e) => switchWorkspace(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
              >
                {availableWorkspaces.map((ws) => (
                  <option key={ws.ownerId} value={ws.ownerId}>
                    {ws.schoolName}{' '}
                    {ws.ownerId === user?.uid
                      ? '(Your Admin Workspace)'
                      : isAdmin
                        ? '(School Workspace — Admin Access)'
                        : '(Shared Teacher Access)'}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {isAdmin && (
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <p className="text-xs text-slate-600">
              Grant teachers permission to enter and update student marks on active assessments from their own Android devices. Teachers are strictly blocked by Firestore Security Rules from deleting students, classes, subjects, or mark sheets.
            </p>
            <form onSubmit={handleAddTeacher} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                value={teacherUidInput}
                onChange={(e) => setTeacherUidInput(e.target.value)}
                placeholder="Teacher's User ID (UID)"
                className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-xs font-mono-num"
              />
              <input
                type="text"
                value={teacherNameInput}
                onChange={(e) => setTeacherNameInput(e.target.value)}
                placeholder="Teacher Name (e.g., Sir Imran)"
                className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-xs"
              />
              <button
                type="submit"
                disabled={updatingTeam}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                {updatingTeam ? 'Updating...' : 'Authorize Teacher'}
              </button>
            </form>

            {settings.memberUids.length > 0 && (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {settings.memberUids.map((uid) => (
                  <div key={uid} className="px-4 py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">
                        {settings.teacherNames?.[uid] || 'Authorized Teacher'}
                      </span>
                      <span className="font-mono-num text-slate-500 ml-2">{uid}</span>
                    </div>
                    <button
                      type="button"
                      disabled={updatingTeam}
                      onClick={() => handleRemoveTeacher(uid)}
                      className="text-red-700 font-medium hover:underline cursor-pointer"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Database & Marks Backup, Restore & Local Snapshots */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-[#0F5132]" />
            <h2 className="text-base font-bold text-slate-900">
              Database &amp; Marks Backup &amp; Restore
            </h2>
          </div>
          <button
            type="button"
            onClick={handleSaveInstantSnapshot}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-[#0F5132]" />
            Save Instant Snapshot
          </button>
        </div>

        <p className="text-xs text-slate-600">
          All records are permanently stored in cloud Firestore with local offline caching. Download a complete school backup or a dedicated Marks-Only backup anytime, or restore from a saved file or browser recovery snapshot.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-semibold hover:bg-[#0c4228] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download Full Backup (.json)
          </button>

          <button
            type="button"
            onClick={handleDownloadAllMarksBackup}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#0F5132]" />
            Download All Marks Backup (.json)
          </button>

          {isAdmin && (
            <>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json"
                onChange={handleRestoreFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={restoring || restoringMarksOnly}
                onClick={() => restoreInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#0F5132]" />
                {restoring ? 'Restoring...' : 'Restore Full Backup (.json)'}
              </button>

              <input
                ref={marksRestoreInputRef}
                type="file"
                accept=".json"
                onChange={handleRestoreMarksOnlyFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={restoringMarksOnly || restoring}
                onClick={() => marksRestoreInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#0F5132]" />
                {restoringMarksOnly ? 'Restoring Marks...' : 'Restore Marks Only (.json)'}
              </button>

              <button
                type="button"
                disabled={runningStressTest}
                onClick={handleRun500StudentTest}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-emerald-300 bg-emerald-50/50 text-[#0F5132] text-sm font-medium hover:bg-emerald-50 disabled:opacity-50 cursor-pointer"
              >
                {runningStressTest ? 'Generating 500 students...' : 'Run 500-Student Bulk Load Test'}
              </button>
            </>
          )}
        </div>

        <p className="text-xs text-slate-500 font-mono-num">
          Current Workspace Footprint: {classes.length} classes · {subjects.length} subjects · {students.length} students · {examinations.length} exams · {markSheets.length} mark sheets
        </p>

        {/* Browser Local Recovery Snapshots */}
        {snapshots.length > 0 && (
          <div className="pt-3 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <History className="w-4 h-4 text-[#0F5132]" />
              <span>Local Recovery Snapshots ({snapshots.length})</span>
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {snapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-white"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {snap.label}{' '}
                      <span className="font-mono-num font-normal text-slate-500">
                        · {new Date(snap.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                      {snap.counts.classes} classes · {snap.counts.students} students · {snap.counts.examinations} exams · {snap.counts.markSheets} mark sheets
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadJsonFile(
                          `GHS_Snapshot_${snap.createdAt.slice(0, 10)}.json`,
                          snap.payload
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#0F5132]" />
                      Download
                    </button>
                    {isAdmin &&
                      (confirmSnapshotId === snap.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={restoring}
                            onClick={() => void handleRestoreSnapshot(snap)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
                          >
                            {restoring ? 'Restoring...' : 'Confirm Restore'}
                          </button>
                          <button
                            type="button"
                            disabled={restoring}
                            onClick={() => setConfirmSnapshotId(null)}
                            className="px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmSnapshotId(snap.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50/50 text-xs font-semibold text-[#0F5132] hover:bg-emerald-50 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => handleDeleteSnapshot(snap.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      title="Delete snapshot"
                      aria-label="Delete snapshot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
