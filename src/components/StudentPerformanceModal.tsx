import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Edit3,
  IdCard,
  TrendingDown,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  type Examination,
  type MarkSheet,
  type SchoolSettings,
  type Student,
} from '../types/school';
import { computeAwardList, formatPosition } from '../utils/calculations';

export interface StudentExamHistoryPoint {
  examId: string;
  examName: string;
  shortLabel: string;
  examDate: string;
  session: string;
  obtainedTotal: number;
  grandTotal: number;
  percentage: number | null;
  displayPercentage: number;
  grade: string;
  rank: number;
  isAbsent: boolean;
  belowPass: boolean;
  shortfall: number;
  subjects: {
    subjectId: string;
    subjectName: string;
    shortName: string;
    obtained: number;
    max: number;
    percentage: number;
    isAbsent: boolean;
    belowPass: boolean;
  }[];
}

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof (val as { seconds?: number }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  return 0;
}

function parseDateTimestamp(dateStr: string | undefined): number {
  if (!dateStr) return 0;
  const parsed = Date.parse(dateStr);
  return Number.isFinite(parsed) ? parsed : 0;
}

function shortenLabel(text: string, maxLen = 16): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

export function buildStudentExamHistory(params: {
  student: Student;
  examinations: Examination[];
  markSheets: MarkSheet[];
  students: Student[];
  settings: SchoolSettings;
  passMark: number;
}): StudentExamHistoryPoint[] {
  const { student, examinations, markSheets, students, settings, passMark } = params;
  if (examinations.length === 0 || markSheets.length === 0) return [];

  // Map exams that have at least one markSheet entry for this student (even if student moved sections later)
  const examsWithStudentEntries = new Set<string>();
  const latestSheetTsByExam = new Map<string, number>();

  for (const ms of markSheets) {
    const ts = toMillis(ms.updatedAt) || toMillis(ms.createdAt);
    const prev = latestSheetTsByExam.get(ms.examId) || 0;
    if (ts > prev) latestSheetTsByExam.set(ms.examId, ts);

    const entry = ms.entries?.[student.id];
    if (entry && (entry.absent || typeof entry.obtained === 'number')) {
      examsWithStudentEntries.add(ms.examId);
    }
  }

  // Chronological order: oldest -> newest so the trend reads naturally left-to-right
  const relevantExams = examinations
    .filter(
      (exam) =>
        examsWithStudentEntries.has(exam.id) ||
        (exam.classId === student.classId &&
          exam.section === student.section &&
          latestSheetTsByExam.has(exam.id))
    )
    .sort((a, b) => {
      const dateA = parseDateTimestamp(a.examDate);
      const dateB = parseDateTimestamp(b.examDate);
      if (dateA !== dateB) return dateA - dateB;
      const createdDiff =
        (toMillis(a.createdAt) || toMillis(a.updatedAt)) -
        (toMillis(b.createdAt) || toMillis(b.updatedAt));
      if (createdDiff !== 0) return createdDiff;
      return (latestSheetTsByExam.get(a.id) || 0) - (latestSheetTsByExam.get(b.id) || 0);
    });

  const history: StudentExamHistoryPoint[] = [];

  for (const exam of relevantExams) {
    // Ensure student is included in award calculation even if they changed class/section after the exam
    const matchesClassSec = student.classId === exam.classId && student.section === exam.section;
    const examStudentPool = matchesClassSec
      ? students
      : [
          ...students.filter((s) => s.id !== student.id),
          { ...student, classId: exam.classId, section: exam.section },
        ];

    const rows = computeAwardList({
      exam,
      students: examStudentPool,
      markSheets,
      gradingScale: settings.gradingScale,
      passPercentage: passMark,
      sortBy: 'rank',
    });

    const row = rows.find((r) => r.student.id === student.id);
    if (!row) continue;

    const hasAnyRecordedMark = row.orderedSubjects.some((sub) => sub.hasAnyMark);
    if (!hasAnyRecordedMark) continue;

    const isAbsent = row.status === 'Absent';
    const belowPass = !isAbsent && row.grandTotal > 0 && row.percentage < passMark;
    const shortfall = belowPass ? Math.round((passMark - row.percentage) * 10) / 10 : 0;

    const subjects = row.orderedSubjects
      .filter((sub) => sub.totalMax > 0)
      .map((sub) => {
        const subPct =
          sub.isFullyAbsent || !sub.hasAnyMark
            ? 0
            : Math.round((sub.totalObtained / sub.totalMax) * 1000) / 10;
        return {
          subjectId: sub.subjectId,
          subjectName: sub.subjectName,
          shortName: shortenLabel(sub.subjectName, 12),
          obtained: sub.totalObtained,
          max: sub.totalMax,
          percentage: subPct,
          isAbsent: sub.isFullyAbsent,
          belowPass: !sub.isFullyAbsent && sub.hasAnyMark && subPct < passMark,
        };
      });

    history.push({
      examId: exam.id,
      examName: exam.name,
      shortLabel: shortenLabel(exam.name, 16),
      examDate: exam.examDate || '',
      session: exam.session,
      obtainedTotal: row.obtainedTotal,
      grandTotal: row.grandTotal,
      percentage: isAbsent ? null : row.percentage,
      displayPercentage: isAbsent ? 0 : row.percentage,
      grade: row.grade,
      rank: row.rank,
      isAbsent,
      belowPass,
      shortfall,
      subjects,
    });
  }

  return history;
}

