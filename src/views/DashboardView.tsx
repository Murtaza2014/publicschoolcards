import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  GraduationCap,
  IdCard,
  Loader2,
  NotebookText,
  PenLine,
  PieChart,
  ScrollText,
  Settings,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { AUTHOR_CREDIT, DEFAULT_LOGO_URL, type Examination, type NavTab } from '../types/school';
import { computeClassSummary } from '../utils/calculations';

interface Props {
  onNavigate: (tab: NavTab) => void;
}

function getTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === 'object') {
    const obj = value as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      try {
        return obj.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

export const DashboardView: React.FC<Props> = ({ onNavigate }) => {
  const {
    settings,
    classes,
    students,
    subjects,
    examinations,
    markSheets,
    siteUserStats,
    isAdmin,
    seedStarterSchoolData,
    showToast,
  } = useSchool();
  const [seeding, setSeeding] = useState(false);

  const handleSeedStarter = async () => {
    setSeeding(true);
    try {
      await seedStarterSchoolData(12);
      showToast('Loaded starter classes (Class 6 & 7), subjects, 48 students, and sample Midterm marks.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load starter school data', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const menuCards: {
    id: NavTab;
    num: string;
    title: string;
    desc: string;
    meta: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'classes',
      num: '01',
      title: 'Classes',
      desc: 'Create classes, configure sections, and track class strength',
      meta: `${classes.length} classes`,
      icon: GraduationCap,
    },
    {
      id: 'students',
      num: '02',
      title: 'Students',
      desc: 'Bulk Excel/CSV import (500+ students) and permanent registry',
      meta: `${students.length} registered`,
      icon: Users,
    },
    {
      id: 'subjects',
      num: '03',
      title: 'Subjects',
      desc: 'Class-wise subjects with total marks configuration',
      meta: `${subjects.length} subjects`,
      icon: BookOpen,
    },
    {
      id: 'marks',
      num: '04',
      title: 'Marks Entry',
      desc: 'Enter student marks for every subject with auto-save',
      meta: `${markSheets.length} sheets saved`,
      icon: PenLine,
    },
    {
      id: 'award-list',
      num: '05',
      title: 'Class-Wise Award List',
      desc: 'Auto-calculated totals, percentages, grades, ranks, PDF & Excel',
      meta: 'Auto-calculated',
      icon: FileSpreadsheet,
    },
    {
      id: 'award-list-empty',
      num: '06',
      title: 'Award List Empty',
      desc: 'Auto subject-wise blank A4 portrait registers per class with student names',
      meta: 'Portrait register',
      icon: NotebookText,
    },
    {
      id: 'school-result',
      num: '07',
      title: 'School-Wide Result',
      desc: 'Consolidated pass/fail summary and toppers across all classes',
      meta: 'All classes',
      icon: Building2,
    },
    {
      id: 'result-cards',
      num: '08',
      title: 'Student Result Card',
      desc: 'Exact A4 portrait layout with two complete cards per page',
      meta: '2 cards / A4',
      icon: IdCard,
    },
    {
      id: 'certificates',
      num: '09',
      title: 'Performance Certificates',
      desc: 'Printable 1st, 2nd & 3rd position certificates for each class (PDF & A4)',
      meta: '1st / 2nd / 3rd',
      icon: Award,
    },
    {
      id: 'gazette',
      num: '10',
      title: 'Gazette',
      desc: 'Download class-wise complete gazettes with award lists, merit rolls, reports & heatmaps',
      meta: 'Complete PDF & Excel',
      icon: ScrollText,
    },
    {
      id: 'site-users',
      num: '11',
      title: 'Site Users Report',
      desc: 'Live report of total registered users, active users & monthly signups for all users',
      meta: `${siteUserStats?.totalUsers ?? 1} users · ${siteUserStats?.activeTodayCount ?? 1} today`,
      icon: BarChart3,
    },
    {
      id: 'settings',
      num: '12',
      title: 'Settings',
      desc: 'Grading criteria, school branding, roles, and database backup',
      meta: `${settings.gradingScale.length} grade tiers`,
      icon: Settings,
    },
  ];

  const workflowSteps = [
    { label: 'Add Classes', done: classes.length > 0, tab: 'classes' as NavTab },
    { label: 'Upload Students', done: students.length > 0, tab: 'students' as NavTab },
    { label: 'Add Class Subjects', done: subjects.length > 0, tab: 'subjects' as NavTab },
    { label: 'Enter Marks', done: markSheets.length > 0, tab: 'marks' as NavTab },
    { label: 'Award List & A4 Cards', done: markSheets.length > 0, tab: 'result-cards' as NavTab },
  ];

  // Automatically identify the latest examination group with recorded marks and calculate school-wide pass/fail analysis
  const latestResultAnalysis = useMemo(() => {
    if (examinations.length === 0) return null;

    // Group examinations by exam name so all classes sitting the latest school exam are consolidated together
    const groups = new Map<
      string,
      {
        examName: string;
        exams: Examination[];
        latestMarkTime: number;
        latestExamTime: number;
        markedSheetsCount: number;
      }
    >();

    for (const exam of examinations) {
      const normalizedName = exam.name.trim() || 'Examination';
      const examSheets = markSheets.filter(
        (ms) =>
          ms.examId === exam.id &&
          (ms.enteredCount > 0 || Object.keys(ms.entries || {}).length > 0)
      );

      let examLatestMarkTs = 0;
      for (const sheet of examSheets) {
        const ts = Math.max(getTimestampMs(sheet.updatedAt), getTimestampMs(sheet.createdAt));
        if (ts > examLatestMarkTs) examLatestMarkTs = ts;
      }

      const examOwnTs = Math.max(
        getTimestampMs(exam.examDate),
        getTimestampMs(exam.updatedAt),
        getTimestampMs(exam.createdAt)
      );

      const existing = groups.get(normalizedName);
      if (existing) {
        existing.exams.push(exam);
        existing.latestMarkTime = Math.max(existing.latestMarkTime, examLatestMarkTs);
        existing.latestExamTime = Math.max(existing.latestExamTime, examOwnTs);
        existing.markedSheetsCount += examSheets.length;
      } else {
        groups.set(normalizedName, {
          examName: normalizedName,
          exams: [exam],
          latestMarkTime: examLatestMarkTs,
          latestExamTime: examOwnTs,
          markedSheetsCount: examSheets.length,
        });
      }
    }

    const allGroups = Array.from(groups.values());
    const markedGroups = allGroups.filter((g) => g.markedSheetsCount > 0);
    const candidateGroups = markedGroups.length > 0 ? markedGroups : allGroups;

    candidateGroups.sort((a, b) => {
      if (b.latestMarkTime !== a.latestMarkTime) return b.latestMarkTime - a.latestMarkTime;
      if (b.latestExamTime !== a.latestExamTime) return b.latestExamTime - a.latestExamTime;
      return b.markedSheetsCount - a.markedSheetsCount;
    });

    const latestGroup = candidateGroups[0];
    if (!latestGroup) return null;

    const classSummaries = latestGroup.exams.map((exam) =>
      computeClassSummary({
        exam,
        classes,
        students,
        markSheets,
        gradingScale: settings.gradingScale,
        passPercentage: settings.passPercentage,
      })
    );

    const totalStudents = classSummaries.reduce((acc, cs) => acc + cs.totalStudents, 0);
    const appeared = classSummaries.reduce((acc, cs) => acc + cs.appearedStudents, 0);
    const passed = classSummaries.reduce((acc, cs) => acc + cs.passedStudents, 0);
    const failed = classSummaries.reduce((acc, cs) => acc + cs.failedStudents, 0);
    const absent = classSummaries.reduce((acc, cs) => acc + cs.absentStudents, 0);

    const passPct = appeared > 0 ? Math.round((passed / appeared) * 1000) / 10 : 0;
    const failPct = appeared > 0 ? Math.round((failed / appeared) * 1000) / 10 : 0;

    const allAppearedRows = classSummaries.flatMap((cs) =>
      cs.rows.filter((r) => r.status !== 'Absent')
    );
    const averagePct =
      allAppearedRows.length > 0
        ? Math.round(
            (allAppearedRows.reduce((acc, r) => acc + r.percentage, 0) / allAppearedRows.length) *
              10
          ) / 10
        : 0;

    const sessionLabel = latestGroup.exams[0]?.session || settings.defaultSession;

    return {
      examName: latestGroup.examName,
      session: sessionLabel,
      hasMarks: latestGroup.markedSheetsCount > 0,
      markedSheetsCount: latestGroup.markedSheetsCount,
      classesCount: latestGroup.exams.length,
      totalStudents,
      appeared,
      passed,
      failed,
      absent,
      passPct,
      failPct,
      averagePct,
      classSummaries,
    };
  }, [examinations, markSheets, classes, students, settings.gradingScale, settings.passPercentage, settings.defaultSession]);

  return (
    <div className="space-y-6">
      {/* Institutional Banner */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl border border-slate-200 bg-white overflow-hidden shrink-0 flex items-center justify-center p-1">
              <img
                src={settings.logoUrl || DEFAULT_LOGO_URL}
                alt={`${settings.schoolName} Crest`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO_URL;
                }}
              />
            </div>
            <div>
              <p className="text-xs font-medium text-[#0F5132]">
                Academic Session {settings.defaultSession} · {isAdmin ? 'Administrator Access' : 'Authorized Teacher Access'}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5 leading-snug">
                {settings.schoolName}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                School Award List &amp; Result Card Manager — Class-Wise Assessment System
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => onNavigate('marks')}
              className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Enter Marks
            </button>
            <button
              onClick={() => onNavigate('result-cards')}
              className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Print A4 Cards
            </button>
          </div>
        </div>

        {/* Empty-state Starter Helper */}
        {classes.length === 0 && isAdmin && (
          <div className="mt-5 pt-5 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">Ready to set up your school records</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Start fresh by creating your classes below, or populate Classes 6 &amp; 7 with sample students and Midterm marks to test Award Lists and 2-per-A4 Result Cards immediately.
              </p>
            </div>
            <button
              onClick={handleSeedStarter}
              disabled={seeding}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#0F5132] text-[#0F5132] bg-emerald-50/50 hover:bg-emerald-50 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              {seeding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {seeding ? 'Populating...' : 'Load Starter Classes & Marks'}
            </button>
          </div>
        )}
      </section>

      {/* Live School KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Total Classes</p>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num mt-1">
            {classes.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {classes.reduce((acc, c) => acc + c.sections.length, 0)} sections configured
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Registered Students</p>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num mt-1">
            {students.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Permanent database records</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Subjects Configured</p>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num mt-1">
            {subjects.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Across {classes.length} class{classes.length === 1 ? '' : 'es'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <p className="text-xs text-slate-500">Subject Mark Sheets</p>
          <p className="text-2xl sm:text-3xl font-bold text-[#0F5132] font-mono-num mt-1">
            {markSheets.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Cloud &amp; offline synced</p>
        </div>
      </section>

      {/* School-Wide Result Analysis Summary Card (Latest Examination Marks) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/70 text-[#0F5132] flex items-center justify-center shrink-0">
              <PieChart className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Result Analysis</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {latestResultAnalysis && latestResultAnalysis.hasMarks ? (
                  <>
                    Latest Examination:{' '}
                    <strong className="text-slate-800">{latestResultAnalysis.examName}</strong> ·
                    Session {latestResultAnalysis.session} · {latestResultAnalysis.classesCount}{' '}
                    {latestResultAnalysis.classesCount === 1 ? 'class' : 'classes'} · Pass criteria{' '}
                    <span className="font-mono-num">&ge;{settings.passPercentage}%</span>
                  </>
                ) : (
                  'Automatic school-wide pass/fail percentage from the latest examination marks'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              onNavigate(
                latestResultAnalysis && latestResultAnalysis.hasMarks ? 'school-result' : 'marks'
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
          >
            {latestResultAnalysis && latestResultAnalysis.hasMarks
              ? 'Full School Result'
              : 'Enter Exam Marks'}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {!latestResultAnalysis || !latestResultAnalysis.hasMarks || latestResultAnalysis.appeared === 0 ? (
          <div className="py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                No examination marks recorded yet
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Once marks are entered for an examination, school-wide Pass % and Fail % will calculate here automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  examinations.length > 0
                    ? 'marks'
                    : classes.length === 0
                      ? 'classes'
                      : 'subjects'
                )
              }
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {examinations.length > 0
                ? 'Open Marks Entry'
                : classes.length === 0
                  ? 'Add Classes'
                  : 'Add Subjects'}
            </button>
          </div>
        ) : (
          <div className="pt-4 space-y-4">
            {/* Pass / Fail Headline Percentages + Key Counts */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-emerald-900">Pass Percentage</span>
                  <CheckCircle2 className="w-4 h-4 text-[#0F5132]" />
                </div>
                <p className="text-2xl sm:text-3xl font-bold font-mono-num text-[#0F5132] mt-1">
                  {latestResultAnalysis.passPct.toFixed(1)}%
                </p>
                <p className="text-xs text-emerald-800/80 font-mono-num mt-0.5">
                  {latestResultAnalysis.passed} of {latestResultAnalysis.appeared} appeared
                </p>
              </div>

              <div className="rounded-xl border border-red-200 bg-red-50/50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-red-900">Fail Percentage</span>
                  <XCircle className="w-4 h-4 text-red-600" />
                </div>
                <p className="text-2xl sm:text-3xl font-bold font-mono-num text-red-700 mt-1">
                  {latestResultAnalysis.failPct.toFixed(1)}%
                </p>
                <p className="text-xs text-red-800/80 font-mono-num mt-0.5">
                  {latestResultAnalysis.failed} student{latestResultAnalysis.failed === 1 ? '' : 's'} below {settings.passPercentage}%
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <span className="text-xs font-medium text-slate-600">School Average</span>
                <p className="text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 mt-1">
                  {latestResultAnalysis.averagePct.toFixed(1)}%
                </p>
                <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                  {latestResultAnalysis.markedSheetsCount} mark sheet{latestResultAnalysis.markedSheetsCount === 1 ? '' : 's'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <span className="text-xs font-medium text-slate-600">Attendance</span>
                <p className="text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 mt-1">
                  {latestResultAnalysis.appeared}
                  <span className="text-sm font-normal text-slate-500">
                    /{latestResultAnalysis.totalStudents}
                  </span>
                </p>
                <p className="text-xs text-slate-500 font-mono-num mt-0.5">
                  {latestResultAnalysis.absent} absent
                </p>
              </div>
            </div>

            {/* Split Pass vs Fail Progress Bar */}
            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-[#0F5132] font-mono-num">
                  Pass {latestResultAnalysis.passPct.toFixed(1)}% ({latestResultAnalysis.passed})
                </span>
                <span className="text-red-700 font-mono-num">
                  Fail {latestResultAnalysis.failPct.toFixed(1)}% ({latestResultAnalysis.failed})
                </span>
              </div>
              <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden">
                <svg
                  viewBox="0 0 100 6"
                  preserveAspectRatio="none"
                  className="w-full h-full block"
                  role="img"
                  aria-label={`Pass ${latestResultAnalysis.passPct.toFixed(1)}%, Fail ${latestResultAnalysis.failPct.toFixed(1)}%`}
                >
                  <rect
                    x="0"
                    y="0"
                    width={Math.min(100, Math.max(0, latestResultAnalysis.passPct))}
                    height="6"
                    fill="#0F5132"
                  />
                  <rect
                    x={Math.min(100, Math.max(0, latestResultAnalysis.passPct))}
                    y="0"
                    width={Math.min(
                      100 - Math.min(100, Math.max(0, latestResultAnalysis.passPct)),
                      Math.max(0, latestResultAnalysis.failPct)
                    )}
                    height="6"
                    fill="#DC2626"
                  />
                </svg>
              </div>
            </div>

            {/* Class-Wise Compact Breakdown for Latest Exam */}
            {latestResultAnalysis.classSummaries.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-600 mb-2">
                  Class-Wise Breakdown ({latestResultAnalysis.examName})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {latestResultAnalysis.classSummaries.map((cs) => {
                    const clsFailPct =
                      cs.appearedStudents > 0
                        ? Math.round((cs.failedStudents / cs.appearedStudents) * 1000) / 10
                        : 0;
                    return (
                      <div
                        key={cs.exam.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {cs.className} (Sec {cs.exam.section})
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono-num">
                            {cs.passedStudents} Pass · {cs.failedStudents} Fail
                            {cs.absentStudents > 0 ? ` · ${cs.absentStudents} AB` : ''}
                          </p>
                        </div>
                        <div className="text-right font-mono-num shrink-0">
                          <p className="font-bold text-[#0F5132]">{cs.passPercentage.toFixed(1)}%</p>
                          <p className="text-[11px] text-red-700">{clsFailPct.toFixed(1)}% fail</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Recommended Result Workflow */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-3.5">
          <h2 className="text-sm font-bold text-slate-900">Result Generation Workflow</h2>
          <span className="text-xs text-slate-500 font-mono-num">
            {workflowSteps.filter((w) => w.done).length} / {workflowSteps.length} ready
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {workflowSteps.map((step, i) => (
            <button
              key={step.label}
              onClick={() => onNavigate(step.tab)}
              className={`text-left p-3 rounded-xl border transition-colors min-h-[64px] cursor-pointer ${
                step.done
                  ? 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50'
                  : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/70'
              }`}
            >
              <div className="text-xs font-mono-num text-slate-500">
                Step {i + 1} · {step.done ? 'Ready' : 'Pending'}
              </div>
              <div className="text-xs sm:text-sm font-semibold text-slate-900 mt-1">
                {step.label}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* All 12 Dashboard Modules */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-slate-900">School Management Modules</h2>
          <span className="text-xs text-slate-500">12 modules</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {menuCards.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className="group text-left bg-white border border-slate-200 hover:border-[#0F5132] rounded-2xl p-5 transition-colors flex flex-col justify-between min-h-[124px] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 font-mono-num">
                      {item.num} · {item.meta}
                    </p>
                    <h3 className="text-base font-bold text-slate-900 group-hover:text-[#0F5132] transition-colors mt-1">
                      {item.title}
                    </h3>
                  </div>
                  <div className="w-10 h-10 rounded-xl bg-slate-100 group-hover:bg-emerald-50 text-slate-700 group-hover:text-[#0F5132] flex items-center justify-center shrink-0 transition-colors">
                    <Icon className="w-5 h-5" />
                  </div>
                </div>
                <p className="text-xs sm:text-sm text-slate-600 mt-2.5 leading-relaxed">
                  {item.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quick Assessment Shortcut if Classes/Subjects Exist */}
      {examinations.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900">Active Class Assessments</h2>
            <button
              onClick={() => onNavigate('award-list')}
              className="text-xs font-medium text-[#0F5132] hover:underline cursor-pointer"
            >
              Open Award Lists
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {examinations.slice(0, 5).map((ex) => {
              const cls = classes.find((c) => c.id === ex.classId);
              const stuCount = students.filter(
                (s) => s.classId === ex.classId && s.section === ex.section
              ).length;
              return (
                <div
                  key={ex.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {ex.name} — {cls?.name || 'Class'} ({ex.section})
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Session {ex.session} · {ex.subjects.length} subjects · {stuCount} students ·{' '}
                      {ex.status === 'locked' ? 'Locked' : 'Active'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => onNavigate('marks')}
                      className="px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Marks Entry
                    </button>
                    <button
                      onClick={() => onNavigate('award-list')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg bg-[#0F5132] text-white hover:bg-[#0c4228] cursor-pointer whitespace-nowrap"
                    >
                      <Award className="w-3.5 h-3.5" />
                      Award List
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Institutional Attribution Footer */}
      <footer className="text-center text-xs font-medium text-slate-500 py-2">
        {AUTHOR_CREDIT}
      </footer>
    </div>
  );
};
