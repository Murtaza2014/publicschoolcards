import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  NotebookText,
  RotateCcw,
  Save,
  Search,
  Send,
  Upload,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { downloadJsonFile } from '../utils/localBackup';
import {
  DEFAULT_LOGO_URL,
  type ExamSubjectConfig,
  type MarkEntry,
  type NavTab,
} from '../types/school';
import {
  buildMarkSheetId,
  compareStudentsByRoll,
  getActiveSubjectsForScope,
  naturalCompareRoll,
} from '../utils/calculations';

interface Props {
  initialExamId?: string;
  onExamChange?: (examId: string) => void;
  onNavigate?: (tab: NavTab) => void;
  onOpenClassAwardList?: (examId: string) => void;
}

interface PendingSwitchAction {
  label: string;
  apply: () => void;
}

function entriesEqual(
  a: Record<string, MarkEntry>,
  b: Record<string, MarkEntry>
): boolean {
  const keysA = Object.keys(a).filter(
    (k) => a[k]?.absent || typeof a[k]?.obtained === 'number'
  );
  const keysB = Object.keys(b).filter(
    (k) => b[k]?.absent || typeof b[k]?.obtained === 'number'
  );
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    const ea = a[k];
    const eb = b[k];
    if (!eb) return false;
    if (Boolean(ea.absent) !== Boolean(eb.absent)) return false;
    if ((ea.obtained ?? null) !== (eb.obtained ?? null)) return false;
  }
  return true;
}

