import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Loader2,
  Lock,
  NotebookText,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  ScanLine,
  Search,
  Send,
  Trash2,
  Upload,
  UserPlus,
  UserX,
  X,
  ZoomIn,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { downloadJsonFile } from '../utils/localBackup';
import {
  type Examination,
  type ExamSubjectConfig,
  type MarkEntry,
  type NavTab,
  type SchoolClass,
} from '../types/school';
import {
  buildMarkSheetId,
  compareStudentsByRoll,
  naturalCompareRoll,
} from '../utils/calculations';

interface Props {
  initialExamId?: string;
  onExamChange?: (examId: string) => void;
  onNavigate?: (tab: NavTab) => void;
  onOpenClassAwardList?: (examId: string) => void;
}

type ScanLayoutMode = 'subject-wise' | 'class-wise';

interface QueuedScanPage {
  id: string;
  name: string;
  mimeType: string;
  isPdf: boolean;
  previewUrl: string;
  file: File;
  rotation: 0 | 90 | 180 | 270;
  status: 'ready' | 'scanning' | 'done' | 'error';
  extractedCount?: number;
  unmatchedCount?: number;
  errorMessage?: string;
}

interface ScannedRowMeta {
  confidence: 'high' | 'medium' | 'low';
  needsReview: boolean;
  note: string;
  editedByUser: boolean;
  sourcePageName: string;
}

interface ScanApiRow {
  studentId: string;
  rollNumber: string;
  marks: number | null;
  absent: boolean;
  confidence: 'high' | 'medium' | 'low';
  needsReview: boolean;
  note: string;
}

interface ClassWiseSubjectCell {
  marks: number | null;
  absent: boolean;
}

interface ScanApiClassRow {
  studentId: string;
  rollNumber: string;
  subjects: Record<string, ClassWiseSubjectCell>;
  confidence: 'high' | 'medium' | 'low';
  needsReview: boolean;
  note: string;
}

interface UnmatchedScanRow {
  id: string;
  srNo: string;
  rollNumber: string;
  studentName: string;
  marks: number | null;
  absent: boolean;
  rawText: string;
  note: string;
}

interface ScanApiResponse {
  detectedClass?: string;
  detectedSubject?: string;
  detectedExam?: string;
  detectedSheetType?: string;
  sheetSummary?: string;
  rows?: ScanApiRow[];
  classRows?: ScanApiClassRow[];
  unmatchedRows?: Omit<UnmatchedScanRow, 'id'>[];
  error?: string;
}

interface SuggestedTargetMatch {
  examId: string;
  classId: string;
  className: string;
  section: string;
  examName: string;
  subjectId: string;
  subjectName: string;
}

interface PendingNavigationGuard {
  label: string;
  confirmLabel: string;
  action: () => void;
}

type ReviewFilter = 'all' | 'scanned' | 'review' | 'blank';
type SaveMergeMode = 'merge' | 'replace';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMAGE_DIMENSION = 2400;

