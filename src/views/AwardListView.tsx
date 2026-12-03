import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  BookOpen,
  ClipboardList,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  type Examination,
  type ExamSubjectConfig,
  type MarkSheet,
  type SchoolSettings,
  type Student,
  type StudentAwardRow,
} from '../types/school';
import {
  buildMarkSheetId,
  compareStudentsByRoll,
  computeAwardList,
  formatPosition,
  getActiveSubjectsForScope,
  naturalCompareRoll,
} from '../utils/calculations';
import {
  exportAwardListExcel,
  exportClassWiseEmptyAwardListExcel,
  exportSubjectWiseManualAwardListExcel,
} from '../utils/exportExcel';
import {
  generateAwardListPdf,
  generateClassWiseEmptyAwardListPdf,
  generateSubjectWiseManualAwardListPdf,
} from '../utils/exportPdf';

type AwardSectionTab = 'compiled' | 'empty-class' | 'empty-subject';
type EmptySourceMode = 'exam' | 'class';

function summarizeRows(rows: StudentAwardRow[]) {
  const total = rows.length;
  const absent = rows.filter((r) => r.status === 'Absent').length;
  const passed = rows.filter((r) => r.status === 'Pass').length;
  const failed = rows.filter((r) => r.status === 'Fail').length;
  const appeared = total - absent;
  const passPct = appeared > 0 ? ((passed / appeared) * 100).toFixed(1) : '0.0';
  return { total, appeared, passed, failed, absent, passPct };
}