export const MarksByAwardListView: React.FC<Props> = ({
  initialExamId,
  onExamChange,
  onNavigate,
  onOpenClassAwardList,
}) => {
  const {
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

  const [selectedClassId, setSelectedClassId] = useState<string>('all');
  const [selectedExamId, setSelectedExamId] = useState<string>(initialExamId || '');
  const [subjectFilterMode, setSubjectFilterMode] = useState<'all' | 'empty'>('all');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');

  // Local draft for the currently selected subject sheet
  const [draftEntries, setDraftEntries] = useState<Record<string, MarkEntry>>({});
  const [editingRaw, setEditingRaw] = useState<{ key: string; value: string } | null>(null);
  const [limitWarnKey, setLimitWarnKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [restoringMarks, setRestoringMarks] = useState(false);
  const [lastSubmittedInfo, setLastSubmittedInfo] = useState<{
    examId: string;
    examName: string;
    className: string;
    section: string;
    subjectId: string;
    subjectName: string;
    enteredCount: number;
    totalStudents: number;
  } | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitchAction | null>(null);

  const cellRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const marksRestoreInputRef = useRef<HTMLInputElement | null>(null);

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

  // Ordered students in active class & section
  const examStudents = useMemo(() => {
    if (!activeExam) return [];
    return students
      .filter((s) => s.classId === activeExam.classId && s.section === activeExam.section)
      .sort(compareStudentsByRoll);
  }, [students, activeExam]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return examStudents;
    return examStudents.filter(
      (st) =>
        st.rollNumber.toLowerCase().includes(q) ||
        st.studentName.toLowerCase().includes(q) ||
        st.fatherName.toLowerCase().includes(q)
    );
  }, [examStudents, studentSearch]);

  // Index existing Firestore markSheets for fast lookup
  const markSheetById = useMemo(() => {
    const map = new Map<string, (typeof markSheets)[number]>();
    for (const ms of markSheets) {
      map.set(ms.id, ms);
    }
    return map;
  }, [markSheets]);

  // Active subjects for the selected class
  const activeSubjects = useMemo(() => {
    if (!activeExam) return [] as ExamSubjectConfig[];
    return getActiveSubjectsForScope(activeExam, 'combined');
  }, [activeExam]);

  // Compute completion status of every subject-wise award list
  const subjectStatuses = useMemo(() => {
    if (!activeExam) {
      return [] as {
        subject: ExamSubjectConfig;
        totalMax: number;
        enteredStudents: number;
        totalStudents: number;
        status: 'empty' | 'saved-partial' | 'submitted';
      }[];
    }

    const totalStudents = examStudents.length;

    return activeSubjects.map((sub) => {
      const totalMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
      const sheet = markSheetById.get(buildMarkSheetId(activeExam.id, sub.subjectId, 1));

      let enteredStudents = 0;
      for (const stu of examStudents) {
        const entry = sheet?.entries?.[stu.id];
        if (entry && (entry.absent || typeof entry.obtained === 'number')) {
          enteredStudents++;
        }
      }

      const status: 'empty' | 'saved-partial' | 'submitted' =
        enteredStudents === 0
          ? 'empty'
          : totalStudents > 0 && enteredStudents === totalStudents
            ? 'submitted'
            : 'saved-partial';

      return {
        subject: sub,
        totalMax,
        enteredStudents,
        totalStudents,
        status,
      };
    });
  }, [activeExam, activeSubjects, examStudents, markSheetById]);

  const emptySubjectCount = useMemo(
    () => subjectStatuses.filter((s) => s.status === 'empty').length,
    [subjectStatuses]
  );

  const submittedSubjectCount = useMemo(
    () => subjectStatuses.filter((s) => s.status !== 'empty').length,
    [subjectStatuses]
  );

  const fullSubmittedCount = useMemo(
    () => subjectStatuses.filter((s) => s.status === 'submitted').length,
    [subjectStatuses]
  );

  const visibleSubjectStatuses = useMemo(() => {
    if (subjectFilterMode === 'empty') {
      return subjectStatuses.filter((s) => s.status === 'empty');
    }
    return subjectStatuses;
  }, [subjectStatuses, subjectFilterMode]);

  // Automatically pick the first empty subject (or first subject) when class changes
  useEffect(() => {
    if (activeSubjects.length === 0) {
      if (selectedSubjectId !== '') setSelectedSubjectId('');
      return;
    }
    if (!selectedSubjectId || !activeSubjects.some((s) => s.subjectId === selectedSubjectId)) {
      const firstEmpty = subjectStatuses.find((s) => s.status === 'empty');
      setSelectedSubjectId(firstEmpty ? firstEmpty.subject.subjectId : activeSubjects[0].subjectId);
    }
  }, [activeSubjects, selectedSubjectId, subjectStatuses]);

  const activeSubject = useMemo(
    () => activeSubjects.find((s) => s.subjectId === selectedSubjectId) || null,
    [activeSubjects, selectedSubjectId]
  );

  const activeSubjectMaxMarks = activeSubject
    ? (Number(activeSubject.paper1MaxMarks) || 0) + (Number(activeSubject.paper2MaxMarks) || 0)
    : 0;

  const activeSheetId =
    activeExam && activeSubject ? buildMarkSheetId(activeExam.id, activeSubject.subjectId, 1) : '';

  const savedEntries = useMemo(
    () => (activeSheetId ? markSheetById.get(activeSheetId)?.entries || {} : {}),
    [activeSheetId, markSheetById]
  );

  // Reload draft whenever selected class/subject changes OR when Firestore updates with no local edits
  const activeSheetKey = `${selectedExamId}__${selectedSubjectId}`;
  const prevSheetKeyRef = useRef<string>('');
  const prevSavedRef = useRef<Record<string, MarkEntry>>(savedEntries);
  useEffect(() => {
    if (prevSheetKeyRef.current !== activeSheetKey) {
      prevSheetKeyRef.current = activeSheetKey;
      prevSavedRef.current = savedEntries;
      setDraftEntries({ ...savedEntries });
      setEditingRaw(null);
      setLimitWarnKey(null);
      setPendingSwitch(null);
      return;
    }

    const savedChanged = !entriesEqual(prevSavedRef.current, savedEntries);
    if (savedChanged && !editingRaw && entriesEqual(draftEntries, prevSavedRef.current)) {
      setDraftEntries({ ...savedEntries });
    }
    prevSavedRef.current = savedEntries;
  }, [activeSheetKey, savedEntries, draftEntries, editingRaw]);

  const isDirty = useMemo(
    () => Boolean(activeSubject) && !entriesEqual(draftEntries, savedEntries),
    [activeSubject, draftEntries, savedEntries]
  );

  const requestSwitch = (label: string, apply: () => void) => {
    if (isDirty && !isLockedForUser) {
      setPendingSwitch({ label, apply });
      return;
    }
    setPendingSwitch(null);
    apply();
  };

  const handleMarkChange = (studentId: string, rawVal: string) => {
    if (isLockedForUser || !activeSubject) return;
    const maxMarks = activeSubjectMaxMarks;
    const cellKey = studentId;
    const trimmed = rawVal.trim();

    if (trimmed.toLowerCase() === 'a') {
      setEditingRaw(null);
      setLimitWarnKey((prev) => (prev === cellKey ? null : prev));
      setDraftEntries((prev) => ({
        ...prev,
        [studentId]: { obtained: null, absent: true },
      }));
      return;
    }

    if (trimmed === '') {
      setEditingRaw(null);
      setLimitWarnKey((prev) => (prev === cellKey ? null : prev));
      setDraftEntries((prev) => {
        const next = { ...prev };
        delete next[studentId];
        return next;
      });
      return;
    }

    if (!/^\d*\.?\d*$/.test(trimmed)) return;
    if (trimmed === '.') {
      setEditingRaw({ key: cellKey, value: '0.' });
      return;
    }

    const parsed = Number(trimmed);
    if (Number.isNaN(parsed) || parsed < 0) return;

    if (parsed > maxMarks) {
      setLimitWarnKey(cellKey);
      showToast(
        `${activeSubject.subjectName} marks cannot exceed Total Marks (${maxMarks}).`,
        'error'
      );
      return;
    }

    if (trimmed.endsWith('.')) {
      setEditingRaw({ key: cellKey, value: trimmed });
    } else {
      setEditingRaw((prev) => (prev?.key === cellKey ? null : prev));
    }

    setLimitWarnKey((prev) => (prev === cellKey ? null : prev));
    setDraftEntries((prev) => ({
      ...prev,
      [studentId]: { obtained: parsed, absent: false },
    }));
  };

  const handleToggleStudentAbsent = (studentId: string) => {
    if (isLockedForUser) return;
    setDraftEntries((prev) => {
      const next = { ...prev };
      if (next[studentId]?.absent) {
        delete next[studentId];
      } else {
        next[studentId] = { obtained: null, absent: true };
      }
      return next;
    });
  };

  const focusRow = (rowIdx: number) => {
    const stu = filteredStudents[rowIdx];
    if (!stu) return;
    const el = cellRefs.current[stu.id];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    studentId: string
  ) => {
    const curEntry = draftEntries[studentId];
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusRow(rowIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusRow(rowIdx - 1);
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && curEntry?.absent) {
      e.preventDefault();
      setDraftEntries((prev) => {
        const next = { ...prev };
        delete next[studentId];
        return next;
      });
    }
  };

  const handleResetDraft = () => {
    setDraftEntries({ ...savedEntries });
    setEditingRaw(null);
    setLimitWarnKey(null);
    setPendingSwitch(null);
    showToast('Reset unsaved entries back to last submitted marks.', 'info');
  };

  // Live tally for the active portrait subject award list
  const sheetTally = useMemo(() => {
    if (!activeSubject) {
      return {
        totalStudents: 0,
        enteredCount: 0,
        presentCount: 0,
        absentCount: 0,
        passCount: 0,
        failCount: 0,
        passPct: '0.0',
        maxTotal: 0,
      };
    }

    const maxTotal = activeSubjectMaxMarks;
    const passPctThreshold = Number.isFinite(settings.passPercentage)
      ? settings.passPercentage
      : 40;

    let enteredCount = 0;
    let presentCount = 0;
    let absentCount = 0;
    let passCount = 0;
    let failCount = 0;

    for (const stu of examStudents) {
      const entry = draftEntries[stu.id];
      if (!entry || (!entry.absent && typeof entry.obtained !== 'number')) continue;

      enteredCount++;

      if (entry.absent) {
        absentCount++;
        continue;
      }

      presentCount++;
      const obtained = typeof entry.obtained === 'number' ? entry.obtained : 0;
      const pct = maxTotal > 0 ? (obtained / maxTotal) * 100 : 0;
      if (pct >= passPctThreshold) passCount++;
      else failCount++;
    }

    return {
      totalStudents: examStudents.length,
      enteredCount,
      presentCount,
      absentCount,
      passCount,
      failCount,
      passPct: presentCount > 0 ? ((passCount / presentCount) * 100).toFixed(1) : '0.0',
      maxTotal,
    };
  }, [activeSubject, activeSubjectMaxMarks, settings.passPercentage, examStudents, draftEntries]);

  // Submit the subject-wise award list marks into Firestore markSheets
  const handleSubmitAwardList = async (afterSubmit?: () => void) => {
    if (!activeExam || !activeSubject || isLockedForUser) return;
    setSubmitting(true);
    try {
      await saveMarkSheet({
        examId: activeExam.id,
        classId: activeExam.classId,
        section: activeExam.section,
        subjectId: activeSubject.subjectId,
        paper: 1,
        totalMarks: activeSubjectMaxMarks,
        entries: draftEntries,
      });

      setLastSubmittedInfo({
        examId: activeExam.id,
        examName: activeExam.name,
        className: activeClassName,
        section: activeExam.section,
        subjectId: activeSubject.subjectId,
        subjectName: activeSubject.subjectName,
        enteredCount: sheetTally.enteredCount,
        totalStudents: sheetTally.totalStudents,
      });
      setPendingSwitch(null);

      showToast(
        `Submitted ${activeSubject.subjectName} marks for ${activeClassName} (Sec ${activeExam.section}) — saved to Class Award List.`
      );

      if (afterSubmit) {
        afterSubmit();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to submit award list marks', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Next empty subject in the same class (for fast sequential entry)
  const nextEmptySubject = useMemo(() => {
    if (!activeSubject) return null;
    const emptyOthers = subjectStatuses.filter(
      (s) => s.status === 'empty' && s.subject.subjectId !== activeSubject.subjectId
    );
    return emptyOthers[0]?.subject || null;
  }, [subjectStatuses, activeSubject]);

  const activeSubjectStatus = subjectStatuses.find(
    (s) => s.subject.subjectId === activeSubject?.subjectId
  );

  const passMarkThreshold = Number.isFinite(settings.passPercentage)
    ? settings.passPercentage
    : 40;

  const handleDownloadExamMarks = () => {
    if (!activeExam) return;
    const payload = exportExamMarksJson(activeExam.id);
    if (!payload) return;
    const safeCls = (activeClassName || 'Class').replace(/[^a-zA-Z0-9]+/g, '_');
    downloadJsonFile(
      `Marks_${safeCls}_Sec${activeExam.section}_${new Date().toISOString().slice(0, 10)}.json`,
      payload
    );
    showToast(`Downloaded marks backup for ${activeClassName} (Sec ${activeExam.section}).`);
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
        `Restored ${res.entriesRestored} mark entries across ${res.sheetsRestored} sheet${res.sheetsRestored === 1 ? '' : 's'}.`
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
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Marks by Award List</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Select any class&apos;s subject-wise empty award list, enter student marks directly on the sheet, and submit to save them into the Class-Wise Award List.
          </p>
        </div>

        {activeExam && activeSubject && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadExamMarks}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 whitespace-nowrap cursor-pointer"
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
                  disabled={restoringMarks || submitting}
                  onClick={() => marksRestoreInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-[#0F5132]" />
                  {restoringMarks ? 'Restoring...' : 'Restore Marks'}
                </button>
              </>
            )}
            {onOpenClassAwardList && (
              <button
                type="button"
                onClick={() =>
                  requestSwitch('open the Class Award List', () =>
                    onOpenClassAwardList(activeExam.id)
                  )
                }
                className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#0F5132]" />
                View Class Award List
              </button>
            )}
            <button
              type="button"
              disabled={submitting || isLockedForUser || examStudents.length === 0}
              onClick={() => void handleSubmitAwardList()}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Submitting...' : 'Submit to Class Award List'}
            </button>
          </div>
        )}
      </div>

      {/* Empty State if no class assessments exist */}
      {sortedExaminations.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <NotebookText className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">
            No Class Assessments Ready Yet
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Create classes in Classes and add subjects with Total Marks in Subjects first. Subject-wise award lists will then appear here ready for marks entry.
          </p>
          {onNavigate && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('classes')}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#0F5132]" />
                Open Classes
              </button>
              <button
                type="button"
                onClick={() => onNavigate('subjects')}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-semibold hover:bg-[#0c4228] cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                Open Subjects
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Selection Controls Panel */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Class Filter */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  1. Select Class
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => {
                    const nextClsId = e.target.value;
                    requestSwitch('switch class', () => setSelectedClassId(nextClsId));
                  }}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
                >
                  <option value="all">All Classes ({sortedExaminations.length} sections)</option>
                  {sortedClasses.map((cls) => {
                    const examCount = sortedExaminations.filter((e) => e.classId === cls.id).length;
                    if (examCount === 0) return null;
                    return (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({examCount} section{examCount === 1 ? '' : 's'})
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Class & Section */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  2. Class &amp; Section Assessment
                </label>
                <select
                  value={selectedExamId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    requestSwitch('switch section', () => setSelectedExamId(nextId));
                  }}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
                >
                  {classFilteredExams.map((ex) => {
                    const clsName = classMap.get(ex.classId)?.name || 'Class';
                    return (
                      <option key={ex.id} value={ex.id}>
                        {clsName} (Sec {ex.section}) — {ex.name} · {ex.subjects.length} Subjects
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {/* Subject-Wise Award List Picker */}
            {activeExam && (
              <div className="pt-3.5 border-t border-slate-100 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                      <BookOpen className="w-3.5 h-3.5 text-[#0F5132]" />
                      3. Choose Subject Award List
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono-num tabular-nums text-[#0F5132] font-semibold">
                      {submittedSubjectCount}/{subjectStatuses.length} saved
                      {fullSubmittedCount < submittedSubjectCount
                        ? ` (${fullSubmittedCount} full)`
                        : ''}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono-num tabular-nums text-slate-700">
                      {emptySubjectCount} empty
                    </span>
                  </div>

                  {/* Interactive Segmented Control: All Subjects vs Empty Only */}
                  <div
                    role="tablist"
                    aria-label="Filter subject award lists"
                    className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 self-start sm:self-auto"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={subjectFilterMode === 'all'}
                      onClick={() => setSubjectFilterMode('all')}
                      className={`px-3 py-1.5 min-h-[32px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        subjectFilterMode === 'all'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All Subjects ({subjectStatuses.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={subjectFilterMode === 'empty'}
                      onClick={() => setSubjectFilterMode('empty')}
                      className={`px-3 py-1.5 min-h-[32px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        subjectFilterMode === 'empty'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Empty Only ({emptySubjectCount})
                    </button>
                  </div>
                </div>

                {visibleSubjectStatuses.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {subjectFilterMode === 'empty'
                        ? `All subject award lists for ${activeClassName} (Sec ${activeExam.section}) already have marks entered.`
                        : 'No subjects configured for this class.'}
                    </span>
                    {subjectFilterMode === 'empty' && (
                      <button
                        type="button"
                        onClick={() => setSubjectFilterMode('all')}
                        className="font-semibold text-[#0F5132] hover:underline cursor-pointer"
                      >
                        Show all subjects
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                    {visibleSubjectStatuses.map((item) => {
                      const active = item.subject.subjectId === selectedSubjectId;
                      return (
                        <button
                          key={item.subject.subjectId}
                          type="button"
                          onClick={() => {
                            if (item.subject.subjectId === selectedSubjectId) return;
                            requestSwitch(`open ${item.subject.subjectName}`, () =>
                              setSelectedSubjectId(item.subject.subjectId)
                            );
                          }}
                          className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#0F5132] bg-emerald-50/70 ring-1 ring-[#0F5132]/25'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {item.subject.subjectName}
                            </span>
                            <span className="font-mono-num tabular-nums text-[11px] text-slate-500 shrink-0">
                              /{item.totalMax}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                            {item.status === 'submitted' ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-[#0F5132]">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Submitted
                              </span>
                            ) : item.status === 'saved-partial' ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 truncate">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Saved ({item.enteredStudents}/{item.totalStudents})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                                <NotebookText className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                                Empty Sheet
                              </span>
                            )}
                            <span className="font-mono-num tabular-nums text-slate-500 shrink-0">
                              {item.enteredStudents}/{item.totalStudents}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Unsaved Changes Prompt (No window.confirm in iframe) */}
          {pendingSwitch && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5 text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    Unsaved marks in {activeSubject?.subjectName}
                  </p>
                  <p className="text-amber-900 mt-0.5">
                    Submit your entered marks to the Class Award List before you {pendingSwitch.label}, or discard them.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingSwitch(null)}
                  className="px-3 py-2 rounded-xl border border-amber-300 bg-white text-slate-700 font-semibold hover:bg-amber-100/60 cursor-pointer"
                >
                  Stay Here
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const action = pendingSwitch.apply;
                    setPendingSwitch(null);
                    action();
                  }}
                  className="px-3 py-2 rounded-xl border border-red-300 bg-white text-red-700 font-semibold hover:bg-red-50 cursor-pointer"
                >
                  Discard &amp; Switch
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmitAwardList(pendingSwitch.apply)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F5132] text-white font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Submit &amp; Switch
                </button>
              </div>
            </div>
          )}

          {/* Post-Submission Confirmation Strip */}
          {lastSubmittedInfo &&
            activeExam &&
            lastSubmittedInfo.examId === activeExam.id && (
              <div className="bg-emerald-50/80 border border-[#0F5132]/30 rounded-2xl px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 text-slate-900">
                  <CheckCircle2 className="w-4 h-4 text-[#0F5132] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-[#0F5132]">
                      Saved to Class Award List:
                    </span>{' '}
                    <strong>{lastSubmittedInfo.subjectName}</strong> ({lastSubmittedInfo.className} · Sec{' '}
                    {lastSubmittedInfo.section}) —{' '}
                    <span className="font-mono-num tabular-nums">
                      {lastSubmittedInfo.enteredCount}/{lastSubmittedInfo.totalStudents}
                    </span>{' '}
                    student entries recorded.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {nextEmptySubject && (
                    <button
                      type="button"
                      onClick={() =>
                        requestSwitch(`open ${nextEmptySubject.subjectName}`, () =>
                          setSelectedSubjectId(nextEmptySubject.subjectId)
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-xl bg-[#0F5132] text-white font-semibold hover:bg-[#0c4228] cursor-pointer"
                    >
                      <span>Next Empty: {nextEmptySubject.subjectName}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onOpenClassAwardList && (
                    <button
                      type="button"
                      onClick={() => onOpenClassAwardList(lastSubmittedInfo.examId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-xl border border-[#0F5132] bg-white text-[#0F5132] font-semibold hover:bg-emerald-50 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Open Class Award List
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLastSubmittedInfo(null)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-emerald-100/70 cursor-pointer"
                    aria-label="Dismiss confirmation"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

          {/* Locked Warning */}
          {isLockedForUser && activeExam && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs text-amber-900">
              <Lock className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                This class assessment is currently <strong>Locked</strong>. Contact the Administrator to unlock marks entry.
              </span>
            </div>
          )}

          {/* Portrait Subject-Wise Interactive Award List Sheet */}
          {activeExam && activeSubject && (
            <div className="flex flex-col items-center">
              <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                {/* Formal Portrait Award List Sheet Header */}
                <div className="px-5 sm:px-7 py-5 border-b border-slate-200 bg-slate-50/70 space-y-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-xl border border-slate-200 bg-white p-1 shrink-0 flex items-center justify-center overflow-hidden">
                      <img
                        src={settings.logoUrl || DEFAULT_LOGO_URL}
                        alt="School Emblem"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO_URL;
                        }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#0F5132]">
                        Subject-Wise Award List — Direct Marks Entry
                      </p>
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                        {settings.schoolName}
                      </h2>
                    </div>
                    <div className="hidden sm:flex items-center gap-2 text-xs shrink-0">
                      {isDirty ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          Unsaved edits
                        </span>
                      ) : activeSubjectStatus && activeSubjectStatus.status !== 'empty' ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F5132]">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          Synced in Class Award List
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-500">
                          <NotebookText className="w-4 h-4 shrink-0" />
                          Ready for entry
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Metadata Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 pt-3 border-t border-slate-200 text-xs">
                    <div className="truncate">
                      <span className="text-slate-500 font-medium">Subject: </span>
                      <span className="font-bold text-slate-900 uppercase">
                        {activeSubject.subjectName}
                      </span>
                    </div>
                    <div className="truncate">
                      <span className="text-slate-500 font-medium">Class / Sec: </span>
                      <span className="font-semibold text-slate-900">
                        {activeClassName} — Sec {activeExam.section}
                      </span>
                    </div>
                    <div className="truncate">
                      <span className="text-slate-500 font-medium">Session: </span>
                      <span className="font-mono-num text-slate-900">{activeExam.session}</span>
                    </div>
                    <div className="truncate">
                      <span className="text-slate-500 font-medium">Assessment: </span>
                      <span className="font-semibold text-slate-900">{activeExam.name}</span>
                    </div>
                    <div className="truncate sm:col-span-2">
                      <span className="text-slate-500 font-medium">Total Marks: </span>
                      <span className="font-mono-num tabular-nums font-semibold text-slate-900">
                        {activeSubjectMaxMarks}
                      </span>
                    </div>
                  </div>

                  {/* Search & Keyboard Tip Toolbar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2">
                    <div className="relative w-full sm:w-72">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                        placeholder="Filter by Roll No. or Student Name..."
                        className="w-full pl-9 pr-8 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
                      />
                      {studentSearch && (
                        <button
                          type="button"
                          onClick={() => setStudentSearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label="Clear student filter"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Type <strong className="text-slate-800">A</strong> for Absent ·{' '}
                      <strong className="text-slate-800">Enter / ↓</strong> next student
                    </p>
                  </div>
                </div>

                {/* Award List Marks Entry Table */}
                {examStudents.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <p className="text-sm font-bold text-slate-900">
                      No students registered in {activeClassName} (Section {activeExam.section})
                    </p>
                    <p className="text-xs text-slate-600">
                      Register students in the Students tab first, then return here to enter marks on this award list.
                    </p>
                  </div>
                ) : filteredStudents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-600">
                    No students match &ldquo;{studentSearch}&rdquo;.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs sm:text-sm text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-slate-200 text-xs font-bold text-slate-700">
                          <th className="py-3 px-3 text-center w-11">Sr.</th>
                          <th className="py-3 px-3 text-center w-20">Roll No.</th>
                          <th className="py-3 px-3">Student Name</th>
                          <th className="py-3 px-3 hidden sm:table-cell">Father&apos;s Name</th>
                          <th className="py-3 px-2.5 text-center w-28">
                            <div>Obtained Marks</div>
                            <div className="font-mono-num tabular-nums text-[10px] font-semibold text-slate-500">
                              Max {activeSubjectMaxMarks}
                            </div>
                          </th>
                          <th className="py-3 px-2 text-center w-16">Abs</th>
                          <th className="py-3 px-3 text-right w-28">Standing</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredStudents.map((stu, rowIdx) => {
                          const entry = draftEntries[stu.id];
                          const displayVal =
                            editingRaw?.key === stu.id
                              ? editingRaw.value
                              : entry?.absent
                                ? 'A'
                                : typeof entry?.obtained === 'number'
                                  ? String(entry.obtained)
                                  : '';

                          const hasAny = Boolean(
                            entry && (entry.absent || typeof entry.obtained === 'number')
                          );
                          const isAbsent = Boolean(entry?.absent);
                          const obtained =
                            !isAbsent && typeof entry?.obtained === 'number' ? entry.obtained : 0;
                          const rowPct =
                            activeSubjectMaxMarks > 0
                              ? (obtained / activeSubjectMaxMarks) * 100
                              : 0;
                          const rowBelowPass = hasAny && !isAbsent && rowPct < passMarkThreshold;

                          return (
                            <tr
                              key={stu.id}
                              className={`transition-colors ${
                                isAbsent
                                  ? 'bg-amber-50/40'
                                  : rowBelowPass
                                    ? 'bg-red-50/40'
                                    : rowIdx % 2 === 1
                                      ? 'bg-slate-50/40'
                                      : 'bg-white'
                              }`}
                            >
                              <td className="py-2.5 px-3 text-center font-mono-num tabular-nums text-slate-500">
                                {rowIdx + 1}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono-num tabular-nums font-bold text-slate-900">
                                {stu.rollNumber}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-slate-900">{stu.studentName}</div>
                                <div className="text-[11px] text-slate-500 sm:hidden">
                                  {stu.fatherName}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 hidden sm:table-cell">
                                {stu.fatherName}
                              </td>

                              <td className="py-2 px-2 text-center">
                                <input
                                  ref={(el) => {
                                    cellRefs.current[stu.id] = el;
                                  }}
                                  type="text"
                                  inputMode="decimal"
                                  disabled={isLockedForUser}
                                  value={displayVal}
                                  placeholder="—"
                                  onChange={(e) => handleMarkChange(stu.id, e.target.value)}
                                  onKeyDown={(e) => handleCellKeyDown(e, rowIdx, stu.id)}
                                  onBlur={() => {
                                    if (editingRaw?.key === stu.id) setEditingRaw(null);
                                  }}
                                  aria-label={`${stu.studentName} ${activeSubject.subjectName} marks`}
                                  className={`w-24 mx-auto text-center px-2 py-2 min-h-[40px] rounded-xl border font-mono-num tabular-nums text-sm font-semibold focus:outline-none focus:ring-2 transition-colors ${
                                    limitWarnKey === stu.id
                                      ? 'border-red-500 bg-red-50 text-red-700 focus:ring-red-300'
                                      : entry?.absent
                                        ? 'border-amber-300 bg-amber-50 text-amber-800 focus:ring-amber-300'
                                        : typeof entry?.obtained === 'number'
                                          ? 'border-[#0F5132]/40 bg-white text-slate-900 focus:ring-[#0F5132]/30 focus:border-[#0F5132]'
                                          : 'border-slate-300 bg-white text-slate-900 focus:ring-[#0F5132]/30 focus:border-[#0F5132]'
                                  }`}
                                />
                              </td>

                              <td className="py-2 px-2 text-center">
                                <button
                                  type="button"
                                  disabled={isLockedForUser}
                                  onClick={() => handleToggleStudentAbsent(stu.id)}
                                  title={
                                    isAbsent
                                      ? 'Clear Absent status'
                                      : 'Mark student Absent in this subject'
                                  }
                                  aria-label={
                                    isAbsent
                                      ? `Clear absent for ${stu.studentName}`
                                      : `Mark ${stu.studentName} absent`
                                  }
                                  className={`inline-flex items-center justify-center w-9 h-9 rounded-xl border text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                                    isAbsent
                                      ? 'border-amber-400 bg-amber-100 text-amber-900'
                                      : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                                  }`}
                                >
                                  {isAbsent ? <UserX className="w-4 h-4" /> : 'A'}
                                </button>
                              </td>

                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                {!hasAny ? (
                                  <span className="text-xs text-slate-400">—</span>
                                ) : isAbsent ? (
                                  <span className="text-xs font-semibold text-amber-800">
                                    Absent
                                  </span>
                                ) : rowBelowPass ? (
                                  <span className="inline-flex items-center justify-end gap-1 text-xs font-semibold text-red-700 font-mono-num tabular-nums">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    {rowPct.toFixed(0)}% · Fail
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center justify-end gap-1 text-xs font-semibold text-[#0F5132] font-mono-num tabular-nums">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    {rowPct.toFixed(0)}% · Pass
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Sheet Tally & Bottom Submit Bar */}
                <div className="px-5 sm:px-7 py-4 border-t border-slate-200 bg-slate-50 space-y-3.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-700 font-mono-num tabular-nums">
                    <span>
                      Total: <strong className="text-slate-900">{sheetTally.totalStudents}</strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      Entered:{' '}
                      <strong className="text-slate-900">
                        {sheetTally.enteredCount}/{sheetTally.totalStudents}
                      </strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      Present: <strong className="text-slate-900">{sheetTally.presentCount}</strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      Absent: <strong className="text-amber-800">{sheetTally.absentCount}</strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      Pass: <strong className="text-[#0F5132]">{sheetTally.passCount}</strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      Fail: <strong className="text-red-700">{sheetTally.failCount}</strong>
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      Subject Pass %:{' '}
                      <strong className="text-slate-900">{sheetTally.passPct}%</strong>
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/80">
                    <div className="text-xs text-slate-600">
                      Submitting saves{' '}
                      <strong className="text-slate-900">{activeSubject.subjectName}</strong> marks directly into the{' '}
                      <strong className="text-slate-900">
                        {activeClassName} (Sec {activeExam.section})
                      </strong>{' '}
                      Class-Wise Award List.
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isDirty && !isLockedForUser && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={handleResetDraft}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" />
                          Reset Unsaved
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={submitting || isLockedForUser || examStudents.length === 0}
                        onClick={() => void handleSubmitAwardList()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        {submitting ? 'Submitting Marks...' : 'Submit to Class Award List'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
