import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ClipboardPaste,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Filter,
  Layers,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import {
  buildStudentExamHistory,
  StudentHistoryMiniChart,
  StudentPerformanceModal,
} from '../components/StudentPerformanceModal';
import { StudentPhotoField } from '../components/StudentPhotoField';
import { useSchool } from '../context/SchoolContext';
import { type Student } from '../types/school';
import {
  compareStudentsByRoll,
  computeAwardList,
  naturalCompareRoll,
} from '../utils/calculations';
import {
  downloadImportErrorsCsv,
  downloadStudentCsvTemplate,
  downloadStudentTemplate,
  exportStudentsExcel,
  parseStudentsCsvText,
  parseStudentsSpreadsheet,
  type ParsedImportStudent,
} from '../utils/exportExcel';
import { downloadJsonFile, saveLocalBackupSnapshot } from '../utils/localBackup';

interface Props {
  initialClassId?: string;
  initialSection?: string;
  initialSearch?: string;
  focusNonce?: number;
  onOpenStudentProfile?: (studentId: string) => void;
  onOpenStudentResultCard?: (examId: string, studentId: string) => void;
}

export const StudentsView: React.FC<Props> = ({
  initialClassId,
  initialSection,
  initialSearch,
  focusNonce,
  onOpenStudentProfile,
  onOpenStudentResultCard,
}) => {
  const {
    classes,
    students,
    examinations,
    markSheets,
    settings,
    isAdmin,
    addStudent,
    bulkAddStudents,
    updateStudent,
    updateStudentPhoto,
    updateSettings,
    bulkAssignStudentsSection,
    deleteStudent,
    bulkDeleteStudents,
    workspaceOwnerId,
    exportBackupJson,
    showToast,
  } = useSchool();

  const [filterClassId, setFilterClassId] = useState<string>(initialClassId || 'all');
  const [filterSection, setFilterSection] = useState<string>('all');
  const [onlyMissingAdmission, setOnlyMissingAdmission] = useState(false);
  const [onlyNeedsIntervention, setOnlyNeedsIntervention] = useState(false);
  const [passMarkInput, setPassMarkInput] = useState<string>(() =>
    String(settings.passPercentage ?? 40)
  );
  const [savingPassMark, setSavingPassMark] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Multi-selection & Bulk Actions Menu
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(() => new Set());
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const bulkMenuRef = useRef<HTMLDivElement | null>(null);
  const [quickAssignSection, setQuickAssignSection] = useState('');

  // Bulk Assign Section Modal
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignScope, setAssignScope] = useState<'selected' | 'filtered'>('selected');
  const [assignClassId, setAssignClassId] = useState<string>('keep');
  const [assignSection, setAssignSection] = useState<string>('');
  const [assigning, setAssigning] = useState(false);

  // Bulk Delete Modal
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkDeleteScope, setBulkDeleteScope] = useState<'selected' | 'filtered' | 'class-section'>('selected');
  const [bulkDeleteClassId, setBulkDeleteClassId] = useState<string>('');
  const [bulkDeleteSection, setBulkDeleteSection] = useState<string>('all');
  const [bulkDeleteConfirmed, setBulkDeleteConfirmed] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Manual Entry / Edit Modal
  const [showManualModal, setShowManualModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [rollNumber, setRollNumber] = useState('');
  const [studentName, setStudentName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [formClassId, setFormClassId] = useState('');
  const [formSection, setFormSection] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [saving, setSaving] = useState(false);

  // Teacher & Admin Quick Student Photo Modal
  const [photoModalStudent, setPhotoModalStudent] = useState<Student | null>(null);
  const [photoDraft, setPhotoDraft] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);

  // Student Profile & Historical Performance Chart Modal (Admin & Authorized Teachers)
  const [performanceModalStudent, setPerformanceModalStudent] = useState<Student | null>(null);

  // Bulk Upload Modal (CSV / Excel)
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [importTab, setImportTab] = useState<'file' | 'paste'>('file');
  const [bulkDefaultClassId, setBulkDefaultClassId] = useState('');
  const [bulkDefaultSection, setBulkDefaultSection] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedImportStudent[]>([]);
  const [bulkFileName, setBulkFileName] = useState('');
  const [lastUploadedFile, setLastUploadedFile] = useState<File | null>(null);
  const [pastedCsvText, setPastedCsvText] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;

  useEffect(() => {
    if (initialClassId) {
      setFilterClassId(initialClassId);
      setFilterSection(initialSection || 'all');
      setOnlyMissingAdmission(false);
    }
    if (typeof initialSearch === 'string') {
      setSearchQuery(initialSearch);
    }
  }, [initialClassId, initialSection, initialSearch, focusNonce]);

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const selectedFilterClass = filterClassId !== 'all' ? classMap.get(filterClassId) : undefined;

  const availableSections = useMemo(() => {
    if (selectedFilterClass) {
      return selectedFilterClass.sections;
    }
    const set = new Set<string>();
    classes.forEach((c) => c.sections.forEach((sec) => set.add(sec)));
    students.forEach((s) => {
      if (s.section) set.add(s.section);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [selectedFilterClass, classes, students]);

  const sectionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    students.forEach((s) => {
      if (filterClassId !== 'all' && s.classId !== filterClassId) return;
      counts[s.section] = (counts[s.section] || 0) + 1;
    });
    return counts;
  }, [students, filterClassId]);

  const missingAdmissionCount = useMemo(
    () =>
      students.filter(
        (s) =>
          (filterClassId === 'all' || s.classId === filterClassId) &&
          !(s.admissionNumber || '').trim()
      ).length,
    [students, filterClassId]
  );

  const defaultPassMark = Number.isFinite(settings.passPercentage) ? settings.passPercentage : 40;

  useEffect(() => {
    setPassMarkInput(String(defaultPassMark));
  }, [defaultPassMark]);

  const effectivePassMark = useMemo(() => {
    const parsed = Number(passMarkInput);
    if (passMarkInput.trim() === '' || !Number.isFinite(parsed)) {
      return defaultPassMark;
    }
    return Math.min(100, Math.max(0, parsed));
  }, [passMarkInput, defaultPassMark]);

  const isPassMarkModified =
    Math.round(effectivePassMark * 100) !== Math.round(defaultPassMark * 100);

  const handleSaveDefaultPassMark = async () => {
    if (!isAdmin) return;
    const rounded = Math.round(effectivePassMark * 100) / 100;
    setSavingPassMark(true);
    try {
      await updateSettings({
        schoolName: settings.schoolName,
        headTeacherName: settings.headTeacherName,
        defaultSession: settings.defaultSession,
        logoUrl: settings.logoUrl,
        passPercentage: rounded,
        gradingScale: settings.gradingScale,
      });
      setPassMarkInput(String(rounded));
      showToast(`Default pass mark updated to ${rounded}%`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save pass mark threshold', 'error');
    } finally {
      setSavingPassMark(false);
    }
  };

  interface StudentLatestStanding {
    examId: string;
    examName: string;
    obtainedTotal: number;
    grandTotal: number;
    percentage: number;
    grade: string;
    isAbsent: boolean;
    belowPass: boolean;
    shortfall: number;
    weakSubjects: { name: string; percentage: number; obtained: number; max: number }[];
  }

  const latestStandingByStudentId = useMemo(() => {
    const map = new Map<string, StudentLatestStanding>();
    if (examinations.length === 0 || markSheets.length === 0 || students.length === 0) {
      return map;
    }

    const toMillis = (val: unknown): number => {
      if (!val) return 0;
      if (typeof val === 'number') return val;
      if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
        return (val as { toMillis: () => number }).toMillis();
      }
      if (typeof (val as { seconds?: number }).seconds === 'number') {
        return (val as { seconds: number }).seconds * 1000;
      }
      return 0;
    };

    const latestSheetTsByExam = new Map<string, number>();
    for (const ms of markSheets) {
      const ts = toMillis(ms.updatedAt) || toMillis(ms.createdAt);
      const prev = latestSheetTsByExam.get(ms.examId) || 0;
      if (ts > prev) latestSheetTsByExam.set(ms.examId, ts);
    }

    const sortedExams = [...examinations]
      .filter((exam) => latestSheetTsByExam.has(exam.id))
      .sort((a, b) => {
        const sheetDiff =
          (latestSheetTsByExam.get(b.id) || 0) - (latestSheetTsByExam.get(a.id) || 0);
        if (sheetDiff !== 0) return sheetDiff;
        const dateDiff = (b.examDate || '').localeCompare(a.examDate || '');
        if (dateDiff !== 0) return dateDiff;
        return (
          (toMillis(b.updatedAt) || toMillis(b.createdAt)) -
          (toMillis(a.updatedAt) || toMillis(a.createdAt))
        );
      });

    for (const exam of sortedExams) {
      const rows = computeAwardList({
        exam,
        students,
        markSheets,
        gradingScale: settings.gradingScale,
        passPercentage: effectivePassMark,
        sortBy: 'roll',
      });

      for (const row of rows) {
        if (map.has(row.student.id)) continue;
        const hasAnyRecordedMark = row.orderedSubjects.some((sub) => sub.hasAnyMark);
        if (!hasAnyRecordedMark) continue;

        const isAbsent = row.status === 'Absent';
        const belowPass = !isAbsent && row.grandTotal > 0 && row.percentage < effectivePassMark;
        const shortfall = belowPass
          ? Math.round((effectivePassMark - row.percentage) * 10) / 10
          : 0;

        const weakSubjects = row.orderedSubjects
          .filter((sub) => {
            if (!sub.hasAnyMark || sub.isFullyAbsent || sub.totalMax <= 0) return false;
            return (sub.totalObtained / sub.totalMax) * 100 < effectivePassMark;
          })
          .map((sub) => ({
            name: sub.subjectName,
            percentage: Math.round((sub.totalObtained / sub.totalMax) * 1000) / 10,
            obtained: sub.totalObtained,
            max: sub.totalMax,
          }))
          .sort((a, b) => a.percentage - b.percentage);

        map.set(row.student.id, {
          examId: exam.id,
          examName: exam.name,
          obtainedTotal: row.obtainedTotal,
          grandTotal: row.grandTotal,
          percentage: row.percentage,
          grade: row.grade,
          isAbsent,
          belowPass,
          shortfall,
          weakSubjects,
        });
      }
    }

    return map;
  }, [examinations, markSheets, students, settings.gradingScale, effectivePassMark]);

  const scopedStudentsBeforeIntervention = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((s) => {
      if (filterClassId !== 'all' && s.classId !== filterClassId) return false;
      if (filterSection !== 'all' && s.section !== filterSection) return false;
      if (onlyMissingAdmission && (s.admissionNumber || '').trim() !== '') return false;
      if (!q) return true;
      return (
        s.rollNumber.toLowerCase().includes(q) ||
        s.studentName.toLowerCase().includes(q) ||
        s.fatherName.toLowerCase().includes(q) ||
        (s.admissionNumber || '').toLowerCase().includes(q)
      );
    });
  }, [students, filterClassId, filterSection, onlyMissingAdmission, searchQuery]);

  const { interventionCountInScope, assessedCountInScope } = useMemo(() => {
    let belowCount = 0;
    let assessedCount = 0;
    for (const s of scopedStudentsBeforeIntervention) {
      const standing = latestStandingByStudentId.get(s.id);
      if (!standing) continue;
      assessedCount++;
      if (standing.belowPass) belowCount++;
    }
    return { interventionCountInScope: belowCount, assessedCountInScope: assessedCount };
  }, [scopedStudentsBeforeIntervention, latestStandingByStudentId]);

  const filteredStudents = useMemo(() => {
    const base = onlyNeedsIntervention
      ? scopedStudentsBeforeIntervention.filter(
          (s) => latestStandingByStudentId.get(s.id)?.belowPass
        )
      : scopedStudentsBeforeIntervention;

    return [...base].sort((a, b) => {
      const clsA = classMap.get(a.classId)?.name || '';
      const clsB = classMap.get(b.classId)?.name || '';
      const cmpCls = naturalCompareRoll(clsA, clsB);
      if (cmpCls !== 0) return cmpCls;
      const cmpSec = a.section.localeCompare(b.section);
      if (cmpSec !== 0) return cmpSec;
      return compareStudentsByRoll(a, b);
    });
  }, [
    scopedStudentsBeforeIntervention,
    onlyNeedsIntervention,
    latestStandingByStudentId,
    classMap,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const paginatedStudents = filteredStudents.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [
    filterClassId,
    filterSection,
    onlyMissingAdmission,
    onlyNeedsIntervention,
    effectivePassMark,
    searchQuery,
  ]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  // Keep selected IDs synced if students are deleted
  useEffect(() => {
    setSelectedStudentIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(students.map((s) => s.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [students]);

  // Close Bulk Actions dropdown on outside click or Escape
  useEffect(() => {
    if (!bulkMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (bulkMenuRef.current && !bulkMenuRef.current.contains(e.target as Node)) {
        setBulkMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBulkMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [bulkMenuOpen]);

  const selectedStudentsList = useMemo(
    () => students.filter((s) => selectedStudentIds.has(s.id)),
    [students, selectedStudentIds]
  );

  const allPageSelected =
    paginatedStudents.length > 0 && paginatedStudents.every((s) => selectedStudentIds.has(s.id));

  const toggleRowSelection = (studentId: string) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const toggleSelectCurrentPage = () => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        paginatedStudents.forEach((s) => next.delete(s.id));
      } else {
        paginatedStudents.forEach((s) => next.add(s.id));
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedStudentIds(new Set(filteredStudents.map((s) => s.id)));
  };

  const clearSelection = () => {
    setSelectedStudentIds(new Set());
  };

  const hasActiveFilters =
    filterClassId !== 'all' ||
    filterSection !== 'all' ||
    onlyMissingAdmission ||
    onlyNeedsIntervention ||
    searchQuery.trim().length > 0;

  const resetAllFilters = () => {
    setFilterClassId('all');
    setFilterSection('all');
    setOnlyMissingAdmission(false);
    setOnlyNeedsIntervention(false);
    setSearchQuery('');
  };

  const openBulkAssignModal = (scope: 'selected' | 'filtered', presetSection?: string) => {
    const targets = scope === 'selected' ? selectedStudentsList : filteredStudents;
    if (targets.length === 0) {
      showToast('Select or filter at least one student first.', 'info');
      return;
    }
    const distinctClasses = Array.from(new Set(targets.map((s) => s.classId)));
    const defaultClassChoice = distinctClasses.length === 1 ? distinctClasses[0] : 'keep';
    const classSections =
      defaultClassChoice !== 'keep'
        ? classMap.get(defaultClassChoice)?.sections || availableSections
        : availableSections;
    const defaultSec =
      presetSection && classSections.includes(presetSection)
        ? presetSection
        : classSections.find((sec) => sec !== filterSection) || classSections[0] || 'A';

    setAssignScope(scope);
    setAssignClassId(defaultClassChoice);
    setAssignSection(defaultSec);
    setBulkMenuOpen(false);
    setShowAssignModal(true);
  };

  const assignTargetStudents =
    assignScope === 'selected' ? selectedStudentsList : filteredStudents;

  const assignSectionOptions = useMemo(() => {
    if (assignClassId !== 'keep') {
      return classMap.get(assignClassId)?.sections || ['A'];
    }
    const set = new Set<string>();
    assignTargetStudents.forEach((s) => {
      const cls = classMap.get(s.classId);
      cls?.sections.forEach((sec) => set.add(sec));
    });
    if (set.size === 0) {
      availableSections.forEach((sec) => set.add(sec));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [assignClassId, classMap, assignTargetStudents, availableSections]);

  const computeAssignmentPlan = (
    targets: Student[],
    targetSection: string,
    targetClassChoice: string
  ) => {
    const cleanSec = targetSection.trim();
    const targetIds = new Set(targets.map((s) => s.id));
    const movable: Student[] = [];
    const unchanged: Student[] = [];
    const conflicts: { student: Student; reason: string }[] = [];

    if (!cleanSec) {
      return { movable, unchanged, conflicts };
    }

    // Track roll numbers already claimed in destination (classId + section)
    const occupiedKeys = new Map<string, string>();
    students.forEach((s) => {
      if (targetIds.has(s.id)) return;
      const key = `${s.classId}__${s.section.toLowerCase()}__${s.rollNumber.trim().toLowerCase()}`;
      occupiedKeys.set(key, s.studentName);
    });

    const batchClaimed = new Map<string, string>();

    targets.forEach((stu) => {
      const destClassId = targetClassChoice === 'keep' ? stu.classId : targetClassChoice;
      const destCls = classMap.get(destClassId);
      if (destClassId === stu.classId && stu.section.toLowerCase() === cleanSec.toLowerCase()) {
        unchanged.push(stu);
        return;
      }
      if (destCls && !destCls.sections.includes(cleanSec)) {
        conflicts.push({
          student: stu,
          reason: `${destCls.name} does not have Section ${cleanSec}`,
        });
        return;
      }
      const key = `${destClassId}__${cleanSec.toLowerCase()}__${stu.rollNumber.trim().toLowerCase()}`;
      if (occupiedKeys.has(key)) {
        conflicts.push({
          student: stu,
          reason: `Roll #${stu.rollNumber} already taken by ${occupiedKeys.get(key)} in Section ${cleanSec}`,
        });
        return;
      }
      if (batchClaimed.has(key)) {
        conflicts.push({
          student: stu,
          reason: `Duplicate Roll #${stu.rollNumber} in selected batch (conflicts with ${batchClaimed.get(key)})`,
        });
        return;
      }
      batchClaimed.set(key, stu.studentName);
      movable.push(stu);
    });

    return { movable, unchanged, conflicts };
  };

  const assignPlan = useMemo(
    () => computeAssignmentPlan(assignTargetStudents, assignSection, assignClassId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assignTargetStudents, assignSection, assignClassId, students, classMap]
  );

  const executeBulkAssign = async (
    targets: Student[],
    targetSection: string,
    targetClassChoice: string
  ) => {
    const cleanSec = targetSection.trim();
    if (!cleanSec) {
      showToast('Choose a target section first.', 'error');
      return;
    }
    const plan = computeAssignmentPlan(targets, cleanSec, targetClassChoice);
    if (plan.movable.length === 0) {
      if (plan.conflicts.length > 0) {
        showToast(
          `Cannot move: ${plan.conflicts.length} student${plan.conflicts.length === 1 ? '' : 's'} had duplicate roll numbers or missing section in target class.`,
          'error'
        );
      } else {
        showToast(`All targeted students are already in Section ${cleanSec}.`, 'info');
      }
      return;
    }

    setAssigning(true);
    try {
      const updatedCount = await bulkAssignStudentsSection(
        plan.movable.map((s) => s.id),
        cleanSec,
        targetClassChoice === 'keep' ? undefined : targetClassChoice
      );
      const skippedNote =
        plan.conflicts.length > 0
          ? ` (${plan.conflicts.length} skipped due to roll/section conflict)`
          : '';
      const clsLabel =
        targetClassChoice === 'keep'
          ? `Section ${cleanSec}`
          : `${classMap.get(targetClassChoice)?.name || 'Class'} · Section ${cleanSec}`;
      showToast(
        `Assigned ${updatedCount} student${updatedCount === 1 ? '' : 's'} to ${clsLabel}${skippedNote}.`
      );
      setShowAssignModal(false);
      setSelectedStudentIds(new Set());
      setQuickAssignSection('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk section assignment failed', 'error');
    } finally {
      setAssigning(false);
    }
  };

  const openBulkDeleteModal = (scope: 'selected' | 'filtered' | 'class-section') => {
    if (!isAdmin) return;
    if (scope === 'selected' && selectedStudentsList.length === 0) {
      showToast('Select at least one student first.', 'info');
      return;
    }
    if (scope === 'filtered' && filteredStudents.length === 0) {
      showToast('No students match the current filter.', 'info');
      return;
    }
    if (scope === 'class-section' && students.length === 0) {
      showToast('No student records available to delete.', 'info');
      return;
    }
    const defaultClsId =
      filterClassId !== 'all'
        ? filterClassId
        : classes[0]?.id || students[0]?.classId || '';
    const defaultSec =
      filterSection !== 'all' ? filterSection : 'all';

    setBulkDeleteClassId(defaultClsId);
    setBulkDeleteSection(defaultSec);
    setBulkDeleteScope(scope);
    setBulkDeleteConfirmed(false);
    setBulkMenuOpen(false);
    setShowBulkDeleteModal(true);
  };

  const bulkDeleteSectionOptions = useMemo(() => {
    if (!bulkDeleteClassId) return availableSections;
    const set = new Set<string>(classMap.get(bulkDeleteClassId)?.sections || []);
    students.forEach((s) => {
      if (s.classId === bulkDeleteClassId && s.section) {
        set.add(s.section);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [bulkDeleteClassId, classMap, students, availableSections]);

  const bulkDeleteTargets = useMemo(() => {
    const raw =
      bulkDeleteScope === 'selected'
        ? selectedStudentsList
        : bulkDeleteScope === 'filtered'
          ? filteredStudents
          : students.filter(
              (s) =>
                (!bulkDeleteClassId || s.classId === bulkDeleteClassId) &&
                (bulkDeleteSection === 'all' || s.section === bulkDeleteSection)
            );
    return [...raw].sort((a, b) => {
      const clsA = classMap.get(a.classId)?.name || '';
      const clsB = classMap.get(b.classId)?.name || '';
      const cmpCls = naturalCompareRoll(clsA, clsB);
      if (cmpCls !== 0) return cmpCls;
      const cmpSec = a.section.localeCompare(b.section);
      if (cmpSec !== 0) return cmpSec;
      return compareStudentsByRoll(a, b);
    });
  }, [
    bulkDeleteScope,
    selectedStudentsList,
    filteredStudents,
    students,
    bulkDeleteClassId,
    bulkDeleteSection,
    classMap,
  ]);

  const bulkDeleteBreakdown = useMemo(() => {
    const groups = new Map<string, number>();
    let withMarksCount = 0;
    for (const stu of bulkDeleteTargets) {
      const clsName = classMap.get(stu.classId)?.name || 'Unknown';
      const label = `${clsName} · Sec ${stu.section}`;
      groups.set(label, (groups.get(label) || 0) + 1);
      if (latestStandingByStudentId.has(stu.id)) {
        withMarksCount++;
      }
    }
    return {
      groups: Array.from(groups.entries()),
      withMarksCount,
    };
  }, [bulkDeleteTargets, classMap, latestStandingByStudentId]);

  const handleDownloadQuickBackup = () => {
    const payload = exportBackupJson();
    downloadJsonFile(`GHS_School_Backup_${new Date().toISOString().slice(0, 10)}.json`, payload);
    saveLocalBackupSnapshot(workspaceOwnerId, payload, 'manual');
    showToast('Complete school backup downloaded (.json) and saved to recovery snapshots.');
  };

  const handleExecuteBulkDelete = async () => {
    if (!isAdmin || bulkDeleteTargets.length === 0 || !bulkDeleteConfirmed) return;
    setBulkDeleting(true);
    try {
      saveLocalBackupSnapshot(
        workspaceOwnerId,
        exportBackupJson(),
        'auto-before-bulk-delete'
      );
      const targetIds = bulkDeleteTargets.map((s) => s.id);
      const deletedCount = await bulkDeleteStudents(targetIds);
      setShowBulkDeleteModal(false);
      setBulkDeleteConfirmed(false);
      setConfirmDeleteId(null);
      setSelectedStudentIds((prev) => {
        if (prev.size === 0) return prev;
        const removed = new Set(targetIds);
        const next = new Set<string>();
        prev.forEach((id) => {
          if (!removed.has(id)) next.add(id);
        });
        return next;
      });
      showToast(
        `Permanently deleted ${deletedCount} student record${deletedCount === 1 ? '' : 's'}. Safety snapshot saved in Settings.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk student deletion failed', 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  const openManualAdd = () => {
    if (classes.length === 0) {
      showToast('Create at least one class before registering students.', 'error');
      return;
    }
    const defaultCls =
      (filterClassId !== 'all' ? classMap.get(filterClassId) : classes[0]) || classes[0];
    setEditingStudent(null);
    setRollNumber('');
    setStudentName('');
    setFatherName('');
    setFormClassId(defaultCls.id);
    setFormSection(
      filterSection !== 'all' && defaultCls.sections.includes(filterSection)
        ? filterSection
        : defaultCls.sections[0] || 'A'
    );
    setAdmissionNumber('');
    setPhotoUrl('');
    setShowManualModal(true);
  };

  const openManualEdit = (stu: Student) => {
    setEditingStudent(stu);
    setRollNumber(stu.rollNumber);
    setStudentName(stu.studentName);
    setFatherName(stu.fatherName);
    setFormClassId(stu.classId);
    setFormSection(stu.section);
    setAdmissionNumber(stu.admissionNumber || '');
    setPhotoUrl(stu.photoUrl || '');
    setShowManualModal(true);
  };

  const openPhotoModal = (stu: Student) => {
    setPhotoModalStudent(stu);
    setPhotoDraft(stu.photoUrl || '');
  };

  const handleSaveStudentPhoto = async () => {
    if (!photoModalStudent) return;
    setSavingPhoto(true);
    try {
      await updateStudentPhoto(photoModalStudent.id, photoDraft);
      showToast(
        photoDraft
          ? `Saved result card photo for ${photoModalStudent.studentName}`
          : `Removed photo for ${photoModalStudent.studentName}`
      );
      setPhotoModalStudent(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save student photo', 'error');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRoll = rollNumber.trim();
    if (!cleanRoll || !studentName.trim() || !fatherName.trim() || !formClassId || !formSection) {
      showToast('Please fill all required fields.', 'error');
      return;
    }

    // Duplicate roll number check within same class + section
    const duplicate = students.find(
      (s) =>
        s.id !== editingStudent?.id &&
        s.classId === formClassId &&
        s.section.toLowerCase() === formSection.toLowerCase() &&
        s.rollNumber.trim().toLowerCase() === cleanRoll.toLowerCase()
    );
    if (duplicate) {
      showToast(
        `Duplicate Roll No. "${cleanRoll}" already belongs to ${duplicate.studentName} in this class & section.`,
        'error'
      );
      return;
    }

    setSaving(true);
    try {
      if (editingStudent) {
        await updateStudent(editingStudent.id, {
          rollNumber: cleanRoll,
          studentName: studentName.trim(),
          fatherName: fatherName.trim(),
          classId: formClassId,
          section: formSection,
          admissionNumber: admissionNumber.trim(),
          photoUrl,
        });
        showToast(`Updated student ${studentName.trim()}`);
      } else {
        await addStudent({
          rollNumber: cleanRoll,
          studentName: studentName.trim(),
          fatherName: fatherName.trim(),
          classId: formClassId,
          section: formSection,
          admissionNumber: admissionNumber.trim(),
          photoUrl,
        });
        showToast(`Registered ${studentName.trim()} (Roll #${cleanRoll})`);
      }
      setShowManualModal(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save student', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openBulkModal = () => {
    if (classes.length === 0) {
      showToast('Create at least one class before importing students.', 'error');
      return;
    }
    const defCls =
      (filterClassId !== 'all' ? classMap.get(filterClassId) : classes[0]) || classes[0];
    setBulkDefaultClassId(defCls.id);
    setBulkDefaultSection(defCls.sections[0] || 'A');
    setImportTab('file');
    setParsedRows([]);
    setBulkFileName('');
    setLastUploadedFile(null);
    setPastedCsvText('');
    setIsDraggingFile(false);
    setShowBulkModal(true);
  };

  const processImportFile = async (
    file: File,
    targetClassId = bulkDefaultClassId,
    targetSection = bulkDefaultSection,
    notifyOnEmpty = true
  ) => {
    const lowerName = file.name.toLowerCase();
    const isSupported =
      lowerName.endsWith('.csv') ||
      lowerName.endsWith('.xlsx') ||
      lowerName.endsWith('.xls') ||
      file.type === 'text/csv';

    if (!isSupported) {
      showToast('Please select a CSV (.csv) or Excel (.xlsx, .xls) file.', 'error');
      return;
    }

    setLastUploadedFile(file);
    setBulkFileName(file.name);
    try {
      const parsed = await parseStudentsSpreadsheet({
        file,
        classes,
        existingStudents: students,
        defaultClassId: targetClassId,
        defaultSection: targetSection,
      });
      setParsedRows(parsed);
      if (parsed.length === 0 && notifyOnEmpty) {
        showToast('No student rows found. Make sure the file includes a header row.', 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to parse uploaded file', 'error');
    }
  };

  const handleBulkFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processImportFile(file);
    e.target.value = '';
  };

  const handleBulkFileDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processImportFile(file);
    }
  };

  const handleParsePastedCsv = (
    csvText = pastedCsvText,
    targetClassId = bulkDefaultClassId,
    targetSection = bulkDefaultSection,
    notifyOnEmpty = true
  ) => {
    if (!csvText.trim()) {
      setParsedRows([]);
      if (notifyOnEmpty) {
        showToast('Paste CSV data including the header row first.', 'error');
      }
      return;
    }
    const parsed = parseStudentsCsvText({
      csvText,
      classes,
      existingStudents: students,
      defaultClassId: targetClassId,
      defaultSection: targetSection,
    });
    setParsedRows(parsed);
    if (parsed.length === 0 && notifyOnEmpty) {
      showToast(
        'No student rows detected. Include a header row (e.g. Roll Number,Student Name,Father\'s Name) followed by data rows.',
        'error'
      );
    }
  };

  const handleLoadSampleCsv = () => {
    const clsName = classMap.get(bulkDefaultClassId)?.name || 'Class 6';
    const sec = bulkDefaultSection || 'A';
    const sample = [
      "Roll Number,Student Name,Father's Name,Class,Section,Admission Number",
      `101,Muhammad Ali,Muhammad Akram,${clsName},${sec},ADM-2026-001`,
      `102,Ahmed Hassan,Ghulam Mustafa,${clsName},${sec},ADM-2026-002`,
      `103,Bilal Raza,Raza Hussain,${clsName},${sec},ADM-2026-003`,
    ].join('\n');
    setPastedCsvText(sample);
    handleParsePastedCsv(sample, bulkDefaultClassId, bulkDefaultSection, false);
  };

  // Re-validate loaded file or pasted CSV when default class/section changes
  useEffect(() => {
    if (!showBulkModal) return;
    if (importTab === 'file' && lastUploadedFile) {
      let cancelled = false;
      parseStudentsSpreadsheet({
        file: lastUploadedFile,
        classes,
        existingStudents: students,
        defaultClassId: bulkDefaultClassId,
        defaultSection: bulkDefaultSection,
      })
        .then((parsed) => {
          if (!cancelled) setParsedRows(parsed);
        })
        .catch(() => {
          // Ignore silent re-validation error
        });
      return () => {
        cancelled = true;
      };
    }
    if (importTab === 'paste' && pastedCsvText.trim()) {
      const parsed = parseStudentsCsvText({
        csvText: pastedCsvText,
        classes,
        existingStudents: students,
        defaultClassId: bulkDefaultClassId,
        defaultSection: bulkDefaultSection,
      });
      setParsedRows(parsed);
    }
  }, [showBulkModal, bulkDefaultClassId, bulkDefaultSection, importTab, lastUploadedFile, pastedCsvText, classes, students]);

  const validImportRows = useMemo(
    () => parsedRows.filter((r) => !r.error && r.classId),
    [parsedRows]
  );
  const errorImportRows = useMemo(() => parsedRows.filter((r) => Boolean(r.error)), [parsedRows]);

  const handleCommitBulkImport = async () => {
    if (validImportRows.length === 0) {
      showToast('No valid non-duplicate rows to import.', 'error');
      return;
    }
    setImporting(true);
    try {
      const count = await bulkAddStudents(
        validImportRows.map((r) => ({
          rollNumber: r.rollNumber,
          studentName: r.studentName,
          fatherName: r.fatherName,
          classId: r.classId!,
          section: r.section,
          admissionNumber: r.admissionNumber,
        }))
      );
      showToast(`Successfully imported ${count} student${count === 1 ? '' : 's'} into permanent records.`);
      setShowBulkModal(false);
      setParsedRows([]);
      setLastUploadedFile(null);
      setBulkFileName('');
      setPastedCsvText('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk import failed', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteStudent(id);
      setConfirmDeleteId(null);
      showToast('Student record removed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete student', 'error');
    }
  };

  const formClassObj = classMap.get(formClassId);
  const bulkClassObj = classMap.get(bulkDefaultClassId);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Student Registration</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Register students manually or bulk-import hundreds of students from Excel (.xlsx) / CSV with automatic duplicate roll number detection.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Bulk Actions Dropdown Menu (Quick Filtering + Bulk Section Assignment) */}
          <div className="relative" ref={bulkMenuRef}>
            <button
              type="button"
              onClick={() => setBulkMenuOpen((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                bulkMenuOpen || selectedStudentIds.size > 0 || onlyMissingAdmission
                  ? 'border-[#0F5132] bg-emerald-50/70 text-[#0F5132]'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
              aria-expanded={bulkMenuOpen}
              aria-haspopup="menu"
            >
              <Layers className="w-4 h-4" />
              <span>Bulk Actions</span>
              {selectedStudentIds.size > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#0F5132] text-white text-[11px] font-mono-num font-bold leading-none">
                  {selectedStudentIds.size}
                </span>
              )}
              <ChevronDown
                className={`w-4 h-4 transition-transform ${bulkMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {bulkMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 sm:left-auto sm:right-0 mt-2 w-72 sm:w-80 max-h-[75vh] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-xl z-30"
              >
                {/* Admin Bulk Operations (Delete & Section Assignment) at Top */}
                {isAdmin ? (
                  <div className="p-3 border-b border-slate-100 space-y-2.5">
                    <div className="flex items-center gap-1.5 px-1">
                      <button
                        type="button"
                        onClick={selectAllFiltered}
                        disabled={filteredStudents.length === 0}
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                      >
                        Select Filtered ({filteredStudents.length})
                      </button>
                      <button
                        type="button"
                        onClick={clearSelection}
                        disabled={selectedStudentIds.size === 0}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>

                    {/* Bulk Delete Students */}
                    <div className="space-y-1">
                      <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-red-700 flex items-center gap-1.5">
                        <Trash2 className="w-3 h-3" />
                        Bulk Delete Students
                      </div>
                      <button
                        type="button"
                        disabled={selectedStudentIds.size === 0}
                        onClick={() => openBulkDeleteModal('selected')}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer"
                      >
                        <span>Delete Selected Students...</span>
                        <span className="font-mono-num text-[11px] text-red-700">
                          {selectedStudentIds.size}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={filteredStudents.length === 0}
                        onClick={() => openBulkDeleteModal('filtered')}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer"
                      >
                        <span>Delete All Filtered Students...</span>
                        <span className="font-mono-num text-[11px] text-red-600">
                          {filteredStudents.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={students.length === 0}
                        onClick={() => openBulkDeleteModal('class-section')}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer"
                      >
                        <span>Delete by Class / Section...</span>
                        <span className="font-mono-num text-[11px] text-red-600">
                          {students.length}
                        </span>
                      </button>
                    </div>

                    {/* Bulk Assign Sections */}
                    <div className="pt-2 border-t border-slate-100 space-y-1">
                      <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <ArrowRightLeft className="w-3 h-3" />
                        Bulk Assign Sections
                      </div>

                      <button
                        type="button"
                        disabled={selectedStudentIds.size === 0}
                        onClick={() => openBulkAssignModal('selected')}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-slate-900 hover:bg-emerald-50 hover:text-[#0F5132] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-900 cursor-pointer"
                      >
                        <span>Assign Selected Students to Section...</span>
                        <span className="font-mono-num text-[11px] text-[#0F5132]">
                          {selectedStudentIds.size}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={filteredStudents.length === 0}
                        onClick={() => openBulkAssignModal('filtered')}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <span>Assign All Filtered Students to Section...</span>
                        <span className="font-mono-num text-[11px] text-slate-500">
                          {filteredStudents.length}
                        </span>
                      </button>

                      {selectedStudentIds.size > 0 && availableSections.length > 0 && (
                        <div className="pt-1.5 px-1 space-y-1.5">
                          <span className="block text-[11px] font-medium text-slate-500">
                            Quick Move {selectedStudentIds.size} Selected To:
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {availableSections.map((sec) => (
                              <button
                                key={sec}
                                type="button"
                                onClick={() => openBulkAssignModal('selected', sec)}
                                className="px-2.5 py-1 rounded-lg border border-[#0F5132]/30 bg-emerald-50/60 text-[#0F5132] text-xs font-semibold hover:bg-emerald-100 cursor-pointer"
                              >
                                → Section {sec}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="px-4 py-2.5 border-b border-slate-100 text-[11px] text-slate-500 bg-slate-50">
                    Bulk section assignment &amp; bulk deletion require Administrator access.
                  </div>
                )}

                {/* Quick Filtering by Section */}
                <div className="p-3 space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <Filter className="w-3 h-3" />
                      Quick Filter by Section
                    </span>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          resetAllFilters();
                          setBulkMenuOpen(false);
                        }}
                        className="text-[11px] font-semibold text-[#0F5132] hover:underline cursor-pointer"
                      >
                        Reset All
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 px-1">
                    <button
                      type="button"
                      onClick={() => {
                        setFilterSection('all');
                        setBulkMenuOpen(false);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                        filterSection === 'all'
                          ? 'bg-[#0F5132] text-white border-[#0F5132]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      All Sections
                    </button>
                    {availableSections.map((sec) => {
                      const active = filterSection === sec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => {
                            setFilterSection(sec);
                            setBulkMenuOpen(false);
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                            active
                              ? 'bg-[#0F5132] text-white border-[#0F5132]'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          Sec {sec}
                          <span
                            className={`font-mono-num text-[10px] ${
                              active ? 'text-emerald-100' : 'text-slate-500'
                            }`}
                          >
                            ({sectionCounts[sec] || 0})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setOnlyMissingAdmission((prev) => !prev);
                      setBulkMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      onlyMissingAdmission
                        ? 'bg-amber-50 text-amber-900 border border-amber-200'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>Missing Admission Number</span>
                    <span className="font-mono-num text-[11px] font-semibold">
                      {missingAdmissionCount}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => exportStudentsExcel(filteredStudents, classes)}
            disabled={filteredStudents.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export Excel
          </button>
          {isAdmin && (
            <>
              <button
                onClick={openBulkModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#0F5132] bg-emerald-50/50 text-[#0F5132] text-sm font-medium hover:bg-emerald-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Import CSV / Excel
              </button>
              <button
                onClick={openManualAdd}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Student
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Roll No., Student Name, Father's Name, or Admission No."
              className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
            />
          </div>
          <select
            value={filterClassId}
            onChange={(e) => {
              setFilterClassId(e.target.value);
              setFilterSection('all');
            }}
            className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
          >
            <option value="all">All Classes ({students.length})</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({students.filter((s) => s.classId === c.id).length})
              </option>
            ))}
          </select>
          <select
            value={filterSection}
            onChange={(e) => setFilterSection(e.target.value)}
            disabled={availableSections.length === 0}
            className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
          >
            <option value="all">All Sections</option>
            {availableSections.map((sec) => (
              <option key={sec} value={sec}>
                Section {sec} ({sectionCounts[sec] || 0})
              </option>
            ))}
          </select>
        </div>

        {/* Academic Intervention Filter & Configurable Pass Mark Threshold */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div
            role="tablist"
            aria-label="Academic standing filter"
            className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!onlyNeedsIntervention}
              onClick={() => setOnlyNeedsIntervention(false)}
              className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                !onlyNeedsIntervention
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Students{' '}
              <span className="font-mono-num tabular-nums text-slate-500 ml-0.5">
                ({scopedStudentsBeforeIntervention.length})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={onlyNeedsIntervention}
              onClick={() => setOnlyNeedsIntervention(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                onlyNeedsIntervention
                  ? 'bg-white text-red-700 shadow-xs'
                  : interventionCountInScope > 0
                    ? 'text-red-700 hover:text-red-800'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Needs Intervention</span>
              <span className="font-mono-num tabular-nums">({interventionCountInScope})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label
              htmlFor="students-pass-mark-input"
              className="inline-flex items-center gap-1.5 font-semibold text-slate-700"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
              <span>Pass Mark Threshold</span>
            </label>
            <div className="relative inline-flex items-center">
              <input
                id="students-pass-mark-input"
                type="number"
                min={0}
                max={100}
                step={1}
                value={passMarkInput}
                onChange={(e) => setPassMarkInput(e.target.value)}
                onBlur={() => setPassMarkInput(String(effectivePassMark))}
                className="w-20 pl-2.5 pr-6 py-1.5 min-h-[36px] rounded-lg border border-slate-300 bg-white text-xs font-mono-num tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                aria-label="Pass mark threshold percentage"
              />
              <span className="pointer-events-none absolute right-2.5 text-slate-500 font-semibold">
                %
              </span>
            </div>
            {isPassMarkModified && (
              <>
                <button
                  type="button"
                  onClick={() => setPassMarkInput(String(defaultPassMark))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
                  title="Reset to school default pass percentage"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset ({defaultPassMark}%)</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={savingPassMark}
                    onClick={handleSaveDefaultPassMark}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg bg-[#0F5132] text-white font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingPassMark ? 'Saving...' : 'Save as Default'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Active Quick Filter Indicator */}
        {onlyMissingAdmission && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="inline-flex items-center gap-1.5 text-amber-800 font-medium">
              <Filter className="w-3.5 h-3.5" />
              Quick Filter active: showing only students missing an Admission Number
            </span>
            <button
              type="button"
              onClick={() => setOnlyMissingAdmission(false)}
              className="text-slate-600 hover:text-slate-900 font-semibold underline cursor-pointer"
            >
              Clear filter
            </button>
          </div>
        )}
      </div>

      {/* Contextual Bulk Selection Bar (Admin) */}
      {isAdmin && selectedStudentIds.size > 0 && (
        <div className="bg-emerald-50/80 border border-[#0F5132]/30 rounded-2xl px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#0F5132]">
              <CheckSquare className="w-4 h-4" />
              {selectedStudentIds.size} student{selectedStudentIds.size === 1 ? '' : 's'} selected
            </span>
            {selectedStudentIds.size < filteredStudents.length && (
              <button
                type="button"
                onClick={selectAllFiltered}
                className="text-xs font-semibold text-[#0F5132] underline cursor-pointer"
              >
                Select all {filteredStudents.length} filtered
              </button>
            )}
            <button
              type="button"
              onClick={clearSelection}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={quickAssignSection}
              onChange={(e) => setQuickAssignSection(e.target.value)}
              className="px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800"
            >
              <option value="">Quick assign to section...</option>
              {availableSections.map((sec) => (
                <option key={sec} value={sec}>
                  Section {sec}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!quickAssignSection || assigning}
              onClick={() => executeBulkAssign(selectedStudentsList, quickAssignSection, 'keep')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              {assigning ? 'Assigning...' : 'Assign Section'}
            </button>
            <button
              type="button"
              onClick={() => openBulkAssignModal('selected', quickAssignSection || undefined)}
              className="px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Change Class / Options
            </button>
            <button
              type="button"
              onClick={() => openBulkDeleteModal('selected')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Selected ({selectedStudentIds.size})
            </button>
          </div>
        </div>
      )}

      {/* Students Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              Showing <strong className="font-mono-num tabular-nums text-slate-900">{filteredStudents.length}</strong>{' '}
              {onlyNeedsIntervention ? 'students needing intervention' : 'permanent student records'}
            </span>
            {assessedCountInScope > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                {interventionCountInScope > 0 ? (
                  <button
                    type="button"
                    onClick={() => setOnlyNeedsIntervention((prev) => !prev)}
                    className="inline-flex items-center gap-1 font-semibold text-red-700 hover:text-red-800 hover:underline cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono-num tabular-nums">
                      {interventionCountInScope} below {effectivePassMark}% pass mark
                    </span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 font-medium text-[#0F5132]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>All {assessedCountInScope} assessed above {effectivePassMark}%</span>
                  </span>
                )}
              </>
            )}
          </div>
          {totalPages > 1 && (
            <span className="font-mono-num tabular-nums">
              Page {page} of {totalPages}
            </span>
          )}
        </div>

        {filteredStudents.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-base font-bold text-slate-900">
              {onlyNeedsIntervention
                ? `No students below ${effectivePassMark}% in this view`
                : 'No students match this filter'}
            </p>
            <p className="text-sm text-slate-600 mt-1">
              {onlyNeedsIntervention
                ? 'All assessed students in the current filter meet or exceed the configured pass mark.'
                : 'Add students manually or upload an Excel/CSV file to register an entire class in seconds.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="mt-4 px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Reset All Filters
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  {isAdmin && (
                    <th className="py-3 pl-4 pr-2 w-10">
                      <button
                        type="button"
                        onClick={toggleSelectCurrentPage}
                        className="p-1 rounded-md text-slate-500 hover:text-[#0F5132] cursor-pointer flex items-center justify-center"
                        title={allPageSelected ? 'Deselect current page' : 'Select current page'}
                        aria-label={allPageSelected ? 'Deselect current page' : 'Select current page'}
                      >
                        {allPageSelected ? (
                          <CheckSquare className="w-4 h-4 text-[#0F5132]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                  )}
                  <th className="py-3 px-4 w-16">Roll No.</th>
                  <th className="py-3 px-4">Student Name</th>
                  <th className="py-3 px-4">Father&apos;s Name</th>
                  <th className="py-3 px-4">Class &amp; Section</th>
                  <th className="py-3 px-4">Latest Result</th>
                  <th className="py-3 px-4">Admission No.</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedStudents.map((stu) => {
                  const clsName = classMap.get(stu.classId)?.name || 'Unknown';
                  const isSelected = selectedStudentIds.has(stu.id);
                  const standing = latestStandingByStudentId.get(stu.id);
                  const needsIntervention = Boolean(standing?.belowPass);
                  const weakSummary = standing?.weakSubjects.length
                    ? standing.weakSubjects
                        .slice(0, 2)
                        .map((ws) => `${ws.name} (${ws.percentage.toFixed(0)}%)`)
                        .join(', ') +
                      (standing.weakSubjects.length > 2
                        ? ` +${standing.weakSubjects.length - 2} more`
                        : '')
                    : '';
                  const weakTooltip = standing?.weakSubjects.length
                    ? `Subjects below ${effectivePassMark}%: ${standing.weakSubjects
                        .map((ws) => `${ws.name} (${ws.obtained}/${ws.max}, ${ws.percentage.toFixed(1)}%)`)
                        .join('; ')}`
                    : undefined;

                  return (
                    <tr
                      key={stu.id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-emerald-50/50 hover:bg-emerald-50/80'
                          : needsIntervention
                            ? 'bg-red-50/65 hover:bg-red-50'
                            : 'hover:bg-slate-50/70'
                      }`}
                    >
                      {isAdmin && (
                        <td className="py-3 pl-4 pr-2">
                          <button
                            type="button"
                            onClick={() => toggleRowSelection(stu.id)}
                            className="p-1 rounded-md text-slate-400 hover:text-[#0F5132] cursor-pointer flex items-center justify-center"
                            aria-label={`Select ${stu.studentName}`}
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-[#0F5132]" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                      )}
                      <td className="py-3 px-4 font-mono-num tabular-nums font-semibold text-slate-900">
                        {stu.rollNumber}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">
                        <div className="flex items-center gap-2.5">
                          {stu.photoUrl && (
                            <img
                              src={stu.photoUrl}
                              alt={stu.studentName}
                              className="w-7 h-8 rounded-md border border-slate-200 object-cover shrink-0 bg-white"
                            />
                          )}
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setPerformanceModalStudent(stu)}
                              className="text-left text-slate-900 font-medium hover:text-[#0F5132] hover:underline cursor-pointer"
                              title="View student profile & historical performance chart"
                            >
                              {stu.studentName}
                            </button>
                            {needsIntervention && standing && (
                              <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>Needs intervention</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">{stu.fatherName}</td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {clsName} · Sec {stu.section}
                      </td>
                      <td className="py-3 px-4" title={weakTooltip}>
                        {!standing ? (
                          <span className="text-xs text-slate-400">No marks yet</span>
                        ) : standing.isAbsent ? (
                          <div className="space-y-0.5">
                            <div className="text-xs font-semibold text-amber-800">Absent</div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                              {standing.examName}
                            </div>
                          </div>
                        ) : standing.belowPass ? (
                          <div className="space-y-0.5">
                            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
                              <span className="font-mono-num tabular-nums text-xs font-bold text-red-700">
                                {standing.percentage.toFixed(1)}%
                              </span>
                              <span className="font-mono-num tabular-nums text-[11px] font-semibold text-red-700">
                                −{standing.shortfall.toFixed(1)}% below pass
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 font-mono-num tabular-nums truncate max-w-[220px]">
                              {standing.obtainedTotal}/{standing.grandTotal} · {standing.examName}
                              {weakSummary ? ` · ${weakSummary}` : ''}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-0.5">
                            <div className="flex items-baseline gap-1.5 whitespace-nowrap">
                              <span className="font-mono-num tabular-nums text-xs font-semibold text-[#0F5132]">
                                {standing.percentage.toFixed(1)}%
                              </span>
                              <span className="text-[11px] font-medium text-slate-600">
                                · Pass
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono-num tabular-nums truncate max-w-[220px]">
                              {standing.obtainedTotal}/{standing.grandTotal} · {standing.examName}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono-num tabular-nums text-xs text-slate-500">
                        {stu.admissionNumber || '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {confirmDeleteId === stu.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 text-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => handleDelete(stu.id)}
                              className="px-2.5 py-1 text-xs rounded-lg bg-red-600 text-white font-medium cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPerformanceModalStudent(stu)}
                              className={`p-2 rounded-lg cursor-pointer ${
                                needsIntervention
                                  ? 'text-red-700 hover:bg-red-100/70'
                                  : standing
                                    ? 'text-[#0F5132] hover:bg-emerald-50'
                                    : 'text-slate-500 hover:bg-slate-100 hover:text-[#0F5132]'
                              }`}
                              title="View Student Profile & Historical Performance Chart"
                            >
                              <TrendingUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openPhotoModal(stu)}
                              className={`p-2 rounded-lg cursor-pointer ${
                                stu.photoUrl
                                  ? 'text-[#0F5132] bg-emerald-50/70 hover:bg-emerald-100/80'
                                  : 'text-slate-500 hover:bg-slate-100 hover:text-[#0F5132]'
                              }`}
                              title={
                                stu.photoUrl
                                  ? 'Update student photo for Result Card'
                                  : 'Take or select student photo for Result Card'
                              }
                            >
                              <Camera className="w-4 h-4" />
                            </button>
                            {onOpenStudentProfile && (
                              <button
                                type="button"
                                onClick={() => onOpenStudentProfile(stu.id)}
                                className="p-2 rounded-lg text-[#0F5132] hover:bg-emerald-50 cursor-pointer"
                                title="View Academic History Profile & Verification QR"
                              >
                                <QrCode className="w-4 h-4" />
                              </button>
                            )}
                            {isAdmin && (
                              <>
                                <button
                                  onClick={() => openManualEdit(stu)}
                                  className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                                  title="Edit student"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteId(stu.id)}
                                  className="p-2 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                                  title="Delete student (Admin only)"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <span className="text-xs text-slate-600 font-mono-num">
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredStudents.length)} of{' '}
              {filteredStudents.length}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {/* Manual Student Entry / Edit Modal */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                {editingStudent ? 'Edit Student Profile' : 'Register New Student'}
              </h2>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveManual} className="space-y-4">
              <StudentPhotoField
                value={photoUrl}
                onChange={setPhotoUrl}
                studentName={studentName}
                onError={(msg) => showToast(msg, 'error')}
              />

              {editingStudent && (() => {
                const editStanding = latestStandingByStudentId.get(editingStudent.id);
                const editHistory = buildStudentExamHistory({
                  student: editingStudent,
                  examinations,
                  markSheets,
                  students,
                  settings,
                  passMark: effectivePassMark,
                });
                if (!editStanding && editHistory.length === 0) return null;
                return (
                  <div
                    className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                      editStanding?.belowPass
                        ? 'border-red-200 bg-red-50/75 text-red-900'
                        : editStanding?.isAbsent
                          ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                          : 'border-slate-200 bg-slate-50/80 text-slate-800'
                    }`}
                  >
                    {editStanding && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-bold">
                            {editStanding.belowPass ? (
                              <>
                                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                                <span>Academic Intervention Needed</span>
                              </>
                            ) : editStanding.isAbsent ? (
                              <span>Latest Standing · Absent</span>
                            ) : (
                              <>
                                <CheckCircle2 className="w-4 h-4 text-[#0F5132] shrink-0" />
                                <span>Academic Standing · Passing</span>
                              </>
                            )}
                          </span>
                          <span className="font-mono-num tabular-nums font-semibold">
                            {editStanding.isAbsent
                              ? 'Absent'
                              : `${editStanding.percentage.toFixed(1)}% vs ${effectivePassMark}% pass mark`}
                          </span>
                        </div>
                        <p className="text-[11px] opacity-90 font-mono-num tabular-nums">
                          {editStanding.examName} · {editStanding.obtainedTotal}/{editStanding.grandTotal} marks
                          {editStanding.belowPass
                            ? ` · ${editStanding.shortfall.toFixed(1)}% below pass`
                            : ''}
                        </p>
                        {editStanding.weakSubjects.length > 0 && (
                          <p className="text-[11px] text-red-800">
                            <span className="font-semibold">Subjects below {effectivePassMark}%:</span>{' '}
                            {editStanding.weakSubjects
                              .map(
                                (ws) =>
                                  `${ws.name} (${ws.obtained}/${ws.max}, ${ws.percentage.toFixed(0)}%)`
                              )
                              .join(', ')}
                          </p>
                        )}
                      </>
                    )}
                    <StudentHistoryMiniChart
                      history={editHistory}
                      passMark={effectivePassMark}
                      onExpand={() => {
                        setShowManualModal(false);
                        setPerformanceModalStudent(editingStudent);
                      }}
                    />
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Class *
                  </label>
                  <select
                    required
                    value={formClassId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setFormClassId(nextId);
                      const cls = classMap.get(nextId);
                      setFormSection(cls?.sections[0] || 'A');
                    }}
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Section *
                  </label>
                  <select
                    required
                    value={formSection}
                    onChange={(e) => setFormSection(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {(formClassObj?.sections || ['A']).map((sec) => (
                      <option key={sec} value={sec}>
                        Section {sec}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Roll Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={rollNumber}
                    onChange={(e) => setRollNumber(e.target.value)}
                    placeholder="e.g., 101"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Admission Number (optional)
                  </label>
                  <input
                    type="text"
                    value={admissionNumber}
                    onChange={(e) => setAdmissionNumber(e.target.value)}
                    placeholder="e.g., ADM-2026-001"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Student Name *
                </label>
                <input
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Full name of student"
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Father&apos;s Name *
                </label>
                <input
                  type="text"
                  required
                  value={fatherName}
                  onChange={(e) => setFatherName(e.target.value)}
                  placeholder="Full name of father / guardian"
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingStudent ? 'Update Record' : 'Register Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk CSV / Excel Import Modal */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Bulk Student Import (CSV / Excel)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Register multiple students at once using a CSV template, Excel sheet, or pasted CSV text. Duplicate roll numbers in the same class &amp; section are automatically flagged.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close import modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* Step 1: Defaults & Template Downloads */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Default Class (used if Class column is blank)
                    </label>
                    <select
                      value={bulkDefaultClassId}
                      onChange={(e) => {
                        setBulkDefaultClassId(e.target.value);
                        const cls = classMap.get(e.target.value);
                        setBulkDefaultSection(cls?.sections[0] || 'A');
                      }}
                      className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Default Section (used if Section column is blank)
                    </label>
                    <select
                      value={bulkDefaultSection}
                      onChange={(e) => setBulkDefaultSection(e.target.value)}
                      className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
                    >
                      {(bulkClassObj?.sections || ['A']).map((sec) => (
                        <option key={sec} value={sec}>
                          Section {sec}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">Download a ready-to-fill template</span>{' '}
                    pre-filled for <span className="font-semibold text-slate-800">{bulkClassObj?.name || 'Class 6'}</span> (Section {bulkDefaultSection || 'A'}):
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadStudentCsvTemplate(
                          bulkClassObj?.name || 'Class 6',
                          bulkDefaultSection || 'A'
                        )
                      }
                      className="inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[40px] rounded-xl border border-[#0F5132] bg-emerald-50 text-xs font-semibold text-[#0F5132] hover:bg-emerald-100/80 cursor-pointer"
                    >
                      <FileText className="w-4 h-4" />
                      Download CSV Template (.csv)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadStudentTemplate(
                          bulkClassObj?.name || 'Class 6',
                          bulkDefaultSection || 'A'
                        )
                      }
                      className="inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-slate-600" />
                      Excel Template (.xlsx)
                    </button>
                  </div>
                </div>
              </div>

              {/* Step 2: Mode Tabs */}
              <div className="space-y-3">
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setImportTab('file');
                      if (!lastUploadedFile) setParsedRows([]);
                    }}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      importTab === 'file'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload CSV / Excel File
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportTab('paste');
                      if (!pastedCsvText.trim()) setParsedRows([]);
                    }}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      importTab === 'paste'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Paste CSV Data
                  </button>
                </div>

                {importTab === 'file' ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (!isDraggingFile) setIsDraggingFile(true);
                    }}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsDraggingFile(false);
                    }}
                    onDrop={handleBulkFileDrop}
                    className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
                      isDraggingFile
                        ? 'border-[#0F5132] bg-emerald-50/70'
                        : 'border-slate-300 bg-slate-50/50 hover:border-slate-400'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.xlsx,.xls,text/csv"
                      onChange={handleBulkFileSelected}
                      className="hidden"
                    />
                    <Upload className="w-8 h-8 text-[#0F5132] mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-900">
                      {bulkFileName
                        ? `Loaded: ${bulkFileName}`
                        : isDraggingFile
                          ? 'Drop your CSV or Excel file here'
                          : 'Drag & drop a CSV (.csv) or Excel (.xlsx / .xls) file here'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Required columns: <span className="font-medium text-slate-700">Roll Number, Student Name, Father&apos;s Name</span> · Optional: Class, Section, Admission Number
                    </p>
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] cursor-pointer"
                      >
                        {bulkFileName ? 'Choose Different File' : 'Select CSV / Excel File'}
                      </button>
                      {bulkFileName && (
                        <button
                          type="button"
                          onClick={() => {
                            setBulkFileName('');
                            setLastUploadedFile(null);
                            setParsedRows([]);
                          }}
                          className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Clear File
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700">
                        Paste comma-separated student rows (first line must be headers)
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleLoadSampleCsv}
                          className="text-xs font-semibold text-[#0F5132] hover:underline cursor-pointer"
                        >
                          Load Sample CSV
                        </button>
                        {pastedCsvText && (
                          <button
                            type="button"
                            onClick={() => {
                              setPastedCsvText('');
                              setParsedRows([]);
                            }}
                            className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    <textarea
                      value={pastedCsvText}
                      onChange={(e) => setPastedCsvText(e.target.value)}
                      rows={5}
                      placeholder={`Roll Number,Student Name,Father's Name,Class,Section,Admission Number\n101,Muhammad Ali,Muhammad Akram,${bulkClassObj?.name || 'Class 6'},${bulkDefaultSection || 'A'},ADM-2026-001`}
                      className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[11px] text-slate-500">
                        Quoted values with commas and leading zeros (e.g. 001) are preserved automatically.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleParsePastedCsv()}
                        className="px-4 py-2 min-h-[40px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] shrink-0 cursor-pointer"
                      >
                        Validate Pasted CSV
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 3: Validation Preview */}
              {parsedRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                        <CheckCircle2 className="w-4 h-4" />
                        {validImportRows.length} Valid Ready to Import
                      </span>
                      {errorImportRows.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-red-700 font-semibold">
                          <AlertCircle className="w-4 h-4" />
                          {errorImportRows.length} Duplicate / Error Row{errorImportRows.length === 1 ? '' : 's'} (Skipped)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      {errorImportRows.length > 0 && (
                        <button
                          type="button"
                          onClick={() => downloadImportErrorsCsv(errorImportRows)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 font-semibold hover:bg-red-100 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download Skipped Rows (.csv)
                        </button>
                      )}
                      <span className="text-slate-500 font-mono-num">
                        Total parsed: {parsedRows.length}
                      </span>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">Roll No.</th>
                          <th className="py-2 px-3">Student Name</th>
                          <th className="py-2 px-3">Father&apos;s Name</th>
                          <th className="py-2 px-3">Class / Sec</th>
                          <th className="py-2 px-3">Adm. No.</th>
                          <th className="py-2 px-3">Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedRows.slice(0, 120).map((r) => (
                          <tr key={r.rowIndex} className={r.error ? 'bg-red-50/50' : ''}>
                            <td className="py-2 px-3 font-mono-num text-slate-500">{r.rowIndex}</td>
                            <td className="py-2 px-3 font-mono-num font-semibold">{r.rollNumber || '—'}</td>
                            <td className="py-2 px-3">{r.studentName || '—'}</td>
                            <td className="py-2 px-3">{r.fatherName || '—'}</td>
                            <td className="py-2 px-3">
                              {r.className} {r.section ? `(${r.section})` : ''}
                            </td>
                            <td className="py-2 px-3 font-mono-num text-slate-600">
                              {r.admissionNumber || '—'}
                            </td>
                            <td className="py-2 px-3">
                              {r.error ? (
                                <span className="text-red-700 font-medium">{r.error}</span>
                              ) : (
                                <span className="text-emerald-700 font-medium">Valid</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {parsedRows.length > 120 && (
                      <div className="px-3 py-2 text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                        Previewing first 120 rows of {parsedRows.length}. All {validImportRows.length} valid rows will be imported.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importing || validImportRows.length === 0}
                onClick={handleCommitBulkImport}
                className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
              >
                {importing
                  ? 'Importing in batches...'
                  : `Import ${validImportRows.length} Valid Student${validImportRows.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Bulk Assign Section Modal */}
      {showAssignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Bulk Assign Students to Section
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Move multiple students at once while protecting against duplicate roll numbers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAssignModal(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Scope Toggle */}
            {selectedStudentsList.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setAssignScope('selected')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    assignScope === 'selected'
                      ? 'bg-white text-[#0F5132] shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Checked Students ({selectedStudentsList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAssignScope('filtered')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    assignScope === 'filtered'
                      ? 'bg-white text-[#0F5132] shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  All Filtered ({filteredStudents.length})
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Target Class
                </label>
                <select
                  value={assignClassId}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setAssignClassId(nextVal);
                    if (nextVal !== 'keep') {
                      const cls = classMap.get(nextVal);
                      if (cls && cls.sections.length > 0 && !cls.sections.includes(assignSection)) {
                        setAssignSection(cls.sections[0]);
                      }
                    }
                  }}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="keep">Keep Each Student&apos;s Class</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Target Section *
                </label>
                <select
                  value={assignSection}
                  onChange={(e) => setAssignSection(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {assignSectionOptions.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Live Assignment Summary & Conflict Check */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  {assignPlan.movable.length} ready to assign
                </span>
                {assignPlan.unchanged.length > 0 && (
                  <span className="text-slate-500">
                    {assignPlan.unchanged.length} already in Section {assignSection}
                  </span>
                )}
                {assignPlan.conflicts.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                    <AlertCircle className="w-4 h-4" />
                    {assignPlan.conflicts.length} conflict{assignPlan.conflicts.length === 1 ? '' : 's'} (skipped)
                  </span>
                )}
              </div>

              {assignPlan.conflicts.length > 0 && (
                <div className="max-h-28 overflow-y-auto pt-1.5 border-t border-slate-200 space-y-1 text-[11px] text-red-700">
                  {assignPlan.conflicts.slice(0, 8).map((c) => (
                    <div key={c.student.id}>
                      <strong>{c.student.studentName}</strong>: {c.reason}
                    </div>
                  ))}
                  {assignPlan.conflicts.length > 8 && (
                    <div className="text-slate-500">
                      +{assignPlan.conflicts.length - 8} more conflict(s)
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowAssignModal(false)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={assigning || assignPlan.movable.length === 0}
                onClick={() =>
                  executeBulkAssign(assignTargetStudents, assignSection, assignClassId)
                }
                className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
              >
                {assigning
                  ? 'Assigning...'
                  : `Assign ${assignPlan.movable.length} Student${assignPlan.movable.length === 1 ? '' : 's'} to Sec ${assignSection}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Students Confirmation Modal */}
      {showBulkDeleteModal && isAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Bulk Delete Students
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Permanently remove multiple student records from the school database.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setShowBulkDeleteModal(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                aria-label="Close bulk delete modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Scope Switcher */}
            <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-xl">
              {selectedStudentsList.length > 0 && (
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => {
                    setBulkDeleteScope('selected');
                    setBulkDeleteConfirmed(false);
                  }}
                  className={`flex-1 py-2 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    bulkDeleteScope === 'selected'
                      ? 'bg-white text-red-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Checked ({selectedStudentsList.length})
                </button>
              )}
              <button
                type="button"
                disabled={bulkDeleting || filteredStudents.length === 0}
                onClick={() => {
                  setBulkDeleteScope('filtered');
                  setBulkDeleteConfirmed(false);
                }}
                className={`flex-1 py-2 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap disabled:opacity-40 cursor-pointer ${
                  bulkDeleteScope === 'filtered'
                    ? 'bg-white text-red-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Filtered ({filteredStudents.length})
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => {
                  setBulkDeleteScope('class-section');
                  setBulkDeleteConfirmed(false);
                }}
                className={`flex-1 py-2 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  bulkDeleteScope === 'class-section'
                    ? 'bg-white text-red-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                By Class / Section
              </button>
            </div>

            {bulkDeleteScope === 'class-section' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Class
                  </label>
                  <select
                    value={bulkDeleteClassId}
                    disabled={bulkDeleting}
                    onChange={(e) => {
                      setBulkDeleteClassId(e.target.value);
                      setBulkDeleteSection('all');
                      setBulkDeleteConfirmed(false);
                    }}
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
                  >
                    <option value="">All Classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({students.filter((s) => s.classId === c.id).length})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Section
                  </label>
                  <select
                    value={bulkDeleteSection}
                    disabled={bulkDeleting}
                    onChange={(e) => {
                      setBulkDeleteSection(e.target.value);
                      setBulkDeleteConfirmed(false);
                    }}
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
                  >
                    <option value="all">All Sections</option>
                    {bulkDeleteSectionOptions.map((sec) => (
                      <option key={sec} value={sec}>
                        Section {sec}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-red-200 bg-red-50/80 p-3.5 space-y-2 text-xs text-red-900">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                <span>
                  {bulkDeleteTargets.length} student record
                  {bulkDeleteTargets.length === 1 ? '' : 's'} will be permanently deleted
                </span>
              </div>
              {bulkDeleteBreakdown.groups.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {bulkDeleteBreakdown.groups.map(([label, count]) => (
                    <span
                      key={label}
                      className="px-2 py-0.5 rounded-md bg-white/80 border border-red-200 text-[11px] font-medium text-red-800"
                    >
                      {label}: <strong className="font-mono-num">{count}</strong>
                    </span>
                  ))}
                </div>
              )}
              {bulkDeleteBreakdown.withMarksCount > 0 && (
                <p className="text-[11px] text-red-800">
                  Note: <strong className="font-mono-num">{bulkDeleteBreakdown.withMarksCount}</strong>{' '}
                  of these student{bulkDeleteBreakdown.withMarksCount === 1 ? '' : 's'} already{' '}
                  {bulkDeleteBreakdown.withMarksCount === 1 ? 'has' : 'have'} recorded exam marks
                  and will no longer appear on award lists or result cards.
                </p>
              )}
            </div>

            {bulkDeleteTargets.length > 0 && (
              <div className="border border-slate-200 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 text-slate-600">
                    <tr>
                      <th className="py-2 px-3 w-16">Roll No.</th>
                      <th className="py-2 px-3">Student Name</th>
                      <th className="py-2 px-3">Class / Sec</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bulkDeleteTargets.slice(0, 80).map((stu) => (
                      <tr key={stu.id} className="hover:bg-slate-50/70">
                        <td className="py-1.5 px-3 font-mono-num font-semibold text-slate-900">
                          {stu.rollNumber}
                        </td>
                        <td className="py-1.5 px-3 text-slate-800">
                          {stu.studentName}
                          <span className="text-slate-500"> · {stu.fatherName}</span>
                        </td>
                        <td className="py-1.5 px-3 text-slate-600 whitespace-nowrap">
                          {classMap.get(stu.classId)?.name || 'Class'} · {stu.section}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {bulkDeleteTargets.length > 80 && (
                  <div className="px-3 py-2 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-200">
                    Showing first 80 of {bulkDeleteTargets.length} selected students.
                  </div>
                )}
              </div>
            )}

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={bulkDeleteConfirmed}
                disabled={bulkDeleting}
                onChange={(e) => setBulkDeleteConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-red-600 focus:ring-red-500 cursor-pointer"
              />
              <span>
                I confirm I want to permanently delete these{' '}
                <strong className="font-mono-num text-slate-900">
                  {bulkDeleteTargets.length}
                </strong>{' '}
                student record{bulkDeleteTargets.length === 1 ? '' : 's'}. This action cannot be
                undone.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={handleDownloadQuickBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#0F5132]" />
                Backup First (.json)
              </button>
              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  disabled={bulkDeleting}
                  onClick={() => setShowBulkDeleteModal(false)}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    bulkDeleting || !bulkDeleteConfirmed || bulkDeleteTargets.length === 0
                  }
                  onClick={handleExecuteBulkDelete}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  {bulkDeleting
                    ? 'Deleting...'
                    : `Delete ${bulkDeleteTargets.length} Student${
                        bulkDeleteTargets.length === 1 ? '' : 's'
                      }`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Student Photo Modal (Admin & Authorized Teachers) */}
      {photoModalStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Student Result Card Photo</h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  {photoModalStudent.studentName} · Roll #{photoModalStudent.rollNumber} (
                  {classMap.get(photoModalStudent.classId)?.name || 'Class'} · Sec{' '}
                  {photoModalStudent.section})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoModalStudent(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close photo modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <StudentPhotoField
              value={photoDraft}
              onChange={setPhotoDraft}
              studentName={photoModalStudent.studentName}
              onError={(msg) => showToast(msg, 'error')}
            />

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPhotoModalStudent(null)}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingPhoto}
                onClick={handleSaveStudentPhoto}
                className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-60 cursor-pointer"
              >
                {savingPhoto ? 'Saving...' : 'Save Photo'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Student Profile & Historical Performance Chart Modal */}
      {performanceModalStudent && (
        <StudentPerformanceModal
          student={performanceModalStudent}
          className={classMap.get(performanceModalStudent.classId)?.name || 'Unknown'}
          examinations={examinations}
          markSheets={markSheets}
          students={students}
          settings={settings}
          passMark={effectivePassMark}
          isAdmin={isAdmin}
          onClose={() => setPerformanceModalStudent(null)}
          onEditStudent={openManualEdit}
          onOpenResultCard={onOpenStudentResultCard}
        />
      )}
    </div>
  );
};