function makePageId(): string {
  return `scan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeToken(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function stringsLikelyMatch(detected: string, candidate: string): boolean {
  const d = normalizeToken(detected);
  const c = normalizeToken(candidate);
  if (!d || !c) return false;
  if (d.includes(c) || c.includes(d)) return true;
  const dTokens = d.split(' ').filter((t) => t.length >= 2);
  const cTokens = c.split(' ').filter((t) => t.length >= 2);
  if (dTokens.length === 0 || cTokens.length === 0) return false;
  return cTokens.every((ct) => dTokens.some((dt) => dt.includes(ct) || ct.includes(dt)));
}

function stringsLikelyMismatch(detected: string, expected: string): boolean {
  const d = normalizeToken(detected);
  const e = normalizeToken(expected);
  if (!d || !e) return false;
  if (d.includes(e) || e.includes(d)) return false;
  const dTokens = d.split(' ').filter((t) => t.length >= 2);
  const eTokens = e.split(' ').filter((t) => t.length >= 2);
  if (dTokens.length === 0 || eTokens.length === 0) return false;
  const overlap = eTokens.some((et) => dTokens.some((dt) => dt.includes(et) || et.includes(dt)));
  return !overlap;
}

function getSubjectTotalMax(sub: Pick<ExamSubjectConfig, 'paper1MaxMarks' | 'paper2MaxMarks'> | null | undefined): number {
  if (!sub) return 0;
  return (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
}

function findBestMatchingTarget(params: {
  detectedClass: string;
  detectedSubject: string;
  detectedExam: string;
  activeExam: Examination | null;
  activeSubject: ExamSubjectConfig | null;
  activeClassName: string;
  sortedExaminations: Examination[];
  classMap: Map<string, SchoolClass>;
  layoutMode: ScanLayoutMode;
}): SuggestedTargetMatch | null {
  const {
    detectedClass,
    detectedSubject,
    detectedExam,
    activeExam,
    activeSubject,
    activeClassName,
    sortedExaminations,
    classMap,
    layoutMode,
  } = params;

  const detClass = detectedClass.trim();
  const detSub = detectedSubject.trim();
  const detExam = detectedExam.trim();
  if (!detClass && !detSub) return null;

  const currentClassOk = !detClass || !stringsLikelyMismatch(detClass, activeClassName);
  const currentSubOk =
    layoutMode === 'class-wise' ||
    !detSub ||
    !activeSubject ||
    !stringsLikelyMismatch(detSub, activeSubject.subjectName);

  if (currentClassOk && currentSubOk) return null;

  const orderedExams = activeExam
    ? [activeExam, ...sortedExaminations.filter((e) => e.id !== activeExam.id)]
    : sortedExaminations;

  let best: { score: number; match: SuggestedTargetMatch } | null = null;

  for (const ex of orderedExams) {
    const cName = classMap.get(ex.classId)?.name || '';
    const classHit =
      !detClass ||
      stringsLikelyMatch(detClass, `${cName} ${ex.section}`) ||
      stringsLikelyMatch(detClass, cName);
    if (!classHit) continue;

    const examBonus = detExam && stringsLikelyMatch(detExam, ex.name) ? 2 : 0;
    const sectionBonus =
      detClass && stringsLikelyMatch(detClass, `${cName} ${ex.section}`) ? 2 : 0;
    const sameExamBonus = activeExam && ex.id === activeExam.id ? 1 : 0;

    if (layoutMode === 'class-wise') {
      if (activeExam && ex.id === activeExam.id) continue;
      const firstSub = ex.subjects?.[0];
      if (!firstSub) continue;
      const score = 10 + examBonus + sectionBonus;
      if (!best || score > best.score) {
        best = {
          score,
          match: {
            examId: ex.id,
            classId: ex.classId,
            className: cName,
            section: ex.section,
            examName: ex.name,
            subjectId: firstSub.subjectId,
            subjectName: firstSub.subjectName,
          },
        };
      }
      continue;
    }

    for (const sub of ex.subjects || []) {
      const subHit = !detSub || stringsLikelyMatch(detSub, sub.subjectName);
      if (!subHit) continue;
      if (activeExam && activeSubject && ex.id === activeExam.id && sub.subjectId === activeSubject.subjectId) {
        continue;
      }

      const exactSubBonus =
        detSub && normalizeToken(detSub) === normalizeToken(sub.subjectName) ? 3 : 0;
      const score = 10 + examBonus + sectionBonus + sameExamBonus + exactSubBonus;
      if (!best || score > best.score) {
        best = {
          score,
          match: {
            examId: ex.id,
            classId: ex.classId,
            className: cName,
            section: ex.section,
            examName: ex.name,
            subjectId: sub.subjectId,
            subjectName: sub.subjectName,
          },
        };
      }
    }
  }

  return best?.match || null;
}

async function readFileAsBase64(file: File): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.replace(/^data:[^;]+;base64,/, '');
      if (!base64) {
        reject(new Error('Could not read uploaded file.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

async function prepareScanPayload(
  page: QueuedScanPage
): Promise<{ imageBase64: string; mimeType: string }> {
  if (page.isPdf) {
    if (page.file.size > MAX_FILE_BYTES) {
      throw new Error('PDF file exceeds 10 MB limit. Please upload a smaller scan.');
    }
    const base64 = await readFileAsBase64(page.file);
    return { imageBase64: base64, mimeType: 'application/pdf' };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Canvas decode failed'));
      image.src = page.previewUrl;
    });

    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;
    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(naturalW, naturalH, 1));
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const swapAxes = page.rotation === 90 || page.rotation === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swapAxes ? targetH : targetW;
    canvas.height = swapAxes ? targetW : targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((page.rotation * Math.PI) / 180);
    ctx.drawImage(img, -targetW / 2, -targetH / 2, targetW, targetH);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    if (dataUrl.length > 10_000_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    }
    const base64 = dataUrl.replace(/^data:[^;]+;base64,/, '');
    return { imageBase64: base64, mimeType: 'image/jpeg' };
  } catch {
    // Fallback: send original supported image file directly if Canvas decode fails
    if (page.file.size <= MAX_FILE_BYTES) {
      const rawType = page.mimeType === 'image/jpg' ? 'image/jpeg' : page.mimeType;
      if (rawType === 'image/jpeg' || rawType === 'image/png' || rawType === 'image/webp') {
        const base64 = await readFileAsBase64(page.file);
        return { imageBase64: base64, mimeType: rawType };
      }
    }
    throw new Error(
      'Could not read this image format. Please upload a standard JPG, PNG, WebP photo, or PDF scan.'
    );
  }
}

export const MarkingByScanView: React.FC<Props> = ({
  initialExamId,
  onExamChange,
  onNavigate,
  onOpenClassAwardList,
}) => {
  const {
    user,
    settings,
    classes,
    students,
    examinations,
    markSheets,
    isAdmin,
    saveMarkSheet,
    exportExamMarksJson,
    restoreExamMarksJson,
    showToast,
  } = useSchool();

  // Target selection state
  const [sheetLayoutMode, setSheetLayoutMode] = useState<ScanLayoutMode>('subject-wise');
  const [selectedClassId, setSelectedClassId] = useState<string>('all');
  const [selectedExamId, setSelectedExamId] = useState<string>(initialExamId || '');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');

  // Queued scan pages & active preview (preserved across target switches!)
  const [pages, setPages] = useState<QueuedScanPage[]>([]);
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [zoomModalOpen, setZoomModalOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  // Live camera capture modal state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCameraInputRef = useRef<HTMLInputElement | null>(null);
  const marksRestoreInputRef = useRef<HTMLInputElement | null>(null);
  const [restoringMarks, setRestoringMarks] = useState(false);
  const resultsSectionRef = useRef<HTMLElement | null>(null);

  // OCR scan execution & extracted draft state
  const [scanning, setScanning] = useState(false);
  const [scanProgressText, setScanProgressText] = useState<string>('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [detectedHeader, setDetectedHeader] = useState<{
    detectedClass: string;
    detectedSubject: string;
    detectedExam: string;
    detectedSheetType: string;
    sheetSummary: string;
  } | null>(null);
  const [unmatchedRows, setUnmatchedRows] = useState<UnmatchedScanRow[]>([]);
  const [pendingAutoRescan, setPendingAutoRescan] = useState(false);
  const [targetChangedSinceScan, setTargetChangedSinceScan] = useState(false);

  // Scanned & editable marks state (subject-wise AND class-wise multi-subject)
  const [marksDraft, setMarksDraft] = useState<Record<string, MarkEntry>>({});
  const [classDraft, setClassDraft] = useState<Record<string, Record<string, MarkEntry>>>({});
  const [scanMetaByStudent, setScanMetaByStudent] = useState<Record<string, ScannedRowMeta>>({});
  const [editingRaw, setEditingRaw] = useState<{ key: string; value: string } | null>(null);
  const [limitWarnKey, setLimitWarnKey] = useState<string | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [mergeMode, setMergeMode] = useState<SaveMergeMode>('merge');
  const [hasUnsubmittedScan, setHasUnsubmittedScan] = useState(false);
  const [pendingGuard, setPendingGuard] = useState<PendingNavigationGuard | null>(null);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [lastSubmittedInfo, setLastSubmittedInfo] = useState<{
    examId: string;
    examName: string;
    className: string;
    section: string;
    subjectId: string;
    subjectName: string;
    savedCount: number;
    totalStudents: number;
    subjectCount?: number;
  } | null>(null);

  const cellRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const pagesRef = useRef<QueuedScanPage[]>([]);
  const prevTargetKeyRef = useRef<string>('');
  const autoSwitchAttemptRef = useRef<string>('');

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  // Revoke object URLs & stop camera stream on unmount
  useEffect(() => {
    return () => {
      for (const p of pagesRef.current) {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const sortedClasses = useMemo(
    () => [...classes].sort((a, b) => naturalCompareRoll(a.name, b.name)),
    [classes]
  );

  const sortedExaminations = useMemo(() => {
    return [...examinations].sort((a, b) => {
      const clsA = classMap.get(a.classId)?.name || '';
      const clsB = classMap.get(b.classId)?.name || '';
      const cmpClass = naturalCompareRoll(clsA, clsB);
      if (cmpClass !== 0) return cmpClass;
      const cmpSec = a.section.localeCompare(b.section);
      if (cmpSec !== 0) return cmpSec;
      return a.name.localeCompare(b.name);
    });
  }, [examinations, classMap]);

  const classFilteredExams = useMemo(() => {
    if (selectedClassId === 'all') return sortedExaminations;
    return sortedExaminations.filter((e) => e.classId === selectedClassId);
  }, [sortedExaminations, selectedClassId]);

  const lastSyncedInitialExamRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      initialExamId &&
      initialExamId !== lastSyncedInitialExamRef.current &&
      sortedExaminations.some((e) => e.id === initialExamId)
    ) {
      lastSyncedInitialExamRef.current = initialExamId;
      setSelectedClassId('all');
      setSelectedExamId(initialExamId);
    }
  }, [initialExamId, sortedExaminations]);

  useEffect(() => {
    if (classFilteredExams.length === 0) {
      if (selectedExamId !== '') setSelectedExamId('');
      return;
    }
    if (!selectedExamId || !classFilteredExams.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(classFilteredExams[0].id);
    }
  }, [classFilteredExams, selectedExamId]);

  useEffect(() => {
    if (selectedExamId) {
      onExamChange?.(selectedExamId);
    }
  }, [selectedExamId, onExamChange]);

  const activeExam = useMemo(
    () => classFilteredExams.find((e) => e.id === selectedExamId) || null,
    [classFilteredExams, selectedExamId]
  );

  const activeClassName = activeExam ? classMap.get(activeExam.classId)?.name || 'Class' : '';
  const isLockedForUser = Boolean(activeExam?.status === 'locked' && !isAdmin);

  const examStudents = useMemo(() => {
    if (!activeExam) return [];
    return students
      .filter((s) => s.classId === activeExam.classId && s.section === activeExam.section)
      .sort(compareStudentsByRoll);
  }, [students, activeExam]);

  const markSheetById = useMemo(() => {
    const map = new Map<string, (typeof markSheets)[number]>();
    for (const ms of markSheets) {
      map.set(ms.id, ms);
    }
    return map;
  }, [markSheets]);

  const scopedSubjects = useMemo(() => {
    if (!activeExam) return [] as ExamSubjectConfig[];
    return activeExam.subjects.filter((s) => getSubjectTotalMax(s) > 0);
  }, [activeExam]);

  const getSavedSubjectEntry = useCallback(
    (examId: string, subjectId: string, studentId: string, maxMarks: number): MarkEntry | undefined => {
      const p1Entry = markSheetById.get(buildMarkSheetId(examId, subjectId, 1))?.entries?.[studentId];
      const p2Entry = markSheetById.get(buildMarkSheetId(examId, subjectId, 2))?.entries?.[studentId];
      const has1 = Boolean(p1Entry && (p1Entry.absent || typeof p1Entry.obtained === 'number'));
      const has2 = Boolean(p2Entry && (p2Entry.absent || typeof p2Entry.obtained === 'number'));
      if (!has1 && !has2) return undefined;
      if (has1 && !has2) return p1Entry;
      if (!has1 && has2) return p2Entry;
      const isAbsent = Boolean(p1Entry?.absent) && Boolean(p2Entry?.absent);
      if (isAbsent) return { obtained: null, absent: true };
      const sum =
        (typeof p1Entry?.obtained === 'number' && !p1Entry.absent ? p1Entry.obtained : 0) +
        (typeof p2Entry?.obtained === 'number' && !p2Entry.absent ? p2Entry.obtained : 0);
      return {
        obtained: maxMarks > 0 ? Math.min(maxMarks, Math.round(sum * 100) / 100) : Math.round(sum * 100) / 100,
        absent: false,
      };
    },
    [markSheetById]
  );

  // Subject completion metrics for quick picker
  const subjectStatuses = useMemo(() => {
    if (!activeExam) return [];
    const totalStudents = examStudents.length;
    return scopedSubjects.map((sub) => {
      const subMax = getSubjectTotalMax(sub);
      let entered = 0;
      for (const st of examStudents) {
        const entry = getSavedSubjectEntry(activeExam.id, sub.subjectId, st.id, subMax);
        if (entry && (entry.absent || typeof entry.obtained === 'number')) {
          entered++;
        }
      }

      const status: 'empty' | 'saved' | 'submitted' =
        entered === 0
          ? 'empty'
          : totalStudents > 0 && entered === totalStudents
            ? 'submitted'
            : 'saved';

      return { subject: sub, entered, totalStudents, status };
    });
  }, [activeExam, scopedSubjects, examStudents, getSavedSubjectEntry]);

  useEffect(() => {
    if (scopedSubjects.length === 0) {
      if (selectedSubjectId !== '') setSelectedSubjectId('');
      return;
    }
    if (!selectedSubjectId || !scopedSubjects.some((s) => s.subjectId === selectedSubjectId)) {
      const firstEmpty = subjectStatuses.find((s) => s.status === 'empty');
      setSelectedSubjectId(firstEmpty ? firstEmpty.subject.subjectId : scopedSubjects[0].subjectId);
    }
  }, [scopedSubjects, selectedSubjectId, subjectStatuses]);

  const activeSubject = useMemo(
    () => scopedSubjects.find((s) => s.subjectId === selectedSubjectId) || null,
    [scopedSubjects, selectedSubjectId]
  );
  const activeSubjectMax = useMemo(() => getSubjectTotalMax(activeSubject), [activeSubject]);

  // Saved entries from Firestore for active exam + subject
  const savedEntries = useMemo<Record<string, MarkEntry>>(() => {
    if (!activeExam || !activeSubject) return {};
    const out: Record<string, MarkEntry> = {};
    for (const st of examStudents) {
      const e = getSavedSubjectEntry(activeExam.id, activeSubject.subjectId, st.id, activeSubjectMax);
      if (e) out[st.id] = e;
    }
    return out;
  }, [activeExam, activeSubject, activeSubjectMax, examStudents, getSavedSubjectEntry]);

  // When changing target exam/subject/layout, reset extracted draft marks ONLY — keep uploaded scan pages!
  const targetKey =
    sheetLayoutMode === 'class-wise'
      ? `${activeExam?.id || ''}|ALL|${sheetLayoutMode}`
      : `${activeExam?.id || ''}|${activeSubject?.subjectId || ''}|${sheetLayoutMode}`;
  useEffect(() => {
    if (prevTargetKeyRef.current === '') {
      prevTargetKeyRef.current = targetKey;
      return;
    }
    if (prevTargetKeyRef.current === targetKey) return;
    prevTargetKeyRef.current = targetKey;

    setMarksDraft({});
    setClassDraft({});
    setScanMetaByStudent({});
    setUnmatchedRows([]);
    setScanError(null);
    setEditingRaw(null);
    setLimitWarnKey(null);
    setReviewFilter('all');
    setHasUnsubmittedScan(false);
    setPendingGuard(null);

    if (pagesRef.current.length > 0) {
      setTargetChangedSinceScan(true);
      setPages((prev) =>
        prev.map((p) => ({
          ...p,
          status: 'ready',
          extractedCount: undefined,
          unmatchedCount: undefined,
          errorMessage: undefined,
        }))
      );
    } else {
      setDetectedHeader(null);
      setTargetChangedSinceScan(false);
    }
  }, [targetKey]);

  const activePreviewPage = useMemo(
    () => pages.find((p) => p.id === activePreviewId) || pages[0] || null,
    [pages, activePreviewId]
  );

  // Suggest switching to matching Class + Subject if detected header matches another class/subject
  const suggestedTarget = useMemo(() => {
    if (!detectedHeader || !activeExam) return null;
    return findBestMatchingTarget({
      detectedClass: detectedHeader.detectedClass,
      detectedSubject: detectedHeader.detectedSubject,
      detectedExam: detectedHeader.detectedExam,
      activeExam,
      activeSubject,
      activeClassName,
      sortedExaminations,
      classMap,
      layoutMode: sheetLayoutMode,
    });
  }, [
    detectedHeader,
    activeExam,
    activeSubject,
    activeClassName,
    sortedExaminations,
    classMap,
    sheetLayoutMode,
  ]);

  // Header mismatch heuristic
  const headerMismatchReasons = useMemo(() => {
    if (!detectedHeader) return [] as string[];
    const reasons: string[] = [];
    if (
      sheetLayoutMode === 'subject-wise' &&
      activeSubject &&
      detectedHeader.detectedSubject &&
      stringsLikelyMismatch(detectedHeader.detectedSubject, activeSubject.subjectName)
    ) {
      reasons.push(
        `Scanned subject "${detectedHeader.detectedSubject}" differs from selected "${activeSubject.subjectName}"`
      );
    }
    if (
      detectedHeader.detectedClass &&
      activeClassName &&
      stringsLikelyMismatch(detectedHeader.detectedClass, activeClassName)
    ) {
      reasons.push(
        `Scanned class "${detectedHeader.detectedClass}" differs from selected "${activeClassName}"`
      );
    }
    return reasons;
  }, [detectedHeader, sheetLayoutMode, activeSubject, activeClassName]);

  // Effective displayed entry for each student (respecting Merge vs Replace mode)
  const effectiveEntriesByStudent = useMemo(() => {
    const map = new Map<
      string,
      {
        entry: MarkEntry | undefined;
        isScannedOrEdited: boolean;
        hasSavedOnly: boolean;
      }
    >();

    for (const st of examStudents) {
      const hasMeta = Boolean(scanMetaByStudent[st.id]);
      const draft = marksDraft[st.id];
      const hasDraft =
        hasMeta || Boolean(draft && (draft.absent || typeof draft.obtained === 'number'));

      if (hasDraft) {
        const entry =
          draft !== undefined
            ? draft
            : mergeMode === 'merge'
              ? savedEntries[st.id]
              : undefined;
        map.set(st.id, { entry, isScannedOrEdited: true, hasSavedOnly: false });
      } else if (mergeMode === 'merge') {
        const saved = savedEntries[st.id];
        const hasSaved = Boolean(saved && (saved.absent || typeof saved.obtained === 'number'));
        map.set(st.id, { entry: saved, isScannedOrEdited: false, hasSavedOnly: hasSaved });
      } else {
        map.set(st.id, {
          entry: undefined,
          isScannedOrEdited: false,
          hasSavedOnly: false,
        });
      }
    }
    return map;
  }, [examStudents, marksDraft, scanMetaByStudent, mergeMode, savedEntries]);

  // Effective entries for Class-Wise Multi-Subject Mode
  const effectiveClassEntriesByStudent = useMemo(() => {
    const map = new Map<
      string,
      {
        subjects: Record<string, MarkEntry>;
        isScannedOrEdited: boolean;
      }
    >();
    if (!activeExam || sheetLayoutMode !== 'class-wise') return map;

    for (const st of examStudents) {
      const stuDraft = classDraft[st.id] || {};
      const hasMeta = Boolean(scanMetaByStudent[st.id]);
      let hasDraftCell = hasMeta;
      const mergedSubs: Record<string, MarkEntry> = {};

      for (const sub of scopedSubjects) {
        const dCell = stuDraft[sub.subjectId];
        if (dCell !== undefined) {
          hasDraftCell = true;
        }
        const saved = getSavedSubjectEntry(
          activeExam.id,
          sub.subjectId,
          st.id,
          getSubjectTotalMax(sub)
        );
        const eff = dCell !== undefined ? dCell : mergeMode === 'merge' ? saved : undefined;
        if (eff) {
          mergedSubs[sub.subjectId] = eff;
        }
      }

      map.set(st.id, { subjects: mergedSubs, isScannedOrEdited: hasDraftCell });
    }
    return map;
  }, [
    activeExam,
    sheetLayoutMode,
    examStudents,
    classDraft,
    scanMetaByStudent,
    scopedSubjects,
    getSavedSubjectEntry,
    mergeMode,
  ]);

  // Live tallies for the review sheet
  const reviewStats = useMemo(() => {
    const passThreshold = Number.isFinite(settings.passPercentage) ? settings.passPercentage : 40;
    const maxTotal = activeSubjectMax;

    let scannedCount = 0;
    let needsReviewCount = 0;
    let populatedCount = 0;
    let blankCount = 0;
    let absentCount = 0;
    let passCount = 0;
    let failCount = 0;

    for (const st of examStudents) {
      const eff = effectiveEntriesByStudent.get(st.id);
      const meta = scanMetaByStudent[st.id];
      if (eff?.isScannedOrEdited) scannedCount++;
      if (meta?.needsReview && !meta.editedByUser) needsReviewCount++;

      const entry = eff?.entry;
      const hasMark = Boolean(entry && (entry.absent || typeof entry.obtained === 'number'));

      if (!hasMark) {
        blankCount++;
        continue;
      }

      populatedCount++;
      if (entry?.absent) {
        absentCount++;
        continue;
      }

      const obtained = typeof entry?.obtained === 'number' ? entry.obtained : 0;
      const pct = maxTotal > 0 ? (obtained / maxTotal) * 100 : 0;
      if (pct >= passThreshold) passCount++;
      else failCount++;
    }

    return {
      totalStudents: examStudents.length,
      scannedCount,
      needsReviewCount,
      populatedCount,
      blankCount,
      absentCount,
      passCount,
      failCount,
      maxTotal,
    };
  }, [
    examStudents,
    effectiveEntriesByStudent,
    scanMetaByStudent,
    activeSubjectMax,
    settings.passPercentage,
  ]);

  const classReviewStats = useMemo(() => {
    let scannedCount = 0;
    let needsReviewCount = 0;
    let populatedStudentsCount = 0;
    let populatedCells = 0;
    const touchedSubjectIds = new Set<string>();

    for (const st of examStudents) {
      const eff = effectiveClassEntriesByStudent.get(st.id);
      const meta = scanMetaByStudent[st.id];
      if (eff?.isScannedOrEdited) scannedCount++;
      if (meta?.needsReview && !meta.editedByUser) needsReviewCount++;

      let stuHasAny = false;
      for (const sub of scopedSubjects) {
        const cell = eff?.subjects?.[sub.subjectId];
        if (cell && (cell.absent || typeof cell.obtained === 'number')) {
          populatedCells++;
          stuHasAny = true;
          touchedSubjectIds.add(sub.subjectId);
        }
      }
      if (stuHasAny) populatedStudentsCount++;
    }

    return {
      totalStudents: examStudents.length,
      scannedCount,
      needsReviewCount,
      populatedStudentsCount,
      populatedCells,
      populatedSubjectsCount: touchedSubjectIds.size,
      blankCount: Math.max(0, examStudents.length - populatedStudentsCount),
    };
  }, [examStudents, effectiveClassEntriesByStudent, scanMetaByStudent, scopedSubjects]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return examStudents.filter((st) => {
      if (q) {
        const hit =
          st.rollNumber.toLowerCase().includes(q) ||
          st.studentName.toLowerCase().includes(q) ||
          st.fatherName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      const meta = scanMetaByStudent[st.id];
      if (sheetLayoutMode === 'class-wise') {
        const eff = effectiveClassEntriesByStudent.get(st.id);
        const hasAny = scopedSubjects.some((sub) => {
          const c = eff?.subjects?.[sub.subjectId];
          return Boolean(c && (c.absent || typeof c.obtained === 'number'));
        });
        if (reviewFilter === 'scanned') return Boolean(eff?.isScannedOrEdited);
        if (reviewFilter === 'review') return Boolean(meta?.needsReview && !meta.editedByUser);
        if (reviewFilter === 'blank') return !hasAny;
        return true;
      }

      const eff = effectiveEntriesByStudent.get(st.id);
      const hasMark = Boolean(eff?.entry && (eff.entry.absent || typeof eff.entry.obtained === 'number'));

      if (reviewFilter === 'scanned') return Boolean(eff?.isScannedOrEdited);
      if (reviewFilter === 'review') return Boolean(meta?.needsReview && !meta.editedByUser);
      if (reviewFilter === 'blank') return !hasMark;
      return true;
    });
  }, [
    examStudents,
    studentSearch,
    reviewFilter,
    sheetLayoutMode,
    effectiveClassEntriesByStudent,
    scopedSubjects,
    effectiveEntriesByStudent,
    scanMetaByStudent,
  ]);

  // Core OCR execution function — works on explicit page list OR current queued pages
  const runScanOnSpecificPages = useCallback(
    async (targetPages: QueuedScanPage[], clearPreviousBeforeScan: boolean) => {
      if (!user || !activeExam || examStudents.length === 0) return;
      if (sheetLayoutMode === 'subject-wise' && !activeSubject) return;
      if (sheetLayoutMode === 'class-wise' && scopedSubjects.length === 0) return;
      if (targetPages.length === 0) return;

      setScanning(true);
      setScanError(null);
      setTargetChangedSinceScan(false);
      setLastSubmittedInfo(null);

      if (clearPreviousBeforeScan) {
        setMarksDraft({});
        setClassDraft({});
        setScanMetaByStudent({});
        setUnmatchedRows([]);
        setDetectedHeader(null);
        setHasUnsubmittedScan(false);
      }

      let idToken = '';
      try {
        idToken = await user.getIdToken();
      } catch {
        setScanning(false);
        setScanError('Could not verify your login session. Please sign in again.');
        return;
      }

      let totalMatchedAcrossRun = 0;
      let totalUnmatchedAcrossRun = 0;
      let failedPages = 0;
      let lastHeader: {
        detectedClass: string;
        detectedSubject: string;
        detectedExam: string;
        detectedSheetType: string;
      } | null = null;

      for (let i = 0; i < targetPages.length; i++) {
        const page = targetPages[i];
        setScanProgressText(
          `Scanning page ${i + 1} of ${targetPages.length} (${page.name}) — reading handwritten marks...`
        );
        setPages((prev) =>
          prev.map((p) =>
            p.id === page.id ? { ...p, status: 'scanning', errorMessage: undefined } : p
          )
        );

        try {
          const { imageBase64, mimeType } = await prepareScanPayload(page);

          const payloadBody =
            sheetLayoutMode === 'class-wise'
              ? {
                  imageBase64,
                  mimeType,
                  scanMode: 'class-wise',
                  className: activeClassName,
                  section: activeExam.section,
                  examName: activeExam.name,
                  subjects: scopedSubjects.map((sub) => ({
                    subjectId: sub.subjectId,
                    subjectName: sub.subjectName,
                    maxMarks: getSubjectTotalMax(sub),
                  })),
                  students: examStudents.map((s) => ({
                    id: s.id,
                    rollNumber: s.rollNumber,
                    studentName: s.studentName,
                    fatherName: s.fatherName,
                  })),
                }
              : {
                  imageBase64,
                  mimeType,
                  scanMode: 'subject-wise',
                  className: activeClassName,
                  section: activeExam.section,
                  examName: activeExam.name,
                  subjectName: activeSubject?.subjectName || '',
                  maxMarks: activeSubjectMax,
                  students: examStudents.map((s) => ({
                    id: s.id,
                    rollNumber: s.rollNumber,
                    studentName: s.studentName,
                    fatherName: s.fatherName,
                  })),
                };

          const resp = await fetch('/api/scan-award-list', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify(payloadBody),
          });

          const rawBodyText = await resp.text();
          let data: ScanApiResponse = {};
          try {
            data = JSON.parse(rawBodyText) as ScanApiResponse;
          } catch {
            data = {};
          }

          if (!resp.ok) {
            throw new Error(
              data.error ||
                (resp.status === 413
                  ? 'Uploaded scan image is too large. Please try a smaller photo.'
                  : resp.status === 504
                    ? 'Scanning timed out. Please try a clearer or slightly smaller photo.'
                    : `Scan request failed (HTTP ${resp.status}).`)
            );
          }

          const rows = Array.isArray(data.rows) ? data.rows : [];
          const classRows = Array.isArray(data.classRows) ? data.classRows : [];
          const matchedCount = sheetLayoutMode === 'class-wise' ? classRows.length : rows.length;
          const pageUnmatched = Array.isArray(data.unmatchedRows) ? data.unmatchedRows : [];
          totalMatchedAcrossRun += matchedCount;
          totalUnmatchedAcrossRun += pageUnmatched.length;

          lastHeader = {
            detectedClass: data.detectedClass || '',
            detectedSubject: data.detectedSubject || '',
            detectedExam: data.detectedExam || '',
            detectedSheetType: data.detectedSheetType || '',
          };

          if (
            data.detectedClass ||
            data.detectedSubject ||
            data.detectedExam ||
            data.detectedSheetType ||
            data.sheetSummary
          ) {
            setDetectedHeader({
              detectedClass: data.detectedClass || '',
              detectedSubject: data.detectedSubject || '',
              detectedExam: data.detectedExam || '',
              detectedSheetType: data.detectedSheetType || '',
              sheetSummary: data.sheetSummary || '',
            });
          }

          if (sheetLayoutMode === 'class-wise') {
            setClassDraft((prev) => {
              const next = { ...prev };
              for (const crow of classRows) {
                const existingStu = { ...(next[crow.studentId] || {}) };
                for (const [subId, cell] of Object.entries(crow.subjects || {})) {
                  if (cell.absent) {
                    existingStu[subId] = { obtained: null, absent: true };
                  } else if (typeof cell.marks === 'number') {
                    existingStu[subId] = { obtained: cell.marks, absent: false };
                  }
                }
                next[crow.studentId] = existingStu;
              }
              return next;
            });

            setScanMetaByStudent((prev) => {
              const next = { ...prev };
              for (const crow of classRows) {
                next[crow.studentId] = {
                  confidence: crow.confidence || 'high',
                  needsReview: Boolean(crow.needsReview),
                  note: crow.note || '',
                  editedByUser: false,
                  sourcePageName: page.name,
                };
              }
              return next;
            });
          } else {
            // Subject-wise mode: merge matched rows into draft state
            setMarksDraft((prev) => {
              const next = { ...prev };
              for (const row of rows) {
                if (row.absent) {
                  next[row.studentId] = { obtained: null, absent: true };
                } else if (typeof row.marks === 'number') {
                  next[row.studentId] = { obtained: row.marks, absent: false };
                }
              }
              return next;
            });

            setScanMetaByStudent((prev) => {
              const next = { ...prev };
              for (const row of rows) {
                next[row.studentId] = {
                  confidence: row.confidence || 'high',
                  needsReview: Boolean(row.needsReview),
                  note: row.note || '',
                  editedByUser: false,
                  sourcePageName: page.name,
                };
              }
              return next;
            });
          }

          if (pageUnmatched.length > 0) {
            setUnmatchedRows((prev) => [
              ...prev,
              ...pageUnmatched.map((u, idx) => ({
                ...u,
                id: `${page.id}_u_${idx}_${Date.now().toString(36)}`,
              })),
            ]);
          }

          setPages((prev) =>
            prev.map((p) =>
              p.id === page.id
                ? {
                    ...p,
                    status: 'done',
                    extractedCount: matchedCount,
                    unmatchedCount: pageUnmatched.length,
                    errorMessage: undefined,
                  }
                : p
            )
          );
        } catch (err: unknown) {
          failedPages++;
          const msg = err instanceof Error ? err.message : 'Failed to scan page.';
          setScanError(msg);
          setPages((prev) =>
            prev.map((p) =>
              p.id === page.id ? { ...p, status: 'error', errorMessage: msg } : p
            )
          );
        }
      }

      setScanning(false);
      setScanProgressText('');

      const batchKey = targetPages.map((p) => p.id).join(',');

      // Auto-switch from Subject-Wise to Class-Wise Multi-Subject if detected as class-wise with 0 matches
      if (
        sheetLayoutMode === 'subject-wise' &&
        lastHeader?.detectedSheetType === 'class_wise' &&
        totalMatchedAcrossRun === 0 &&
        failedPages === 0 &&
        autoSwitchAttemptRef.current !== `${batchKey}|class-wise`
      ) {
        autoSwitchAttemptRef.current = `${batchKey}|class-wise`;
        const clsMatch = findBestMatchingTarget({
          detectedClass: lastHeader.detectedClass,
          detectedSubject: '',
          detectedExam: lastHeader.detectedExam,
          activeExam,
          activeSubject,
          activeClassName,
          sortedExaminations,
          classMap,
          layoutMode: 'class-wise',
        });
        if (clsMatch) {
          setSelectedClassId('all');
          setSelectedExamId(clsMatch.examId);
        }
        setSheetLayoutMode('class-wise');
        setPendingAutoRescan(true);
        showToast(
          'Detected a Class-Wise Multi-Subject Award List. Switching layout and extracting all subjects...',
          'info'
        );
        return;
      }

      // Auto-align wrong default Class/Subject when upload batch hits 0 rows OR clearly mismatched subject
      const subjectClearlyMismatched =
        sheetLayoutMode === 'subject-wise' &&
        !clearPreviousBeforeScan &&
        Boolean(lastHeader?.detectedSubject && activeSubject) &&
        stringsLikelyMismatch(lastHeader?.detectedSubject || '', activeSubject?.subjectName || '');

      if (
        failedPages === 0 &&
        lastHeader &&
        (totalMatchedAcrossRun === 0 || subjectClearlyMismatched)
      ) {
        const autoMatch = findBestMatchingTarget({
          detectedClass: lastHeader.detectedClass,
          detectedSubject: lastHeader.detectedSubject,
          detectedExam: lastHeader.detectedExam,
          activeExam,
          activeSubject,
          activeClassName,
          sortedExaminations,
          classMap,
          layoutMode: sheetLayoutMode,
        });
        const autoKey = autoMatch ? `${batchKey}|${autoMatch.examId}|${autoMatch.subjectId}` : '';
        if (autoMatch && autoSwitchAttemptRef.current !== autoKey) {
          autoSwitchAttemptRef.current = autoKey;
          setSelectedClassId('all');
          setSelectedExamId(autoMatch.examId);
          setSelectedSubjectId(autoMatch.subjectId);
          setPendingAutoRescan(true);
          showToast(
            `Detected ${autoMatch.className} (Sec ${autoMatch.section}) — ${autoMatch.subjectName}. Aligning target and extracting marks...`,
            'info'
          );
          return;
        }
      }

      if (totalMatchedAcrossRun > 0) {
        setHasUnsubmittedScan(true);
        showToast(
          `Extracted marks for ${totalMatchedAcrossRun} student${totalMatchedAcrossRun === 1 ? '' : 's'}${
            totalUnmatchedAcrossRun > 0 ? ` (${totalUnmatchedAcrossRun} unmatched)` : ''
          }. Review and click Save & Shift Marks.`
        );
        if (window.innerWidth < 1280) {
          resultsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } else if (totalUnmatchedAcrossRun > 0) {
        showToast(
          `Read ${totalUnmatchedAcrossRun} rows from the sheet, but they did not match ${activeClassName} (Sec ${activeExam.section}). Check the Class/Subject selector above.`,
          'info'
        );
      } else if (failedPages === 0) {
        showToast(
          'No handwritten marks were detected on the uploaded scan. Check image orientation or try a clearer photo.',
          'info'
        );
      }
    },
    [
      user,
      activeExam,
      activeSubject,
      activeSubjectMax,
      examStudents,
      sheetLayoutMode,
      scopedSubjects,
      activeClassName,
      sortedExaminations,
      classMap,
      showToast,
    ]
  );

  // Execute auto-rescan after switching to a detected class/subject/layout
  useEffect(() => {
    if (!pendingAutoRescan) return;
    if (!activeExam || examStudents.length === 0) return;
    if (sheetLayoutMode === 'subject-wise' && !activeSubject) return;
    if (sheetLayoutMode === 'class-wise' && scopedSubjects.length === 0) return;
    if (pagesRef.current.length === 0) {
      setPendingAutoRescan(false);
      return;
    }
    setPendingAutoRescan(false);
    void runScanOnSpecificPages(pagesRef.current, true);
  }, [
    pendingAutoRescan,
    activeExam,
    activeSubject,
    sheetLayoutMode,
    scopedSubjects.length,
    examStudents.length,
    runScanOnSpecificPages,
  ]);

  const handleRunScanButton = (mode: 'pending' | 'all') => {
    const targetPages =
      mode === 'all'
        ? pages
        : pages.filter((p) => p.status === 'ready' || p.status === 'error');
    if (targetPages.length === 0) {
      showToast('All uploaded pages are already scanned. Choose Rescan All to re-read them.', 'info');
      return;
    }
    void runScanOnSpecificPages(targetPages, mode === 'all');
  };

  // Add uploaded/captured files into the queue AND start scanning immediately!
  const addFilesToQueue = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const accepted: QueuedScanPage[] = [];
    for (const file of incoming) {
      const type = (file.type || '').toLowerCase();
      const isPdf = type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isImage =
        type.startsWith('image/') ||
        /\.(jpe?g|png|webp|bmp|gif)$/i.test(file.name);

      if (!isPdf && !isImage) {
        showToast(
          `Skipped "${file.name}" — please upload JPG, PNG, WebP images or a PDF scan.`,
          'error'
        );
        continue;
      }

      if (isPdf && file.size > MAX_FILE_BYTES) {
        showToast(`"${file.name}" is larger than 10 MB. Please use a smaller PDF.`, 'error');
        continue;
      }

      const previewUrl = isImage ? URL.createObjectURL(file) : '';
      accepted.push({
        id: makePageId(),
        name: file.name || `Scanned Page ${pages.length + accepted.length + 1}`,
        mimeType: isPdf ? 'application/pdf' : type || 'image/jpeg',
        isPdf,
        previewUrl,
        file,
        rotation: 0,
        status: 'ready',
      });
    }

    if (accepted.length === 0) return;
    setScanError(null);
    setTargetChangedSinceScan(false);
    setPages((prev) => [...prev, ...accepted]);
    setActivePreviewId(accepted[0].id);

    // Immediately scan uploaded pages so marks appear right after upload!
    const canAutoScan =
      Boolean(activeExam) &&
      examStudents.length > 0 &&
      !scanning &&
      (sheetLayoutMode === 'class-wise' ? scopedSubjects.length > 0 : Boolean(activeSubject));
    if (canAutoScan) {
      void runScanOnSpecificPages(accepted, false);
    } else if (examStudents.length === 0) {
      showToast('Uploaded sheet queued. Add students to this class before scanning.', 'info');
    }
  };

  const removePage = (pageId: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === pageId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((p) => p.id !== pageId);
      if (activePreviewId === pageId) {
        setActivePreviewId(next[0]?.id || null);
      }
      return next;
    });
  };

  const rotatePage = (pageId: string, rescanImmediately = false) => {
    let rotatedPage: QueuedScanPage | null = null;
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        rotatedPage = {
          ...p,
          rotation: (((p.rotation + 90) % 360) as 0 | 90 | 180 | 270),
          status: 'ready',
        };
        return rotatedPage;
      })
    );
    if (rescanImmediately && rotatedPage && !scanning) {
      void runScanOnSpecificPages([rotatedPage], false);
    }
  };

  const handleApplySuggestedTarget = () => {
    if (!suggestedTarget) return;
    setSelectedClassId('all');
    setSelectedExamId(suggestedTarget.examId);
    setSelectedSubjectId(suggestedTarget.subjectId);
    setPendingAutoRescan(true);
  };

  const handleSwitchToClassWiseAndRescan = () => {
    setSheetLayoutMode('class-wise');
    if (detectedHeader?.detectedClass) {
      const clsMatch = findBestMatchingTarget({
        detectedClass: detectedHeader.detectedClass,
        detectedSubject: '',
        detectedExam: detectedHeader.detectedExam,
        activeExam,
        activeSubject,
        activeClassName,
        sortedExaminations,
        classMap,
        layoutMode: 'class-wise',
      });
      if (clsMatch) {
        setSelectedClassId('all');
        setSelectedExamId(clsMatch.examId);
      }
    }
    setPendingAutoRescan(true);
  };

  const assignUnmatchedRowToStudent = (unmatchedId: string, studentId: string) => {
    if (!studentId) return;
    const row = unmatchedRows.find((u) => u.id === unmatchedId);
    if (!row) return;

    if (row.absent || typeof row.marks === 'number') {
      setMarksDraft((prev) => ({
        ...prev,
        [studentId]: {
          obtained: row.absent ? null : row.marks,
          absent: row.absent,
        },
      }));
    }
    setScanMetaByStudent((prev) => ({
      ...prev,
      [studentId]: {
        confidence: 'medium',
        needsReview: false,
        note: 'Assigned manually from scan',
        editedByUser: true,
        sourcePageName: 'Manual assignment',
      },
    }));
    setUnmatchedRows((prev) => prev.filter((u) => u.id !== unmatchedId));
    setHasUnsubmittedScan(true);
    showToast('Assigned scanned marks to selected student.');
  };

  // Live Camera Capture Controls
  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const openCameraScanner = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      mobileCameraInputRef.current?.click();
      return;
    }

    setCameraLoading(true);
    stopCameraStream();
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      mobileCameraInputRef.current?.click();
    } finally {
      setCameraLoading(false);
    }
  };

  const closeCameraScanner = () => {
    stopCameraStream();
    setCameraOpen(false);
    setCameraError(null);
  };

  const captureFromLiveCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera is still initializing. Please wait a moment and tap Capture again.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
    );
    if (!blob) {
      setCameraError('Could not capture photo from camera.');
      return;
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const file = new File([blob], `award-list-scan-${timestamp}.jpg`, { type: 'image/jpeg' });
    closeCameraScanner();
    addFilesToQueue([file]);
  };

  // Inline manual correction handlers in the verification table
  const markStudentEdited = (studentId: string) => {
    setScanMetaByStudent((prev) => {
      const existing = prev[studentId];
      return {
        ...prev,
        [studentId]: {
          confidence: existing?.confidence || 'high',
          needsReview: false,
          note: existing?.note || '',
          editedByUser: true,
          sourcePageName: existing?.sourcePageName || 'Manual edit',
        },
      };
    });
  };

  const handleMarkInputChange = (
    studentId: string,
    rawValue: string,
    maxMarks: number
  ) => {
    if (isLockedForUser) return;
    const cellKey = studentId;
    const trimmed = rawValue.trim();

    if (trimmed === '') {
      setEditingRaw(null);
      setLimitWarnKey(null);
      setMarksDraft((prev) => ({
        ...prev,
        [studentId]: { obtained: null, absent: false },
      }));
      setHasUnsubmittedScan(true);
      setLastSubmittedInfo(null);
      markStudentEdited(studentId);
      return;
    }

    if (/^(a|ab|abs|absent)$/i.test(trimmed)) {
      setEditingRaw(null);
      setLimitWarnKey(null);
      setMarksDraft((prev) => ({
        ...prev,
        [studentId]: { obtained: null, absent: true },
      }));
      setHasUnsubmittedScan(true);
      setLastSubmittedInfo(null);
      markStudentEdited(studentId);
      return;
    }

    if (!/^\d*\.?\d*$/.test(trimmed)) {
      return;
    }

    setEditingRaw({ key: cellKey, value: trimmed });
    const parsed = parseFloat(trimmed);
    if (Number.isNaN(parsed)) return;

    if (parsed > maxMarks) {
      setLimitWarnKey(cellKey);
      return;
    }

    setLimitWarnKey(null);
    const rounded = Math.round(parsed * 100) / 100;
    setMarksDraft((prev) => ({
      ...prev,
      [studentId]: { obtained: rounded, absent: false },
    }));
    setHasUnsubmittedScan(true);
    markStudentEdited(studentId);
  };

  const handleMarkBlur = (studentId: string, maxMarks: number) => {
    const cellKey = studentId;
    if (editingRaw && editingRaw.key === cellKey) {
      const parsed = parseFloat(editingRaw.value);
      if (!Number.isNaN(parsed) && parsed > maxMarks) {
        setMarksDraft((prev) => ({
          ...prev,
          [studentId]: { obtained: maxMarks, absent: false },
        }));
        setHasUnsubmittedScan(true);
        markStudentEdited(studentId);
        showToast(`Marks capped at maximum (${maxMarks}).`, 'info');
      }
      setEditingRaw(null);
      setLimitWarnKey(null);
    }
  };

  const toggleAbsent = (studentId: string) => {
    if (isLockedForUser) return;
    const eff = effectiveEntriesByStudent.get(studentId);
    const nextAbsent = !Boolean(eff?.entry?.absent);
    setMarksDraft((prev) => ({
      ...prev,
      [studentId]: nextAbsent
        ? { obtained: null, absent: true }
        : { obtained: null, absent: false },
    }));
    setHasUnsubmittedScan(true);
    markStudentEdited(studentId);
  };

  // Inline edits for Class-Wise Multi-Subject verification table
  const handleClassCellChange = (
    studentId: string,
    subjectId: string,
    rawValue: string,
    maxMarks: number
  ) => {
    if (isLockedForUser) return;
    const cellKey = `cw__${studentId}__${subjectId}`;
    const trimmed = rawValue.trim();

    if (trimmed === '') {
      setEditingRaw(null);
      setLimitWarnKey(null);
      setClassDraft((prev) => ({
        ...prev,
        [studentId]: {
          ...(prev[studentId] || {}),
          [subjectId]: { obtained: null, absent: false },
        },
      }));
      setHasUnsubmittedScan(true);
      markStudentEdited(studentId);
      return;
    }

    if (/^(a|ab|abs|absent)$/i.test(trimmed)) {
      setEditingRaw(null);
      setLimitWarnKey(null);
      setClassDraft((prev) => ({
        ...prev,
        [studentId]: {
          ...(prev[studentId] || {}),
          [subjectId]: { obtained: null, absent: true },
        },
      }));
      setHasUnsubmittedScan(true);
      markStudentEdited(studentId);
      return;
    }

    if (!/^\d*\.?\d*$/.test(trimmed)) return;
    setEditingRaw({ key: cellKey, value: trimmed });
    const parsed = parseFloat(trimmed);
    if (Number.isNaN(parsed)) return;

    if (parsed > maxMarks) {
      setLimitWarnKey(cellKey);
      return;
    }

    setLimitWarnKey(null);
    const rounded = Math.round(parsed * 100) / 100;
    setClassDraft((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {}),
        [subjectId]: { obtained: rounded, absent: false },
      },
    }));
    setHasUnsubmittedScan(true);
    markStudentEdited(studentId);
  };

  const handleClassCellBlur = (
    studentId: string,
    subjectId: string,
    maxMarks: number
  ) => {
    const cellKey = `cw__${studentId}__${subjectId}`;
    if (editingRaw && editingRaw.key === cellKey) {
      const parsed = parseFloat(editingRaw.value);
      if (!Number.isNaN(parsed) && parsed > maxMarks) {
        setClassDraft((prev) => ({
          ...prev,
          [studentId]: {
            ...(prev[studentId] || {}),
            [subjectId]: { obtained: maxMarks, absent: false },
          },
        }));
        setHasUnsubmittedScan(true);
        markStudentEdited(studentId);
        showToast(`Marks capped at maximum (${maxMarks}).`, 'info');
      }
      setEditingRaw(null);
      setLimitWarnKey(null);
    }
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number
  ) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextStudent = filteredStudents[rowIdx + 1];
      if (nextStudent) {
        cellRefs.current[nextStudent.id]?.focus();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevStudent = filteredStudents[rowIdx - 1];
      if (prevStudent) {
        cellRefs.current[prevStudent.id]?.focus();
      }
    }
  };

  const handleClearScanResults = () => {
    setMarksDraft({});
    setClassDraft({});
    setScanMetaByStudent({});
    setUnmatchedRows([]);
    setDetectedHeader(null);
    setScanError(null);
    setHasUnsubmittedScan(false);
    setPendingGuard(null);
    setPages((prev) =>
      prev.map((p) => ({
        ...p,
        status: 'ready',
        extractedCount: undefined,
        unmatchedCount: undefined,
      }))
    );
    showToast('Cleared extracted draft marks.', 'info');
  };

  const handleClearAllPages = () => {
    setPages((prev) => {
      for (const p of prev) {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      }
      return [];
    });
    setActivePreviewId(null);
    setMarksDraft({});
    setClassDraft({});
    setScanMetaByStudent({});
    setUnmatchedRows([]);
    setDetectedHeader(null);
    setScanError(null);
    setTargetChangedSinceScan(false);
    setHasUnsubmittedScan(false);
    setPendingGuard(null);
  };

  // Submit verified scanned marks into Firestore markSheets
  const handleSubmitScannedMarks = async (): Promise<boolean> => {
    if (!activeExam || isLockedForUser) return false;

    if (sheetLayoutMode === 'class-wise') {
      if (classReviewStats.populatedStudentsCount === 0) {
        showToast('Scan a filled class-wise award list or enter marks before saving.', 'error');
        return false;
      }

      setSubmitting(true);
      try {
        const saves: Promise<void>[] = [];
        let savedSubjectsCount = 0;

        for (const sub of scopedSubjects) {
          const subMax = getSubjectTotalMax(sub);
          const subFinal: Record<string, MarkEntry> = {};
          let touched = false;

          for (const st of examStudents) {
            if (classDraft[st.id]?.[sub.subjectId] !== undefined) touched = true;

            const effSub = effectiveClassEntriesByStudent.get(st.id)?.subjects?.[sub.subjectId];
            if (effSub && (effSub.absent || typeof effSub.obtained === 'number')) {
              subFinal[st.id] = {
                obtained: effSub.absent ? null : effSub.obtained,
                absent: Boolean(effSub.absent),
              };
            }
          }

          if (touched || (mergeMode === 'replace' && Object.keys(subFinal).length > 0)) {
            saves.push(
              saveMarkSheet({
                examId: activeExam.id,
                classId: activeExam.classId,
                section: activeExam.section,
                subjectId: sub.subjectId,
                paper: 1,
                totalMarks: subMax,
                entries: subFinal,
              })
            );
            savedSubjectsCount++;
          }
        }

        if (saves.length === 0) {
          showToast('No scanned subject marks found to save.', 'info');
          return false;
        }

        await Promise.all(saves);

        onExamChange?.(activeExam.id);
        setScanMetaByStudent((prev) => {
          const next: Record<string, ScannedRowMeta> = {};
          for (const [sid, meta] of Object.entries(prev)) {
            next[sid] = { ...meta, needsReview: false, editedByUser: true };
          }
          return next;
        });
        setHasUnsubmittedScan(false);
        setPendingGuard(null);
        setLastSubmittedInfo({
          examId: activeExam.id,
          examName: activeExam.name,
          className: activeClassName,
          section: activeExam.section,
          subjectId: 'all',
          subjectName: `${savedSubjectsCount} Subject${savedSubjectsCount === 1 ? '' : 's'}`,
          savedCount: classReviewStats.populatedStudentsCount,
          totalStudents: examStudents.length,
          subjectCount: savedSubjectsCount,
        });

        showToast(
          `Saved scanned marks across ${savedSubjectsCount} subject${savedSubjectsCount === 1 ? '' : 's'} (${classReviewStats.populatedStudentsCount}/${examStudents.length} students) to Class Award List.`
        );
        return true;
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : 'Failed to save class-wise scanned marks.',
          'error'
        );
        return false;
      } finally {
        setSubmitting(false);
      }
    }

    if (!activeSubject) return false;
    if (reviewStats.populatedCount === 0) {
      showToast('Scan a filled award list or enter marks before submitting.', 'error');
      return false;
    }

    setSubmitting(true);
    try {
      const finalEntries: Record<string, MarkEntry> = {};

      for (const st of examStudents) {
        const eff = effectiveEntriesByStudent.get(st.id);
        if (eff?.entry && (eff.entry.absent || typeof eff.entry.obtained === 'number')) {
          finalEntries[st.id] = {
            obtained: eff.entry.absent ? null : eff.entry.obtained,
            absent: Boolean(eff.entry.absent),
          };
        }
      }

      if (Object.keys(finalEntries).length === 0) {
        showToast('No scanned marks found to save.', 'info');
        return false;
      }

      await saveMarkSheet({
        examId: activeExam.id,
        classId: activeExam.classId,
        section: activeExam.section,
        subjectId: activeSubject.subjectId,
        paper: 1,
        totalMarks: activeSubjectMax,
        entries: finalEntries,
      });

      onExamChange?.(activeExam.id);
      setScanMetaByStudent((prev) => {
        const next: Record<string, ScannedRowMeta> = {};
        for (const [sid, meta] of Object.entries(prev)) {
          next[sid] = { ...meta, needsReview: false, editedByUser: true };
        }
        return next;
      });
      setHasUnsubmittedScan(false);
      setPendingGuard(null);
      setLastSubmittedInfo({
        examId: activeExam.id,
        examName: activeExam.name,
        className: activeClassName,
        section: activeExam.section,
        subjectId: activeSubject.subjectId,
        subjectName: activeSubject.subjectName,
        savedCount: reviewStats.populatedCount,
        totalStudents: examStudents.length,
      });

      showToast(
        `Saved scanned ${activeSubject.subjectName} marks (${reviewStats.populatedCount}/${examStudents.length} students) to Class Award List.`
      );
      return true;
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Failed to save scanned marks.',
        'error'
      );
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const runWithUnsavedGuard = (label: string, confirmLabel: string, action: () => void) => {
    if (!hasUnsubmittedScan || isLockedForUser) {
      action();
      return;
    }
    setPendingGuard({ label, confirmLabel, action });
  };

  const nextEmptySubject = useMemo(() => {
    if (!activeSubject) return null;
    return (
      subjectStatuses.find(
        (s) => s.status === 'empty' && s.subject.subjectId !== activeSubject.subjectId
      )?.subject || null
    );
  }, [subjectStatuses, activeSubject]);

  const pendingPagesCount = pages.filter((p) => p.status === 'ready' || p.status === 'error').length;
  const passPctThreshold = Number.isFinite(settings.passPercentage) ? settings.passPercentage : 40;
  const activePopulatedCount =
    sheetLayoutMode === 'class-wise'
      ? classReviewStats.populatedStudentsCount
      : reviewStats.populatedCount;
  const activeScannedCount =
    sheetLayoutMode === 'class-wise' ? classReviewStats.scannedCount : reviewStats.scannedCount;
  const activeNeedsReviewCount =
    sheetLayoutMode === 'class-wise'
      ? classReviewStats.needsReviewCount
      : reviewStats.needsReviewCount;

  const isTargetSaved =
    !hasUnsubmittedScan &&
    Boolean(lastSubmittedInfo && activeExam && lastSubmittedInfo.examId === activeExam.id) &&
    (sheetLayoutMode === 'class-wise'
      ? lastSubmittedInfo?.subjectId === 'all'
      : lastSubmittedInfo?.subjectId === activeSubject?.subjectId);

  const handleDownloadExamMarks = () => {
    if (!activeExam) return;
    const payload = exportExamMarksJson(activeExam.id);
    if (!payload) return;
    const safeExam = activeExam.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    const safeCls = (activeClassName || 'Class').replace(/[^a-zA-Z0-9]+/g, '_');
    downloadJsonFile(
      `Marks_${safeExam}_${safeCls}_Sec${activeExam.section}_${new Date().toISOString().slice(0, 10)}.json`,
      payload
    );
    showToast(`Downloaded marks backup for ${activeExam.name}.`);
  };

  const handleRestoreExamMarksFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeExam || isLockedForUser) return;
    setRestoringMarks(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await restoreExamMarksJson(activeExam.id, parsed);
      showToast(
        `Restored ${res.entriesRestored} mark entries across ${res.sheetsRestored} sheet${res.sheetsRestored === 1 ? '' : 's'} for ${activeExam.name}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to restore marks', 'error');
    } finally {
      setRestoringMarks(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Marking by Scan Upload
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Upload a scan or photo of your filled Empty Award List. Marks are extracted automatically right after upload for quick verification and saved straight into the Class-Wise Award List.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeExam && (
            <>
              <button
                type="button"
                onClick={handleDownloadExamMarks}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#0F5132]" />
                Backup Marks (.json)
              </button>
              {!isLockedForUser && (
                <>
                  <input
                    ref={marksRestoreInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleRestoreExamMarksFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={restoringMarks || scanning}
                    onClick={() => marksRestoreInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-[#0F5132]" />
                    {restoringMarks ? 'Restoring...' : 'Restore Marks'}
                  </button>
                </>
              )}
            </>
          )}
          {onNavigate && (
            <button
              type="button"
              onClick={() =>
                runWithUnsavedGuard('open Print Empty Sheet', 'Open Empty Sheet', () =>
                  onNavigate('award-list-empty')
                )
              }
              className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <NotebookText className="w-4 h-4 text-[#0F5132]" />
              Print Empty Sheet
            </button>
          )}
          {activeExam && onOpenClassAwardList && (
            <button
              type="button"
              onClick={() =>
                runWithUnsavedGuard('open Class Award List', 'Open Class Award List', () =>
                  onOpenClassAwardList(activeExam.id)
                )
              }
              className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#0F5132]" />
              View Class Award List
            </button>
          )}
        </div>
      </div>

      {/* Empty State if no Class Assessments configured */}
      {sortedExaminations.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <ClipboardCheck className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">No Class Assessments Found Yet</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Add a class and subjects in Classes &amp; Subjects first so scanned award lists can match your registered students and subjects.
          </p>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('classes')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-semibold hover:bg-[#0c4228] cursor-pointer"
            >
              Go to Classes &amp; Subjects
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Unsaved Scan Draft Prompt (never uses window.confirm) */}
          {pendingGuard && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5 text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    Scanned marks are not saved to the Class Award List yet
                  </div>
                  <div className="text-amber-900 mt-0.5">
                    Save and shift your extracted marks before you {pendingGuard.label}, or discard them.
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingGuard(null)}
                  className="px-3 py-2 rounded-xl border border-amber-300 bg-white text-slate-700 font-semibold hover:bg-amber-100/60 cursor-pointer"
                >
                  Stay Here
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const act = pendingGuard.action;
                    setPendingGuard(null);
                    setHasUnsubmittedScan(false);
                    act();
                  }}
                  className="px-3 py-2 rounded-xl border border-red-300 bg-white text-red-700 font-semibold hover:bg-red-50 cursor-pointer"
                >
                  Discard &amp; {pendingGuard.confirmLabel}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    const act = pendingGuard.action;
                    const ok = await handleSubmitScannedMarks();
                    if (ok) act();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F5132] text-white font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save &amp; Shift, then {pendingGuard.confirmLabel}
                </button>
              </div>
            </div>
          )}

          {/* Step 1: Target Class, Examination, Scope & Subject Bar */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  1. Select Printed Award List Sheet
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Match the Class, Sheet Type, and Subject printed on your sheet.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Printed sheet layout type"
                  className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sheetLayoutMode === 'subject-wise'}
                    onClick={() => {
                      if (sheetLayoutMode === 'subject-wise') return;
                      runWithUnsavedGuard('switch to Subject-Wise Sheet', 'Switch Layout', () =>
                        setSheetLayoutMode('subject-wise')
                      );
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      sheetLayoutMode === 'subject-wise'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Subject-Wise Sheet
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sheetLayoutMode === 'class-wise'}
                    onClick={() => {
                      if (sheetLayoutMode === 'class-wise') return;
                      runWithUnsavedGuard('switch to Class-Wise Multi-Subject Sheet', 'Switch Layout', () =>
                        setSheetLayoutMode('class-wise')
                      );
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      sheetLayoutMode === 'class-wise'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Class-Wise Sheet (All Subjects)
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="scan-class-select"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Class Filter
                </label>
                <select
                  id="scan-class-select"
                  value={selectedClassId}
                  onChange={(e) => {
                    const val = e.target.value;
                    runWithUnsavedGuard('switch class filter', 'Switch Class', () =>
                      setSelectedClassId(val)
                    );
                  }}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                >
                  <option value="all">All Classes ({sortedExaminations.length} assessments)</option>
                  {sortedClasses.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label
                  htmlFor="scan-exam-select"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Class &amp; Section
                </label>
                <select
                  id="scan-exam-select"
                  value={selectedExamId}
                  onChange={(e) => {
                    const val = e.target.value;
                    runWithUnsavedGuard('switch class assessment', 'Switch Class', () =>
                      setSelectedExamId(val)
                    );
                  }}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                >
                  {classFilteredExams.map((ex) => {
                    const cName = classMap.get(ex.classId)?.name || 'Class';
                    return (
                      <option key={ex.id} value={ex.id}>
                        {cName} (Sec {ex.section}) — {ex.name}
                        {ex.status === 'locked' ? ' [Locked]' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {scopedSubjects.length > 0 ? (
              sheetLayoutMode === 'class-wise' ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-slate-700">
                    <span className="font-semibold text-slate-900">
                      Class-Wise Multi-Subject Mode ({scopedSubjects.length} subjects):
                    </span>{' '}
                    {scopedSubjects.map((s) => s.subjectName).join(' · ')}
                  </div>
                  <span className="font-mono tabular-nums text-slate-500">
                    {examStudents.length} students
                  </span>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-700">
                      Subject-Wise Sheet ({scopedSubjects.length})
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {subjectStatuses.filter((s) => s.status === 'submitted').length} submitted ·{' '}
                      {subjectStatuses.filter((s) => s.status === 'saved').length} partial ·{' '}
                      {subjectStatuses.filter((s) => s.status === 'empty').length} empty
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {subjectStatuses.map(({ subject, entered, totalStudents, status }) => {
                      const active = subject.subjectId === activeSubject?.subjectId;
                      const maxSum = getSubjectTotalMax(subject);
                      return (
                        <button
                          key={subject.subjectId}
                          type="button"
                          onClick={() => {
                            if (subject.subjectId === activeSubject?.subjectId) return;
                            runWithUnsavedGuard(`switch to ${subject.subjectName}`, 'Switch Subject', () =>
                              setSelectedSubjectId(subject.subjectId)
                            );
                          }}
                          className={`px-3 py-2 min-h-[40px] rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0F5132] border-[#0F5132] text-white'
                              : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          <div className="text-xs font-semibold whitespace-nowrap">
                            {subject.subjectName}
                          </div>
                          <div
                            className={`text-[11px] font-mono tabular-nums whitespace-nowrap ${
                              active ? 'text-emerald-100' : 'text-slate-500'
                            }`}
                          >
                            Max {maxSum} ·{' '}
                            {status === 'empty'
                              ? 'Empty'
                              : status === 'submitted'
                                ? `Submitted ${entered}/${totalStudents}`
                                : `Saved ${entered}/${totalStudents}`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
                No subjects are configured for this class yet. Add subjects in the Subjects module first.
              </div>
            )}

            {/* Prompt to re-scan if user changed Class/Subject AFTER uploading */}
            {targetChangedSinceScan && pages.length > 0 && !scanning && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-slate-900">
                <div>
                  Target sheet switched to{' '}
                  <strong>
                    {activeClassName} (Sec {activeExam?.section}) —{' '}
                    {sheetLayoutMode === 'class-wise'
                      ? 'Class-Wise (All Subjects)'
                      : activeSubject?.subjectName}
                  </strong>
                  . Your uploaded scan is still ready.
                </div>
                <button
                  type="button"
                  onClick={() => handleRunScanButton('all')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Scan for{' '}
                  {sheetLayoutMode === 'class-wise' ? 'All Subjects' : activeSubject?.subjectName}
                </button>
              </div>
            )}

            {isLockedForUser && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
                <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <div>
                  <span className="font-semibold">Examination Locked:</span> Only the Administrator can submit new or updated marks for a locked examination.
                </div>
              </div>
            )}
          </section>

          {/* Post-Submission Success Confirmation Bar */}
          {lastSubmittedInfo && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#0F5132] shrink-0 mt-0.5" />
                <div className="text-sm text-slate-900">
                  <span className="font-bold">{lastSubmittedInfo.subjectName}</span> marks shifted &amp; saved for{' '}
                  <span className="font-semibold">
                    {lastSubmittedInfo.className} (Sec {lastSubmittedInfo.section})
                  </span>{' '}
                  —{' '}
                  <span className="font-mono tabular-nums">
                    {lastSubmittedInfo.savedCount}/{lastSubmittedInfo.totalStudents}
                  </span>{' '}
                  students updated in the Class-Wise Award List.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {sheetLayoutMode === 'subject-wise' && nextEmptySubject && (
                  <button
                    type="button"
                    onClick={() => {
                      handleClearAllPages();
                      setSelectedSubjectId(nextEmptySubject.subjectId);
                      setLastSubmittedInfo(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-white border border-emerald-300 text-[#0F5132] text-xs font-semibold hover:bg-emerald-100/60 whitespace-nowrap cursor-pointer"
                  >
                    Scan Next: {nextEmptySubject.subjectName}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {onOpenClassAwardList && (
                  <button
                    type="button"
                    onClick={() => onOpenClassAwardList(lastSubmittedInfo.examId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] whitespace-nowrap cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Open Class Award List
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Step 2 & 3 Main Workspace: Split Scan Panel (Left) + Extracted Marks Verification Table (Right) */}
          {activeExam && (sheetLayoutMode === 'class-wise' ? scopedSubjects.length > 0 : Boolean(activeSubject)) && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              {/* LEFT COLUMN: Scan Upload, Camera Capture & Preview */}
              <div className="xl:col-span-5 space-y-4">
                <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        2. Upload or Capture Filled Sheet
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Scans automatically as soon as you upload a JPG, PNG, WebP photo, or PDF.
                      </p>
                    </div>
                    {pages.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAllPages}
                        disabled={scanning}
                        className="text-xs font-medium text-slate-500 hover:text-red-700 cursor-pointer shrink-0"
                      >
                        Clear All
                      </button>
                    )}
                  </div>

                  {/* Hidden File & Native Mobile Camera Inputs */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    multiple
                    onChange={(e) => {
                      if (e.target.files) addFilesToQueue(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <input
                    ref={mobileCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => {
                      if (e.target.files) addFilesToQueue(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />

                  {/* Dropzone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      if (e.dataTransfer.files) addFilesToQueue(e.dataTransfer.files);
                    }}
                    className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                      dragActive
                        ? 'border-[#0F5132] bg-emerald-50/50'
                        : 'border-slate-300 bg-slate-50/70'
                    }`}
                  >
                    {scanning ? (
                      <Loader2 className="w-8 h-8 text-[#0F5132] animate-spin mx-auto mb-2" />
                    ) : (
                      <ScanLine className="w-8 h-8 text-[#0F5132] mx-auto mb-2" />
                    )}
                    <p className="text-sm font-semibold text-slate-900">
                      {scanning
                        ? 'Scanning uploaded award list...'
                        : 'Drop scanned award list image or PDF here'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Marks are extracted automatically right after upload. Add multiple pages if your class spans 2 pages.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={scanning}
                        className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-4 h-4" />
                        Choose Scan / PDF
                      </button>
                      <button
                        type="button"
                        onClick={openCameraScanner}
                        disabled={scanning || cameraLoading}
                        className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {cameraLoading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Camera className="w-4 h-4 text-[#0F5132]" />
                        )}
                        Take Photo
                      </button>
                    </div>
                  </div>

                  {/* Queued Pages List */}
                  {pages.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Uploaded Sheets ({pages.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={scanning}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5132] hover:underline cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Page
                        </button>
                      </div>

                      <div className="space-y-2">
                        {pages.map((page, index) => {
                          const isActive = activePreviewPage?.id === page.id;
                          return (
                            <div
                              key={page.id}
                              onClick={() => setActivePreviewId(page.id)}
                              className={`flex items-center justify-between gap-2.5 p-2.5 rounded-xl border transition-colors cursor-pointer ${
                                isActive
                                  ? 'border-[#0F5132] bg-emerald-50/40'
                                  : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-10 h-12 rounded-lg border border-slate-200 bg-slate-100 shrink-0 overflow-hidden flex items-center justify-center">
                                  {page.isPdf ? (
                                    <FileText className="w-5 h-5 text-red-700" />
                                  ) : (
                                    <img
                                      src={page.previewUrl}
                                      alt={page.name}
                                      className="w-full h-full object-cover"
                                      style={{ transform: `rotate(${page.rotation}deg)` }}
                                    />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    Page {index + 1}: {page.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                                    {page.status === 'scanning' && (
                                      <span className="inline-flex items-center gap-1 text-[#0F5132] font-medium">
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        Reading marks...
                                      </span>
                                    )}
                                    {page.status === 'done' && (
                                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium tabular-nums">
                                        <CheckCircle2 className="w-3 h-3" />
                                        Matched {page.extractedCount ?? 0}
                                        {(page.unmatchedCount ?? 0) > 0
                                          ? ` · ${page.unmatchedCount} unmatched`
                                          : ''}
                                      </span>
                                    )}
                                    {page.status === 'ready' && (
                                      <span>
                                        Ready to scan
                                        {page.rotation ? ` · Rotated ${page.rotation}°` : ''}
                                      </span>
                                    )}
                                    {page.status === 'error' && (
                                      <span className="text-red-700 font-medium truncate">
                                        Scan failed — tap Retry
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div
                                className="flex items-center gap-1 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {!page.isPdf && (
                                  <button
                                    type="button"
                                    onClick={() => rotatePage(page.id, true)}
                                    disabled={scanning}
                                    title="Rotate 90° clockwise & rescan"
                                    className="p-2 rounded-lg text-slate-600 hover:bg-slate-200/70 disabled:opacity-40 cursor-pointer"
                                    aria-label="Rotate page 90 degrees and rescan"
                                  >
                                    <RotateCw className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => removePage(page.id)}
                                  disabled={scanning}
                                  title="Remove page"
                                  className="p-2 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                                  aria-label="Remove page"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Manual Re-Scan / Add Page Controls */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleRunScanButton(pendingPagesCount > 0 ? 'pending' : 'all')
                          }
                          disabled={scanning || examStudents.length === 0}
                          className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {scanning ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              Scanning Sheet...
                            </>
                          ) : pendingPagesCount > 0 ? (
                            <>
                              <ScanLine className="w-4 h-4" />
                              Scan &amp; Extract Marks ({pendingPagesCount})
                            </>
                          ) : (
                            <>
                              <RefreshCw className="w-4 h-4" />
                              Rescan All Pages
                            </>
                          )}
                        </button>
                        {!scanning && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                          >
                            <ImagePlus className="w-4 h-4 text-[#0F5132]" />
                            Add Page
                          </button>
                        )}
                      </div>

                      {scanning && scanProgressText && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-[#0F5132] font-medium flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>{scanProgressText}</span>
                        </div>
                      )}

                      {scanError && (
                        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-800 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                          <span>{scanError}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Active Sheet Visual Preview */}
                  {activePreviewPage && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700">
                          Sheet Preview (Verify Against Table)
                        </span>
                        {!activePreviewPage.isPdf && (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => rotatePage(activePreviewPage.id, true)}
                              disabled={scanning}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-[#0F5132] disabled:opacity-40 cursor-pointer"
                            >
                              <RotateCw className="w-3.5 h-3.5" />
                              Rotate &amp; Rescan
                            </button>
                            <button
                              type="button"
                              onClick={() => setZoomModalOpen(true)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5132] hover:underline cursor-pointer"
                            >
                              <ZoomIn className="w-3.5 h-3.5" />
                              Full Size
                            </button>
                          </div>
                        )}
                      </div>

                      {activePreviewPage.isPdf ? (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center space-y-1.5">
                          <FileText className="w-8 h-8 text-red-700 mx-auto" />
                          <div className="text-xs font-semibold text-slate-900">
                            {activePreviewPage.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            PDF document ({(activePreviewPage.file.size / 1024).toFixed(0)} KB) — all pages are scanned automatically.
                          </div>
                        </div>
                      ) : (
                        <div
                          onClick={() => setZoomModalOpen(true)}
                          className="rounded-xl border border-slate-200 bg-slate-100 overflow-hidden max-h-[420px] flex items-center justify-center cursor-zoom-in p-2"
                        >
                          <img
                            src={activePreviewPage.previewUrl}
                            alt={`Preview of ${activePreviewPage.name}`}
                            className="max-h-[400px] w-auto object-contain rounded transition-transform"
                            style={{ transform: `rotate(${activePreviewPage.rotation}deg)` }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Detected Printed Header Info & Auto-Switch Suggestion */}
                  {detectedHeader && (
                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <div className="text-xs text-slate-600 space-y-1">
                        <div className="font-semibold text-slate-800">
                          Detected Printed Header
                        </div>
                        <div className="text-slate-600">
                          {detectedHeader.detectedClass || 'Class not detected'} ·{' '}
                          {detectedHeader.detectedSubject || 'Subject not detected'}
                          {detectedHeader.detectedExam ? ` · ${detectedHeader.detectedExam}` : ''}
                        </div>
                        {detectedHeader.sheetSummary && (
                          <div className="text-[11px] text-slate-500">
                            {detectedHeader.sheetSummary}
                          </div>
                        )}
                      </div>

                      {suggestedTarget && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                            <div>
                              <div className="font-semibold">
                                This scan looks like {suggestedTarget.className} (Sec{' '}
                                {suggestedTarget.section}) — {suggestedTarget.subjectName}
                              </div>
                              <div className="text-[11px] text-amber-900 mt-0.5">
                                Switch target sheet and automatically re-extract marks against that class roster.
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleApplySuggestedTarget}
                            disabled={scanning}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Switch to {suggestedTarget.className} ({suggestedTarget.subjectName}) &amp; Rescan
                          </button>
                        </div>
                      )}

                      {!suggestedTarget && headerMismatchReasons.length > 0 && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2.5">
                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <div className="font-semibold">
                              Double-check target class or subject before submitting
                            </div>
                            {headerMismatchReasons.map((reason, idx) => (
                              <div key={idx}>{reason}</div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </div>

              {/* RIGHT COLUMN: Extracted Marks Review & Submit Table */}
              <div className="xl:col-span-7 space-y-4">
                <section
                  ref={resultsSectionRef}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
                >
                  {/* Verification Header */}
                  <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-bold text-slate-900">
                            3. Verify Extracted Marks &amp; Shift to Award List
                          </h2>
                          {hasUnsubmittedScan ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[11px] font-semibold">
                              Not saved yet
                            </span>
                          ) : isTargetSaved ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-[#0F5132] text-[11px] font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              Shifted to Award List
                            </span>
                          ) : null}
                        </div>

                        <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>
                            Target:{' '}
                            <strong className="text-slate-900">
                              {activeClassName} (Sec {activeExam.section}) ·{' '}
                              {sheetLayoutMode === 'class-wise'
                                ? `${scopedSubjects.length} Subjects`
                                : activeSubject?.subjectName}
                            </strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Extracted:{' '}
                            <strong className="text-slate-900">{activeScannedCount}</strong>/
                            {examStudents.length}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              activeNeedsReviewCount > 0 ? 'text-amber-700 font-semibold' : ''
                            }
                          >
                            Review: {activeNeedsReviewCount}
                          </span>
                          {sheetLayoutMode === 'subject-wise' ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-700">Pass: {reviewStats.passCount}</span>
                              <span aria-hidden="true">·</span>
                              <span className="text-red-700">Fail: {reviewStats.failCount}</span>
                              {reviewStats.absentCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Absent: {reviewStats.absentCount}</span>
                                </>
                              )}
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                Subject cells: {classReviewStats.populatedCells} (
                                {classReviewStats.populatedSubjectsCount} subjects)
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {activeScannedCount > 0 && (
                          <button
                            type="button"
                            onClick={handleClearScanResults}
                            disabled={scanning || submitting}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Clear Draft
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSubmitScannedMarks()}
                          disabled={
                            submitting ||
                            scanning ||
                            isLockedForUser ||
                            activePopulatedCount === 0
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {submitting ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Saving...
                            </>
                          ) : isTargetSaved ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Saved &amp; Shifted
                            </>
                          ) : (
                            <>
                              <Send className="w-3.5 h-3.5" />
                              Save &amp; Shift Marks
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Top-of-Table Alignment Warnings (impossible to miss!) */}
                    {sheetLayoutMode === 'subject-wise' &&
                      detectedHeader?.detectedSheetType === 'class_wise' &&
                      !scanning && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                            <div>
                              <div className="font-bold">
                                This looks like a Class-Wise Multi-Subject Award List
                              </div>
                              <div className="text-[11px] text-amber-900 mt-0.5">
                                Switch to Class-Wise mode to read and shift all subjects across the sheet at once.
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleSwitchToClassWiseAndRescan}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Switch to Class-Wise &amp; Rescan
                          </button>
                        </div>
                      )}

                    {suggestedTarget && !scanning && (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          <div>
                            <div className="font-bold">
                              Scan header detected: {suggestedTarget.className} (Sec{' '}
                              {suggestedTarget.section})
                              {sheetLayoutMode === 'subject-wise'
                                ? ` — ${suggestedTarget.subjectName}`
                                : ''}
                            </div>
                            <div className="text-[11px] text-amber-900 mt-0.5">
                              Align target and re-extract so marks land in the exact matching class &amp; subject.
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleApplySuggestedTarget}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Align &amp; Rescan
                        </button>
                      </div>
                    )}

                    {!suggestedTarget &&
                      headerMismatchReasons.length > 0 &&
                      !scanning && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <div className="font-bold">
                              Verify Class &amp; Subject alignment before saving
                            </div>
                            {headerMismatchReasons.map((reason, idx) => (
                              <div key={idx}>{reason}</div>
                            ))}
                          </div>
                        </div>
                      )}

                    {/* Prominent Live Scanning Banner directly above table */}
                    {scanning && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center gap-3 text-xs text-[#0F5132] font-semibold">
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>
                          {scanProgressText || 'Reading handwritten marks from your uploaded sheet...'}
                        </span>
                      </div>
                    )}

                    {/* Filter & Search Toolbar */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
                        {(
                          [
                            { id: 'all', label: `All (${examStudents.length})` },
                            { id: 'scanned', label: `Scanned (${activeScannedCount})` },
                            { id: 'review', label: `Review (${activeNeedsReviewCount})` },
                            {
                              id: 'blank',
                              label: `Blank (${
                                sheetLayoutMode === 'class-wise'
                                  ? classReviewStats.blankCount
                                  : reviewStats.blankCount
                              })`,
                            },
                          ] as { id: ReviewFilter; label: string }[]
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setReviewFilter(tab.id)}
                            className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                              reviewFilter === tab.id
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      <div className="relative min-w-[190px]">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={studentSearch}
                          onChange={(e) => setStudentSearch(e.target.value)}
                          placeholder="Search roll or name..."
                          className="w-full pl-8 pr-3 py-1.5 min-h-[36px] rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                        />
                      </div>
                    </div>

                    {/* Merge Mode Selector (when existing saved marks exist) */}
                    {(sheetLayoutMode === 'class-wise' || Object.keys(savedEntries).length > 0) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                        <span className="text-slate-600">Save mode for existing marks:</span>
                        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setMergeMode('merge')}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              mergeMode === 'merge'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Merge Scanned Rows
                          </button>
                          <button
                            type="button"
                            onClick={() => setMergeMode('replace')}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              mergeMode === 'replace'
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Replace Entire Sheet
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Unmatched Scanned Rows Panel (never silently dropped!) */}
                  {unmatchedRows.length > 0 && (
                    <div className="p-4 bg-amber-50/80 border-b border-amber-200 space-y-2.5">
                      <div className="flex items-start gap-2 text-xs text-amber-950">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold">
                            {unmatchedRows.length} scanned row
                            {unmatchedRows.length === 1 ? '' : 's'} could not be matched to{' '}
                            {activeClassName} (Sec {activeExam.section})
                          </span>
                          <span className="block text-[11px] text-amber-900 mt-0.5">
                            Verify you selected the right Class &amp; Section above, or assign a row to a student below.
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {unmatchedRows.map((u) => (
                          <div
                            key={u.id}
                            className="bg-white border border-amber-200 rounded-xl px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-mono font-semibold text-slate-900">
                                Roll {u.rollNumber}
                              </span>
                              <span className="text-slate-400 mx-1.5">·</span>
                              <span className="font-medium text-slate-800">{u.studentName}</span>
                              <span className="text-slate-400 mx-1.5">·</span>
                              {sheetLayoutMode === 'class-wise' ? (
                                <span className="font-mono text-[#0F5132] font-semibold">
                                  {u.rawText || 'Scanned'}
                                </span>
                              ) : (
                                <span className="font-mono text-[#0F5132] font-semibold">
                                  Marks: {u.absent ? 'ABS' : (u.marks ?? '—')}
                                </span>
                              )}
                            </div>
                            {sheetLayoutMode === 'subject-wise' && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <UserPlus className="w-3.5 h-3.5 text-slate-500" />
                                <select
                                  defaultValue=""
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      assignUnmatchedRowToStudent(u.id, e.target.value);
                                    }
                                  }}
                                  aria-label={`Assign Roll ${u.rollNumber} to a student`}
                                  className="px-2 py-1 min-h-[32px] rounded-lg border border-slate-300 bg-white text-xs text-slate-800 max-w-[190px]"
                                >
                                  <option value="">Assign to student...</option>
                                  {examStudents.map((st) => (
                                    <option key={st.id} value={st.id}>
                                      {st.rollNumber} — {st.studentName}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Marks Verification Table */}
                  {examStudents.length === 0 ? (
                    <div className="p-10 text-center space-y-2">
                      <p className="text-sm font-semibold text-slate-800">
                        No Students Registered in {activeClassName} (Section {activeExam.section})
                      </p>
                      <p className="text-xs text-slate-500">
                        Add students to this class and section first so scanned rows can be matched by Roll Number.
                      </p>
                    </div>
                  ) : sheetLayoutMode === 'class-wise' ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
                            <th className="py-2 px-2.5 border-r border-slate-200 w-14">Roll</th>
                            <th className="py-2 px-3 border-r border-slate-200 min-w-[140px]">
                              Student
                            </th>
                            {scopedSubjects.map((sub) => {
                              const subMax = getSubjectTotalMax(sub);
                              return (
                                <th
                                  key={sub.subjectId}
                                  className="py-1.5 px-2 border-r border-slate-200 text-center"
                                >
                                  <div className="font-bold text-[#0F5132] whitespace-nowrap">
                                    {sub.subjectName}
                                  </div>
                                  <div className="text-[10px] font-mono font-normal text-slate-500">
                                    /{subMax}
                                  </div>
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {filteredStudents.length === 0 ? (
                            <tr>
                              <td colSpan={2 + scopedSubjects.length} className="py-8 text-center text-slate-500">
                                No students match the selected filter.
                              </td>
                            </tr>
                          ) : (
                            filteredStudents.map((stu) => {
                              const eff = effectiveClassEntriesByStudent.get(stu.id);
                              const meta = scanMetaByStudent[stu.id];
                              const needsAttention = Boolean(meta?.needsReview && !meta.editedByUser);
                              const rowBgClass = needsAttention
                                ? 'bg-amber-50/70'
                                : eff?.isScannedOrEdited
                                  ? 'bg-emerald-50/35'
                                  : 'bg-white hover:bg-slate-50/70';

                              return (
                                <tr key={stu.id} className={rowBgClass}>
                                  <td className="py-2 px-2.5 border-r border-slate-200 font-mono font-semibold text-slate-800 tabular-nums">
                                    {stu.rollNumber}
                                  </td>
                                  <td className="py-2 px-3 border-r border-slate-200">
                                    <div className="font-semibold text-slate-900 leading-tight">
                                      {stu.studentName}
                                    </div>
                                    {meta && (
                                      <div className="text-[10px] text-slate-500 mt-0.5 truncate max-w-[180px]">
                                        {meta.editedByUser
                                          ? 'Verified'
                                          : needsAttention
                                            ? meta.note || 'Check handwriting'
                                            : 'Scanned'}
                                      </div>
                                    )}
                                  </td>
                                  {scopedSubjects.map((sub) => {
                                    const subMax = getSubjectTotalMax(sub);
                                    const c = eff?.subjects?.[sub.subjectId];
                                    const key = `cw__${stu.id}__${sub.subjectId}`;
                                    const val =
                                      editingRaw?.key === key
                                        ? editingRaw.value
                                        : c?.absent
                                          ? 'A'
                                          : typeof c?.obtained === 'number'
                                            ? String(c.obtained)
                                            : '';
                                    return (
                                      <td
                                        key={sub.subjectId}
                                        className="py-1.5 px-1 border-r border-slate-200 text-center"
                                      >
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          disabled={isLockedForUser}
                                          value={val}
                                          placeholder="—"
                                          onChange={(e) =>
                                            handleClassCellChange(
                                              stu.id,
                                              sub.subjectId,
                                              e.target.value,
                                              subMax
                                            )
                                          }
                                          onBlur={() =>
                                            handleClassCellBlur(stu.id, sub.subjectId, subMax)
                                          }
                                          aria-label={`${stu.studentName} ${sub.subjectName} marks`}
                                          className={`w-12 min-h-[32px] px-1 py-1 text-center font-mono tabular-nums rounded-md border text-xs font-semibold focus:outline-none focus:ring-2 ${
                                            limitWarnKey === key
                                              ? 'border-red-500 bg-red-50 text-red-900 focus:ring-red-200'
                                              : c?.absent
                                                ? 'border-amber-300 bg-amber-50 text-amber-800'
                                                : 'border-slate-300 bg-white text-slate-900 focus:border-[#0F5132] focus:ring-[#0F5132]/25'
                                          }`}
                                        />
                                      </td>
                                    );
                                  })}
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <th className="py-2.5 px-3 w-16">Roll</th>
                            <th className="py-2.5 px-3">Student &amp; Verification</th>
                            {activeSubject && (
                              <th className="py-2.5 px-3 text-center w-36">
                                <div>Obtained Marks</div>
                                <div className="text-[10px] font-mono font-normal text-slate-500">
                                  Max {activeSubjectMax}
                                </div>
                              </th>
                            )}
                            <th className="py-2.5 px-3 text-right w-24">Result</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {filteredStudents.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-8 text-center text-slate-500">
                                No students match the selected filter.
                              </td>
                            </tr>
                          ) : (
                            filteredStudents.map((stu, rowIdx) => {
                              const eff = effectiveEntriesByStudent.get(stu.id);
                              const meta = scanMetaByStudent[stu.id];
                              const needsAttention = Boolean(meta?.needsReview && !meta.editedByUser);
                              const entry = eff?.entry;

                              const hasMark = Boolean(
                                entry && (entry.absent || typeof entry.obtained === 'number')
                              );
                              const isAbsent = Boolean(entry?.absent);
                              const obtained =
                                !isAbsent && typeof entry?.obtained === 'number' ? entry.obtained : 0;

                              const pct =
                                reviewStats.maxTotal > 0
                                  ? (obtained / reviewStats.maxTotal) * 100
                                  : 0;
                              const isBelowPass = hasMark && !isAbsent && pct < passPctThreshold;

                              const displayValue =
                                editingRaw?.key === stu.id
                                  ? editingRaw.value
                                  : isAbsent
                                    ? ''
                                    : typeof entry?.obtained === 'number'
                                      ? String(entry.obtained)
                                      : '';

                              const rowBgClass = needsAttention
                                ? 'bg-amber-50/70'
                                : eff?.isScannedOrEdited
                                  ? 'bg-emerald-50/35'
                                  : 'bg-white hover:bg-slate-50/70';

                              return (
                                <tr key={stu.id} className={`${rowBgClass} transition-colors`}>
                                  <td className="py-2.5 px-3 font-mono font-semibold text-slate-800 tabular-nums align-middle">
                                    {stu.rollNumber}
                                  </td>
                                  <td className="py-2.5 px-3 align-middle">
                                    <div className="font-semibold text-slate-900 leading-tight">
                                      {stu.studentName}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                                      <span>S/O {stu.fatherName}</span>
                                      {meta && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          {meta.editedByUser ? (
                                            <span className="text-slate-700 font-medium">
                                              Verified
                                            </span>
                                          ) : needsAttention ? (
                                            <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                                              <AlertTriangle className="w-3 h-3" />
                                              {meta.note || 'Check handwriting'}
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                              <CheckCircle2 className="w-3 h-3" />
                                              Scanned
                                            </span>
                                          )}
                                        </>
                                      )}
                                      {!meta && eff?.hasSavedOnly && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-slate-500">Previously saved</span>
                                        </>
                                      )}
                                    </div>
                                  </td>

                                  {activeSubject && (
                                    <td className="py-2 px-2.5 align-middle">
                                      <div className="flex items-center justify-center gap-1">
                                        <input
                                          ref={(el) => {
                                            cellRefs.current[stu.id] = el;
                                          }}
                                          type="text"
                                          inputMode="decimal"
                                          disabled={isLockedForUser || isAbsent}
                                          value={displayValue}
                                          placeholder={isAbsent ? 'ABS' : '—'}
                                          onChange={(e) =>
                                            handleMarkInputChange(
                                              stu.id,
                                              e.target.value,
                                              activeSubjectMax
                                            )
                                          }
                                          onBlur={() =>
                                            handleMarkBlur(stu.id, activeSubjectMax)
                                          }
                                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx)}
                                          aria-label={`${stu.studentName} ${activeSubject.subjectName} marks`}
                                          className={`w-16 min-h-[36px] px-2 py-1 text-center font-mono tabular-nums rounded-lg border text-xs font-semibold focus:outline-none focus:ring-2 ${
                                            limitWarnKey === stu.id
                                              ? 'border-red-500 bg-red-50 text-red-900 focus:ring-red-200'
                                              : isAbsent
                                                ? 'border-slate-200 bg-slate-100 text-slate-400'
                                                : needsAttention
                                                  ? 'border-amber-400 bg-white text-slate-900 focus:ring-amber-200'
                                                  : 'border-slate-300 bg-white text-slate-900 focus:border-[#0F5132] focus:ring-[#0F5132]/25'
                                          }`}
                                        />
                                        <button
                                          type="button"
                                          disabled={isLockedForUser}
                                          onClick={() => toggleAbsent(stu.id)}
                                          title={
                                            isAbsent
                                              ? 'Marked Absent — click to clear'
                                              : 'Mark Absent'
                                          }
                                          className={`px-1.5 min-h-[36px] min-w-[30px] rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                                            isAbsent
                                              ? 'bg-red-700 border-red-700 text-white'
                                              : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-100'
                                          }`}
                                        >
                                          <UserX className="w-3.5 h-3.5 mx-auto" />
                                        </button>
                                      </div>
                                    </td>
                                  )}

                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums align-middle">
                                    {!hasMark ? (
                                      <span className="text-slate-400">—</span>
                                    ) : isAbsent ? (
                                      <span className="text-red-700 font-semibold">Absent</span>
                                    ) : (
                                      <div>
                                        <span
                                          className={`font-bold ${
                                            isBelowPass ? 'text-red-700' : 'text-slate-900'
                                          }`}
                                        >
                                          {obtained}
                                        </span>
                                        <span className="text-slate-400">
                                          /{reviewStats.maxTotal}
                                        </span>
                                        <div
                                          className={`text-[10px] font-medium ${
                                            isBelowPass ? 'text-red-700' : 'text-emerald-700'
                                          }`}
                                        >
                                          {pct.toFixed(0)}% · {isBelowPass ? 'Fail' : 'Pass'}
                                        </div>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Sticky Footer Submit Bar */}
                  <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-slate-600">
                      {activeNeedsReviewCount > 0 ? (
                        <span className="text-amber-800 font-medium inline-flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
                          {activeNeedsReviewCount} row
                          {activeNeedsReviewCount === 1 ? '' : 's'} flagged for handwriting review — verify before saving.
                        </span>
                      ) : activePopulatedCount > 0 ? (
                        <span>
                          Ready to save{' '}
                          <strong className="text-slate-900 font-mono tabular-nums">
                            {activePopulatedCount}
                          </strong>{' '}
                          student entries into{' '}
                          <strong className="text-slate-900">{activeClassName}</strong> Award List.
                        </span>
                      ) : (
                        <span>
                          Upload or photograph a filled award list sheet on the left to extract marks automatically.
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleSubmitScannedMarks()}
                      disabled={
                        submitting ||
                        scanning ||
                        isLockedForUser ||
                        activePopulatedCount === 0
                      }
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-semibold hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Saving &amp; Shifting to Award List...
                        </>
                      ) : (
                        <>
                          <Send className="w-4 h-4" />
                          Save &amp; Shift Marks to Class Award List
                        </>
                      )}
                    </button>
                  </div>
                </section>
              </div>
            </div>
          )}
        </>
      )}

      {/* Live Camera Capture Modal */}
      {cameraOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeCameraScanner}
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Capture Filled Award List Sheet
                </h3>
                <p className="text-xs text-slate-500">
                  Hold steady directly above the printed sheet so roll numbers and handwritten marks are sharp.
                </p>
              </div>
              <button
                type="button"
                onClick={closeCameraScanner}
                className="p-2 min-h-[40px] min-w-[40px] rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close camera"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative bg-slate-950 aspect-[4/3] flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted
                className="w-full h-full object-contain"
              />
              <div className="pointer-events-none absolute inset-4 border-2 border-white/40 rounded-xl" />
            </div>

            {cameraError && (
              <div className="px-4 py-2.5 bg-red-50 text-xs text-red-800 border-t border-red-200">
                {cameraError}
              </div>
            )}

            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={closeCameraScanner}
                className="px-4 py-2 min-h-[42px] rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={captureFromLiveCamera}
                className="inline-flex items-center gap-2 px-5 py-2 min-h-[42px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                Capture &amp; Scan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Size Preview Zoom Modal */}
      {zoomModalOpen && activePreviewPage && !activePreviewPage.isPdf && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl overflow-hidden flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900 truncate">
                {activePreviewPage.name}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => rotatePage(activePreviewPage.id, false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Rotate 90°
                </button>
                <button
                  type="button"
                  onClick={() => setZoomModalOpen(false)}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-900 p-4 flex items-center justify-center">
              <img
                src={activePreviewPage.previewUrl}
                alt={activePreviewPage.name}
                className="max-w-full max-h-[78vh] object-contain"
                style={{ transform: `rotate(${activePreviewPage.rotation}deg)` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
