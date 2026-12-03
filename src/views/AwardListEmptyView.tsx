import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckSquare,
  Download,
  FileSpreadsheet,
  Layers,
  Loader2,
  NotebookText,
  Printer,
  ScanLine,
  Square,
  Users,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  DEFAULT_LOGO_URL,
  type Examination,
  type ExamSubjectConfig,
  type NavTab,
  type Student,
} from '../types/school';
import {
  compareStudentsByRoll,
  getActiveSubjectsForScope,
  naturalCompareRoll,
} from '../utils/calculations';
import { exportPortraitEmptyRegisterExcel } from '../utils/exportExcel';
import {
  generatePortraitEmptyRegisterPdf,
  type PortraitRegisterClassEntry,
} from '../utils/exportPdf';

interface Props {
  onNavigate?: (tab: NavTab) => void;
}

interface ResolvedPortraitSheet {
  key: string;
  exam: Examination;
  className: string;
  subject: ExamSubjectConfig;
  subjectIndex: number;
  subjectTotal: number;
  orderedStudents: Student[];
}

export const AwardListEmptyView: React.FC<Props> = ({ onNavigate }) => {
  const { settings, classes, students, examinations, showToast } = useSchool();

  const [registerMode, setRegisterMode] = useState<'all-classes' | 'single-class'>('all-classes');
  const [examNameFilter, setExamNameFilter] = useState<string>('all');
  const [deselectedExamIds, setDeselectedExamIds] = useState<Set<string>>(() => new Set());
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');
  const [extraBlankRows, setExtraBlankRows] = useState<number>(3);
  const [includeCoverPage, setIncludeCoverPage] = useState<boolean>(true);
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);

  const classMap = useMemo(
    () => new Map(classes.map((c) => [c.id, c])),
    [classes]
  );

  // Order cleanly by Class name, Section, then Assessment name
  const sortedExaminations = useMemo(() => {
    return [...examinations].sort((a, b) => {
      const clsA = classMap.get(a.classId)?.name || '';
      const clsB = classMap.get(b.classId)?.name || '';
      const byClass = naturalCompareRoll(clsA, clsB);
      if (byClass !== 0) return byClass;
      const bySec = a.section.localeCompare(b.section);
      if (bySec !== 0) return bySec;
      return a.name.localeCompare(b.name);
    });
  }, [examinations, classMap]);

  useEffect(() => {
    if (
      sortedExaminations.length > 0 &&
      (!selectedExamId || !sortedExaminations.some((e) => e.id === selectedExamId))
    ) {
      setSelectedExamId(sortedExaminations[0].id);
    }
  }, [sortedExaminations, selectedExamId]);

  useEffect(() => {
    setSelectedSubjectId('all');
  }, [selectedExamId]);

  const uniqueExamNames = useMemo(() => {
    const names = Array.from(new Set(sortedExaminations.map((e) => e.name.trim()).filter(Boolean)));
    return names.sort((a, b) => a.localeCompare(b));
  }, [sortedExaminations]);

  const filteredExamsByName = useMemo(() => {
    if (examNameFilter === 'all') return sortedExaminations;
    return sortedExaminations.filter((e) => e.name.trim() === examNameFilter);
  }, [sortedExaminations, examNameFilter]);

  const activeSingleExam = useMemo(
    () => sortedExaminations.find((e) => e.id === selectedExamId) || null,
    [sortedExaminations, selectedExamId]
  );

  const singleExamSubjects = useMemo(() => {
    if (!activeSingleExam) return [];
    return getActiveSubjectsForScope(activeSingleExam, 'combined');
  }, [activeSingleExam]);

  // Build list of class entries included in the Portrait Register
  const selectedEntries: PortraitRegisterClassEntry[] = useMemo(() => {
    if (registerMode === 'single-class') {
      if (!activeSingleExam) return [];
      const clsName = classMap.get(activeSingleExam.classId)?.name || 'Class';
      const subs =
        selectedSubjectId === 'all'
          ? singleExamSubjects
          : singleExamSubjects.filter((s) => s.subjectId === selectedSubjectId);
      return [
        {
          exam: activeSingleExam,
          className: clsName,
          subjects: subs,
        },
      ];
    }

    return filteredExamsByName
      .filter((exam) => !deselectedExamIds.has(exam.id))
      .map((exam) => ({
        exam,
        className: classMap.get(exam.classId)?.name || 'Class',
        subjects: getActiveSubjectsForScope(exam, 'combined'),
      }));
  }, [
    registerMode,
    activeSingleExam,
    classMap,
    selectedSubjectId,
    singleExamSubjects,
    filteredExamsByName,
    deselectedExamIds,
  ]);

  // Flatten into individual Portrait Register Sheets (one subject per A4 Portrait page, strictly NO marks)
  const portraitSheets: ResolvedPortraitSheet[] = useMemo(() => {
    const sheets: ResolvedPortraitSheet[] = [];
    for (const entry of selectedEntries) {
      const orderedStudents = students
        .filter((s) => s.classId === entry.exam.classId && s.section === entry.exam.section)
        .sort(compareStudentsByRoll);

      const subs = entry.subjects || [];
      if (subs.length === 0) continue;
      if (orderedStudents.length === 0 && extraBlankRows === 0) continue;

      subs.forEach((subject, idx) => {
        sheets.push({
          key: `${entry.exam.id}__${subject.subjectId}`,
          exam: entry.exam,
          className: entry.className,
          subject,
          subjectIndex: idx,
          subjectTotal: subs.length,
          orderedStudents,
        });
      });
    }
    return sheets;
  }, [selectedEntries, students, extraBlankRows]);

  const totalUniqueStudentsInRegister = useMemo(() => {
    return selectedEntries.reduce((sum, entry) => {
      const count = students.filter(
        (s) => s.classId === entry.exam.classId && s.section === entry.exam.section
      ).length;
      return sum + count;
    }, 0);
  }, [selectedEntries, students]);

  const toggleExamIncluded = (examId: string) => {
    setDeselectedExamIds((prev) => {
      const next = new Set(prev);
      if (next.has(examId)) {
        next.delete(examId);
      } else {
        next.add(examId);
      }
      return next;
    });
  };

  const selectAllFilteredExams = () => {
    setDeselectedExamIds((prev) => {
      const next = new Set(prev);
      for (const e of filteredExamsByName) next.delete(e.id);
      return next;
    });
  };

  const clearAllFilteredExams = () => {
    setDeselectedExamIds((prev) => {
      const next = new Set(prev);
      for (const e of filteredExamsByName) next.add(e.id);
      return next;
    });
  };

  const handleDownloadFullRegisterPdf = async () => {
    if (portraitSheets.length === 0) return;
    setExportingPdf(true);
    try {
      const registerTitle =
        registerMode === 'all-classes' && examNameFilter !== 'all'
          ? `${examNameFilter} — Subject-Wise Empty Award List Register`
          : registerMode === 'single-class' && activeSingleExam
            ? `${activeSingleExam.name} — ${classMap.get(activeSingleExam.classId)?.name || 'Class'} (Sec ${activeSingleExam.section}) Empty Award Register`
            : 'Subject-Wise Empty Award List Register';

      await generatePortraitEmptyRegisterPdf({
        settings,
        entries: selectedEntries,
        students,
        extraBlankRows,
        includeCoverPage,
        registerTitle,
      });

      showToast(
        `Downloaded A4 Portrait Empty Register PDF (${portraitSheets.length} subject sheet${portraitSheets.length === 1 ? '' : 's'}).`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to generate Portrait Register PDF',
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadSingleSheetPdf = async (sheet: ResolvedPortraitSheet) => {
    setExportingPdf(true);
    try {
      await generatePortraitEmptyRegisterPdf({
        settings,
        entries: [
          {
            exam: sheet.exam,
            className: sheet.className,
            subjects: [sheet.subject],
          },
        ],
        students,
        extraBlankRows,
        includeCoverPage: false,
      });
      showToast(
        `Downloaded Portrait Empty Award Sheet for ${sheet.className} (Sec ${sheet.exam.section}) — ${sheet.subject.subjectName}.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportExcel = () => {
    if (portraitSheets.length === 0) return;
    exportPortraitEmptyRegisterExcel({
      schoolName: settings.schoolName,
      headTeacherName: settings.headTeacherName,
      entries: selectedEntries,
      students,
      extraBlankRows,
    });
    showToast(
      `Exported Empty Award Register Excel workbook (${portraitSheets.length} subject sheet${portraitSheets.length === 1 ? '' : 's'}).`
    );
  };

  const handlePrintPortraitRegister = () => {
    if (portraitSheets.length === 0) return;
    const prevTitle = document.title;
    document.title = `Empty_Award_Register_Portrait_${settings.defaultSession}`;
    const restoreTitle = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    window.print();
    window.setTimeout(restoreTitle, 3000);
  };

  return (
    <div className="print-view-root space-y-5">
      {/* Page Header (Hidden on Print) */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Award List Empty (Portrait Register)
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Automatically generate blank, subject-wise A4 Portrait Award List registers for each class using registered student names and subjects — with no marks filled in.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('marking-by-scan')}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              <ScanLine className="w-4 h-4 text-[#0F5132]" />
              Upload Filled Scan
            </button>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={portraitSheets.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#0F5132]" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={handleDownloadFullRegisterPdf}
            disabled={portraitSheets.length === 0 || exportingPdf}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#0F5132] bg-emerald-50/70 text-[#0F5132] text-xs sm:text-sm font-semibold hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {exportingPdf
              ? 'Generating PDF...'
              : `Download Portrait PDF (${portraitSheets.length})`}
          </button>
          <button
            type="button"
            onClick={handlePrintPortraitRegister}
            disabled={portraitSheets.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs sm:text-sm font-semibold hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print Register
          </button>
        </div>
      </div>

      {/* Empty State when no classes/subjects are ready */}
      {sortedExaminations.length === 0 ? (
        <div className="no-print bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <NotebookText className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">
            No Class Subjects Configured Yet
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Create classes in Classes and add subjects with Total Marks in Subjects first. This page then automatically builds portrait subject-wise empty award lists using registered student names.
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
          {/* Controls Panel (Hidden on Print) */}
          <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            {/* Row 1: Mode Switcher + Core Filters */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 w-fit">
                <button
                  type="button"
                  onClick={() => setRegisterMode('all-classes')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    registerMode === 'all-classes'
                      ? 'bg-[#0F5132] text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  All Classes (Auto Register)
                </button>
                <button
                  type="button"
                  onClick={() => setRegisterMode('single-class')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    registerMode === 'single-class'
                      ? 'bg-[#0F5132] text-white'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Single Class / Section
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-medium">
                  <Layers className="w-3.5 h-3.5 text-[#0F5132]" />
                  {selectedEntries.length} class/section{selectedEntries.length === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-medium font-mono-num">
                  <NotebookText className="w-3.5 h-3.5 text-[#0F5132]" />
                  {portraitSheets.length} portrait sheet{portraitSheets.length === 1 ? '' : 's'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-medium font-mono-num">
                  <Users className="w-3.5 h-3.5 text-[#0F5132]" />
                  {totalUniqueStudentsInRegister} students
                </span>
              </div>
            </div>

            {/* Row 2: Dynamic Filter Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {registerMode === 'all-classes' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Filter by Assessment Group
                  </label>
                  <select
                    value={examNameFilter}
                    onChange={(e) => setExamNameFilter(e.target.value)}
                    className="w-full px-3 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    <option value="all">
                      All Classes ({sortedExaminations.length} sections)
                    </option>
                    {uniqueExamNames.map((name) => {
                      const count = sortedExaminations.filter((e) => e.name.trim() === name).length;
                      return (
                        <option key={name} value={name}>
                          {name} ({count} section{count === 1 ? '' : 's'})
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Class &amp; Section
                    </label>
                    <select
                      value={selectedExamId}
                      onChange={(e) => setSelectedExamId(e.target.value)}
                      className="w-full px-3 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-sm"
                    >
                      {sortedExaminations.map((ex) => {
                        const cls = classMap.get(ex.classId);
                        return (
                          <option key={ex.id} value={ex.id}>
                            {cls?.name || 'Class'} ({ex.section}) — {ex.name}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Subject Sheet
                    </label>
                    <select
                      value={selectedSubjectId}
                      onChange={(e) => setSelectedSubjectId(e.target.value)}
                      className="w-full px-3 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-sm"
                    >
                      <option value="all">
                        All Subjects ({singleExamSubjects.length} sheets)
                      </option>
                      {singleExamSubjects.map((sub) => (
                        <option key={sub.subjectId} value={sub.subjectId}>
                          {sub.subjectName}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Extra Blank Rows (New Admissions)
                </label>
                <select
                  value={extraBlankRows}
                  onChange={(e) => setExtraBlankRows(Number(e.target.value))}
                  className="w-full px-3 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value={0}>0 extra rows (exact list)</option>
                  <option value={3}>+3 blank rows per sheet</option>
                  <option value={5}>+5 blank rows per sheet</option>
                  <option value={10}>+10 blank rows per sheet</option>
                </select>
              </div>
            </div>

            {/* Row 3: Class Checklist in All-Classes Mode */}
            {registerMode === 'all-classes' && filteredExamsByName.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Included Classes &amp; Sections:
                  </span>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={selectAllFilteredExams}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={clearAllFilteredExams}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                  {filteredExamsByName.map((ex) => {
                    const checked = !deselectedExamIds.has(ex.id);
                    const clsName = classMap.get(ex.classId)?.name || 'Class';
                    const stuCount = students.filter(
                      (s) => s.classId === ex.classId && s.section === ex.section
                    ).length;
                    const subCount = getActiveSubjectsForScope(ex, 'combined').length;
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => toggleExamIncluded(ex.id)}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          checked
                            ? 'border-[#0F5132]/40 bg-emerald-50/40 text-slate-900'
                            : 'border-slate-200 bg-slate-50 text-slate-500'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-[#0F5132] shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">
                            {clsName} (Sec {ex.section}) — {ex.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                            {stuCount} students · {subCount} subject{subCount === 1 ? '' : 's'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Row 4: PDF Cover Option + Format Info */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={includeCoverPage}
                  onChange={(e) => setIncludeCoverPage(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0F5132]"
                />
                Include Register Cover &amp; Class/Subject Index Page in PDF
              </label>

              <span>
                Page Format:{' '}
                <strong className="text-slate-900">
                  A4 Portrait · Black &amp; White · 1 Subject Per Sheet · No Marks
                </strong>
              </span>
            </div>
          </div>

          {/* Empty selection warning */}
          {portraitSheets.length === 0 ? (
            <div className="no-print bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                No Portrait Register Sheets to Display
              </p>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Select at least one class above that has configured subjects and registered students (or add extra blank rows).
              </p>
            </div>
          ) : (
            /* A4 Portrait Register Preview & Direct Print Sheets */
            <div className="portrait-register-stack flex flex-col items-center gap-6 pb-8">
              {portraitSheets.map((sheet, sheetIdx) => {
                const { exam, className, subject, orderedStudents } = sheet;
                const totalMax =
                  (Number(subject.paper1MaxMarks) || 0) + (Number(subject.paper2MaxMarks) || 0);

                return (
                  <div
                    key={sheet.key}
                    className={`portrait-register-item w-full flex flex-col items-center ${
                      sheetIdx > 0 ? 'award-page-break' : ''
                    }`}
                  >
                    {/* Compact Screen-Only Sheet Toolbar */}
                    <div className="no-print w-full max-w-[210mm] flex items-center justify-between gap-2 mb-1.5 px-1">
                      <span className="text-xs font-mono-num text-slate-600 truncate">
                        Portrait Sheet {sheetIdx + 1} of {portraitSheets.length} ·{' '}
                        <strong className="text-slate-900">
                          {className} (Sec {exam.section})
                        </strong>{' '}
                        — {subject.subjectName}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDownloadSingleSheetPdf(sheet)}
                        disabled={exportingPdf}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" />
                        PDF
                      </button>
                    </div>

                    {/* Actual A4 Portrait Black & White Register Sheet */}
                    <section className="portrait-register-sheet w-full max-w-[210mm] bg-white border border-slate-300 shadow-sm p-5 sm:p-7 text-black">
                      {/* Institutional Header */}
                      <div className="flex items-center gap-3 pb-2.5 border-b-2 border-black">
                        <div className="w-12 h-12 rounded-full bg-white p-1 shrink-0 flex items-center justify-center overflow-hidden">
                          <img
                            src={settings.logoUrl || DEFAULT_LOGO_URL}
                            alt="School Logo"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain grayscale"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO_URL;
                            }}
                          />
                        </div>
                        <div className="flex-1 text-center pr-6">
                          <h2 className="font-display font-bold text-sm sm:text-base uppercase tracking-tight text-black">
                            {settings.schoolName}
                          </h2>
                          <p className="text-[11px] sm:text-xs font-bold tracking-wide uppercase text-neutral-800 mt-0.5">
                            Subject-Wise Empty Award List Register (Portrait)
                          </p>
                        </div>
                      </div>

                      {/* Subject & Class Metadata Box */}
                      <div className="mt-2.5 bg-neutral-50 border border-black px-3 py-2 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-xs">
                        <div className="truncate">
                          <span className="font-semibold text-neutral-700">Subject: </span>
                          <span className="font-bold uppercase text-black">
                            {subject.subjectName}
                          </span>
                        </div>
                        <div className="truncate">
                          <span className="font-semibold text-neutral-700">Class / Sec: </span>
                          <span className="font-semibold text-black">
                            {className} — Sec {exam.section}
                          </span>
                        </div>
                        <div className="truncate">
                          <span className="font-semibold text-neutral-700">Session: </span>
                          <span className="font-mono-num text-black">{exam.session}</span>
                        </div>
                        <div className="truncate">
                          <span className="font-semibold text-neutral-700">Assessment: </span>
                          <span className="font-semibold text-black">{exam.name}</span>
                        </div>
                        <div className="truncate">
                          <span className="font-semibold text-neutral-700">Total Marks: </span>
                          <span className="font-mono-num font-semibold text-black">
                            {totalMax}
                          </span>
                        </div>
                        <div className="truncate">
                          <span className="font-semibold text-neutral-700">Subject Teacher: </span>
                          <span className="inline-block border-b border-black w-24 align-bottom" />
                        </div>
                      </div>

                      {/* Blank Portrait Marks Register Table (NO Marks) */}
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full border-collapse text-xs text-black">
                          <thead>
                            <tr className="bg-neutral-200 text-black">
                              <th className="border border-black px-1.5 py-2 text-center font-bold w-10">
                                Sr.
                              </th>
                              <th className="border border-black px-2 py-2 text-center font-bold w-18">
                                Roll No.
                              </th>
                              <th className="border border-black px-2.5 py-2 text-left font-bold">
                                Student Name
                              </th>
                              <th className="border border-black px-2.5 py-2 text-left font-bold">
                                Father&apos;s Name
                              </th>
                              <th className="border border-black px-1.5 py-2 text-center font-bold w-20">
                                Total Marks
                              </th>
                              <th className="border border-black px-1.5 py-2 text-center font-bold w-28">
                                <div>Obtained Marks</div>
                                <div className="font-mono-num text-[10px] font-semibold">
                                  (/{totalMax})
                                </div>
                              </th>
                              <th className="border border-black px-2 py-2 text-center font-bold w-22">
                                Remarks / A
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {orderedStudents.map((stu, idx) => (
                              <tr
                                key={stu.id}
                                className={idx % 2 === 1 ? 'bg-neutral-50' : 'bg-white'}
                              >
                                <td className="border border-black px-1.5 py-1.5 text-center font-mono-num">
                                  {idx + 1}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-center font-mono-num font-bold">
                                  {stu.rollNumber}
                                </td>
                                <td className="border border-black px-2.5 py-1.5 font-medium">
                                  {stu.studentName}
                                </td>
                                <td className="border border-black px-2.5 py-1.5">
                                  {stu.fatherName}
                                </td>
                                <td className="border border-black px-1.5 py-1.5 text-center font-mono-num">
                                  {totalMax}
                                </td>
                                <td className="border border-black px-1.5 py-1.5 h-7" />
                                <td className="border border-black px-2 py-1.5 h-7" />
                              </tr>
                            ))}

                            {/* Optional Extra Blank Rows for Manual New Admissions */}
                            {Array.from({ length: extraBlankRows }).map((_, extraIdx) => {
                              const sr = orderedStudents.length + extraIdx + 1;
                              return (
                                <tr
                                  key={`extra-${extraIdx}`}
                                  className={sr % 2 === 0 ? 'bg-neutral-50' : 'bg-white'}
                                >
                                  <td className="border border-black px-1.5 py-1.5 text-center font-mono-num">
                                    {sr}
                                  </td>
                                  <td className="border border-black px-2 py-1.5 h-7" />
                                  <td className="border border-black px-2.5 py-1.5 h-7" />
                                  <td className="border border-black px-2.5 py-1.5 h-7" />
                                  <td className="border border-black px-1.5 py-1.5 text-center font-mono-num">
                                    {totalMax}
                                  </td>
                                  <td className="border border-black px-1.5 py-1.5 h-7" />
                                  <td className="border border-black px-2 py-1.5 h-7" />
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Manual Tally Strip */}
                      <div className="mt-3 border border-black bg-neutral-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                        <span>Total Students: {orderedStudents.length}</span>
                        <span>Present: ________</span>
                        <span>Absent: ________</span>
                        <span>Pass: ________</span>
                        <span>Fail: ________</span>
                      </div>

                      {/* Signature Footer */}
                      <div className="mt-9 grid grid-cols-3 gap-6 text-center text-[11px] font-bold">
                        <div className="border-t border-black pt-1.5">Subject Teacher Signature</div>
                        <div className="border-t border-black pt-1.5">Class Teacher Signature</div>
                        <div className="border-t border-black pt-1.5">
                          {settings.headTeacherName
                            ? `Head Teacher (${settings.headTeacherName})`
                            : 'Head Teacher Signature'}
                        </div>
                      </div>

                      <div className="mt-3 text-center text-[10px] text-neutral-600 font-mono-num">
                        {className} (Sec {exam.section}) · {exam.name} · {subject.subjectName} (
                        {sheet.subjectIndex + 1}/{sheet.subjectTotal}) · Prepared by Ghulam Murtaza · 03457670878
                      </div>
                    </section>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