interface CompactSparklineProps {
  history: StudentExamHistoryPoint[];
  passMark: number;
  onExpand?: () => void;
}

export const StudentHistoryMiniChart: React.FC<CompactSparklineProps> = ({
  history,
  passMark,
  onExpand,
}) => {
  const appeared = history.filter((h) => !h.isAbsent);
  if (appeared.length === 0) return null;

  return (
    <div className="pt-2 border-t border-black/10 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold opacity-90">
          Exam Performance History ({history.length} exam{history.length === 1 ? '' : 's'})
        </span>
        {onExpand && (
          <button
            type="button"
            onClick={onExpand}
            className="font-semibold underline hover:opacity-80 cursor-pointer"
          >
            Full Chart &amp; Ledger →
          </button>
        )}
      </div>
      <div className="h-32 w-full bg-white/90 rounded-lg border border-slate-200/80 px-1.5 pt-2 pb-1">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={appeared} margin={{ top: 6, right: 10, left: -24, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis
              dataKey="shortLabel"
              tick={{ fontSize: 10, fill: '#64748b' }}
              tickLine={false}
              axisLine={{ stroke: '#cbd5e1' }}
            />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 50, 100]}
              tick={{ fontSize: 10, fill: '#64748b' }}
              tickLine={false}
              axisLine={false}
              unit="%"
            />
            <Tooltip
              formatter={(value) => [`${Number(value).toFixed(1)}%`, 'Percentage']}
              labelFormatter={(_label, payload) =>
                (payload?.[0]?.payload as StudentExamHistoryPoint | undefined)?.examName || ''
              }
              contentStyle={{
                fontSize: '11px',
                borderRadius: '10px',
                border: '1px solid #e2e8f0',
                boxShadow: '0 4px 12px rgba(15,23,42,0.08)',
              }}
            />
            <ReferenceLine
              y={passMark}
              stroke="#b91c1c"
              strokeDasharray="4 4"
              strokeWidth={1.25}
            />
            <Area
              type="monotone"
              dataKey="percentage"
              fill="#0F5132"
              fillOpacity={0.1}
              stroke="none"
            />
            <Line
              type="monotone"
              dataKey="percentage"
              stroke="#0F5132"
              strokeWidth={2}
              dot={(dotProps) => {
                const { cx, cy, payload } = dotProps as {
                  cx?: number;
                  cy?: number;
                  payload?: StudentExamHistoryPoint;
                };
                if (typeof cx !== 'number' || typeof cy !== 'number') return <g />;
                const fail = Boolean(payload?.belowPass);
                return (
                  <circle
                    key={payload?.examId || `${cx}-${cy}`}
                    cx={cx}
                    cy={cy}
                    r={3.5}
                    fill={fail ? '#b91c1c' : '#0F5132'}
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                );
              }}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

interface StudentPerformanceModalProps {
  student: Student;
  className: string;
  examinations: Examination[];
  markSheets: MarkSheet[];
  students: Student[];
  settings: SchoolSettings;
  passMark: number;
  onClose: () => void;
  onOpenResultCard?: (examId: string, studentId: string) => void;
  onEditStudent?: (student: Student) => void;
  isAdmin?: boolean;
}

export const StudentPerformanceModal: React.FC<StudentPerformanceModalProps> = ({
  student,
  className,
  examinations,
  markSheets,
  students,
  settings,
  passMark,
  onClose,
  onOpenResultCard,
  onEditStudent,
  isAdmin = false,
}) => {
  const [chartTab, setChartTab] = useState<'trend' | 'subjects'>('trend');

  const history = useMemo(
    () =>
      buildStudentExamHistory({
        student,
        examinations,
        markSheets,
        students,
        settings,
        passMark,
      }),
    [student, examinations, markSheets, students, settings, passMark]
  );

  const [selectedSubjectExamId, setSelectedSubjectExamId] = useState<string>('');

  useEffect(() => {
    if (history.length === 0) {
      setSelectedSubjectExamId('');
      return;
    }
    if (!selectedSubjectExamId || !history.some((h) => h.examId === selectedSubjectExamId)) {
      setSelectedSubjectExamId(history[history.length - 1].examId);
    }
  }, [history, selectedSubjectExamId]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const appearedHistory = useMemo(() => history.filter((h) => !h.isAbsent), [history]);
  const latestExam = history.length > 0 ? history[history.length - 1] : null;
  const latestAppeared =
    appearedHistory.length > 0 ? appearedHistory[appearedHistory.length - 1] : null;
  const previousAppeared =
    appearedHistory.length > 1 ? appearedHistory[appearedHistory.length - 2] : null;

  const averagePct = useMemo(() => {
    if (appearedHistory.length === 0) return null;
    const sum = appearedHistory.reduce((acc, h) => acc + (h.percentage ?? 0), 0);
    return Math.round((sum / appearedHistory.length) * 10) / 10;
  }, [appearedHistory]);

  const bestExam = useMemo(() => {
    if (appearedHistory.length === 0) return null;
    return appearedHistory.reduce((best, cur) =>
      (cur.percentage ?? 0) > (best.percentage ?? 0) ? cur : best
    );
  }, [appearedHistory]);

  const trendDelta = useMemo(() => {
    if (!latestAppeared || !previousAppeared) return null;
    return Math.round(((latestAppeared.percentage ?? 0) - (previousAppeared.percentage ?? 0)) * 10) / 10;
  }, [latestAppeared, previousAppeared]);

  const activeSubjectExam = useMemo(
    () => history.find((h) => h.examId === selectedSubjectExamId) || latestExam,
    [history, selectedSubjectExamId, latestExam]
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Student Identity Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 bg-slate-50/70">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-14 h-16 rounded-xl border border-slate-300 bg-white overflow-hidden shrink-0 flex items-center justify-center">
              {student.photoUrl ? (
                <img
                  src={student.photoUrl}
                  alt={student.studentName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-6 h-6 text-slate-300" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
                  {student.studentName}
                </h2>
                {latestExam && !latestExam.isAbsent && (
                  latestExam.belowPass ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      Needs intervention
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5132]">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      Above {passMark}% pass mark
                    </span>
                  )
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                S/D of <span className="font-medium text-slate-800">{student.fatherName}</span>
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 font-mono-num tabular-nums">
                <span>
                  Roll <strong className="text-slate-900">#{student.rollNumber}</strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-sans">
                  {className} · Section {student.section}
                </span>
                {student.admissionNumber && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>Adm: {student.admissionNumber}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isAdmin && onEditStudent && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditStudent(student);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Edit Profile</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200/70 cursor-pointer"
              aria-label="Close student profile"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {history.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-10 text-center space-y-2">
              <BarChart3 className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-base font-bold text-slate-900">
                No Examination Performance Recorded Yet
              </p>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Once marks are entered for {student.studentName} in Marks Entry or Marks by Award List, their historical performance chart and examination ledger will appear here automatically.
              </p>
            </div>
          ) : (
            <>
              {/* Clean Hairline KPI Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Latest Score
                  </div>
                  <div
                    className={`mt-1 text-xl font-bold font-mono-num tabular-nums ${
                      latestExam?.belowPass
                        ? 'text-red-700'
                        : latestExam?.isAbsent
                          ? 'text-amber-800'
                          : 'text-[#0F5132]'
                    }`}
                  >
                    {latestExam?.isAbsent
                      ? 'Absent'
                      : `${(latestExam?.percentage ?? 0).toFixed(1)}%`}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5 font-mono-num tabular-nums">
                    {latestExam?.isAbsent
                      ? latestExam.examName
                      : `${latestExam?.obtainedTotal}/${latestExam?.grandTotal} · ${latestExam?.examName}`}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Historical Average
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono-num tabular-nums text-slate-900">
                    {averagePct !== null ? `${averagePct.toFixed(1)}%` : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono-num tabular-nums">
                    Across {history.length} examination{history.length === 1 ? '' : 's'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Best Result
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono-num tabular-nums text-slate-900">
                    {bestExam ? `${(bestExam.percentage ?? 0).toFixed(1)}%` : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {bestExam ? `${bestExam.examName} (Grade ${bestExam.grade})` : 'No appeared exams'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Trend vs Previous
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    {trendDelta === null ? (
                      <span className="text-xl font-bold font-mono-num text-slate-400">—</span>
                    ) : trendDelta >= 0 ? (
                      <>
                        <TrendingUp className="w-5 h-5 text-[#0F5132] shrink-0" />
                        <span className="text-xl font-bold font-mono-num tabular-nums text-[#0F5132]">
                          +{trendDelta.toFixed(1)}%
                        </span>
                      </>
                    ) : (
                      <>
                        <TrendingDown className="w-5 h-5 text-red-700 shrink-0" />
                        <span className="text-xl font-bold font-mono-num tabular-nums text-red-700">
                          {trendDelta.toFixed(1)}%
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {previousAppeared ? `vs ${previousAppeared.examName}` : 'First recorded exam'}
                  </div>
                </div>
              </div>

              {/* Recharts Performance Visualization Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      {chartTab === 'trend'
                        ? 'Historical Examination Performance'
                        : 'Subject-Wise Score Breakdown'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {chartTab === 'trend'
                        ? `Percentage trajectory across examinations compared against the ${passMark}% pass mark threshold.`
                        : `Individual subject percentages for ${activeSubjectExam?.examName || 'selected exam'} vs the ${passMark}% pass threshold.`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      role="tablist"
                      aria-label="Performance chart view"
                      className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={chartTab === 'trend'}
                        onClick={() => setChartTab('trend')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          chartTab === 'trend'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Exam Trend
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={chartTab === 'subjects'}
                        onClick={() => setChartTab('subjects')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          chartTab === 'subjects'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        By Subject
                      </button>
                    </div>

                    {chartTab === 'subjects' && history.length > 1 && (
                      <select
                        value={selectedSubjectExamId}
                        onChange={(e) => setSelectedSubjectExamId(e.target.value)}
                        className="px-3 py-1.5 min-h-[34px] rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800"
                        aria-label="Select examination for subject breakdown"
                      >
                        {[...history].reverse().map((h) => (
                          <option key={h.examId} value={h.examId}>
                            {h.examName} ({h.session})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                {/* Chart Canvas */}
                {chartTab === 'trend' ? (
                  appearedHistory.length === 0 ? (
                    <div className="h-60 flex items-center justify-center text-xs text-slate-500">
                      Student was marked Absent in all recorded examinations.
                    </div>
                  ) : (
                    <div className="h-68 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={appearedHistory}
                          margin={{ top: 16, right: 20, left: -12, bottom: 8 }}
                        >
                          <defs>
                            <linearGradient id="studentPerfFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#0F5132" stopOpacity={0.22} />
                              <stop offset="95%" stopColor="#0F5132" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis
                            dataKey="shortLabel"
                            tick={{ fontSize: 11, fill: '#475569' }}
                            tickLine={false}
                            axisLine={{ stroke: '#cbd5e1' }}
                            dy={6}
                          />
                          <YAxis
                            domain={[0, 100]}
                            ticks={[0, 20, 40, 60, 80, 100]}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            tickLine={false}
                            axisLine={false}
                            unit="%"
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const item = payload[0].payload as StudentExamHistoryPoint;
                              return (
                                <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-lg text-xs space-y-1">
                                  <div className="font-bold text-slate-900">{item.examName}</div>
                                  <div className="text-[11px] text-slate-500">
                                    {item.session}
                                    {item.examDate ? ` · ${item.examDate}` : ''}
                                  </div>
                                  <div className="pt-1 border-t border-slate-100 flex items-baseline justify-between gap-4 font-mono-num tabular-nums">
                                    <span
                                      className={`text-sm font-bold ${
                                        item.belowPass ? 'text-red-700' : 'text-[#0F5132]'
                                      }`}
                                    >
                                      {(item.percentage ?? 0).toFixed(1)}%
                                    </span>
                                    <span className="text-slate-700">
                                      {item.obtainedTotal}/{item.grandTotal}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-600 flex items-center justify-between gap-3">
                                    <span>
                                      Grade <strong>{item.grade}</strong> · Rank{' '}
                                      <strong>{formatPosition(item.rank)}</strong>
                                    </span>
                                    <span
                                      className={
                                        item.belowPass
                                          ? 'font-semibold text-red-700'
                                          : 'font-semibold text-[#0F5132]'
                                      }
                                    >
                                      {item.belowPass
                                        ? `−${item.shortfall.toFixed(1)}% below pass`
                                        : 'Pass'}
                                    </span>
                                  </div>
                                </div>
                              );
                            }}
                          />
                          <ReferenceLine
                            y={passMark}
                            stroke="#b91c1c"
                            strokeDasharray="5 4"
                            strokeWidth={1.5}
                            label={{
                              value: `Pass ${passMark}%`,
                              position: 'insideTopRight',
                              fill: '#b91c1c',
                              fontSize: 11,
                              fontWeight: 600,
                            }}
                          />
                          {appearedHistory.length === 1 ? (
                            <Bar
                              dataKey="percentage"
                              maxBarSize={64}
                              radius={[8, 8, 0, 0]}
                            >
                              {appearedHistory.map((entry) => (
                                <Cell
                                  key={entry.examId}
                                  fill={entry.belowPass ? '#b91c1c' : '#0F5132'}
                                />
                              ))}
                            </Bar>
                          ) : (
                            <>
                              <Area
                                type="monotone"
                                dataKey="percentage"
                                fill="url(#studentPerfFill)"
                                stroke="none"
                              />
                              <Line
                                type="monotone"
                                dataKey="percentage"
                                stroke="#0F5132"
                                strokeWidth={2.5}
                                dot={(dotProps) => {
                                  const { cx, cy, payload } = dotProps as {
                                    cx?: number;
                                    cy?: number;
                                    payload?: StudentExamHistoryPoint;
                                  };
                                  if (typeof cx !== 'number' || typeof cy !== 'number') return <g />;
                                  const fail = Boolean(payload?.belowPass);
                                  return (
                                    <circle
                                      key={payload?.examId || `${cx}-${cy}`}
                                      cx={cx}
                                      cy={cy}
                                      r={5}
                                      fill={fail ? '#b91c1c' : '#0F5132'}
                                      stroke="#ffffff"
                                      strokeWidth={2}
                                    />
                                  );
                                }}
                                activeDot={{ r: 7, strokeWidth: 2, stroke: '#ffffff' }}
                              />
                            </>
                          )}
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  )
                ) : !activeSubjectExam || activeSubjectExam.subjects.length === 0 ? (
                  <div className="h-60 flex items-center justify-center text-xs text-slate-500">
                    No subject marks available for this examination.
                  </div>
                ) : (
                  <div className="h-68 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={activeSubjectExam.subjects}
                        margin={{ top: 16, right: 20, left: -12, bottom: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis
                          dataKey="shortName"
                          tick={{ fontSize: 11, fill: '#475569' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                          dy={6}
                        />
                        <YAxis
                          domain={[0, 100]}
                          ticks={[0, 20, 40, 60, 80, 100]}
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={false}
                          unit="%"
                        />
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const sub = payload[0]
                              .payload as StudentExamHistoryPoint['subjects'][number];
                            return (
                              <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-lg text-xs space-y-1">
                                <div className="font-bold text-slate-900">{sub.subjectName}</div>
                                <div className="font-mono-num tabular-nums flex items-baseline justify-between gap-4">
                                  <span
                                    className={`text-sm font-bold ${
                                      sub.isAbsent
                                        ? 'text-amber-800'
                                        : sub.belowPass
                                          ? 'text-red-700'
                                          : 'text-[#0F5132]'
                                    }`}
                                  >
                                    {sub.isAbsent ? 'Absent' : `${sub.percentage.toFixed(1)}%`}
                                  </span>
                                  <span className="text-slate-700">
                                    {sub.isAbsent ? `0/${sub.max}` : `${sub.obtained}/${sub.max}`}
                                  </span>
                                </div>
                              </div>
                            );
                          }}
                        />
                        <ReferenceLine
                          y={passMark}
                          stroke="#b91c1c"
                          strokeDasharray="5 4"
                          strokeWidth={1.5}
                          label={{
                            value: `Pass ${passMark}%`,
                            position: 'insideTopRight',
                            fill: '#b91c1c',
                            fontSize: 11,
                            fontWeight: 600,
                          }}
                        />
                        <Bar dataKey="percentage" maxBarSize={48} radius={[6, 6, 0, 0]}>
                          {activeSubjectExam.subjects.map((sub) => (
                            <Cell
                              key={sub.subjectId}
                              fill={
                                sub.isAbsent
                                  ? '#d97706'
                                  : sub.belowPass
                                    ? '#b91c1c'
                                    : '#0F5132'
                              }
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {/* Legend Strip */}
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0F5132]" />
                    Pass ({passMark}%+)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-700" />
                    Below Pass Mark (&lt; {passMark}%)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 border-t-2 border-dashed border-red-700" />
                    Pass Mark Threshold ({passMark}%)
                  </span>
                </div>
              </div>

              {/* Examination History Ledger */}
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                    Examination History Ledger
                  </h3>
                  <span className="text-[11px] text-slate-500 font-mono-num tabular-nums">
                    {history.length} exam{history.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Examination</th>
                        <th className="py-2.5 px-3">Date / Session</th>
                        <th className="py-2.5 px-3 text-right">Marks</th>
                        <th className="py-2.5 px-3 text-right">Percentage</th>
                        <th className="py-2.5 px-3 text-center">Grade</th>
                        <th className="py-2.5 px-3 text-center">Position</th>
                        <th className="py-2.5 px-3">Standing</th>
                        {onOpenResultCard && <th className="py-2.5 px-4 text-right">Card</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[...history].reverse().map((row) => (
                        <tr
                          key={row.examId}
                          className={row.belowPass ? 'bg-red-50/55' : 'hover:bg-slate-50/60'}
                        >
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {row.examName}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 font-mono-num tabular-nums whitespace-nowrap">
                            {row.examDate ? `${row.examDate} · ` : ''}
                            {row.session}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-slate-800 whitespace-nowrap">
                            {row.isAbsent ? '—' : `${row.obtainedTotal}/${row.grandTotal}`}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono-num tabular-nums font-bold whitespace-nowrap ${
                              row.isAbsent
                                ? 'text-amber-800'
                                : row.belowPass
                                  ? 'text-red-700'
                                  : 'text-[#0F5132]'
                            }`}
                          >
                            {row.isAbsent ? 'Absent' : `${(row.percentage ?? 0).toFixed(1)}%`}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono-num font-semibold text-slate-800">
                            {row.grade}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono-num text-slate-700">
                            {row.isAbsent ? '—' : formatPosition(row.rank)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {row.isAbsent ? (
                              <span className="font-semibold text-amber-800">Absent</span>
                            ) : row.belowPass ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                Below pass (−{row.shortfall.toFixed(1)}%)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-[#0F5132]">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Pass
                              </span>
                            )}
                          </td>
                          {onOpenResultCard && (
                            <td className="py-2.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenResultCard(row.examId, student.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                              >
                                <IdCard className="w-3.5 h-3.5 text-[#0F5132]" />
                                Result Card
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
