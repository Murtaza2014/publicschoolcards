import React, { useEffect, useMemo } from 'react';
import { BarChart3, BookOpen, PenLine } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  type Examination,
  type GradeRule,
  type MarkSheet,
  type NavTab,
  type Student,
} from '../types/school';
import {
  computeAwardList,
  getActiveSubjectsForScope,
} from '../utils/calculations';

interface Props {
  classId: string;
  className: string;
  examinations: Examination[];
  markSheets: MarkSheet[];
  students: Student[];
  gradingScale: GradeRule[];
  passPercentage: number;
  selectedExamId: string;
  onSelectExamId: (examId: string) => void;
  highlightedSubjectId?: string;
  onNavigate?: (tab: NavTab) => void;
}

interface SubjectChartDatum {
  subjectId: string;
  subjectName: string;
  shortName: string;
  maxMarks: number;
  appearedCount: number;
  absentCount: number;
  pendingCount: number;
  averageMarks: number;
  highestMarks: number;
  lowestMarks: number;
  averagePct: number;
  hasMarks: boolean;
}

function shortenSubjectName(name: string, maxLen = 14): string {
  const clean = name.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: SubjectChartDatum }>;
}

const SubjectChartTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload;
  if (!datum) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-lg text-xs min-w-[210px] space-y-2">
      <div className="border-b border-slate-100 pb-1.5">
        <p className="font-bold text-slate-900 text-sm leading-snug">{datum.subjectName}</p>
        <p className="text-[11px] text-slate-500 font-mono-num tabular-nums mt-0.5">
          Max Marks: {datum.maxMarks} · {datum.appearedCount} graded
          {datum.absentCount > 0 ? ` · ${datum.absentCount} absent` : ''}
          {datum.pendingCount > 0 ? ` · ${datum.pendingCount} pending` : ''}
        </p>
      </div>

      {!datum.hasMarks ? (
        <p className="text-[11px] text-slate-500">No marks recorded yet for this subject.</p>
      ) : (
        <div className="space-y-1.5 font-mono-num tabular-nums">
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 font-sans text-slate-700 font-medium">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB] shrink-0" />
              Average Marks
            </span>
            <span className="font-bold text-[#2563EB]">
              {datum.averageMarks.toFixed(1)}/{datum.maxMarks}{' '}
              <span className="text-[10px] font-normal text-slate-500">
                ({datum.averagePct.toFixed(1)}%)
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 font-sans text-slate-700 font-medium">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#0F5132] shrink-0" />
              Highest Marks
            </span>
            <span className="font-bold text-[#0F5132]">
              {datum.highestMarks}/{datum.maxMarks}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 font-sans text-slate-700 font-medium">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706] shrink-0" />
              Lowest Marks
            </span>
            <span className="font-bold text-[#B45309]">
              {datum.lowestMarks}/{datum.maxMarks}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export const SubjectPerformanceChart: React.FC<Props> = ({
  classId,
  className,
  examinations,
  markSheets,
  students,
  gradingScale,
  passPercentage,
  selectedExamId,
  onSelectExamId,
  highlightedSubjectId,
  onNavigate,
}) => {
  const classExams = useMemo(() => {
    return examinations
      .filter((ex) => ex.classId === classId)
      .sort((a, b) => {
        const cmpSec = a.section.localeCompare(b.section, undefined, { numeric: true });
        if (cmpSec !== 0) return cmpSec;
        const cmpDate = (b.examDate || '').localeCompare(a.examDate || '');
        if (cmpDate !== 0) return cmpDate;
        return a.name.localeCompare(b.name);
      });
  }, [examinations, classId]);

  const activeExam = useMemo(() => {
    if (classExams.length === 0) return null;
    return classExams.find((ex) => ex.id === selectedExamId) || classExams[0];
  }, [classExams, selectedExamId]);

  // Keep parent exam selection synced with an exam that belongs to the active class
  useEffect(() => {
    if (classExams.length === 0) return;
    if (!classExams.some((ex) => ex.id === selectedExamId)) {
      // Prefer an exam that already has recorded marksheets
      const examIdsWithMarks = new Set(markSheets.map((ms) => ms.examId));
      const preferred = classExams.find((ex) => examIdsWithMarks.has(ex.id)) || classExams[0];
      onSelectExamId(preferred.id);
    }
  }, [classExams, selectedExamId, markSheets, onSelectExamId]);

  const { chartData, totalStudentsInSection, hasAnyRecordedMarks, yAxisMax } = useMemo(() => {
    if (!activeExam) {
      return {
        chartData: [] as SubjectChartDatum[],
        totalStudentsInSection: 0,
        hasAnyRecordedMarks: false,
        yAxisMax: 100,
      };
    }

    const scopedSubjects = getActiveSubjectsForScope(activeExam, 'combined');
    const rows = computeAwardList({
      exam: activeExam,
      students,
      markSheets,
      gradingScale,
      passPercentage,
      sortBy: 'roll',
      paperFilter: 'combined',
    });

    const data: SubjectChartDatum[] = scopedSubjects.map((sub) => {
      const maxMarks = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);

      let appearedCount = 0;
      let absentCount = 0;
      let sum = 0;
      let highest = 0;
      let lowest = maxMarks;

      for (const row of rows) {
        const m = row.subjects[sub.subjectId];
        if (!m) continue;
        if (m.isFullyAbsent) {
          absentCount++;
          continue;
        }
        if (!m.hasAnyMark) continue;

        appearedCount++;
        sum += m.totalObtained;
        if (m.totalObtained > highest) highest = m.totalObtained;
        if (m.totalObtained < lowest) lowest = m.totalObtained;
      }

      const pendingCount = Math.max(0, rows.length - appearedCount - absentCount);
      const averageMarks = appearedCount > 0 ? Math.round((sum / appearedCount) * 100) / 100 : 0;
      const highestMarks = appearedCount > 0 ? Math.round(highest * 100) / 100 : 0;
      const lowestMarks = appearedCount > 0 ? Math.round(lowest * 100) / 100 : 0;
      const averagePct =
        appearedCount > 0 && maxMarks > 0
          ? Math.round((averageMarks / maxMarks) * 1000) / 10
          : 0;

      return {
        subjectId: sub.subjectId,
        subjectName: sub.subjectName,
        shortName: shortenSubjectName(sub.subjectName, 14),
        maxMarks,
        appearedCount,
        absentCount,
        pendingCount,
        averageMarks,
        highestMarks,
        lowestMarks,
        averagePct,
        hasMarks: appearedCount > 0,
      };
    });

    const anyMarks = data.some((d) => d.hasMarks);
    const maxVal = data.reduce(
      (acc, d) => Math.max(acc, d.maxMarks, d.highestMarks),
      10
    );

    return {
      chartData: data,
      totalStudentsInSection: rows.length,
      hasAnyRecordedMarks: anyMarks,
      yAxisMax: maxVal,
    };
  }, [activeExam, students, markSheets, gradingScale, passPercentage]);

  const gradedSubjects = useMemo(
    () => chartData.filter((d) => d.hasMarks),
    [chartData]
  );

  const summaryStats = useMemo(() => {
    if (gradedSubjects.length === 0) {
      return {
        topSubject: null as SubjectChartDatum | null,
        overallPeak: 0,
        overallFloor: 0,
        overallAvgPct: 0,
      };
    }
    let topSubject = gradedSubjects[0];
    let overallPeak = gradedSubjects[0].highestMarks;
    let overallFloor = gradedSubjects[0].lowestMarks;
    let pctSum = 0;

    for (const item of gradedSubjects) {
      if (item.averagePct > topSubject.averagePct) topSubject = item;
      if (item.highestMarks > overallPeak) overallPeak = item.highestMarks;
      if (item.lowestMarks < overallFloor) overallFloor = item.lowestMarks;
      pctSum += item.averagePct;
    }

    return {
      topSubject,
      overallPeak,
      overallFloor,
      overallAvgPct: Math.round((pctSum / gradedSubjects.length) * 10) / 10,
    };
  }, [gradedSubjects]);

  return (
    <section
      aria-label="Subject Marks Visualization"
      className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Subject Marks Distribution (Average, Highest &amp; Lowest)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>{className}</span>
            {activeExam && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {activeExam.name} (Sec {activeExam.section})
                </span>
                <span aria-hidden="true">·</span>
                <span>Session {activeExam.session}</span>
              </>
            )}
          </p>
        </div>

        {classExams.length > 0 && activeExam && (
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Select section for subject marks chart"
              value={activeExam.id}
              onChange={(e) => onSelectExamId(e.target.value)}
              className="px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132] max-w-xs"
            >
              {classExams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} — Sec {ex.section} ({ex.session})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Body States */}
      {classExams.length === 0 ? (
        <div className="p-10 text-center space-y-2.5">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-900">
            No subjects configured for {className} yet
          </p>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Add subjects for {className} above to compare average, highest, and lowest marks across its subjects.
          </p>
        </div>
      ) : chartData.length === 0 ? (
        <div className="p-10 text-center space-y-2">
          <BarChart3 className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-900">
            No subjects with marks configured
          </p>
          <p className="text-xs text-slate-600">
            Add subjects with positive total marks above to view performance analytics.
          </p>
        </div>
      ) : !hasAnyRecordedMarks ? (
        <div className="p-10 text-center space-y-2.5">
          <BarChart3 className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-900">
            No marks entered yet for {activeExam?.name} (Sec {activeExam?.section})
          </p>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Once marks are saved in Marks Entry or Marking by Scan, this chart automatically displays the average, highest, and lowest marks for every subject.
          </p>
          {onNavigate && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onNavigate('marks')}
                className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
              >
                <PenLine className="w-3.5 h-3.5" />
                Enter Marks
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="p-5 space-y-5">
          {/* Clean Unboxed Legend & Summary Count */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-700">
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 rounded-xs bg-[#2563EB] shrink-0" />
                <span>Average Marks</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 rounded-xs bg-[#0F5132] shrink-0" />
                <span>Highest Marks</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="w-3 h-3 rounded-xs bg-[#D97706] shrink-0" />
                <span>Lowest Marks</span>
              </span>
            </div>

            <div className="text-xs text-slate-500 font-mono-num tabular-nums flex flex-wrap items-center gap-2">
              <span>
                {gradedSubjects.length}/{chartData.length} subjects graded
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {totalStudentsInSection} student{totalStudentsInSection === 1 ? '' : 's'} in section
              </span>
            </div>
          </div>

          {/* Grouped Bar Chart */}
          <div className="h-72 sm:h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 10, right: 16, left: -8, bottom: chartData.length > 6 ? 18 : 6 }}
                barCategoryGap="22%"
                barGap={4}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="shortName"
                  tick={{ fontSize: 11.5, fill: '#334155', fontWeight: 500 }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                  interval={0}
                  angle={chartData.length > 6 ? -18 : 0}
                  textAnchor={chartData.length > 6 ? 'end' : 'middle'}
                  height={chartData.length > 6 ? 48 : 30}
                />
                <YAxis
                  domain={[0, yAxisMax]}
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  content={<SubjectChartTooltip />}
                  cursor={{ fill: 'rgba(15, 23, 42, 0.04)' }}
                />
                <Bar
                  dataKey="averageMarks"
                  name="Average Marks"
                  fill="#2563EB"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={22}
                />
                <Bar
                  dataKey="highestMarks"
                  name="Highest Marks"
                  fill="#0F5132"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={22}
                />
                <Bar
                  dataKey="lowestMarks"
                  name="Lowest Marks"
                  fill="#D97706"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={22}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Key Examination Summary Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200 text-xs">
            <div>
              <div className="text-slate-500 font-medium">Mean Subject Average</div>
              <div className="text-base font-bold font-mono-num tabular-nums text-[#2563EB] mt-0.5">
                {summaryStats.overallAvgPct.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-medium">Strongest Subject</div>
              <div className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                {summaryStats.topSubject ? (
                  <>
                    {summaryStats.topSubject.subjectName}{' '}
                    <span className="font-mono-num tabular-nums text-[#0F5132]">
                      ({summaryStats.topSubject.averagePct.toFixed(1)}%)
                    </span>
                  </>
                ) : (
                  '—'
                )}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-medium">Peak Score Recorded</div>
              <div className="text-base font-bold font-mono-num tabular-nums text-[#0F5132] mt-0.5">
                {summaryStats.overallPeak}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-medium">Lowest Score Recorded</div>
              <div className="text-base font-bold font-mono-num tabular-nums text-[#B45309] mt-0.5">
                {summaryStats.overallFloor}
              </div>
            </div>
          </div>

          {/* Exact Numeric Breakdown Table */}
          <div className="overflow-x-auto border-t border-slate-200 pt-3">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="text-slate-500 border-b border-slate-200 font-semibold">
                  <th className="py-2 pr-3">Subject</th>
                  <th className="py-2 px-3 text-right">Max</th>
                  <th className="py-2 px-3 text-right">Graded</th>
                  <th className="py-2 px-3 text-right text-[#2563EB]">Average</th>
                  <th className="py-2 px-3 text-right text-[#0F5132]">Highest</th>
                  <th className="py-2 pl-3 text-right text-[#B45309]">Lowest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {chartData.map((d) => {
                  const isHighlighted = highlightedSubjectId === d.subjectId;
                  return (
                    <tr
                      key={d.subjectId}
                      className={isHighlighted ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                    >
                      <td className="py-2 pr-3 font-semibold text-slate-900">{d.subjectName}</td>
                      <td className="py-2 px-3 text-right font-mono-num tabular-nums text-slate-600">
                        {d.maxMarks}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num tabular-nums text-slate-600">
                        {d.appearedCount}
                        {d.absentCount > 0 ? (
                          <span className="text-slate-400"> ({d.absentCount} ab)</span>
                        ) : null}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num tabular-nums font-bold text-[#2563EB]">
                        {d.hasMarks ? `${d.averageMarks.toFixed(1)}` : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-num tabular-nums font-bold text-[#0F5132]">
                        {d.hasMarks ? d.highestMarks : '—'}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono-num tabular-nums font-bold text-[#B45309]">
                        {d.hasMarks ? d.lowestMarks : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
