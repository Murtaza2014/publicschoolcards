import React, { useMemo, useState } from 'react';
import { Award, Download, FileSpreadsheet } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { computeClassSummary, formatPosition } from '../utils/calculations';
import { exportSchoolSummaryExcel } from '../utils/exportExcel';
import { generateSchoolSummaryPdf } from '../utils/exportPdf';

export const SchoolResultView: React.FC = () => {
  const { settings, classes, students, examinations, markSheets, showToast } = useSchool();
  const [filterExamName, setFilterExamName] = useState<string>('all');

  const uniqueExamNames = useMemo(
    () => Array.from(new Set(examinations.map((e) => e.name))).sort(),
    [examinations]
  );

  const filteredExams = useMemo(
    () =>
      filterExamName === 'all'
        ? examinations
        : examinations.filter((e) => e.name === filterExamName),
    [examinations, filterExamName]
  );

  const classSummaries = useMemo(
    () =>
      filteredExams.map((exam) =>
        computeClassSummary({
          exam,
          classes,
          students,
          markSheets,
          gradingScale: settings.gradingScale,
          passPercentage: settings.passPercentage,
        })
      ),
    [filteredExams, classes, students, markSheets, settings.gradingScale, settings.passPercentage]
  );

  const overall = useMemo(() => {
    const totalStudents = classSummaries.reduce((a, b) => a + b.totalStudents, 0);
    const appeared = classSummaries.reduce((a, b) => a + b.appearedStudents, 0);
    const passed = classSummaries.reduce((a, b) => a + b.passedStudents, 0);
    const failed = classSummaries.reduce((a, b) => a + b.failedStudents, 0);
    const absent = classSummaries.reduce((a, b) => a + b.absentStudents, 0);
    const passPct = appeared > 0 ? ((passed / appeared) * 100).toFixed(1) : '0.0';
    return { totalStudents, appeared, passed, failed, absent, passPct };
  }, [classSummaries]);

  const schoolToppers = useMemo(() => {
    const allTop = classSummaries.flatMap((cs) =>
      cs.toppers.map((row) => ({
        ...row,
        className: cs.className,
        examName: cs.exam.name,
        section: cs.exam.section,
      }))
    );
    return allTop.sort((a, b) => b.percentage - a.percentage).slice(0, 10);
  }, [classSummaries]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">School-Wide Result</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Consolidated examination statistics, pass rates, and top performers across all classes of {settings.schoolName}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={filterExamName}
            onChange={(e) => setFilterExamName(e.target.value)}
            className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
          >
            <option value="all">All Examinations ({examinations.length})</option>
            {uniqueExamNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              exportSchoolSummaryExcel(settings.schoolName, classSummaries);
              showToast('School-Wide Summary Excel exported.');
            }}
            disabled={classSummaries.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#0F5132]" />
            Excel
          </button>
          <button
            onClick={() => {
              void generateSchoolSummaryPdf(settings, classSummaries);
              showToast('School-Wide Summary PDF exported.');
            }}
            disabled={classSummaries.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Consolidated KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Enrolled</p>
          <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">
            {overall.totalStudents}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Appeared</p>
          <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">{overall.appeared}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Passed</p>
          <p className="text-2xl font-bold font-mono-num text-[#0F5132] mt-1">{overall.passed}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Failed</p>
          <p className="text-2xl font-bold font-mono-num text-red-700 mt-1">{overall.failed}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Absent</p>
          <p className="text-2xl font-bold font-mono-num text-amber-700 mt-1">{overall.absent}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">School Pass %</p>
          <p className="text-2xl font-bold font-mono-num text-[#0F5132] mt-1">{overall.passPct}%</p>
        </div>
      </div>

      {/* Class-by-Class Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">Class &amp; Section Result Summary</h2>
        </div>

        {classSummaries.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600">
            No class assessments found. Add classes, subjects, and enter marks to view school-wide statistics.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Examination</th>
                  <th className="py-3 px-4">Class / Sec</th>
                  <th className="py-3 px-3 text-right">Total</th>
                  <th className="py-3 px-3 text-right">Appeared</th>
                  <th className="py-3 px-3 text-right">Pass</th>
                  <th className="py-3 px-3 text-right">Fail</th>
                  <th className="py-3 px-3 text-right">Pass %</th>
                  <th className="py-3 px-3 text-right">Avg %</th>
                  <th className="py-3 px-4">1st Position</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classSummaries.map((cs) => (
                  <tr key={cs.exam.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-semibold text-slate-900">{cs.exam.name}</td>
                    <td className="py-3 px-4 text-slate-700">
                      {cs.className} · Sec {cs.exam.section}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num">{cs.totalStudents}</td>
                    <td className="py-3 px-3 text-right font-mono-num">{cs.appearedStudents}</td>
                    <td className="py-3 px-3 text-right font-mono-num text-[#0F5132] font-semibold">
                      {cs.passedStudents}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-red-700">
                      {cs.failedStudents}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num font-bold text-slate-900">
                      {cs.passPercentage.toFixed(1)}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-600">
                      {cs.averagePercentage.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {cs.toppers[0] ? (
                        <span>
                          <strong>{cs.toppers[0].student.studentName}</strong> ·{' '}
                          <span className="font-mono-num text-[#0F5132]">
                            {cs.toppers[0].percentage.toFixed(1)}%
                          </span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* School-Wide Top Performers */}
      {schoolToppers.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center gap-2 mb-4">
            <Award className="w-5 h-5 text-amber-600" />
            <h2 className="text-base font-bold text-slate-900">School-Wide Top Performers</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {schoolToppers.map((t, idx) => (
              <div
                key={`${t.student.id}-${t.examName}`}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-lg bg-slate-100 font-mono-num text-xs font-bold text-slate-800 flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {t.student.studentName}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        S/O {t.student.fatherName}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {t.className} (Sec {t.section}) · Roll #{t.student.rollNumber} · {t.examName} ·{' '}
                      {formatPosition(t.rank)} in class
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4 pl-10 sm:pl-0 font-mono-num text-sm">
                  <span className="text-slate-600">
                    {t.obtainedTotal}/{t.grandTotal}
                  </span>
                  <span className="font-bold text-[#0F5132]">{t.percentage.toFixed(2)}%</span>
                  <span className="font-bold text-slate-900">{t.grade}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
