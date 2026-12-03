import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  CheckSquare,
  Download,
  FileSpreadsheet,
  IdCard,
  Layers,
  Loader2,
  Printer,
  ScrollText,
  Search,
  Square,
  UserCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useSchool } from '../context/SchoolContext';
import {
  DEFAULT_LOGO_URL,
  type Examination,
  type MarkSheet,
  type NavTab,
  type StudentAwardRow,
} from '../types/school';
import {
  buildMarkSheetId,
  computeAwardList,
  computeClassSummary,
  formatPosition,
  getActiveSubjectsForScope,
  getClassInchargeInfo,
  naturalCompareRoll,
} from '../utils/calculations';
import {
  buildClassGazetteBundle,
  DEFAULT_GAZETTE_OPTIONS,
  exportClassGazetteExcel,
  generateClassGazettePdf,
  type ClassGazetteBundle,
  type GazettePackageOptions,
} from '../utils/exportGazette';

interface Props {
  onOpenStudentCard: (examId: string, studentId: string) => void;
  onNavigate?: (tab: NavTab) => void;
}

type GazetteTab = 'class-gazette' | 'heatmap' | 'subjects' | 'search-toppers';

function getHeatmapCellClass(count: number, total: number, grade: string): string {
  if (total === 0 || count === 0) return 'bg-slate-50 text-slate-400';
  const ratio = count / total;
  if (grade === 'E' || grade === 'AB') {
    if (ratio >= 0.35) return 'bg-red-600 text-white font-bold';
    if (ratio >= 0.2) return 'bg-red-200 text-red-900 font-bold';
    if (ratio >= 0.08) return 'bg-amber-100 text-amber-900 font-semibold';
    return 'bg-amber-50 text-amber-800';
  }
  if (grade === 'D') {
    if (ratio >= 0.35) return 'bg-amber-500 text-white font-bold';
    if (ratio >= 0.2) return 'bg-amber-200 text-amber-950 font-semibold';
    return 'bg-amber-50 text-amber-900';
  }
  if (ratio >= 0.35) return 'bg-[#0F5132] text-white font-bold';
  if (ratio >= 0.2) return 'bg-emerald-200 text-emerald-950 font-bold';
  if (ratio >= 0.08) return 'bg-emerald-100 text-emerald-900 font-semibold';
  return 'bg-emerald-50 text-emerald-800';
}

