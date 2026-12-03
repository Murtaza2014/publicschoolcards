import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  Lock,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { type ExamSubjectConfig, type MarkEntry, type NavTab } from '../types/school';
import {
  buildMarkSheetId,
  compareStudentsByRoll,
  naturalCompareRoll,
} from '../utils/calculations';

interface Props {
  initialExamId?: string;
  initialSubjectId?: string;
  onExamChange?: (examId: string) => void;
  onNavigate?: (tab: NavTab) => void;
}

type EntryLayoutMode = 'all' | 'single';

interface ActiveColumn {
  key: string;
  sheetId: string;
  subjectId: string;
  subjectName: string;
  maxMarks: number;
}

export const MarksEntryView: React.FC<Props> = ({
  initialExamId,
  initialSubjectId,
  onExamChange,
  onNavigate,
}) => {
  const {
    classes,
    students,
    examinations,
    markSheets,
    isAdmin,
    saveMarkSheet,
    updatePaperTotalMarks,
    deleteMarkSheet,
    exportExamMarksJson,
    restoreExamMarksJson,
    showToast,
  } = useSchool();

  const [selectedExamId, setSelectedExamId] = useState<string>(initialExamId || '');
  const [entryLayout, setEntryLayout] = useState<EntryLayoutMode>('all');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(initialSubjectId || '');
  const [studentSearch, setStudentSearch] = useState<string>('');

  // Multi-sheet drafts keyed by sheetId (`examId__subjectId__p1`)
  const [drafts, setDrafts] = useState<Record<string, Record<string, MarkEntry>>>({});
  const [dirtySheetIds, setDirtySheetIds] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [restoringMarks, setRestoringMarks] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [limitWarnKey, setLimitWarnKey] = useState<string | null>(null);
  const [editingRaw, setEditingRaw] = useState<{ key: string; value: string } | null>(null);

  // Admin inline subject total marks / clear marks management
  const [manageSubjectId, setManageSubjectId] = useState<string | null>(null);
  const [showAllManagePanel, setShowAllManagePanel] = useState(false);
  const [editMaxValues, setEditMaxValues] = useState<Record<string, string>>({});
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const [confirmClearTarget, setConfirmClearTarget] = useState<{
    subjectId: string;
    subjectName: string;
  } | null>(null);
  const [clearingMarks, setClearingMarks] = useState(false);

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const marksRestoreInputRef = useRef<HTMLInputElement | null>(null);
  const cellInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const subjectHeaderRefs = useRef<Record<string, HTMLTableCellElement | null>>({});

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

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

  const lastSyncedInitialExamRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      initialExamId &&
      initialExamId !== lastSyncedInitialExamRef.current &&
      sortedExaminations.some((e) => e.id === initialExamId)
    ) {
      lastSyncedInitialExamRef.current = initialExamId;
      setSelectedExamId(initialExamId);
    }
  }, [initialExamId, sortedExaminations]);

  useEffect(() => {
    if (
      sortedExaminations.length > 0 &&
      (!selectedExamId || !sortedExaminations.some((e) => e.id === selectedExamId))
    ) {
      setSelectedExamId(sortedExaminations[0].id);
    }
  }, [sortedExaminations, selectedExamId]);

  useEffect(() => {
    if (selectedExamId) {
      onExamChange?.(selectedExamId);
    }
  }, [selectedExamId, onExamChange]);

  const activeExam = useMemo(
    () => sortedExaminations.find((e) => e.id === selectedExamId) || null,
    [sortedExaminations, selectedExamId]
  );

  const activeClass = useMemo(
    () => (activeExam ? classes.find((c) => c.id === activeExam.classId) || null : null),
    [classes, activeExam]
  );

  const isLockedForUser = Boolean(activeExam?.status === 'locked' && !isAdmin);

  // All students in selected class & section, strictly sorted Roll Number wise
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

  // All mark sheets belonging to the active exam
  const examMarkSheetsById = useMemo(() => {
    if (!activeExam) return {} as Record<string, (typeof markSheets)[number]>;
    const map: Record<string, (typeof markSheets)[number]> = {};
    for (const ms of markSheets) {
      if (ms.examId === activeExam.id) {
        map[ms.id] = ms;
      }
    }
    return map;
  }, [markSheets, activeExam]);

  // Reset drafts cleanly when switching class assessments
  const prevExamIdRef = useRef<string>('');
  useEffect(() => {
    if (!activeExam) {
      setDrafts({});
      setDirtySheetIds({});
      setAutoSaveState('idle');
      setManageSubjectId(null);
      setConfirmClearTarget(null);
      prevExamIdRef.current = '';
      return;
    }

    const examChanged = prevExamIdRef.current !== activeExam.id;
    prevExamIdRef.current = activeExam.id;

    if (examChanged) {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      const nextDrafts: Record<string, Record<string, MarkEntry>> = {};
      for (const sub of activeExam.subjects) {
        const s1 = buildMarkSheetId(activeExam.id, sub.subjectId, 1);
        nextDrafts[s1] = examMarkSheetsById[s1]?.entries ? { ...examMarkSheetsById[s1].entries } : {};
      }
      setDrafts(nextDrafts);
      setDirtySheetIds({});
      setAutoSaveState('idle');
      setLimitWarnKey(null);
      setConfirmClearTarget(null);
      setManageSubjectId(null);
    } else {
      // Merge incoming Firestore updates ONLY for sheets that are not currently dirty
      setDrafts((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const sub of activeExam.subjects) {
          const sid = buildMarkSheetId(activeExam.id, sub.subjectId, 1);
          if (!dirtySheetIds[sid]) {
            const incoming = examMarkSheetsById[sid]?.entries || {};
            if (next[sid] === undefined) {
              next[sid] = { ...incoming };
              changed = true;
            } else {
              const prevKeys = Object.keys(next[sid]);
              const incKeys = Object.keys(incoming);
              let differs = prevKeys.length !== incKeys.length;
              if (!differs) {
                for (const k of incKeys) {
                  if (
                    next[sid][k]?.obtained !== incoming[k]?.obtained ||
                    Boolean(next[sid][k]?.absent) !== Boolean(incoming[k]?.absent)
                  ) {
                    differs = true;
                    break;
                  }
                }
              }
              if (differs) {
                next[sid] = { ...incoming };
                changed = true;
              }
            }
          }
        }
        return changed ? next : prev;
      });
    }
  }, [activeExam, examMarkSheetsById, dirtySheetIds]);

  // Sync editable max-mark inputs when subjects change
  useEffect(() => {
    if (!activeExam) {
      setEditMaxValues({});
      return;
    }
    const next: Record<string, string> = {};
    for (const sub of activeExam.subjects) {
      const totalMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
      next[sub.subjectId] = totalMax > 0 ? String(totalMax) : '';
    }
    setEditMaxValues(next);
  }, [activeExam]);

  // Scroll focused subject column into view if deep-linked
  useEffect(() => {
    if (!initialSubjectId || !activeExam) return;
    const th = subjectHeaderRefs.current[initialSubjectId];
    if (th) {
      th.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [initialSubjectId, activeExam]);

  // Keep selectedSubjectId valid for Single Subject layout
  useEffect(() => {
    if (!activeExam || activeExam.subjects.length === 0) {
      setSelectedSubjectId('');
      return;
    }
    if (initialSubjectId && activeExam.subjects.some((s) => s.subjectId === initialSubjectId)) {
      setSelectedSubjectId(initialSubjectId);
    } else if (!activeExam.subjects.some((s) => s.subjectId === selectedSubjectId)) {
      setSelectedSubjectId(activeExam.subjects[0].subjectId);
    }
  }, [activeExam, initialSubjectId, selectedSubjectId]);

  // Build ordered list of visible subject columns (single unified column per subject)
  const subjectColumns = useMemo(() => {
    if (!activeExam) return [] as { subject: ExamSubjectConfig; col: ActiveColumn }[];
    const sourceSubjects =
      entryLayout === 'single' && selectedSubjectId
        ? activeExam.subjects.filter((s) => s.subjectId === selectedSubjectId)
        : activeExam.subjects;

    return sourceSubjects
      .map((sub) => {
        const totalMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
        if (totalMax <= 0) return null;
        const sid = buildMarkSheetId(activeExam.id, sub.subjectId, 1);
        return {
          subject: sub,
          col: {
            key: sub.subjectId,
            sheetId: sid,
            subjectId: sub.subjectId,
            subjectName: sub.subjectName,
            maxMarks: totalMax,
          },
        };
      })
      .filter((item): item is { subject: ExamSubjectConfig; col: ActiveColumn } => item !== null);
  }, [activeExam, entryLayout, selectedSubjectId]);

  const flatColumns = useMemo(
    () => subjectColumns.map((g) => g.col),
    [subjectColumns]
  );

  // Lookup map for all active sheets in this class assessment for saving
  const sheetMetaById = useMemo(() => {
    const map: Record<
      string,
      { subjectId: string; subjectName: string; totalMarks: number }
    > = {};
    if (!activeExam) return map;
    for (const sub of activeExam.subjects) {
      const totalMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
      if (totalMax > 0) {
        map[buildMarkSheetId(activeExam.id, sub.subjectId, 1)] = {
          subjectId: sub.subjectId,
          subjectName: sub.subjectName,
          totalMarks: totalMax,
        };
      }
    }
    return map;
  }, [activeExam]);

  const persistSheets = useCallback(
    async (
      targetSheetIds: string[],
      currentDrafts: Record<string, Record<string, MarkEntry>>,
      isManual = false
    ) => {
      if (!activeExam || isLockedForUser) return;
      const validIds = targetSheetIds.filter((sid) => Boolean(sheetMetaById[sid]));
      if (validIds.length === 0) {
        if (isManual) showToast('All marks are already saved.');
        return;
      }

      if (isManual) setSaving(true);
      setAutoSaveState('saving');
      try {
        await Promise.all(
          validIds.map((sid) => {
            const meta = sheetMetaById[sid];
            return saveMarkSheet({
              examId: activeExam.id,
              classId: activeExam.classId,
              section: activeExam.section,
              subjectId: meta.subjectId,
              paper: 1,
              totalMarks: meta.totalMarks,
              entries: currentDrafts[sid] || {},
            });
          })
        );

        setDirtySheetIds((prev) => {
          const next = { ...prev };
          for (const sid of validIds) delete next[sid];
          return next;
        });
        setAutoSaveState('saved');
        if (isManual) {
          showToast(
            `Saved marks across ${validIds.length} subject${validIds.length === 1 ? '' : 's'} for ${activeClass?.name || 'Class'} (Sec ${activeExam.section}).`
          );
        }
      } catch (err) {
        setAutoSaveState('idle');
        showToast(err instanceof Error ? err.message : 'Failed to save marks', 'error');
      } finally {
        if (isManual) setSaving(false);
      }
    },
    [activeExam, activeClass, isLockedForUser, sheetMetaById, saveMarkSheet, showToast]
  );

  // Keep refs to latest drafts & dirty flags for clean debounced auto-save across all subjects
  const latestStateRef = useRef({ drafts, dirtySheetIds });
  latestStateRef.current = { drafts, dirtySheetIds };

  const scheduleAutoSave = useCallback(() => {
    if (isLockedForUser) return;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      const { drafts: curDrafts, dirtySheetIds: curDirty } = latestStateRef.current;
      const dirtyIds = Object.keys(curDirty).filter((k) => curDirty[k]);
      if (dirtyIds.length > 0) {
        void persistSheets(dirtyIds, curDrafts, false);
      }
    }, 1000);
  }, [isLockedForUser, persistSheets]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, []);

  const handleSaveAllManual = async () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const dirtyIds = Object.keys(dirtySheetIds).filter((k) => dirtySheetIds[k]);
    const toSave = dirtyIds.length > 0 ? dirtyIds : Object.keys(sheetMetaById);
    await persistSheets(toSave, drafts, true);
  };

  const handleExamSwitch = async (nextExamId: string) => {
    if (nextExamId === selectedExamId) return;
    const dirtyIds = Object.keys(dirtySheetIds).filter((k) => dirtySheetIds[k]);
    if (dirtyIds.length > 0 && !isLockedForUser) {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      await persistSheets(dirtyIds, drafts, false);
    }
    setSelectedExamId(nextExamId);
  };

  // Revert any pending unsaved edits back to last saved Firestore marks
  const handleRestoreSavedMarks = () => {
    if (!activeExam) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const restored: Record<string, Record<string, MarkEntry>> = {};
    for (const sub of activeExam.subjects) {
      const s1 = buildMarkSheetId(activeExam.id, sub.subjectId, 1);
      restored[s1] = examMarkSheetsById[s1]?.entries ? { ...examMarkSheetsById[s1].entries } : {};
    }
    setDrafts(restored);
    setDirtySheetIds({});
    setEditingRaw(null);
    setLimitWarnKey(null);
    setAutoSaveState('idle');
    showToast('Restored last saved marks from cloud database.');
  };

  // Export current class marks as JSON backup
  const handleDownloadExamMarks = () => {
    if (!activeExam) return;
    const payload = exportExamMarksJson(activeExam.id);
    if (!payload) return;
    const safeCls = (activeClass?.name || 'Class').replace(/[^a-zA-Z0-9]+/g, '_');
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Marks_${safeCls}_Sec${activeExam.section}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded marks backup for ${activeClass?.name || 'Class'} (Sec ${activeExam.section}).`);
  };

  // Restore marks for current class from a Marks JSON or Full School Backup JSON
  const handleRestoreExamMarksFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeExam || isLockedForUser) return;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }

    setRestoringMarks(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await restoreExamMarksJson(activeExam.id, parsed);
      setDirtySheetIds({});
      setEditingRaw(null);
      setLimitWarnKey(null);
      setAutoSaveState('saved');
      showToast(
        `Restored ${res.entriesRestored} mark entries across ${res.sheetsRestored} sheet${res.sheetsRestored === 1 ? '' : 's'}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to restore marks', 'error');
    } finally {
      setRestoringMarks(false);
    }
  };

  const handleCellInput = (col: ActiveColumn, studentId: string, rawVal: string) => {
    if (isLockedForUser) return;
    const cellKey = `${studentId}__${col.sheetId}`;
    const trimmed = rawVal.trim();

    // Instant keyboard shortcut: typing 'A' or 'a' marks Absent
    if (trimmed.toLowerCase() === 'a') {
      setEditingRaw(null);
      setLimitWarnKey((prev) => (prev === cellKey ? null : prev));
      setDrafts((prev) => ({
        ...prev,
        [col.sheetId]: {
          ...(prev[col.sheetId] || {}),
          [studentId]: { obtained: null, absent: true },
        },
      }));
      setDirtySheetIds((prev) => ({ ...prev, [col.sheetId]: true }));
      scheduleAutoSave();
      return;
    }

    if (trimmed === '') {
      setEditingRaw(null);
      setLimitWarnKey((prev) => (prev === cellKey ? null : prev));
      setDrafts((prev) => {
        const sheet = { ...(prev[col.sheetId] || {}) };
        delete sheet[studentId];
        return { ...prev, [col.sheetId]: sheet };
      });
      setDirtySheetIds((prev) => ({ ...prev, [col.sheetId]: true }));
      scheduleAutoSave();
      return;
    }

    // Allow only valid non-negative numbers (including decimals like 42.5)
    if (!/^\d*\.?\d*$/.test(trimmed)) return;
    if (trimmed === '.') {
      setEditingRaw({ key: cellKey, value: '0.' });
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isNaN(parsed) || parsed < 0) return;

    if (parsed > col.maxMarks) {
      setLimitWarnKey(cellKey);
      showToast(
        `${col.subjectName} marks cannot exceed Total Marks (${col.maxMarks}).`,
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
    setDrafts((prev) => ({
      ...prev,
      [col.sheetId]: {
        ...(prev[col.sheetId] || {}),
        [studentId]: { obtained: parsed, absent: false },
      },
    }));
    setDirtySheetIds((prev) => ({ ...prev, [col.sheetId]: true }));
    scheduleAutoSave();
  };

  const handleToggleAbsent = (col: ActiveColumn, studentId: string) => {
    if (isLockedForUser) return;
    setDrafts((prev) => {
      const sheet = { ...(prev[col.sheetId] || {}) };
      const cur = sheet[studentId];
      if (!cur?.absent) {
        sheet[studentId] = { obtained: null, absent: true };
      } else {
        delete sheet[studentId];
      }
      return { ...prev, [col.sheetId]: sheet };
    });
    setDirtySheetIds((prev) => ({ ...prev, [col.sheetId]: true }));
    scheduleAutoSave();
  };

  // Spreadsheet arrow & Enter navigation
  const focusCell = (rowIdx: number, colIdx: number) => {
    const stu = filteredStudents[rowIdx];
    const col = flatColumns[colIdx];
    if (!stu || !col) return;
    const el = cellInputRefs.current[`${stu.id}__${col.sheetId}`];
    if (el) {
      el.focus();
      el.select();
    }
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number,
    col: ActiveColumn,
    studentId: string
  ) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusCell(rowIdx + 1, colIdx);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusCell(rowIdx - 1, colIdx);
    } else if (e.key === 'ArrowRight') {
      const input = e.currentTarget;
      if (input.selectionStart === input.value.length) {
        e.preventDefault();
        focusCell(rowIdx, colIdx + 1);
      }
    } else if (e.key === 'ArrowLeft') {
      const input = e.currentTarget;
      if (input.selectionStart === 0) {
        e.preventDefault();
        focusCell(rowIdx, colIdx - 1);
      }
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && drafts[col.sheetId]?.[studentId]?.absent) {
      e.preventDefault();
      handleToggleAbsent(col, studentId);
    }
  };

  // Admin: update subject total marks or clear entered marks for a subject
  const handleUpdateMax = async (subjectId: string, subjectName: string) => {
    if (!activeExam || !isAdmin) return;
    const nextVal = Number(editMaxValues[subjectId]);
    if (Number.isNaN(nextVal) || nextVal < 1 || nextVal > 500) {
      showToast('Total Marks must be between 1 and 500.', 'error');
      return;
    }
    setUpdatingKey(subjectId);
    try {
      await updatePaperTotalMarks(activeExam.id, subjectId, 1, nextVal);
      showToast(`Updated ${subjectName} Total Marks to ${nextVal}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update total marks', 'error');
    } finally {
      setUpdatingKey(null);
    }
  };

  const handleClearSubjectMarks = async () => {
    if (!activeExam || !isAdmin || !confirmClearTarget) return;
    const { subjectId, subjectName } = confirmClearTarget;
    const sid = buildMarkSheetId(activeExam.id, subjectId, 1);

    setClearingMarks(true);
    try {
      await deleteMarkSheet(sid);
      setDrafts((prev) => ({ ...prev, [sid]: {} }));
      setDirtySheetIds((prev) => {
        const next = { ...prev };
        delete next[sid];
        return next;
      });
      setConfirmClearTarget(null);
      showToast(`Cleared all entered marks for ${subjectName}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to clear marks', 'error');
    } finally {
      setClearingMarks(false);
    }
  };

  // Overall completion stats & absent students grouped by subject
  const examStats = useMemo(() => {
    const empty = {
      entered: 0,
      possible: 0,
      pct: 0,
      grandMax: 0,
      absentGroups: [] as {
        key: string;
        subjectName: string;
        students: typeof examStudents;
      }[],
    };
    if (!activeExam) return empty;

    let entered = 0;
    let possible = 0;
    let grandMax = 0;
    const absentGroups: typeof empty.absentGroups = [];

    for (const sub of activeExam.subjects) {
      const totalMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
      if (totalMax <= 0) continue;

      grandMax += totalMax;
      possible += examStudents.length;
      const sid = buildMarkSheetId(activeExam.id, sub.subjectId, 1);
      const sheet = drafts[sid] || {};
      const absList: typeof examStudents = [];
      for (const st of examStudents) {
        const e = sheet[st.id];
        if (e?.absent) {
          entered++;
          absList.push(st);
        } else if (typeof e?.obtained === 'number') {
          entered++;
        }
      }
      if (absList.length > 0) {
        absentGroups.push({
          key: sid,
          subjectName: sub.subjectName,
          students: absList,
        });
      }
    }

    return {
      entered,
      possible,
      pct: possible > 0 ? Math.round((entered / possible) * 100) : 0,
      grandMax,
      absentGroups,
    };
  }, [activeExam, examStudents, drafts]);

  const dirtyCount = useMemo(
    () => Object.values(dirtySheetIds).filter(Boolean).length,
    [dirtySheetIds]
  );

  const managedSubjects = useMemo(() => {
    if (!activeExam) return [];
    if (showAllManagePanel) return activeExam.subjects;
    if (manageSubjectId) {
      return activeExam.subjects.filter((s) => s.subjectId === manageSubjectId);
    }
    return [];
  }, [activeExam, showAllManagePanel, manageSubjectId]);

  return (
    <div className="space-y-4">
      {/* Page Header & Primary Save Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Marks Entry Sheet</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            All subjects appear column-wise right after Roll No., Student Name, and Father&apos;s Name — enter marks straight across without switching subjects.
          </p>
        </div>

        {activeExam && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-xs text-slate-500 whitespace-nowrap mr-1">
              {autoSaveState === 'saving'
                ? 'Auto-saving...'
                : dirtyCount > 0
                  ? `${dirtyCount} sheet${dirtyCount === 1 ? '' : 's'} pending save`
                  : autoSaveState === 'saved'
                    ? 'All marks synced'
                    : 'Auto-save ready'}
            </span>
            {dirtyCount > 0 && !isLockedForUser && (
              <button
                type="button"
                onClick={handleRestoreSavedMarks}
                disabled={saving || restoringMarks}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Saved
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveAllManual}
              disabled={saving || restoringMarks || isLockedForUser || examStudents.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save All Marks'}
            </button>
          </div>
        )}
      </div>

      {examinations.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <p className="text-base font-bold text-slate-900">No class mark sheets ready yet</p>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Create your classes in Classes and add subjects with Total Marks in Subjects first — class mark sheets are prepared automatically.
          </p>
          {onNavigate && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('classes')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#0F5132]" />
                Go to Classes
              </button>
              <button
                type="button"
                onClick={() => onNavigate('subjects')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
              >
                <BookOpen className="w-4 h-4" />
                Go to Subjects
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Compact Class & View Controls */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5">
            <div className="flex flex-col xl:flex-row xl:items-end gap-3">
              {/* Class & Section Selector */}
              <div className="flex-1 min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Class · Section
                </label>
                <select
                  value={selectedExamId}
                  onChange={(e) => void handleExamSwitch(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white text-slate-900"
                >
                  {sortedExaminations.map((ex) => {
                    const cls = classes.find((c) => c.id === ex.classId);
                    return (
                      <option key={ex.id} value={ex.id}>
                        {cls?.name || 'Class'} (Sec {ex.section}) — {ex.name} · {ex.subjects.length} Subjects
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Entry Layout Switcher (All Subjects Column-Wise vs Single Subject) */}
              {activeExam && activeExam.subjects.length > 1 && (
                <div className="shrink-0">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Sheet Layout
                  </label>
                  <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setEntryLayout('all')}
                      className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                        entryLayout === 'all'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All Subjects
                    </button>
                    <button
                      type="button"
                      onClick={() => setEntryLayout('single')}
                      className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                        entryLayout === 'single'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Single Subject
                    </button>
                  </div>
                </div>
              )}

              {/* Subject Picker (shown only when Single Subject mode is selected) */}
              {activeExam && entryLayout === 'single' && (
                <div className="w-full xl:w-52 shrink-0">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Subject
                  </label>
                  <select
                    value={selectedSubjectId}
                    onChange={(e) => setSelectedSubjectId(e.target.value)}
                    className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white text-slate-900"
                  >
                    {activeExam.subjects.map((sub) => (
                      <option key={sub.subjectId} value={sub.subjectId}>
                        {sub.subjectName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Quick Student Filter */}
              <div className="w-full xl:w-56 shrink-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Find Student
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Roll no., name, father..."
                    className="w-full pl-9 pr-8 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                  />
                  {studentSearch && (
                    <button
                      type="button"
                      onClick={() => setStudentSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Utility Actions Row: Backup / Restore Marks & Admin Totals Management */}
            {activeExam && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadExamMarks}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#0F5132]" />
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
                        disabled={restoringMarks || saving}
                        onClick={() => marksRestoreInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#0F5132]" />
                        {restoringMarks ? 'Restoring Marks...' : 'Restore Marks (.json)'}
                      </button>
                    </>
                  )}
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setManageSubjectId(null);
                      setShowAllManagePanel((prev) => !prev);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      showAllManagePanel || manageSubjectId
                        ? 'border-[#0F5132] bg-emerald-50 text-[#0F5132]'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Manage Total Marks
                  </button>
                )}
              </div>
            )}

            {/* Clean Unboxed Metadata & Completion Progress Row */}
            {activeExam && (
              <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                  <span className="font-semibold text-slate-900">
                    {activeClass?.name || 'Class'} · Section {activeExam.section}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{examStudents.length} Students</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{activeExam.subjects.length} Subjects</span>
                  {examStats.possible > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-[#0F5132] font-medium">
                        Entered: {examStats.pct}% ({examStats.entered}/{examStats.possible})
                      </span>
                    </>
                  )}
                </div>

                <div className="text-[11px] text-slate-500">
                  Tip: Type <strong className="text-slate-800">A</strong> in any box for Absent · Press <strong className="text-slate-800">Tab</strong> across subjects or <strong className="text-slate-800">Enter</strong> down roll numbers
                </div>
              </div>
            )}

            {/* Admin Inline Panel for Adjusting Subject Total Marks or Clearing Marks */}
            {isAdmin && managedSubjects.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-slate-900">
                    {showAllManagePanel
                      ? `Manage Subject Total Marks (${activeClass?.name || 'Class'} · Sec ${activeExam?.section})`
                      : `Manage ${managedSubjects[0].subjectName} Total Marks`}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllManagePanel(false);
                      setManageSubjectId(null);
                      setConfirmClearTarget(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Close
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2 px-3">Subject</th>
                        <th className="py-2 px-3">Total Marks</th>
                        <th className="py-2 px-3 text-right">Marks Sheet</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {managedSubjects.map((sub) => {
                        const currentTotal =
                          (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
                        return (
                          <tr key={sub.subjectId} className="bg-white">
                            <td className="py-2 px-3 font-semibold text-slate-900 whitespace-nowrap">
                              {sub.subjectName}
                            </td>
                            <td className="py-2 px-3">
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={500}
                                  value={editMaxValues[sub.subjectId] ?? ''}
                                  onChange={(e) =>
                                    setEditMaxValues((prev) => ({
                                      ...prev,
                                      [sub.subjectId]: e.target.value,
                                    }))
                                  }
                                  className="w-20 px-2 py-1 min-h-[32px] rounded-lg border border-slate-300 font-mono-num text-center font-semibold"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    updatingKey === sub.subjectId ||
                                    Number(editMaxValues[sub.subjectId]) === currentTotal
                                  }
                                  onClick={() => void handleUpdateMax(sub.subjectId, sub.subjectName)}
                                  className="px-2.5 py-1 min-h-[32px] rounded-lg bg-[#0F5132] text-white font-medium disabled:opacity-40 cursor-pointer"
                                >
                                  Set
                                </button>
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmClearTarget({
                                    subjectId: sub.subjectId,
                                    subjectName: sub.subjectName,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[32px] rounded-lg border border-red-200 text-red-600 hover:bg-red-50 font-medium cursor-pointer"
                                title={`Clear entered marks for ${sub.subjectName}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Clear Marks
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Inline Clear Marks Confirmation */}
                {confirmClearTarget && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="text-xs text-red-900">
                      <p className="font-bold">
                        Clear all entered marks for {confirmClearTarget.subjectName}?
                      </p>
                      <p className="text-red-800 mt-0.5">
                        This resets student marks for {confirmClearTarget.subjectName} in {activeClass?.name} (Sec {activeExam?.section}). The subject stays configured.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={clearingMarks}
                        onClick={() => void handleClearSubjectMarks()}
                        className="px-3 py-1.5 min-h-[36px] rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                      >
                        {clearingMarks ? 'Clearing...' : 'Clear Marks'}
                      </button>
                      <button
                        type="button"
                        disabled={clearingMarks}
                        onClick={() => setConfirmClearTarget(null)}
                        className="px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {isLockedForUser && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs text-amber-900">
                <Lock className="w-4 h-4 shrink-0" />
                This class assessment is locked by the Administrator. Marks are read-only until unlocked.
              </div>
            )}
          </div>

          {/* All-Subjects Spreadsheet Matrix Table */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            {examStudents.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-base font-bold text-slate-900">
                  No students registered in {activeClass?.name} — Section {activeExam?.section}
                </p>
                <p className="text-sm text-slate-600">
                  Go to the Students menu to register or bulk-import students into this class and section.
                </p>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('students')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
                  >
                    <Users className="w-4 h-4" />
                    Go to Students
                  </button>
                )}
              </div>
            ) : subjectColumns.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-base font-bold text-slate-900">No subjects configured for this class</p>
                <p className="text-sm text-slate-600">
                  Add subjects with Total Marks in the Subjects menu to enter marks here.
                </p>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('subjects')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4" />
                    Go to Subjects
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-auto max-h-[72vh]">
                <table className="w-max min-w-full border-collapse text-sm text-left">
                  <thead className="sticky top-0 z-20">
                    <tr className="bg-slate-100 text-xs font-bold text-slate-700">
                      <th className="sticky left-0 z-30 bg-slate-100 border-b border-r border-slate-300 py-2.5 px-2.5 text-center w-[68px] min-w-[68px] max-w-[68px]">
                        Roll No.
                      </th>
                      <th className="lg:sticky lg:left-[68px] lg:z-30 bg-slate-100 border-b border-r border-slate-300 py-2.5 px-3 w-[160px] min-w-[160px] max-w-[180px]">
                        Student Name
                      </th>
                      <th className="lg:sticky lg:left-[228px] lg:z-30 bg-slate-100 border-b border-r-2 border-slate-300 py-2.5 px-3 w-[155px] min-w-[155px] max-w-[175px]">
                        Father&apos;s Name
                      </th>

                      {subjectColumns.map(({ subject, col }) => (
                        <th
                          key={col.key}
                          ref={(el) => {
                            subjectHeaderRefs.current[subject.subjectId] = el;
                          }}
                          className={`border-b border-r border-slate-300 py-2 px-2 text-center min-w-[116px] ${
                            initialSubjectId === subject.subjectId
                              ? 'bg-emerald-100/80 text-[#0F5132]'
                              : 'bg-slate-100 text-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span className="truncate max-w-[150px]" title={col.subjectName}>
                              {col.subjectName}
                            </span>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => {
                                  setShowAllManagePanel(false);
                                  setManageSubjectId((prev) =>
                                    prev === subject.subjectId ? null : subject.subjectId
                                  );
                                }}
                                title={`Edit ${col.subjectName} total marks`}
                                className="p-0.5 rounded text-slate-400 hover:text-[#0F5132] hover:bg-white/80 cursor-pointer shrink-0"
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <div className="font-mono-num text-[10px] font-semibold text-[#0F5132] mt-0.5">
                            /{col.maxMarks}
                          </div>
                        </th>
                      ))}

                      <th className="border-b border-slate-300 bg-emerald-50 text-[#0F5132] py-2 px-2.5 text-center min-w-[92px]">
                        <div>Obtained</div>
                        <div className="font-mono-num text-[10px] font-normal text-emerald-800">
                          /{examStats.grandMax}
                        </div>
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200">
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td
                          colSpan={4 + flatColumns.length}
                          className="py-10 text-center text-sm text-slate-500"
                        >
                          No students match &ldquo;{studentSearch}&rdquo;.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((stu, rowIdx) => {
                        let totalSum = 0;
                        let hasAny = false;

                        if (activeExam) {
                          for (const sub of activeExam.subjects) {
                            const totalMax =
                              (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
                            if (totalMax > 0) {
                              const e1 = drafts[buildMarkSheetId(activeExam.id, sub.subjectId, 1)]?.[stu.id];
                              if (e1 && !e1.absent && typeof e1.obtained === 'number') {
                                totalSum += e1.obtained;
                                hasAny = true;
                              }
                            }
                          }
                        }

                        const rowBg = rowIdx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white';

                        return (
                          <tr
                            key={stu.id}
                            className={`${rowBg} hover:bg-emerald-50/35 focus-within:bg-emerald-50/50 transition-colors`}
                          >
                            {/* 1. Roll Number (Sticky Left) */}
                            <td
                              className={`sticky left-0 z-10 ${rowBg} border-r border-slate-200 py-2 px-2.5 text-center font-mono-num font-bold text-slate-900`}
                            >
                              {stu.rollNumber}
                            </td>

                            {/* 2. Student Name (Sticky on Desktop) */}
                            <td
                              className={`lg:sticky lg:left-[68px] lg:z-10 ${rowBg} border-r border-slate-200 py-2 px-3 font-semibold text-slate-900`}
                            >
                              <div className="truncate max-w-[155px]" title={stu.studentName}>
                                {stu.studentName}
                              </div>
                            </td>

                            {/* 3. Father's Name (Sticky on Desktop) */}
                            <td
                              className={`lg:sticky lg:left-[228px] lg:z-10 ${rowBg} border-r-2 border-slate-300 py-2 px-3 text-slate-600`}
                            >
                              <div className="truncate max-w-[150px]" title={stu.fatherName}>
                                {stu.fatherName}
                              </div>
                            </td>

                            {/* 4. All Subject Columns Side-by-Side */}
                            {subjectColumns.map(({ col }, flatColIdx) => {
                              const cellKey = `${stu.id}__${col.sheetId}`;
                              const entry = drafts[col.sheetId]?.[stu.id];
                              const isAbsent = Boolean(entry?.absent);
                              const displayVal =
                                editingRaw?.key === cellKey
                                  ? editingRaw.value
                                  : isAbsent
                                    ? 'A'
                                    : typeof entry?.obtained === 'number'
                                      ? String(entry.obtained)
                                      : '';
                              const isWarn = limitWarnKey === cellKey;

                              return (
                                <td
                                  key={col.key}
                                  className="py-1.5 px-1.5 text-center border-r border-slate-200"
                                >
                                  <div className="inline-flex items-center gap-1">
                                    <input
                                      ref={(el) => {
                                        cellInputRefs.current[cellKey] = el;
                                      }}
                                      type="text"
                                      inputMode="decimal"
                                      disabled={isLockedForUser}
                                      value={displayVal}
                                      placeholder="—"
                                      aria-label={`Roll ${stu.rollNumber} ${stu.studentName} ${col.subjectName} out of ${col.maxMarks}`}
                                      onChange={(e) => handleCellInput(col, stu.id, e.target.value)}
                                      onFocus={(e) => e.currentTarget.select()}
                                      onBlur={() =>
                                        setEditingRaw((prev) => (prev?.key === cellKey ? null : prev))
                                      }
                                      onKeyDown={(e) =>
                                        handleCellKeyDown(e, rowIdx, flatColIdx, col, stu.id)
                                      }
                                      className={`w-[64px] h-[36px] px-1.5 rounded-lg border text-center font-mono-num text-sm font-semibold focus:outline-none focus:ring-2 transition-colors ${
                                        isAbsent
                                          ? 'bg-amber-50 border-amber-400 text-amber-800'
                                          : isWarn
                                            ? 'border-red-500 bg-red-50 focus:ring-red-200 text-red-800'
                                            : 'border-emerald-300/90 bg-white focus:border-[#0F5132] focus:ring-[#0F5132]/20 text-slate-900'
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      tabIndex={-1}
                                      disabled={isLockedForUser}
                                      onClick={() => handleToggleAbsent(col, stu.id)}
                                      title={
                                        isAbsent
                                          ? `Clear Absent (${col.subjectName})`
                                          : `Mark Absent (${col.subjectName})`
                                      }
                                      className={`w-[26px] h-[36px] rounded-lg text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                                        isAbsent
                                          ? 'bg-amber-600 text-white border-amber-600'
                                          : 'bg-white text-slate-400 border-slate-200 hover:text-amber-700 hover:border-amber-300'
                                      }`}
                                    >
                                      A
                                    </button>
                                  </div>
                                </td>
                              );
                            })}

                            {/* 5. Live Obtained Total */}
                            <td className="bg-emerald-50/30 py-2 px-2.5 text-center font-mono-num font-bold text-[#0F5132]">
                              {hasAny ? totalSum : '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Bottom Action Footer */}
            {examStudents.length > 0 && (
              <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  {examStats.possible > 0 && examStats.pct === 100 ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#0F5132] shrink-0" />
                      <span className="font-medium text-[#0F5132]">
                        All subject marks complete for {activeClass?.name} (Section {activeExam?.section}).
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>
                        Changes auto-save in the background across all subjects. Use <strong>Arrow keys</strong>, <strong>Tab</strong>, or <strong>Enter</strong> to navigate cells.
                      </span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSaveAllManual}
                  disabled={saving || isLockedForUser}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save All Marks'}
                </button>
              </div>
            )}
          </div>

          {/* Absent Students List (Grouped by Subject) */}
          {examStats.absentGroups.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                <UserX className="w-4 h-4 text-amber-700" />
                Absent Students Recorded ({examStats.absentGroups.reduce((a, g) => a + g.students.length, 0)} entries)
              </div>
              <div className="divide-y divide-slate-100">
                {examStats.absentGroups.map((grp) => (
                  <div
                    key={grp.key}
                    className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 text-xs"
                  >
                    <div className="font-semibold text-slate-800 shrink-0 sm:w-44">
                      {grp.subjectName}
                    </div>
                    <div className="text-slate-600 leading-relaxed">
                      {grp.students.map((st, i) => (
                        <span key={st.id}>
                          {i > 0 && ' · '}
                          <span className="font-mono-num font-semibold text-slate-800">
                            Roll {st.rollNumber}
                          </span>{' '}
                          {st.studentName}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