const AwardListSheet: React.FC<{
  settings: SchoolSettings;
  exam: Examination;
  className: string;
  title: string;
  rows: StudentAwardRow[];
  onExportSinglePdf?: () => void;
  exportingPdf?: boolean;
}> = ({
  settings,
  exam,
  className,
  title,
  rows,
  onExportSinglePdf,
  exportingPdf = false,
}) => {
  const scopedSubjects = useMemo(() => getActiveSubjectsForScope(exam, 'combined'), [exam]);
  const summary = useMemo(() => summarizeRows(rows), [rows]);

  return (
    <div className="award-print-area bg-white border border-slate-200 rounded-2xl overflow-hidden">
      {/* Formal Award List Header */}
      <div className="px-6 py-5 border-b border-slate-200 bg-slate-50/60 relative">
        {onExportSinglePdf && (
          <div className="no-print sm:absolute sm:right-5 sm:top-5 mb-3 sm:mb-0 flex justify-end">
            <button
              type="button"
              onClick={onExportSinglePdf}
              disabled={exportingPdf || rows.length === 0 || scopedSubjects.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0F5132]" />
              PDF (This List)
            </button>
          </div>
        )}

        <div className="text-center">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#0F5132]">
            Official Class-Wise Compiled Award List
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-[#0F5132] tracking-tight mt-0.5">
            {settings.schoolName}
          </h2>
          <p className="text-sm font-semibold text-slate-900 mt-1">
            {title} — {exam.name}
          </p>
          <p className="text-xs text-slate-600 mt-1">
            {className} · Section {exam.section} · Academic Session {exam.session}
            {exam.examDate ? ` · Date: ${exam.examDate}` : ''}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-slate-600 font-mono-num">
            <span>Total: {summary.total}</span>
            <span>Appeared: {summary.appeared}</span>
            <span className="text-[#0F5132] font-semibold">Passed: {summary.passed}</span>
            <span className="text-red-700 font-semibold">Failed: {summary.failed}</span>
            <span>Absent: {summary.absent}</span>
            <span className="font-semibold text-slate-900">Pass %: {summary.passPct}%</span>
          </div>
        </div>
      </div>

      {scopedSubjects.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-600">
          No subjects are configured for <strong>{className}</strong>. Add subjects and Total Marks in the Subjects menu first.
        </div>
      ) : rows.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-600">
          No students registered in {className} — Section {exam.section}.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-800 border-b border-slate-300">
                <th rowSpan={2} className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                  Sr.
                </th>
                <th rowSpan={2} className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                  Roll No.
                </th>
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-200 min-w-[140px]">
                  Student Name
                </th>
                <th rowSpan={2} className="py-2.5 px-3 border-r border-slate-200 min-w-[140px]">
                  Father&apos;s Name
                </th>
                {scopedSubjects.map((sub) => {
                  const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
                  return (
                    <th
                      key={sub.subjectId}
                      colSpan={2}
                      className="py-2 px-2 border-r border-slate-200 text-center font-bold text-[#0F5132]"
                    >
                      <div>{sub.subjectName}</div>
                      <div className="text-[10px] font-normal font-mono-num text-slate-500">
                        Total: {subMax}
                      </div>
                    </th>
                  );
                })}
                <th rowSpan={2} className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                  Grand Total
                </th>
                <th rowSpan={2} className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                  Obt. Marks
                </th>
                <th rowSpan={2} className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                  %
                </th>
                <th rowSpan={2} className="py-2.5 px-2.5 border-r border-slate-200 text-center">
                  Grade
                </th>
                <th rowSpan={2} className="py-2.5 px-2.5 text-center">
                  Class Rank
                </th>
              </tr>
              <tr className="bg-slate-50 text-[11px] text-slate-600 border-b border-slate-300">
                {scopedSubjects.map((sub) => (
                  <React.Fragment key={sub.subjectId}>
                    <th className="py-1.5 px-1.5 border-r border-slate-200 text-center">Total</th>
                    <th className="py-1.5 px-1.5 border-r border-slate-200 text-center font-semibold text-slate-800">
                      Obt.
                    </th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map((row, idx) => (
                <tr
                  key={row.student.id}
                  className={
                    row.rank === 1
                      ? 'bg-emerald-50/40'
                      : row.status === 'Absent'
                        ? 'bg-amber-50/30'
                        : 'hover:bg-slate-50/70'
                  }
                >
                  <td className="py-2.5 px-2.5 border-r border-slate-200 text-center font-mono-num text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="py-2.5 px-2.5 border-r border-slate-200 text-center font-mono-num font-semibold text-slate-900">
                    {row.student.rollNumber}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-200 font-semibold text-slate-900">
                    {row.student.studentName}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-200 text-slate-700">
                    {row.student.fatherName}
                  </td>
                  {scopedSubjects.map((sub) => {
                    const m = row.subjects[sub.subjectId];
                    const fallbackMax =
                      (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
                    return (
                      <React.Fragment key={sub.subjectId}>
                        <td className="py-2.5 px-1.5 border-r border-slate-200 text-center font-mono-num text-slate-500">
                          {m ? m.totalMax : fallbackMax}
                        </td>
                        <td className="py-2.5 px-1.5 border-r border-slate-200 text-center font-mono-num font-semibold text-slate-900">
                          {m?.isFullyAbsent ? (
                            <span className="text-amber-700">A</span>
                          ) : (
                            m?.totalObtained ?? 0
                          )}
                        </td>
                      </React.Fragment>
                    );
                  })}
                  <td className="py-2.5 px-2.5 border-r border-slate-200 text-center font-mono-num text-slate-700">
                    {row.grandTotal}
                  </td>
                  <td className="py-2.5 px-2.5 border-r border-slate-200 text-center font-mono-num font-bold text-[#0F5132]">
                    {row.status === 'Absent' ? 'A' : row.obtainedTotal}
                  </td>
                  <td className="py-2.5 px-2.5 border-r border-slate-200 text-center font-mono-num">
                    {row.status === 'Absent' ? '0.0%' : `${row.percentage.toFixed(1)}%`}
                  </td>
                  <td
                    className={`py-2.5 px-2.5 border-r border-slate-200 text-center font-bold ${
                      row.status === 'Fail'
                        ? 'text-red-700'
                        : row.status === 'Absent'
                          ? 'text-amber-700'
                          : 'text-[#0F5132]'
                    }`}
                  >
                    {row.grade}
                  </td>
                  <td className="py-2.5 px-2.5 text-center font-mono-num font-bold text-slate-900">
                    {row.rank > 0 ? formatPosition(row.rank) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Print Signature Footer */}
      <div className="px-6 py-5 border-t border-slate-200 flex flex-wrap justify-between gap-6 text-xs text-slate-600">
        <div>Class Teacher Signature: ___________________________</div>
        <div>
          Head Teacher ({settings.headTeacherName || settings.schoolName}):
          ___________________________
        </div>
      </div>
      <div className="px-6 py-2.5 border-t border-slate-100 bg-slate-50/50 text-center text-[11px] font-medium text-slate-500">
        Prepared by Ghulam Murtaza · 03457670878
      </div>
    </div>
  );
};

/**
 * Printable Class-Wise Empty Award List Sheet (Black & White Ready)
 */
const EmptyClassWiseAwardSheet: React.FC<{
  settings: SchoolSettings;
  exam: Examination;
  className: string;
  orderedStudents: Student[];
  extraBlankRows: number;
}> = ({
  settings,
  exam,
  className,
  orderedStudents,
  extraBlankRows,
}) => {
  const scopedSubjects = useMemo(() => getActiveSubjectsForScope(exam, 'combined'), [exam]);

  const grandTotal = useMemo(
    () =>
      scopedSubjects.reduce(
        (sum, sub) => sum + (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0),
        0
      ),
    [scopedSubjects]
  );

  const extraIndices = useMemo(
    () => Array.from({ length: Math.max(0, extraBlankRows) }, (_, i) => i),
    [extraBlankRows]
  );

  return (
    <div className="award-print-area bg-white border border-slate-300 rounded-2xl overflow-hidden">
      {/* Formal B&W-Friendly Header */}
      <div className="px-6 py-5 border-b border-slate-300 bg-slate-50/70 text-center">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
          Blank Class Register · Roll No. Sequence (Matches Marks Entry Sheet)
        </div>
        <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight mt-0.5 uppercase">
          {settings.schoolName}
        </h2>
        <p className="text-sm font-bold text-slate-900 mt-1">
          Class-Wise Empty Award List — {exam.name}
        </p>
        <p className="text-xs text-slate-700 mt-1 font-medium">
          {className} · Section {exam.section} · Session {exam.session}
          {exam.examDate ? ` · Date: ${exam.examDate}` : ''} · Grand Total:{' '}
          <span className="font-mono-num font-bold">{grandTotal}</span> · Students:{' '}
          <span className="font-mono-num font-bold">{orderedStudents.length}</span>
        </p>
      </div>

      {scopedSubjects.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-600">
          No subjects configured for <strong>{className}</strong>. Add subjects and Total Marks in the Subjects menu first.
        </div>
      ) : orderedStudents.length === 0 && extraBlankRows === 0 ? (
        <div className="p-8 text-center text-sm text-slate-600">
          No students registered in {className} — Section {exam.section}. Register students or add extra blank rows above to prepare a blank register.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-900 border-b border-slate-300">
                <th className="py-2.5 px-2 border-r border-slate-300 text-center w-10">Sr.</th>
                <th className="py-2.5 px-2 border-r border-slate-300 text-center w-16">Roll No.</th>
                <th className="py-2.5 px-3 border-r border-slate-300 min-w-[145px]">
                  Student Name
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 min-w-[140px]">
                  Father&apos;s Name
                </th>
                {scopedSubjects.map((sub) => {
                  const subMax =
                    (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
                  return (
                    <th
                      key={sub.subjectId}
                      className="py-2 px-2 border-r border-slate-300 text-center font-bold text-slate-900 min-w-[66px]"
                    >
                      <div>{sub.subjectName}</div>
                      <div className="text-[10px] font-mono-num font-normal text-slate-600">
                        (/{subMax})
                      </div>
                    </th>
                  );
                })}
                <th className="py-2.5 px-2 border-r border-slate-300 text-center min-w-[64px]">
                  <div>Obt.</div>
                  <div className="text-[10px] font-mono-num font-normal text-slate-600">
                    (/{grandTotal})
                  </div>
                </th>
                <th className="py-2.5 px-2 border-r border-slate-300 text-center min-w-[48px]">%</th>
                <th className="py-2.5 px-2 border-r border-slate-300 text-center min-w-[46px]">
                  Grd
                </th>
                <th className="py-2.5 px-2 border-r border-slate-300 text-center min-w-[48px]">
                  Rank
                </th>
                <th className="py-2.5 px-2 text-center min-w-[74px]">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300">
              {orderedStudents.map((stu, idx) => (
                <tr key={stu.id} className={idx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}>
                  <td className="py-2.5 px-2 border-r border-slate-300 text-center font-mono-num text-slate-600">
                    {idx + 1}
                  </td>
                  <td className="py-2.5 px-2 border-r border-slate-300 text-center font-mono-num font-bold text-slate-900">
                    {stu.rollNumber}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-300 font-semibold text-slate-900">
                    {stu.studentName}
                  </td>
                  <td className="py-2.5 px-3 border-r border-slate-300 text-slate-700">
                    {stu.fatherName}
                  </td>
                  {scopedSubjects.map((sub) => (
                    <td key={sub.subjectId} className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  ))}
                  <td className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-1 h-8" />
                </tr>
              ))}
              {extraIndices.map((extra) => (
                <tr key={`extra-${extra}`} className="bg-white">
                  <td className="py-2.5 px-2 border-r border-slate-300 text-center font-mono-num text-slate-500">
                    {orderedStudents.length + extra + 1}
                  </td>
                  <td className="py-2.5 px-2 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-3 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-3 border-r border-slate-300 h-8" />
                  {scopedSubjects.map((sub) => (
                    <td key={sub.subjectId} className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  ))}
                  <td className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-1 border-r border-slate-300 h-8" />
                  <td className="py-2.5 px-1 h-8" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Manual Tally Bar + Signatures */}
      <div className="px-6 py-3 border-t border-slate-300 bg-slate-50/70 text-xs font-mono-num text-slate-800 flex flex-wrap justify-center gap-x-6 gap-y-1">
        <span>Total Students: {orderedStudents.length}</span>
        <span>Present: _______</span>
        <span>Absent: _______</span>
        <span>Passed: _______</span>
        <span>Failed: _______</span>
        <span>Pass %: _______</span>
      </div>
      <div className="px-6 py-5 border-t border-slate-200 flex flex-wrap justify-between gap-6 text-xs text-slate-700 font-medium">
        <div>Class Teacher Signature: ___________________________</div>
        <div>
          Head Teacher ({settings.headTeacherName || settings.schoolName}):
          ___________________________
        </div>
      </div>
      <div className="px-6 py-2.5 border-t border-slate-100 bg-slate-50/50 text-center text-[11px] font-medium text-slate-500">
        Prepared by Ghulam Murtaza · 03457670878
      </div>
    </div>
  );
};

/**
 * Printable Subject-Wise Empty Award List Sheet (One Page Per Subject, Black & White Ready)
 */
const EmptySubjectWiseAwardSheet: React.FC<{
  settings: SchoolSettings;
  exam: Examination;
  className: string;
  subject: ExamSubjectConfig;
  orderedStudents: Student[];
  extraBlankRows: number;
  includeSavedMarks: boolean;
  markSheets: MarkSheet[];
  pageBreakBefore?: boolean;
  onExportSinglePdf?: () => void;
  exportingPdf?: boolean;
}> = ({
  settings,
  exam,
  className,
  subject,
  orderedStudents,
  extraBlankRows,
  includeSavedMarks,
  markSheets,
  pageBreakBefore = false,
  onExportSinglePdf,
  exportingPdf = false,
}) => {
  const totalMax = (Number(subject.paper1MaxMarks) || 0) + (Number(subject.paper2MaxMarks) || 0);

  const p1Sheet = useMemo(() => {
    if (!includeSavedMarks) return undefined;
    const id = buildMarkSheetId(exam.id, subject.subjectId, 1);
    return markSheets.find((m) => m.id === id);
  }, [includeSavedMarks, exam.id, subject.subjectId, markSheets]);

  const extraIndices = useMemo(
    () => Array.from({ length: Math.max(0, extraBlankRows) }, (_, i) => i),
    [extraBlankRows]
  );

  return (
    <div
      className={`award-print-area bg-white border border-slate-300 rounded-2xl overflow-hidden ${
        pageBreakBefore ? 'award-page-break' : ''
      }`}
    >
      {/* Formal Subject-Wise Header */}
      <div className="px-6 py-4 border-b border-slate-300 bg-slate-50/70 relative">
        {onExportSinglePdf && (
          <div className="no-print sm:absolute sm:right-5 sm:top-4 mb-3 sm:mb-0 flex justify-end">
            <button
              type="button"
              onClick={onExportSinglePdf}
              disabled={exportingPdf || (orderedStudents.length === 0 && extraBlankRows === 0)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0F5132]" />
              PDF ({subject.subjectName})
            </button>
          </div>
        )}

        <div className="text-center">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
            {includeSavedMarks
              ? 'Subject-Wise Award List (Roll No. Sequence)'
              : 'Subject-Wise Empty Award List (For Manual Marking)'}
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight mt-0.5 uppercase">
            {settings.schoolName}
          </h2>
        </div>

        {/* Structured Subject Metadata Bar */}
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-1.5 text-xs bg-white border border-slate-300 rounded-xl px-4 py-2.5 text-slate-800">
          <div>
            <span className="font-bold text-slate-600">Subject:</span>{' '}
            <span className="font-bold text-slate-900 uppercase">{subject.subjectName}</span>
          </div>
          <div>
            <span className="font-bold text-slate-600">Class / Section:</span>{' '}
            <span className="font-semibold text-slate-900">
              {className} — Sec {exam.section}
            </span>
          </div>
          <div>
            <span className="font-bold text-slate-600">Session:</span>{' '}
            <span className="font-mono-num font-semibold text-slate-900">{exam.session}</span>
          </div>
          <div>
            <span className="font-bold text-slate-600">Assessment:</span>{' '}
            <span className="font-semibold text-slate-900">{exam.name}</span>
          </div>
          <div>
            <span className="font-bold text-slate-600">Total Marks:</span>{' '}
            <span className="font-mono-num font-semibold text-slate-900">{totalMax}</span>
          </div>
          <div>
            <span className="font-bold text-slate-600">Subject Teacher:</span>{' '}
            <span className="text-slate-400">______________________</span>
          </div>
        </div>
      </div>

      {orderedStudents.length === 0 && extraBlankRows === 0 ? (
        <div className="p-8 text-center text-sm text-slate-600">
          No students registered in {className} — Section {exam.section}. Register students or add extra blank rows above.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-900 border-b border-slate-300">
                <th className="py-2.5 px-2.5 border-r border-slate-300 text-center w-12">Sr.</th>
                <th className="py-2.5 px-2.5 border-r border-slate-300 text-center w-20">
                  Roll No.
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 min-w-[160px]">
                  Student Name
                </th>
                <th className="py-2.5 px-3 border-r border-slate-300 min-w-[155px]">
                  Father&apos;s Name
                </th>
                <th className="py-2.5 px-2 border-r border-slate-300 text-center w-24">
                  Total Marks
                </th>
                <th className="py-2.5 px-2 border-r border-slate-300 text-center w-32">
                  <div>Obtained Marks</div>
                  <div className="text-[10px] font-mono-num font-normal text-slate-600">
                    (/{totalMax})
                  </div>
                </th>
                <th className="py-2.5 px-2.5 text-center w-32">Remarks / A</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300">
              {orderedStudents.map((stu, idx) => {
                const e1 = includeSavedMarks ? p1Sheet?.entries?.[stu.id] : undefined;
                const val = includeSavedMarks
                  ? e1?.absent
                    ? 'A'
                    : typeof e1?.obtained === 'number'
                      ? e1.obtained
                      : ''
                  : '';

                return (
                  <tr key={stu.id} className={idx % 2 === 1 ? 'bg-slate-50/40' : 'bg-white'}>
                    <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-mono-num text-slate-600">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-mono-num font-bold text-slate-900">
                      {stu.rollNumber}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-300 font-semibold text-slate-900">
                      {stu.studentName}
                    </td>
                    <td className="py-2.5 px-3 border-r border-slate-300 text-slate-700">
                      {stu.fatherName}
                    </td>
                    <td className="py-2.5 px-2 border-r border-slate-300 text-center font-mono-num text-slate-600">
                      {totalMax}
                    </td>
                    <td className="py-2.5 px-2 border-r border-slate-300 text-center font-mono-num font-bold text-slate-900 h-9">
                      {val}
                    </td>
                    <td className="py-2.5 px-2.5 h-9" />
                  </tr>
                );
              })}

              {extraIndices.map((extra) => (
                <tr key={`extra-${extra}`} className="bg-white">
                  <td className="py-2.5 px-2.5 border-r border-slate-300 text-center font-mono-num text-slate-500">
                    {orderedStudents.length + extra + 1}
                  </td>
                  <td className="py-2.5 px-2.5 border-r border-slate-300 h-9" />
                  <td className="py-2.5 px-3 border-r border-slate-300 h-9" />
                  <td className="py-2.5 px-3 border-r border-slate-300 h-9" />
                  <td className="py-2.5 px-2 border-r border-slate-300 text-center font-mono-num text-slate-600">
                    {totalMax}
                  </td>
                  <td className="py-2.5 px-2 border-r border-slate-300 h-9" />
                  <td className="py-2.5 px-2.5 h-9" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Manual Tally Bar + Three Signatures */}
      <div className="px-6 py-3 border-t border-slate-300 bg-slate-50/70 text-xs font-mono-num text-slate-800 flex flex-wrap justify-center gap-x-6 gap-y-1">
        <span>Total Students: {orderedStudents.length}</span>
        <span>Present: _______</span>
        <span>Absent: _______</span>
        <span>Pass: _______</span>
        <span>Fail: _______</span>
      </div>
      <div className="px-6 py-5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-5 text-xs text-slate-700 font-medium text-center">
        <div>Subject Teacher Signature: ___________________</div>
        <div>Class Teacher Signature: ___________________</div>
        <div>
          Head Teacher ({settings.headTeacherName || 'Signature'}): ___________________
        </div>
      </div>
      <div className="px-6 py-2.5 border-t border-slate-100 bg-slate-50/50 text-center text-[11px] font-medium text-slate-500">
        Prepared by Ghulam Murtaza · 03457670878
      </div>
    </div>
  );
};

interface AwardListViewProps {
  initialExamId?: string;
  focusNonce?: number;
  onExamChange?: (examId: string) => void;
}

export const AwardListView: React.FC<AwardListViewProps> = ({
  initialExamId,
  focusNonce,
  onExamChange,
}) => {
  const { settings, classes, students, subjects, examinations, markSheets, showToast } = useSchool();

  const [sectionTab, setSectionTab] = useState<AwardSectionTab>('compiled');

  // Compiled Award List state
  const [selectedExamId, setSelectedExamId] = useState<string>(initialExamId || '');
  const [sortBy, setSortBy] = useState<'rank' | 'roll'>('roll');
  const [exportingPdf, setExportingPdf] = useState(false);

  // Empty Award List (Class-Wise & Subject-Wise) state
  const [emptySource, setEmptySource] = useState<EmptySourceMode>('exam');
  const [emptyClassId, setEmptyClassId] = useState<string>('');
  const [emptySection, setEmptySection] = useState<string>('A');
  const [customExamTitle, setCustomExamTitle] = useState<string>('Class Award List');
  const [emptySubjectId, setEmptySubjectId] = useState<string>('all');
  const [emptyExtraRows, setEmptyExtraRows] = useState<number>(0);
  const [includeSavedMarksInSubject, setIncludeSavedMarksInSubject] = useState<boolean>(false);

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

  const lastSyncedFocusKeyRef = useRef<string>('');
  useEffect(() => {
    const syncKey = `${initialExamId || ''}|${focusNonce || 0}`;
    if (
      initialExamId &&
      syncKey !== lastSyncedFocusKeyRef.current &&
      sortedExaminations.some((e) => e.id === initialExamId)
    ) {
      lastSyncedFocusKeyRef.current = syncKey;
      setSelectedExamId(initialExamId);
      setSectionTab('compiled');
    }
  }, [initialExamId, focusNonce, sortedExaminations]);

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

  useEffect(() => {
    if (examinations.length === 0 && emptySource === 'exam') {
      setEmptySource('class');
    }
  }, [examinations.length, emptySource]);

  useEffect(() => {
    if (!emptyClassId && classes.length > 0) {
      setEmptyClassId(classes[0].id);
      setEmptySection(classes[0].sections[0] || 'A');
    }
  }, [classes, emptyClassId]);

  const activeExam = useMemo(
    () => sortedExaminations.find((e) => e.id === selectedExamId) || null,
    [sortedExaminations, selectedExamId]
  );

  const activeClass = useMemo(
    () => (activeExam ? classes.find((c) => c.id === activeExam.classId) || null : null),
    [classes, activeExam]
  );

  const selectedEmptyClass = useMemo(
    () => classes.find((c) => c.id === emptyClassId) || null,
    [classes, emptyClassId]
  );

  useEffect(() => {
    if (selectedEmptyClass && !selectedEmptyClass.sections.includes(emptySection)) {
      setEmptySection(selectedEmptyClass.sections[0] || 'A');
    }
  }, [selectedEmptyClass, emptySection]);

  // Unified Examination object for Empty Award Lists (works from active Class Assessment OR direct Class + Subjects)
  const effectiveEmptyExam = useMemo<Examination | null>(() => {
    if (emptySource === 'exam' && activeExam) {
      return activeExam;
    }
    if (!selectedEmptyClass) return null;
    const classSubjects = subjects
      .filter((s) => s.classId === selectedEmptyClass.id)
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
      .map<ExamSubjectConfig>((s) => ({
        subjectId: s.id,
        subjectName: s.name,
        paper1MaxMarks: (Number(s.paper1MaxMarks) || 0) + (Number(s.paper2MaxMarks) || 0),
        paper2MaxMarks: 0,
      }));

    return {
      id: `blank_${selectedEmptyClass.id}_${emptySection}`,
      name: customExamTitle.trim() || 'Class Award List',
      paper1Name: 'Marks',
      paper2Name: 'Marks',
      classId: selectedEmptyClass.id,
      section: emptySection,
      examDate: '',
      session: selectedEmptyClass.academicSession || settings.defaultSession,
      subjects: classSubjects,
      status: 'active',
      ownerId: selectedEmptyClass.ownerId,
      memberUids: selectedEmptyClass.memberUids,
    };
  }, [
    emptySource,
    activeExam,
    selectedEmptyClass,
    subjects,
    emptySection,
    customExamTitle,
    settings.defaultSession,
  ]);

  const effectiveEmptyClassName = useMemo(() => {
    if (!effectiveEmptyExam) return 'Class';
    return classes.find((c) => c.id === effectiveEmptyExam.classId)?.name || 'Class';
  }, [effectiveEmptyExam, classes]);

  const emptyOrderedStudents = useMemo(() => {
    if (!effectiveEmptyExam) return [];
    return students
      .filter(
        (s) =>
          s.classId === effectiveEmptyExam.classId && s.section === effectiveEmptyExam.section
      )
      .sort(compareStudentsByRoll);
  }, [effectiveEmptyExam, students]);

  const emptyScopedSubjects = useMemo(() => {
    if (!effectiveEmptyExam) return [];
    return getActiveSubjectsForScope(effectiveEmptyExam, 'combined');
  }, [effectiveEmptyExam]);

  useEffect(() => {
    if (
      emptySubjectId !== 'all' &&
      !emptyScopedSubjects.some((s) => s.subjectId === emptySubjectId)
    ) {
      setEmptySubjectId('all');
    }
  }, [emptyScopedSubjects, emptySubjectId]);

  const emptyTargetSubjects = useMemo(() => {
    if (emptySubjectId === 'all') return emptyScopedSubjects;
    return emptyScopedSubjects.filter((s) => s.subjectId === emptySubjectId);
  }, [emptyScopedSubjects, emptySubjectId]);

  // Compiled rows (for Compiled Award Lists tab)
  const combinedRows = useMemo(() => {
    if (!activeExam) return [];
    return computeAwardList({
      exam: activeExam,
      students,
      markSheets,
      gradingScale: settings.gradingScale,
      passPercentage: settings.passPercentage,
      sortBy,
      paperFilter: 'combined',
    });
  }, [activeExam, students, markSheets, settings.gradingScale, settings.passPercentage, sortBy]);

  // --- Handlers: Compiled Award Lists ---
  const handleExportCompiledPdf = async () => {
    if (!activeExam || combinedRows.length === 0) return;
    setExportingPdf(true);
    try {
      await generateAwardListPdf({
        settings,
        exam: activeExam,
        className: activeClass?.name || 'Class',
        sections: [
          {
            scope: 'combined',
            title: 'Class-Wise Award List',
            rows: combinedRows,
          },
        ],
        filenameSuffix: 'Award_List',
      });
      showToast('Award List PDF downloaded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCompiledExcel = () => {
    if (!activeExam || combinedRows.length === 0) return;
    exportAwardListExcel({
      schoolName: settings.schoolName,
      exam: activeExam,
      className: activeClass?.name || 'Class',
      combinedRows,
    });
    showToast('Award List Excel downloaded.');
  };

  // --- Handlers: Empty Class-Wise Award List ---
  const canExportEmptyClass = Boolean(
    effectiveEmptyExam &&
      emptyScopedSubjects.length > 0 &&
      (emptyOrderedStudents.length > 0 || emptyExtraRows > 0)
  );

  const handleExportEmptyClassPdf = async () => {
    if (!effectiveEmptyExam || !canExportEmptyClass) return;
    setExportingPdf(true);
    try {
      await generateClassWiseEmptyAwardListPdf({
        settings,
        exam: effectiveEmptyExam,
        className: effectiveEmptyClassName,
        students,
        extraBlankRows: emptyExtraRows,
      });
      showToast('Empty Class-Wise Award List PDF downloaded.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportEmptyClassExcel = () => {
    if (!effectiveEmptyExam || !canExportEmptyClass) return;
    exportClassWiseEmptyAwardListExcel({
      schoolName: settings.schoolName,
      headTeacherName: settings.headTeacherName,
      exam: effectiveEmptyExam,
      className: effectiveEmptyClassName,
      students,
      extraBlankRows: emptyExtraRows,
    });
    showToast('Empty Class-Wise Award List Excel downloaded.');
  };

  // --- Handlers: Empty Subject-Wise Award Lists ---
  const canExportEmptySubject = Boolean(
    effectiveEmptyExam &&
      emptyTargetSubjects.length > 0 &&
      (emptyOrderedStudents.length > 0 || emptyExtraRows > 0)
  );

  const effectiveIncludeMarks = emptySource === 'exam' && includeSavedMarksInSubject;

  const handleExportEmptySubjectPdf = async (singleSubject?: ExamSubjectConfig) => {
    if (!effectiveEmptyExam || !canExportEmptySubject) return;
    const subjectsList = singleSubject ? [singleSubject] : emptyTargetSubjects;
    if (subjectsList.length === 0) return;

    setExportingPdf(true);
    try {
      await generateSubjectWiseManualAwardListPdf({
        settings,
        exam: effectiveEmptyExam,
        className: effectiveEmptyClassName,
        students,
        subjects: subjectsList,
        includeSavedMarks: effectiveIncludeMarks,
        markSheets,
        extraBlankRows: emptyExtraRows,
      });
      showToast(
        subjectsList.length === 1
          ? `Subject-Wise Award List PDF (${subjectsList[0].subjectName}) downloaded.`
          : `Subject-Wise Award List PDF (${subjectsList.length} subjects) downloaded.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportEmptySubjectExcel = () => {
    if (!effectiveEmptyExam || !canExportEmptySubject) return;
    exportSubjectWiseManualAwardListExcel({
      schoolName: settings.schoolName,
      headTeacherName: settings.headTeacherName,
      exam: effectiveEmptyExam,
      className: effectiveEmptyClassName,
      students,
      subjects: emptyTargetSubjects,
      includeSavedMarks: effectiveIncludeMarks,
      markSheets,
      extraBlankRows: emptyExtraRows,
    });
    showToast(
      `Subject-Wise Award List Excel downloaded (${emptyTargetSubjects.length} sheet${emptyTargetSubjects.length === 1 ? '' : 's'}).`
    );
  };

  const activeCanExport =
    sectionTab === 'compiled'
      ? Boolean(activeExam && combinedRows.length > 0)
      : sectionTab === 'empty-class'
        ? canExportEmptyClass
        : canExportEmptySubject;

  return (
    <div className="space-y-5">
      {/* Controls Header (Hidden on Print) */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Award Lists</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {sectionTab === 'compiled'
              ? 'Generate compiled Class-Wise Award Lists with automatic totals, percentages, grades & ranks.'
              : sectionTab === 'empty-class'
                ? 'Prepare blank Class-Wise Award Lists with all subjects and student roll numbers ready for manual marking or printing.'
                : 'Prepare blank Subject-Wise Award Lists (one sheet per subject) in exact Roll Number sequence matching the Marks Entry Sheet.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (sectionTab === 'compiled') handleExportCompiledExcel();
              else if (sectionTab === 'empty-class') handleExportEmptyClassExcel();
              else handleExportEmptySubjectExcel();
            }}
            disabled={!activeCanExport}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#0F5132]" />
            {sectionTab === 'compiled'
              ? 'Export Excel'
              : sectionTab === 'empty-class'
                ? 'Export Blank Excel'
                : 'Export Subject Excel'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (sectionTab === 'compiled') void handleExportCompiledPdf();
              else if (sectionTab === 'empty-class') void handleExportEmptyClassPdf();
              else void handleExportEmptySubjectPdf();
            }}
            disabled={!activeCanExport || exportingPdf}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#0F5132]" />
            {exportingPdf
              ? 'Generating...'
              : sectionTab === 'compiled'
                ? 'Export PDF'
                : sectionTab === 'empty-class'
                  ? 'Export Blank PDF'
                  : 'Export Subject PDF'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!activeCanExport}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs sm:text-sm font-medium hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            {sectionTab === 'compiled'
              ? 'Print Award List'
              : sectionTab === 'empty-class'
                ? 'Print Empty Class List'
                : 'Print Subject Sheet(s)'}
          </button>
        </div>
      </div>

      {/* Top-Level Award List Mode Tabs (Hidden on Print) */}
      <div className="no-print bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-1 sm:grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => setSectionTab('compiled')}
          className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            sectionTab === 'compiled'
              ? 'bg-[#0F5132] text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <ClipboardList className="w-4 h-4 shrink-0" />
          Compiled Award List
        </button>
        <button
          type="button"
          onClick={() => setSectionTab('empty-class')}
          className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            sectionTab === 'empty-class'
              ? 'bg-[#0F5132] text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <FileText className="w-4 h-4 shrink-0" />
          Empty Award List (Class-Wise)
        </button>
        <button
          type="button"
          onClick={() => setSectionTab('empty-subject')}
          className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            sectionTab === 'empty-subject'
              ? 'bg-[#0F5132] text-white shadow-xs'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          Empty Award List (Subject-Wise)
        </button>
      </div>

      {/* ==================== TAB 1: COMPILED AWARD LIST ==================== */}
      {sectionTab === 'compiled' && (
        <>
          {examinations.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <p className="text-base font-bold text-slate-900">No class assessments ready yet</p>
              <p className="text-sm text-slate-600">
                Create classes and add subjects with Total Marks to compile Award Lists, or switch to{' '}
                <strong>Empty Award List (Class-Wise / Subject-Wise)</strong> above to print blank sheets directly from your classes.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setEmptySource('class');
                    setSectionTab('empty-class');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Prepare Empty Class-Wise List
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmptySource('class');
                    setSectionTab('empty-subject');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#0F5132]" />
                  Prepare Empty Subject-Wise Lists
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="no-print bg-white border border-slate-200 rounded-2xl p-4">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                  <div className="flex-1 min-w-[240px]">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Select Class &amp; Section
                    </label>
                    <select
                      value={selectedExamId}
                      onChange={(e) => setSelectedExamId(e.target.value)}
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {sortedExaminations.map((ex) => {
                        const cls = classMap.get(ex.classId);
                        return (
                          <option key={ex.id} value={ex.id}>
                            {cls?.name || 'Class'} (Sec {ex.section}) — {ex.name}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSortBy((s) => (s === 'rank' ? 'roll' : 'rank'))}
                      className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                    >
                      <ArrowDownUp className="w-4 h-4" />
                      Sorted by: {sortBy === 'rank' ? 'Class Rank (High → Low)' : 'Roll Number'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Printable Compiled Award List Sheet */}
              {activeExam && (
                <AwardListSheet
                  settings={settings}
                  exam={activeExam}
                  className={activeClass?.name || 'Class'}
                  title="Class-Wise Award List"
                  rows={combinedRows}
                />
              )}
            </>
          )}
        </>
      )}

      {/* ==================== TAB 2 & 3: EMPTY AWARD LISTS (CLASS-WISE & SUBJECT-WISE) ==================== */}
      {(sectionTab === 'empty-class' || sectionTab === 'empty-subject') && (
        <>
          {classes.length === 0 && examinations.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
              <p className="text-base font-bold text-slate-900">No classes or subjects found</p>
              <p className="text-sm text-slate-600 mt-1">
                Create a class, register students, and configure subjects first to prepare empty award lists.
              </p>
            </div>
          ) : (
            <>
              {/* Empty Award List Controls Card (Hidden on Print) */}
              <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
                {/* Row 1: Source Switch + Primary Selection */}
                <div className="flex flex-col lg:flex-row lg:items-end gap-3">
                  {examinations.length > 0 && (
                    <div className="shrink-0">
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        Prepare From
                      </label>
                      <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setEmptySource('exam')}
                          className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                            emptySource === 'exam'
                              ? 'bg-white text-[#0F5132] shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Active Class Sheet
                        </button>
                        <button
                          type="button"
                          onClick={() => setEmptySource('class')}
                          className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                            emptySource === 'class'
                              ? 'bg-white text-[#0F5132] shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Custom Title
                        </button>
                      </div>
                    </div>
                  )}

                  {emptySource === 'exam' && examinations.length > 0 ? (
                    <div className="flex-1 min-w-[240px]">
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        Select Class &amp; Section
                      </label>
                      <select
                        value={selectedExamId}
                        onChange={(e) => setSelectedExamId(e.target.value)}
                        className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        {sortedExaminations.map((ex) => {
                          const cls = classes.find((c) => c.id === ex.classId);
                          return (
                            <option key={ex.id} value={ex.id}>
                              {cls?.name || 'Class'} (Sec {ex.section}) — {ex.name}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  ) : (
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                          Class
                        </label>
                        <select
                          value={emptyClassId}
                          onChange={(e) => setEmptyClassId(e.target.value)}
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                        >
                          {classes.map((cls) => (
                            <option key={cls.id} value={cls.id}>
                              {cls.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                          Section
                        </label>
                        <select
                          value={emptySection}
                          onChange={(e) => setEmptySection(e.target.value)}
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                        >
                          {(selectedEmptyClass?.sections || ['A']).map((sec) => (
                            <option key={sec} value={sec}>
                              Section {sec}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                          Sheet Title
                        </label>
                        <input
                          type="text"
                          value={customExamTitle}
                          onChange={(e) => setCustomExamTitle(e.target.value)}
                          placeholder="e.g., Annual Result 2026"
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Row 2: Subject Selector (for Subject-Wise), Extra Blank Rows & Options */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-end gap-3">
                  {sectionTab === 'empty-subject' && (
                    <div className="min-w-[220px] flex-1 max-w-xs">
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        Subject Sheet
                      </label>
                      <select
                        value={emptySubjectId}
                        onChange={(e) => setEmptySubjectId(e.target.value)}
                        className="w-full px-3 py-2 min-h-[44px] rounded-xl border border-slate-300 text-xs sm:text-sm bg-white"
                      >
                        <option value="all">
                          All Subjects ({emptyScopedSubjects.length} separate sheets)
                        </option>
                        {emptyScopedSubjects.map((sub) => (
                          <option key={sub.subjectId} value={sub.subjectId}>
                            {sub.subjectName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Extra Blank Rows
                    </label>
                    <select
                      value={emptyExtraRows}
                      onChange={(e) => setEmptyExtraRows(Number(e.target.value) || 0)}
                      className="px-3 py-2 min-h-[44px] rounded-xl border border-slate-300 text-xs sm:text-sm bg-white font-mono-num"
                    >
                      <option value={0}>None (0)</option>
                      <option value={3}>+3 Blank Rows</option>
                      <option value={5}>+5 Blank Rows</option>
                      <option value={10}>+10 Blank Rows</option>
                    </select>
                  </div>

                  {sectionTab === 'empty-subject' && emptySource === 'exam' && (
                    <button
                      type="button"
                      onClick={() => setIncludeSavedMarksInSubject((v) => !v)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        includeSavedMarksInSubject
                          ? 'border-[#0F5132] bg-emerald-50 text-[#0F5132]'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {includeSavedMarksInSubject ? (
                        <Eye className="w-4 h-4" />
                      ) : (
                        <EyeOff className="w-4 h-4" />
                      )}
                      {includeSavedMarksInSubject
                        ? 'Showing Saved Marks (Click for Empty)'
                        : 'Marks Empty (Blank Sheet)'}
                    </button>
                  )}
                </div>

                {/* Helpful Summary Line */}
                {effectiveEmptyExam && (
                  <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <div>
                      <strong className="text-slate-900">
                        {effectiveEmptyClassName} · Section {effectiveEmptyExam.section}
                      </strong>{' '}
                      · <span className="font-mono-num">{emptyOrderedStudents.length}</span> registered students
                      {emptyExtraRows > 0 && (
                        <>
                          {' '}
                          + <span className="font-mono-num">{emptyExtraRows}</span> blank rows
                        </>
                      )}{' '}
                      ·{' '}
                      <span className="font-mono-num">
                        {sectionTab === 'empty-subject'
                          ? `${emptyTargetSubjects.length} subject sheet${emptyTargetSubjects.length === 1 ? '' : 's'}`
                          : `${emptyScopedSubjects.length} subjects`}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Students are ordered strictly by Roll Number to match Marks Entry.
                    </div>
                  </div>
                )}
              </div>

              {/* Printable Empty Award List Sheets */}
              {effectiveEmptyExam && sectionTab === 'empty-class' && (
                <EmptyClassWiseAwardSheet
                  settings={settings}
                  exam={effectiveEmptyExam}
                  className={effectiveEmptyClassName}
                  orderedStudents={emptyOrderedStudents}
                  extraBlankRows={emptyExtraRows}
                />
              )}

              {effectiveEmptyExam && sectionTab === 'empty-subject' && (
                <div className="space-y-6">
                  {emptyTargetSubjects.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-600">
                      No subjects are configured for <strong>{effectiveEmptyClassName}</strong>. Add subjects in the Subjects menu first.
                    </div>
                  ) : (
                    emptyTargetSubjects.map((sub, idx) => (
                      <EmptySubjectWiseAwardSheet
                        key={sub.subjectId}
                        settings={settings}
                        exam={effectiveEmptyExam}
                        className={effectiveEmptyClassName}
                        subject={sub}
                        orderedStudents={emptyOrderedStudents}
                        extraBlankRows={emptyExtraRows}
                        includeSavedMarks={effectiveIncludeMarks}
                        markSheets={markSheets}
                        pageBreakBefore={idx > 0}
                        onExportSinglePdf={
                          emptyTargetSubjects.length > 1
                            ? () => void handleExportEmptySubjectPdf(sub)
                            : undefined
                        }
                        exportingPdf={exportingPdf}
                      />
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};