const GazetteAwardTable: React.FC<{
  title: string;
  exam: Examination;
  className: string;
  rows: StudentAwardRow[];
  isBw: boolean;
}> = ({
  title,
  exam,
  className,
  rows,
  isBw,
}) => {
  const scopedSubjects = useMemo(() => getActiveSubjectsForScope(exam, 'combined'), [exam]);

  if (scopedSubjects.length === 0 || rows.length === 0) return null;

  return (
    <div
      className={`border rounded-xl overflow-hidden ${
        isBw ? 'border-black bg-white text-black' : 'border-slate-300 bg-white text-slate-900'
      }`}
    >
      <div
        className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 ${
          isBw
            ? 'bg-neutral-100 border-black text-black'
            : 'bg-emerald-50/70 border-slate-300 text-[#0F5132]'
        }`}
      >
        <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wide">
          {title} — {className} (Sec {exam.section})
        </h3>
        <span className="text-[11px] font-mono-num font-semibold">
          {rows.length} Students · {scopedSubjects.length} Subjects
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[11px] text-left border-collapse">
          <thead>
            <tr
              className={
                isBw
                  ? 'bg-neutral-200 text-black border-b border-black'
                  : 'bg-slate-100 text-slate-800 border-b border-slate-300'
              }
            >
              <th rowSpan={2} className="py-2 px-2 border-r border-slate-300 text-center">
                Sr.
              </th>
              <th rowSpan={2} className="py-2 px-2 border-r border-slate-300 text-center">
                Roll
              </th>
              <th rowSpan={2} className="py-2 px-2.5 border-r border-slate-300 min-w-[130px]">
                Student Name
              </th>
              <th rowSpan={2} className="py-2 px-2.5 border-r border-slate-300 min-w-[125px]">
                Father&apos;s Name
              </th>
              {scopedSubjects.map((sub) => (
                <th
                  key={sub.subjectId}
                  colSpan={2}
                  className={`py-1.5 px-1.5 border-r border-slate-300 text-center font-bold ${
                    isBw ? 'text-black' : 'text-[#0F5132]'
                  }`}
                >
                  {sub.subjectName}
                </th>
              ))}
              <th rowSpan={2} className="py-2 px-2 border-r border-slate-300 text-center">
                Total
              </th>
              <th rowSpan={2} className="py-2 px-2 border-r border-slate-300 text-center">
                Obt.
              </th>
              <th rowSpan={2} className="py-2 px-2 border-r border-slate-300 text-center">
                %
              </th>
              <th rowSpan={2} className="py-2 px-2 border-r border-slate-300 text-center">
                Grd
              </th>
              <th rowSpan={2} className="py-2 px-2 border-r border-slate-300 text-center">
                Rank
              </th>
              <th rowSpan={2} className="py-2 px-2 text-center">
                Status
              </th>
            </tr>
            <tr className="bg-slate-50 text-[10px] text-slate-600 border-b border-slate-300">
              {scopedSubjects.map((sub) => (
                <React.Fragment key={sub.subjectId}>
                  <th className="py-1 px-1 border-r border-slate-300 text-center">Max</th>
                  <th className="py-1 px-1 border-r border-slate-300 text-center font-bold">Obt</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {rows.map((row, idx) => (
              <tr
                key={row.student.id}
                className={
                  isBw
                    ? idx % 2 === 1
                      ? 'bg-neutral-50'
                      : 'bg-white'
                    : row.status === 'Fail'
                      ? 'bg-red-50/35'
                      : row.status === 'Absent'
                        ? 'bg-amber-50/35'
                        : row.rank === 1
                          ? 'bg-emerald-50/45'
                          : idx % 2 === 1
                            ? 'bg-slate-50/50'
                            : 'bg-white'
                }
              >
                <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono-num text-slate-500">
                  {idx + 1}
                </td>
                <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono-num font-bold">
                  {row.student.rollNumber}
                </td>
                <td className="py-1.5 px-2.5 border-r border-slate-200 font-semibold">
                  {row.student.studentName}
                </td>
                <td className="py-1.5 px-2.5 border-r border-slate-200 text-slate-600">
                  {row.student.fatherName}
                </td>
                {scopedSubjects.map((sub) => {
                  const m = row.subjects[sub.subjectId];
                  const fallbackMax =
                    (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
                  return (
                    <React.Fragment key={sub.subjectId}>
                      <td className="py-1.5 px-1 border-r border-slate-200 text-center font-mono-num text-slate-500">
                        {m ? m.totalMax : fallbackMax}
                      </td>
                      <td className="py-1.5 px-1 border-r border-slate-200 text-center font-mono-num font-bold">
                        {m?.isFullyAbsent ? 'A' : m?.totalObtained ?? 0}
                      </td>
                    </React.Fragment>
                  );
                })}
                <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono-num">
                  {row.grandTotal}
                </td>
                <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono-num font-bold">
                  {row.status === 'Absent' ? 'A' : row.obtainedTotal}
                </td>
                <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono-num">
                  {row.status === 'Absent' ? '0.0%' : `${row.percentage.toFixed(1)}%`}
                </td>
                <td className="py-1.5 px-2 border-r border-slate-200 text-center font-bold">
                  {row.grade}
                </td>
                <td className="py-1.5 px-2 border-r border-slate-200 text-center font-mono-num font-bold">
                  {row.rank > 0 ? formatPosition(row.rank) : '—'}
                </td>
                <td
                  className={`py-1.5 px-2 text-center font-bold ${
                    isBw
                      ? 'text-black'
                      : row.status === 'Fail'
                        ? 'text-red-700'
                        : row.status === 'Absent'
                          ? 'text-amber-700'
                          : 'text-[#0F5132]'
                  }`}
                >
                  {row.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const GazetteView: React.FC<Props> = ({ onOpenStudentCard, onNavigate }) => {
  const { settings, classes, students, examinations, markSheets, showToast } = useSchool();

  const [activeTab, setActiveTab] = useState<GazetteTab>('class-gazette');

  // Gazette Scope & Options
  const [scopeMode, setScopeMode] = useState<'single-class' | 'all-classes'>('single-class');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [batchExamName, setBatchExamName] = useState<string>('all');
  const [options, setOptions] = useState<GazettePackageOptions>(DEFAULT_GAZETTE_OPTIONS);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportProgress, setExportProgress] = useState<string>('');

  // Heatmap filter
  const [heatmapExamFilter, setHeatmapExamFilter] = useState<string>('all');

  // Subject Analytics filter
  const [subjectTabExamId, setSubjectTabExamId] = useState<string>('');

  // Student Search & History
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [inspectedStudentId, setInspectedStudentId] = useState<string>('');

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);

  const sortedExaminations = useMemo(() => {
    return [...examinations].sort((a, b) => {
      const clsA = classMap.get(a.classId) || '';
      const clsB = classMap.get(b.classId) || '';
      const cmpClass = naturalCompareRoll(clsA, clsB);
      if (cmpClass !== 0) return cmpClass;
      const cmpSec = a.section.localeCompare(b.section);
      if (cmpSec !== 0) return cmpSec;
      return a.name.localeCompare(b.name);
    });
  }, [examinations, classMap]);

  const uniqueExamNames = useMemo(
    () => Array.from(new Set(sortedExaminations.map((e) => e.name.trim()).filter(Boolean))).sort(),
    [sortedExaminations]
  );

  // Pick initial exam (prefer one with marks)
  useEffect(() => {
    if (sortedExaminations.length === 0) return;
    if (!selectedExamId || !sortedExaminations.some((e) => e.id === selectedExamId)) {
      const examIdsWithMarks = new Set(markSheets.map((ms) => ms.examId));
      const preferred =
        sortedExaminations.find((e) => examIdsWithMarks.has(e.id)) || sortedExaminations[0];
      setSelectedExamId(preferred.id);
    }
    if (!subjectTabExamId || !sortedExaminations.some((e) => e.id === subjectTabExamId)) {
      const examIdsWithMarks = new Set(markSheets.map((ms) => ms.examId));
      const preferred =
        sortedExaminations.find((e) => examIdsWithMarks.has(e.id)) || sortedExaminations[0];
      setSubjectTabExamId(preferred.id);
    }
  }, [sortedExaminations, selectedExamId, subjectTabExamId, markSheets]);

  const targetExaminations = useMemo(() => {
    if (scopeMode === 'single-class') {
      const found = sortedExaminations.find((e) => e.id === selectedExamId);
      return found ? [found] : [];
    }
    if (batchExamName === 'all') return sortedExaminations;
    return sortedExaminations.filter((e) => e.name.trim() === batchExamName);
  }, [scopeMode, sortedExaminations, selectedExamId, batchExamName]);

  const targetBundles = useMemo<ClassGazetteBundle[]>(() => {
    return targetExaminations.map((exam) =>
      buildClassGazetteBundle({
        exam,
        classes,
        students,
        markSheets,
        settings,
        sortBy: options.sortBy,
      })
    );
  }, [targetExaminations, classes, students, markSheets, settings, options.sortBy]);

  // Index mark sheets for previewing subject-wise sheets
  const markSheetMap = useMemo(() => {
    const map = new Map<string, MarkSheet>();
    for (const ms of markSheets) {
      map.set(ms.id, ms);
    }
    return map;
  }, [markSheets]);

  // All summaries for Heatmap & Toppers
  const allSummaries = useMemo(
    () =>
      sortedExaminations.map((exam) =>
        computeClassSummary({
          exam,
          classes,
          students,
          markSheets,
          gradingScale: settings.gradingScale,
          passPercentage: settings.passPercentage,
        })
      ),
    [sortedExaminations, classes, students, markSheets, settings.gradingScale, settings.passPercentage]
  );

  const heatmapSummaries = useMemo(() => {
    if (heatmapExamFilter === 'all') return allSummaries;
    return allSummaries.filter((s) => s.exam.name.trim() === heatmapExamFilter);
  }, [allSummaries, heatmapExamFilter]);

  const heatmapGrades = useMemo(() => {
    const scaleGrades = [...settings.gradingScale]
      .sort((a, b) => b.minPercentage - a.minPercentage)
      .map((g) => g.grade);
    return [...scaleGrades, 'AB'];
  }, [settings.gradingScale]);

  const activeSubjectSummary = useMemo(() => {
    return allSummaries.find((s) => s.exam.id === subjectTabExamId) || allSummaries[0] || null;
  }, [allSummaries, subjectTabExamId]);

  const subjectChartData = useMemo(() => {
    if (!activeSubjectSummary) return [];
    return activeSubjectSummary.subjectStats.map((st) => ({
      name: st.subjectName.length > 14 ? `${st.subjectName.slice(0, 13)}…` : st.subjectName,
      fullName: st.subjectName,
      Average: st.averageMarks,
      Highest: st.highestMarks,
      Lowest: st.lowestMarks,
      Max: st.totalMax,
      PassPct: st.passPercentage,
    }));
  }, [activeSubjectSummary]);

  // Student Search
  const matchedStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students
      .filter((s) => {
        if (classFilter !== 'all' && s.classId !== classFilter) return false;
        if (!q) return true;
        const cName = (classMap.get(s.classId) || '').toLowerCase();
        return (
          s.rollNumber.toLowerCase().includes(q) ||
          s.studentName.toLowerCase().includes(q) ||
          s.fatherName.toLowerCase().includes(q) ||
          cName.includes(q)
        );
      })
      .slice(0, 60);
  }, [students, classFilter, query, classMap]);

  const inspectedStudent = useMemo(
    () => students.find((s) => s.id === inspectedStudentId) || null,
    [students, inspectedStudentId]
  );

  const studentExamHistory = useMemo(() => {
    if (!inspectedStudent) return [];
    return sortedExaminations
      .filter((e) => e.classId === inspectedStudent.classId && e.section === inspectedStudent.section)
      .map((exam) => {
        const rows = computeAwardList({
          exam,
          students,
          markSheets,
          gradingScale: settings.gradingScale,
          passPercentage: settings.passPercentage,
        });
        const row = rows.find((r) => r.student.id === inspectedStudent.id);
        return row ? { exam, row, totalInClass: rows.length } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [inspectedStudent, sortedExaminations, students, markSheets, settings.gradingScale, settings.passPercentage]);

  const toggleOption = (key: keyof GazettePackageOptions) => {
    setOptions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const hasAnySectionEnabled =
    options.includeExecutiveSummary ||
    options.includeToppers ||
    options.includeSubjectReport ||
    options.includeCombinedAwardList ||
    options.includeSubjectAwardLists ||
    options.includeStudentRemarks;

  const handleDownloadGazettePdf = async () => {
    if (targetBundles.length === 0) return;
    if (!hasAnySectionEnabled) {
      showToast('Select at least one Gazette section to export.', 'error');
      return;
    }
    setExportingPdf(true);
    setExportProgress('Preparing Gazette...');
    try {
      await generateClassGazettePdf({
        settings,
        bundles: targetBundles,
        markSheets,
        options,
        onProgress: (label, cur, tot) => {
          setExportProgress(tot > 1 ? `${cur}/${tot}: ${label}` : `Building ${label}...`);
        },
      });
      showToast(
        targetBundles.length === 1
          ? `Complete Gazette PDF downloaded for ${targetBundles[0].className} (Sec ${targetBundles[0].exam.section}).`
          : `Complete School Gazette PDF (${targetBundles.length} classes) downloaded.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to generate Gazette PDF.', 'error');
    } finally {
      setExportingPdf(false);
      setExportProgress('');
    }
  };

  const handleDownloadGazetteExcel = () => {
    if (targetBundles.length === 0) return;
    if (!hasAnySectionEnabled) {
      showToast('Select at least one Gazette section to export.', 'error');
      return;
    }
    exportClassGazetteExcel({
      settings,
      bundles: targetBundles,
      markSheets,
      options,
    });
    showToast(
      targetBundles.length === 1
        ? `Complete Gazette Excel (.xlsx) downloaded for ${targetBundles[0].className} (Sec ${targetBundles[0].exam.section}).`
        : `Complete School Gazette Excel (.xlsx) downloaded.`
    );
  };

  const isBw = options.theme === 'bw';

  return (
    <div className="print-view-root space-y-6">
      {/* Page Header */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Examination Gazette &amp; Reports
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Download complete class-wise or school-wide Gazettes with executive summaries, roll-number notifications, merit rolls, award lists, subject reports, and grade heatmaps.
          </p>
        </div>
      </div>

      {/* Gazette Module Tabs */}
      <div className="no-print flex flex-wrap gap-2 p-1.5 bg-white border border-slate-200 rounded-2xl w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('class-gazette')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'class-gazette'
              ? 'bg-[#0F5132] text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <ScrollText className="w-4 h-4" />
          Class-Wise Complete Gazette
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('heatmap')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'heatmap'
              ? 'bg-[#0F5132] text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Layers className="w-4 h-4" />
          Grade Heatmap (All Classes)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('subjects')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'subjects'
              ? 'bg-[#0F5132] text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          Subject Performance Report
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('search-toppers')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            activeTab === 'search-toppers'
              ? 'bg-[#0F5132] text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Search className="w-4 h-4" />
          Student Search &amp; Toppers
        </button>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: CLASS-WISE COMPLETE GAZETTE BUILDER, DOWNLOAD & LIVE PREVIEW */}
      {/* =================================================================== */}
      {activeTab === 'class-gazette' && (
        <div className="space-y-6">
          {sortedExaminations.length === 0 ? (
            <div className="no-print bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <ScrollText className="w-10 h-10 text-slate-300 mx-auto" />
              <h2 className="text-base font-bold text-slate-900">
                No class assessments found yet
              </h2>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Add classes, assign subjects, and record marks to generate and download a complete class-wise Examination Gazette.
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('classes')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
                >
                  Open Classes
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Gazette Controls Panel */}
              <div className="no-print bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {/* Scope Mode */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Gazette Scope
                    </label>
                    <select
                      value={scopeMode}
                      onChange={(e) =>
                        setScopeMode(e.target.value as 'single-class' | 'all-classes')
                      }
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm font-medium"
                    >
                      <option value="single-class">Single Class Gazette</option>
                      <option value="all-classes">
                        All Classes Complete School Gazette ({sortedExaminations.length})
                      </option>
                    </select>
                  </div>

                  {/* Exam or Batch Selector */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {scopeMode === 'single-class'
                        ? 'Class & Examination'
                        : 'Filter Examination Batch'}
                    </label>
                    {scopeMode === 'single-class' ? (
                      <select
                        value={selectedExamId}
                        onChange={(e) => setSelectedExamId(e.target.value)}
                        className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
                      >
                        {sortedExaminations.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {classMap.get(ex.classId) || 'Class'} (Sec {ex.section}) — {ex.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <select
                        value={batchExamName}
                        onChange={(e) => setBatchExamName(e.target.value)}
                        className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
                      >
                        <option value="all">
                          All Examinations ({sortedExaminations.length})
                        </option>
                        {uniqueExamNames.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Sequence Order */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Student Sequence
                    </label>
                    <select
                      value={options.sortBy}
                      onChange={(e) =>
                        setOptions((p) => ({ ...p, sortBy: e.target.value as 'roll' | 'rank' }))
                      }
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
                    >
                      <option value="roll">Roll No. Sequence (Matches Entry)</option>
                      <option value="rank">Merit Rank Order (Toppers First)</option>
                    </select>
                  </div>

                  {/* Gazette Print / PDF Theme */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Gazette Style
                    </label>
                    <select
                      value={options.theme}
                      onChange={(e) =>
                        setOptions((p) => ({ ...p, theme: e.target.value as 'bw' | 'color' }))
                      }
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
                    >
                      <option value="bw">Classic B&amp;W (Print Ready)</option>
                      <option value="color">Official Color (Emerald)</option>
                    </select>
                  </div>
                </div>

                {/* Included Sections Checklist */}
                <div className="pt-4 border-t border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Gazette Package Contents (Included in Preview, PDF &amp; Excel)
                    </p>
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setOptions((p) => ({
                            ...p,
                            includeExecutiveSummary: true,
                            includeToppers: true,
                            includeSubjectReport: true,
                            includeCombinedAwardList: true,
                            includeSubjectAwardLists: true,
                            includeStudentRemarks: true,
                          }))
                        }
                        className="font-semibold text-[#0F5132] hover:underline cursor-pointer"
                      >
                        Select All (100% Complete)
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setOptions((p) => ({ ...DEFAULT_GAZETTE_OPTIONS, sortBy: p.sortBy, theme: p.theme }))}
                        className="font-semibold text-slate-600 hover:underline cursor-pointer"
                      >
                        Reset Default
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                    {[
                      {
                        key: 'includeExecutiveSummary' as const,
                        label: 'Gazette Notification & Grade Summary',
                      },
                      {
                        key: 'includeToppers' as const,
                        label: 'Merit Honour Roll (Class Toppers)',
                      },
                      {
                        key: 'includeSubjectReport' as const,
                        label: 'Subject-Wise Performance Report',
                      },
                      {
                        key: 'includeCombinedAwardList' as const,
                        label: 'Class-Wise Award List',
                      },
                      {
                        key: 'includeStudentRemarks' as const,
                        label: 'Student Remarks & Weak Subjects',
                      },
                      {
                        key: 'includeSubjectAwardLists' as const,
                        label: 'Subject-Wise Individual Award Lists',
                      },
                    ].map((item) => {
                      const checked = options[item.key];
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => toggleOption(item.key)}
                          className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                            checked
                              ? 'border-[#0F5132] bg-emerald-50/50 text-slate-900 font-semibold'
                              : 'border-slate-200 bg-slate-50/50 text-slate-600 hover:bg-slate-100/70'
                          }`}
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[#0F5132] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Primary Download & Print Actions */}
                <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600">
                    Ready:{' '}
                    <strong className="text-slate-900">
                      {targetBundles.length === 1
                        ? `${targetBundles[0].className} (Sec ${targetBundles[0].exam.section}) — ${targetBundles[0].exam.name}`
                        : `${targetBundles.length} Class Examinations`}
                    </strong>{' '}
                    ·{' '}
                    <span className="font-mono-num">
                      {targetBundles.reduce((a, b) => a + b.summary.totalStudents, 0)} students
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      disabled={targetBundles.length === 0 || !hasAnySectionEnabled}
                      className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      Print Gazette
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadGazetteExcel}
                      disabled={targetBundles.length === 0 || !hasAnySectionEnabled}
                      className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#0F5132] bg-emerald-50/60 text-[#0F5132] text-sm font-semibold hover:bg-emerald-100/70 disabled:opacity-50 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Download Excel (.xlsx)
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDownloadGazettePdf()}
                      disabled={targetBundles.length === 0 || !hasAnySectionEnabled || exportingPdf}
                      className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
                    >
                      {exportingPdf ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      {exportingPdf
                        ? exportProgress || 'Exporting Gazette PDF...'
                        : 'Download Complete Gazette (PDF)'}
                    </button>
                  </div>
                </div>
              </div>

              {/* ============================================================= */}
              {/* LIVE GAZETTE DOCUMENT PREVIEW (PRINTABLE VIA .award-print-area) */}
              {/* ============================================================= */}
              {!hasAnySectionEnabled ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
                  Enable at least one section above to preview and download the Gazette.
                </div>
              ) : (
                <div className="space-y-8">
                  {targetBundles.map((bundle, bundleIdx) => (
                    <section
                      key={bundle.exam.id}
                      className={`award-print-area bg-white border rounded-2xl p-5 sm:p-7 space-y-6 ${
                        bundleIdx > 0 ? 'award-page-break' : ''
                      } ${isBw ? 'border-black text-black' : 'border-slate-200 text-slate-900'}`}
                    >
                      {/* Official Gazette Masthead */}
                      <header
                        className={`pb-4 border-b-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          isBw ? 'border-black' : 'border-[#0F5132]'
                        }`}
                      >
                        <div className="flex items-center gap-3.5">
                          <div
                            className={`w-14 h-14 rounded-xl border p-1 bg-white shrink-0 flex items-center justify-center overflow-hidden ${
                              isBw ? 'border-black' : 'border-slate-300'
                            }`}
                          >
                            <img
                              src={settings.logoUrl || DEFAULT_LOGO_URL}
                              alt="School Crest"
                              referrerPolicy="no-referrer"
                              className={`w-full h-full object-contain ${isBw ? 'grayscale' : ''}`}
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO_URL;
                              }}
                            />
                          </div>
                          <div>
                            <p
                              className={`text-[11px] font-bold uppercase tracking-wider ${
                                isBw ? 'text-black' : 'text-[#0F5132]'
                              }`}
                            >
                              Official Examination Gazette · Pass Criteria &ge;{settings.passPercentage}%
                            </p>
                            <h2 className="text-lg sm:text-xl font-bold uppercase tracking-tight">
                              {settings.schoolName}
                            </h2>
                            <p className="text-xs sm:text-sm font-semibold mt-0.5">
                              {bundle.className} (Section {bundle.exam.section}) — {bundle.exam.name} · Session{' '}
                              {bundle.exam.session}
                              {bundle.exam.examDate ? ` · Date: ${bundle.exam.examDate}` : ''}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`text-left sm:text-right text-xs font-mono-num px-3.5 py-2 rounded-xl border ${
                            isBw ? 'border-black bg-neutral-100' : 'border-emerald-200 bg-emerald-50/70'
                          }`}
                        >
                          <div className="text-[10px] uppercase font-sans font-bold text-slate-600">
                            Class Pass Percentage
                          </div>
                          <div
                            className={`text-xl font-bold ${
                              isBw ? 'text-black' : 'text-[#0F5132]'
                            }`}
                          >
                            {bundle.summary.passPercentage.toFixed(1)}%
                          </div>
                        </div>
                      </header>

                      {/* 1. Executive Summary + Roll-No. Notification + Grade Distribution */}
                      {options.includeExecutiveSummary && (
                        <div className="space-y-5">
                          {/* KPI Row */}
                          <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-9 gap-2 text-center">
                            {[
                              { label: 'Enrolled', value: bundle.summary.totalStudents },
                              { label: 'Appeared', value: bundle.summary.appearedStudents },
                              { label: 'Passed', value: bundle.summary.passedStudents },
                              { label: 'Failed', value: bundle.summary.failedStudents },
                              { label: 'Absent', value: bundle.summary.absentStudents },
                              {
                                label: 'Pass %',
                                value: `${bundle.summary.passPercentage.toFixed(1)}%`,
                              },
                              {
                                label: 'Avg %',
                                value: `${bundle.summary.averagePercentage.toFixed(1)}%`,
                              },
                              {
                                label: 'High %',
                                value: `${bundle.summary.highestPercentage.toFixed(1)}%`,
                              },
                              {
                                label: 'Low %',
                                value: `${bundle.lowestAppearedPct.toFixed(1)}%`,
                              },
                            ].map((kpi) => (
                              <div
                                key={kpi.label}
                                className={`rounded-xl border p-2.5 ${
                                  isBw ? 'border-neutral-400 bg-neutral-50' : 'border-slate-200 bg-slate-50/80'
                                }`}
                              >
                                <div className="text-[10px] uppercase font-semibold text-slate-500">
                                  {kpi.label}
                                </div>
                                <div className="text-sm sm:text-base font-bold font-mono-num mt-0.5">
                                  {kpi.value}
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Official Roll-Number Gazette Notification */}
                          <div
                            className={`border rounded-xl overflow-hidden ${
                              isBw ? 'border-black' : 'border-slate-300'
                            }`}
                          >
                            <div
                              className={`px-4 py-2 border-b text-xs font-bold uppercase tracking-wide ${
                                isBw
                                  ? 'bg-neutral-200 border-black text-black'
                                  : 'bg-slate-100 border-slate-300 text-slate-800'
                              }`}
                            >
                              Official Roll-Number Result Notification
                            </div>
                            <div className="divide-y divide-slate-200 text-xs">
                              <div className="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-2">
                                <div className="md:col-span-3 font-bold">
                                  PASSED / PROMOTED ({bundle.passedRollEntries.length})
                                </div>
                                <div className="md:col-span-9 font-mono-num leading-relaxed">
                                  {bundle.passedRollEntries.length > 0
                                    ? bundle.passedRollEntries
                                        .map((e) => `${e.rollNumber} (${e.obtained}/${e.grandTotal}, ${e.grade})`)
                                        .join(',  ')
                                    : 'None'}
                                </div>
                              </div>
                              <div className="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-2">
                                <div className="md:col-span-3 font-bold">
                                  FAILED / NEEDS ATTENTION ({bundle.failedRollEntries.length})
                                </div>
                                <div className="md:col-span-9 font-mono-num leading-relaxed">
                                  {bundle.failedRollEntries.length > 0
                                    ? bundle.failedRollEntries
                                        .map(
                                          (e) =>
                                            `${e.rollNumber} (${e.obtained}/${e.grandTotal}, ${e.percentage.toFixed(0)}%)`
                                        )
                                        .join(',  ')
                                    : 'None'}
                                </div>
                              </div>
                              <div className="p-3.5 grid grid-cols-1 md:grid-cols-12 gap-2">
                                <div className="md:col-span-3 font-bold">
                                  ABSENT ({bundle.absentRollEntries.length})
                                </div>
                                <div className="md:col-span-9 font-mono-num leading-relaxed">
                                  {bundle.absentRollEntries.length > 0
                                    ? bundle.absentRollEntries
                                        .map((e) => `${e.rollNumber} (${e.studentName})`)
                                        .join(',  ')
                                    : 'None'}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Grade Distribution Summary */}
                          <div
                            className={`border rounded-xl overflow-hidden ${
                              isBw ? 'border-black' : 'border-slate-300'
                            }`}
                          >
                            <div
                              className={`px-4 py-2 border-b text-xs font-bold uppercase tracking-wide ${
                                isBw
                                  ? 'bg-neutral-200 border-black text-black'
                                  : 'bg-slate-100 border-slate-300 text-slate-800'
                              }`}
                            >
                              Grade-Wise Distribution Summary
                            </div>
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs text-left">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                                    <th className="py-2 px-3">Grade</th>
                                    <th className="py-2 px-3">Range</th>
                                    <th className="py-2 px-3">Remarks</th>
                                    <th className="py-2 px-3 text-right">Students</th>
                                    <th className="py-2 px-3 w-44">Class Share</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {bundle.gradeDistribution.map((gd) => (
                                    <tr key={gd.grade}>
                                      <td className="py-2 px-3 font-bold">{gd.grade}</td>
                                      <td className="py-2 px-3 font-mono-num text-slate-600">
                                        {gd.criteriaLabel}
                                      </td>
                                      <td className="py-2 px-3 text-slate-700">{gd.remarks}</td>
                                      <td className="py-2 px-3 text-right font-mono-num font-bold">
                                        {gd.count}
                                      </td>
                                      <td className="py-2 px-3">
                                        <div className="flex items-center gap-2">
                                          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                            <svg
                                              viewBox="0 0 100 6"
                                              preserveAspectRatio="none"
                                              className="w-full h-full block"
                                            >
                                              <rect
                                                x="0"
                                                y="0"
                                                width={Math.min(100, Math.max(0, gd.pctOfTotal))}
                                                height="6"
                                                fill={isBw ? '#171717' : '#0F5132'}
                                              />
                                            </svg>
                                          </div>
                                          <span className="font-mono-num w-11 text-right">
                                            {gd.pctOfTotal.toFixed(1)}%
                                          </span>
                                        </div>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 2. Merit Honour Roll (Toppers) */}
                      {options.includeToppers && (
                        <div
                          className={`border rounded-xl overflow-hidden ${
                            isBw ? 'border-black' : 'border-slate-300'
                          }`}
                        >
                          <div
                            className={`px-4 py-2 border-b text-xs font-bold uppercase tracking-wide flex items-center justify-between ${
                              isBw
                                ? 'bg-neutral-200 border-black text-black'
                                : 'bg-emerald-50/70 border-slate-300 text-[#0F5132]'
                            }`}
                          >
                            <span>Merit Honour Roll — Class Position Holders</span>
                            <div className="flex items-center gap-3">
                              {onNavigate && bundle.meritList.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate('certificates')}
                                  className={`no-print inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                                    isBw
                                      ? 'bg-neutral-900 text-white hover:bg-black'
                                      : 'bg-[#0F5132] text-white hover:bg-[#0c4228]'
                                  }`}
                                >
                                  <Award className="w-3 h-3" />
                                  Position Certificates
                                </button>
                              )}
                              <span className="font-mono-num">{bundle.meritList.length} Positions</span>
                            </div>
                          </div>
                          {bundle.meritList.length === 0 ? (
                            <p className="p-4 text-xs text-slate-500">
                              No passing merit positions recorded yet.
                            </p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs text-left">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                                    <th className="py-2 px-3 text-center">Position</th>
                                    <th className="py-2 px-3 text-center">Roll No.</th>
                                    <th className="py-2 px-3">Student Name</th>
                                    <th className="py-2 px-3">Father&apos;s Name</th>
                                    <th className="py-2 px-3 text-right">Marks</th>
                                    <th className="py-2 px-3 text-right">%</th>
                                    <th className="py-2 px-3 text-center">Grade</th>
                                    <th className="no-print py-2 px-3 text-right">Result Card</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {bundle.meritList.map((row) => (
                                    <tr key={row.student.id}>
                                      <td className="py-2 px-3 text-center font-mono-num font-bold">
                                        {formatPosition(row.rank)}
                                      </td>
                                      <td className="py-2 px-3 text-center font-mono-num font-semibold">
                                        {row.student.rollNumber}
                                      </td>
                                      <td className="py-2 px-3 font-semibold">
                                        {row.student.studentName}
                                      </td>
                                      <td className="py-2 px-3 text-slate-600">
                                        {row.student.fatherName}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono-num">
                                        {row.obtainedTotal}/{row.grandTotal}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono-num font-bold">
                                        {row.percentage.toFixed(2)}%
                                      </td>
                                      <td className="py-2 px-3 text-center font-bold">
                                        {row.grade}
                                      </td>
                                      <td className="no-print py-2 px-3 text-right">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onOpenStudentCard(bundle.exam.id, row.student.id)
                                          }
                                          className="text-[#0F5132] font-semibold hover:underline cursor-pointer"
                                        >
                                          Open Card
                                        </button>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 3. Subject-Wise Performance Report */}
                      {options.includeSubjectReport &&
                        bundle.summary.subjectStats.length > 0 && (
                          <div
                            className={`border rounded-xl overflow-hidden ${
                              isBw ? 'border-black' : 'border-slate-300'
                            }`}
                          >
                            <div
                              className={`px-4 py-2 border-b text-xs font-bold uppercase tracking-wide ${
                                isBw
                                  ? 'bg-neutral-200 border-black text-black'
                                  : 'bg-slate-100 border-slate-300 text-slate-800'
                              }`}
                            >
                              Subject-Wise Performance Report
                            </div>
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs text-left">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                                    <th className="py-2 px-3">Subject</th>
                                    <th className="py-2 px-2.5 text-right">Max</th>
                                    <th className="py-2 px-2.5 text-right">App.</th>
                                    <th className="py-2 px-2.5 text-right">AB</th>
                                    <th className="py-2 px-2.5 text-right">Pass</th>
                                    <th className="py-2 px-2.5 text-right">Fail</th>
                                    <th className="py-2 px-2.5 text-right">Avg</th>
                                    <th className="py-2 px-2.5 text-right">High</th>
                                    <th className="py-2 px-2.5 text-right">Low</th>
                                    <th className="py-2 px-3 w-36">Pass Rate</th>
                                    <th className="py-2 px-3">Subject Topper(s)</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {bundle.summary.subjectStats.map((st) => {
                                    const tops = bundle.subjectTopScorers[st.subjectId] || [];
                                    return (
                                      <tr key={st.subjectId}>
                                        <td className="py-2 px-3 font-semibold">{st.subjectName}</td>
                                        <td className="py-2 px-2.5 text-right font-mono-num">
                                          {st.totalMax}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-mono-num">
                                          {st.appearedCount}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-mono-num">
                                          {st.absentCount}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-mono-num font-semibold">
                                          {st.passCount}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-mono-num">
                                          {st.failCount}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-mono-num font-semibold">
                                          {st.averageMarks.toFixed(1)}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-mono-num font-bold">
                                          {st.highestMarks}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-mono-num">
                                          {st.lowestMarks}
                                        </td>
                                        <td className="py-2 px-3">
                                          <div className="flex items-center gap-2">
                                            <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                              <svg
                                                viewBox="0 0 100 6"
                                                preserveAspectRatio="none"
                                                className="w-full h-full block"
                                              >
                                                <rect
                                                  x="0"
                                                  y="0"
                                                  width={Math.min(
                                                    100,
                                                    Math.max(0, st.passPercentage)
                                                  )}
                                                  height="6"
                                                  fill={isBw ? '#171717' : '#0F5132'}
                                                />
                                              </svg>
                                            </div>
                                            <span className="font-mono-num font-semibold w-10 text-right">
                                              {st.passPercentage.toFixed(0)}%
                                            </span>
                                          </div>
                                        </td>
                                        <td className="py-2 px-3 text-slate-700">
                                          {tops.length > 0
                                            ? tops
                                                .slice(0, 2)
                                                .map((t) => `${t.studentName} (${t.marks})`)
                                                .join(', ')
                                            : '—'}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                      {/* 4. Class-Wise Award List */}
                      {options.includeCombinedAwardList && (
                        <GazetteAwardTable
                          title="Class-Wise Award List"
                          exam={bundle.exam}
                          className={bundle.className}
                          rows={bundle.combinedRows}
                          isBw={isBw}
                        />
                      )}

                      {/* 6. Student-Wise Weak Subjects & Official Remarks Dossier */}
                      {options.includeStudentRemarks && bundle.combinedRows.length > 0 && (
                        <div
                          className={`border rounded-xl overflow-hidden ${
                            isBw ? 'border-black' : 'border-slate-300'
                          }`}
                        >
                          <div
                            className={`px-4 py-2 border-b text-xs font-bold uppercase tracking-wide ${
                              isBw
                                ? 'bg-neutral-200 border-black text-black'
                                : 'bg-slate-100 border-slate-300 text-slate-800'
                            }`}
                          >
                            Student-Wise Result Dossier &amp; Weak Subjects (&lt;{settings.passPercentage}%)
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                                  <th className="py-2 px-2.5 text-center">Sr.</th>
                                  <th className="py-2 px-2.5 text-center">Roll</th>
                                  <th className="py-2 px-3">Student Name</th>
                                  <th className="py-2 px-3">Father&apos;s Name</th>
                                  <th className="py-2 px-2.5 text-right">Marks</th>
                                  <th className="py-2 px-2.5 text-right">%</th>
                                  <th className="py-2 px-2.5 text-center">Grade</th>
                                  <th className="py-2 px-2.5 text-center">Status</th>
                                  <th className="py-2 px-3">Weak / Absent Subjects &amp; Remarks</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {bundle.combinedRows.map((row, idx) => {
                                  const weak = bundle.studentWeakSubjects[row.student.id] || [];
                                  return (
                                    <tr key={row.student.id}>
                                      <td className="py-2 px-2.5 text-center font-mono-num text-slate-500">
                                        {idx + 1}
                                      </td>
                                      <td className="py-2 px-2.5 text-center font-mono-num font-bold">
                                        {row.student.rollNumber}
                                      </td>
                                      <td className="py-2 px-3 font-semibold">
                                        {row.student.studentName}
                                      </td>
                                      <td className="py-2 px-3 text-slate-600">
                                        {row.student.fatherName}
                                      </td>
                                      <td className="py-2 px-2.5 text-right font-mono-num">
                                        {row.status === 'Absent'
                                          ? `AB/${row.grandTotal}`
                                          : `${row.obtainedTotal}/${row.grandTotal}`}
                                      </td>
                                      <td className="py-2 px-2.5 text-right font-mono-num">
                                        {row.status === 'Absent'
                                          ? '0.0%'
                                          : `${row.percentage.toFixed(1)}%`}
                                      </td>
                                      <td className="py-2 px-2.5 text-center font-bold">
                                        {row.grade}
                                      </td>
                                      <td
                                        className={`py-2 px-2.5 text-center font-bold ${
                                          isBw
                                            ? 'text-black'
                                            : row.status === 'Fail'
                                              ? 'text-red-700'
                                              : row.status === 'Absent'
                                                ? 'text-amber-700'
                                                : 'text-[#0F5132]'
                                        }`}
                                      >
                                        {row.status}
                                      </td>
                                      <td className="py-2 px-3 text-slate-700">
                                        {weak.length > 0 ? weak.join(', ') : row.remarks}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* 7. Individual Subject-Wise Award Lists Preview */}
                      {options.includeSubjectAwardLists &&
                        bundle.exam.subjects.length > 0 &&
                        bundle.orderedStudents.length > 0 && (
                          <div className="space-y-4">
                            <div className="text-xs font-bold uppercase tracking-wide text-slate-700 flex items-center gap-2">
                              <BookOpen className="w-4 h-4" />
                              Individual Subject-Wise Award Lists ({bundle.exam.subjects.length} Subjects)
                            </div>
                            <div className="grid grid-cols-1 gap-4">
                              {bundle.exam.subjects.map((sub) => {
                                const subMax =
                                  (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
                                if (subMax <= 0) return null;
                                const p1Sheet = markSheetMap.get(
                                  buildMarkSheetId(bundle.exam.id, sub.subjectId, 1)
                                );
                                const p2Sheet = markSheetMap.get(
                                  buildMarkSheetId(bundle.exam.id, sub.subjectId, 2)
                                );

                                return (
                                  <div
                                    key={sub.subjectId}
                                    className={`border rounded-xl overflow-hidden ${
                                      isBw ? 'border-black' : 'border-slate-300'
                                    }`}
                                  >
                                    <div
                                      className={`px-4 py-2 border-b text-xs font-bold flex items-center justify-between ${
                                        isBw
                                          ? 'bg-neutral-200 border-black text-black'
                                          : 'bg-slate-100 border-slate-300 text-slate-900'
                                      }`}
                                    >
                                      <span>
                                        Subject Award List: {sub.subjectName}
                                      </span>
                                      <span className="font-mono-num">Max Marks: {subMax}</span>
                                    </div>
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-xs text-left">
                                        <thead>
                                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                                            <th className="py-1.5 px-2.5 text-center">Sr.</th>
                                            <th className="py-1.5 px-2.5 text-center">Roll No.</th>
                                            <th className="py-1.5 px-3">Student Name</th>
                                            <th className="py-1.5 px-3">Father&apos;s Name</th>
                                            <th className="py-1.5 px-2 text-center font-mono-num">
                                              Obtained (/{subMax})
                                            </th>
                                            <th className="py-1.5 px-2 text-center">%</th>
                                            <th className="py-1.5 px-2.5 text-center">Result</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {bundle.orderedStudents.map((stu, idx) => {
                                            const e1 = p1Sheet?.entries?.[stu.id];
                                            const e2 = p2Sheet?.entries?.[stu.id];
                                            const hasLegacySplit =
                                              sub.paper1MaxMarks > 0 && sub.paper2MaxMarks > 0;
                                            const isAb = hasLegacySplit
                                              ? Boolean(e1?.absent) && Boolean(e2?.absent)
                                              : sub.paper1MaxMarks > 0
                                                ? Boolean(e1?.absent)
                                                : Boolean(e2?.absent);
                                            const v1 =
                                              e1 && !e1.absent && typeof e1.obtained === 'number'
                                                ? e1.obtained
                                                : 0;
                                            const v2 =
                                              e2 && !e2.absent && typeof e2.obtained === 'number'
                                                ? e2.obtained
                                                : 0;
                                            const tot = isAb ? 0 : v1 + v2;
                                            const pct = subMax > 0 && !isAb ? (tot / subMax) * 100 : 0;
                                            const res = isAb
                                              ? 'Absent'
                                              : pct >= settings.passPercentage
                                                ? 'Pass'
                                                : 'Fail';
                                            return (
                                              <tr key={stu.id}>
                                                <td className="py-1.5 px-2.5 text-center font-mono-num text-slate-500">
                                                  {idx + 1}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-center font-mono-num font-bold">
                                                  {stu.rollNumber}
                                                </td>
                                                <td className="py-1.5 px-3 font-semibold">
                                                  {stu.studentName}
                                                </td>
                                                <td className="py-1.5 px-3 text-slate-600">
                                                  {stu.fatherName}
                                                </td>
                                                <td className="py-1.5 px-2 text-center font-mono-num font-bold">
                                                  {isAb ? 'A' : tot}
                                                </td>
                                                <td className="py-1.5 px-2 text-center font-mono-num">
                                                  {isAb ? '0.0%' : `${pct.toFixed(1)}%`}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-center font-bold">
                                                  {res}
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                      {/* Official Gazette Signatures Footer */}
                      {(() => {
                        const incharge = getClassInchargeInfo(
                          settings,
                          bundle.exam.classId,
                          bundle.exam.section
                        );
                        return (
                          <footer className="pt-5 border-t border-slate-300 grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs font-semibold text-slate-700 items-end text-center">
                            <div>
                              {incharge.signatureUrl ? (
                                <img
                                  src={incharge.signatureUrl}
                                  alt="Class Incharge Signature"
                                  className={`h-8 mx-auto object-contain mb-1 ${
                                    isBw ? 'grayscale contrast-150' : ''
                                  }`}
                                />
                              ) : (
                                <div className="h-6" />
                              )}
                              <div className="border-t border-slate-400 pt-1">
                                {incharge.name
                                  ? `Class Incharge (${incharge.name})`
                                  : 'Class Incharge Signature'}
                              </div>
                            </div>
                            <div>
                              {settings.examInchargeSignature ? (
                                <img
                                  src={settings.examInchargeSignature}
                                  alt="Exam In-Charge Signature"
                                  className={`h-8 mx-auto object-contain mb-1 ${
                                    isBw ? 'grayscale contrast-150' : ''
                                  }`}
                                />
                              ) : (
                                <div className="h-6" />
                              )}
                              <div className="border-t border-slate-400 pt-1">
                                {settings.examInchargeName
                                  ? `Exam In-Charge (${settings.examInchargeName})`
                                  : 'Exam In-Charge Signature'}
                              </div>
                            </div>
                            <div>
                              {settings.headTeacherSignature ? (
                                <img
                                  src={settings.headTeacherSignature}
                                  alt="Head Teacher Signature"
                                  className={`h-8 mx-auto object-contain mb-1 ${
                                    isBw ? 'grayscale contrast-150' : ''
                                  }`}
                                />
                              ) : (
                                <div className="h-6" />
                              )}
                              <div className="border-t border-slate-400 pt-1">
                                {settings.headTeacherName
                                  ? `Head Teacher (${settings.headTeacherName})`
                                  : 'Head Teacher Signature'}
                              </div>
                            </div>
                          </footer>
                        );
                      })()}
                    </section>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: GRADE DISTRIBUTION HEATMAP ACROSS CLASSES                    */}
      {/* =================================================================== */}
      {activeTab === 'heatmap' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Class-Wise Grade Distribution Heatmap
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Compare grade counts across every class and section to immediately identify learning gaps and pass performance.
              </p>
            </div>
            <select
              value={heatmapExamFilter}
              onChange={(e) => setHeatmapExamFilter(e.target.value)}
              className="px-3.5 py-2.5 min-h-[42px] rounded-xl border border-slate-300 bg-white text-sm"
            >
              <option value="all">All Examinations ({allSummaries.length})</option>
              {uniqueExamNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          {heatmapSummaries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">
              No examination records available yet.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                      <th className="py-3 px-4">Class / Section</th>
                      <th className="py-3 px-3">Examination</th>
                      <th className="py-3 px-3 text-center">Students</th>
                      {heatmapGrades.map((g) => (
                        <th key={g} className="py-3 px-3 text-center font-bold">
                          {g}
                        </th>
                      ))}
                      <th className="py-3 px-3 text-right">Pass %</th>
                      <th className="py-3 px-4 text-right">Avg %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {heatmapSummaries.map((cs) => (
                      <tr key={cs.exam.id} className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-4 font-bold text-slate-900">
                          {cs.className} (Sec {cs.exam.section})
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{cs.exam.name}</td>
                        <td className="py-2.5 px-3 text-center font-mono-num font-semibold">
                          {cs.totalStudents}
                        </td>
                        {heatmapGrades.map((g) => {
                          const count =
                            g === 'AB'
                              ? cs.absentStudents
                              : cs.rows.filter((r) => r.status !== 'Absent' && r.grade === g).length;
                          const pct =
                            cs.totalStudents > 0 ? Math.round((count / cs.totalStudents) * 100) : 0;
                          return (
                            <td
                              key={g}
                              className={`py-2.5 px-2.5 text-center font-mono-num border-x border-white ${getHeatmapCellClass(
                                count,
                                cs.totalStudents,
                                g
                              )}`}
                            >
                              <div>{count}</div>
                              <div className="text-[10px] opacity-80">{pct}%</div>
                            </td>
                          );
                        })}
                        <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#0F5132]">
                          {cs.passPercentage.toFixed(1)}%
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-slate-700">
                          {cs.averagePercentage.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: SUBJECT-WISE PERFORMANCE REPORT & CHART                      */}
      {/* =================================================================== */}
      {activeTab === 'subjects' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Select Examination
            </label>
            <select
              value={activeSubjectSummary?.exam.id || ''}
              onChange={(e) => setSubjectTabExamId(e.target.value)}
              className="w-full max-w-md px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
            >
              {sortedExaminations.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} — {classMap.get(ex.classId) || 'Class'} (Sec {ex.section})
                </option>
              ))}
            </select>
          </div>

          {!activeSubjectSummary ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">
              No examination data available yet.
            </div>
          ) : (
            <div className="space-y-4">
              {subjectChartData.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900">
                      Subject Marks Comparison — {activeSubjectSummary.className} (Sec{' '}
                      {activeSubjectSummary.exam.section})
                    </h2>
                    <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-[#2563EB]" />
                        Average
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-[#0F5132]" />
                        Highest
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded-xs bg-[#D97706]" />
                        Lowest
                      </span>
                    </div>
                  </div>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={subjectChartData} barCategoryGap="20%" barGap={4}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                        <Tooltip />
                        <Bar dataKey="Average" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={22} />
                        <Bar dataKey="Highest" fill="#0F5132" radius={[4, 4, 0, 0]} maxBarSize={22} />
                        <Bar dataKey="Lowest" fill="#D97706" radius={[4, 4, 0, 0]} maxBarSize={22} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h2 className="text-base font-bold text-slate-900">
                    Subject-Wise Performance — {activeSubjectSummary.exam.name} (
                    {activeSubjectSummary.className} - Sec {activeSubjectSummary.exam.section})
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Subject</th>
                        <th className="py-3 px-3 text-right">Max Marks</th>
                        <th className="py-3 px-3 text-right">Appeared</th>
                        <th className="py-3 px-3 text-right">Absent</th>
                        <th className="py-3 px-3 text-right">Average</th>
                        <th className="py-3 px-3 text-right">Highest</th>
                        <th className="py-3 px-3 text-right">Lowest</th>
                        <th className="py-3 px-4 w-44">Pass Rate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeSubjectSummary.subjectStats.map((st) => (
                        <tr key={st.subjectId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-semibold text-slate-900">{st.subjectName}</td>
                          <td className="py-3 px-3 text-right font-mono-num">{st.totalMax}</td>
                          <td className="py-3 px-3 text-right font-mono-num">{st.appearedCount}</td>
                          <td className="py-3 px-3 text-right font-mono-num text-amber-700">
                            {st.absentCount}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-num font-semibold text-slate-900">
                            {st.averageMarks.toFixed(1)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-num text-[#0F5132] font-semibold">
                            {st.highestMarks}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-num text-slate-600">
                            {st.lowestMarks}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                <svg
                                  viewBox="0 0 100 6"
                                  preserveAspectRatio="none"
                                  className="w-full h-full block"
                                >
                                  <rect
                                    x="0"
                                    y="0"
                                    width={Math.min(100, Math.max(0, st.passPercentage))}
                                    height="6"
                                    fill="#0F5132"
                                  />
                                </svg>
                              </div>
                              <span className="font-mono-num text-xs font-semibold text-slate-800 w-12 text-right">
                                {st.passPercentage.toFixed(0)}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: STUDENT SEARCH & CLASS TOPPERS                               */}
      {/* =================================================================== */}
      {activeTab === 'search-toppers' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search Roll No., Student Name, Father's Name..."
                  className="w-full pl-10 pr-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="all">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                {matchedStudents.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">No students found.</p>
                ) : (
                  matchedStudents.map((stu) => {
                    const active = stu.id === inspectedStudentId;
                    return (
                      <button
                        key={stu.id}
                        type="button"
                        onClick={() => setInspectedStudentId(stu.id)}
                        className={`w-full text-left py-3 px-3 rounded-xl transition-colors cursor-pointer ${
                          active ? 'bg-emerald-50 text-[#0F5132]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {stu.studentName}
                          </span>
                          <span className="text-xs font-mono-num text-slate-500">
                            Roll #{stu.rollNumber}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          S/O {stu.fatherName} · {classMap.get(stu.classId) || 'Class'} ({stu.section})
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5">
              {!inspectedStudent ? (
                <div className="py-16 text-center">
                  <UserCheck className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-900">
                    Select a student from the left list
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Inspect their complete subject-wise results across every examination and open their printable A4 Result Card.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="pb-4 border-b border-slate-200">
                    <p className="text-xs text-[#0F5132] font-semibold">
                      {classMap.get(inspectedStudent.classId)} · Section {inspectedStudent.section} ·
                      Roll #{inspectedStudent.rollNumber}
                    </p>
                    <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                      {inspectedStudent.studentName}
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Father&apos;s Name: {inspectedStudent.fatherName}
                      {inspectedStudent.admissionNumber
                        ? ` · Admission No: ${inspectedStudent.admissionNumber}`
                        : ''}
                    </p>
                  </div>

                  {studentExamHistory.length === 0 ? (
                    <p className="text-sm text-slate-600 py-6">
                      No examinations recorded yet for {classMap.get(inspectedStudent.classId)} — Section{' '}
                      {inspectedStudent.section}.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {studentExamHistory.map(({ exam, row, totalInClass }) => (
                        <div
                          key={exam.id}
                          className="border border-slate-200 rounded-xl p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">{exam.name}</h3>
                              <p className="text-xs text-slate-500">
                                Session {exam.session} · Position:{' '}
                                <strong className="font-mono-num text-slate-800">
                                  {row.rank > 0 ? `${formatPosition(row.rank)} / ${totalInClass}` : '—'}
                                </strong>
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenStudentCard(exam.id, inspectedStudent.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-[#0F5132] text-white text-xs font-medium hover:bg-[#0c4228] cursor-pointer"
                            >
                              <IdCard className="w-3.5 h-3.5" />
                              Open Result Card
                            </button>
                          </div>

                          <div className="grid grid-cols-4 gap-2 text-center bg-slate-50 rounded-lg p-2.5 text-xs">
                            <div>
                              <div className="text-slate-500">Obtained</div>
                              <div className="font-mono-num font-bold text-slate-900">
                                {row.obtainedTotal}/{row.grandTotal}
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-500">Percentage</div>
                              <div className="font-mono-num font-bold text-[#0F5132]">
                                {row.percentage.toFixed(2)}%
                              </div>
                            </div>
                            <div>
                              <div className="text-slate-500">Grade</div>
                              <div className="font-bold text-slate-900">{row.grade}</div>
                            </div>
                            <div>
                              <div className="text-slate-500">Status</div>
                              <div
                                className={`font-bold ${
                                  row.status === 'Fail' ? 'text-red-700' : 'text-[#0F5132]'
                                }`}
                              >
                                {row.status}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                            {row.orderedSubjects.map((sub) => (
                              <div
                                key={sub.subjectId}
                                className="flex items-center justify-between border border-slate-100 rounded-lg px-2.5 py-1.5"
                              >
                                <span className="text-slate-700 truncate mr-2">{sub.subjectName}</span>
                                <span className="font-mono-num font-semibold text-slate-900 shrink-0">
                                  {sub.isFullyAbsent ? 'A' : `${sub.totalObtained}/${sub.totalMax}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Class Toppers Grid */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-[#0F5132]" />
                <h2 className="text-base font-bold text-slate-900">Class Toppers Across Examinations</h2>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('certificates')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
                >
                  <Award className="w-3.5 h-3.5" />
                  Print Position Certificates (1st / 2nd / 3rd)
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {allSummaries.length === 0 ? (
                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">
                  No examination results yet.
                </div>
              ) : (
                allSummaries.map((cs) => (
                  <div
                    key={cs.exam.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
                  >
                    <div>
                      <p className="text-xs text-slate-500">
                        {cs.exam.name} · Session {cs.exam.session}
                      </p>
                      <h3 className="text-base font-bold text-slate-900">
                        {cs.className} — Section {cs.exam.section} Toppers
                      </h3>
                    </div>
                    {cs.toppers.length === 0 ? (
                      <p className="text-xs text-slate-500">No marks entered yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {cs.toppers.map((row) => (
                          <div
                            key={row.student.id}
                            className="py-2.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <span className="font-mono-num font-bold text-[#0F5132] mr-2">
                                {formatPosition(row.rank)}
                              </span>
                              <span className="font-semibold text-slate-900">
                                {row.student.studentName}
                              </span>
                              <span className="text-slate-500 ml-1.5">
                                (Roll #{row.student.rollNumber})
                              </span>
                            </div>
                            <div className="flex items-center gap-3 font-mono-num">
                              <span className="text-slate-600">
                                {row.obtainedTotal}/{row.grandTotal}
                              </span>
                              <span className="font-bold text-slate-900">
                                {row.percentage.toFixed(1)}%
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenStudentCard(cs.exam.id, row.student.id)}
                                className="text-[#0F5132] font-sans font-semibold hover:underline cursor-pointer"
                              >
                                Card
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
