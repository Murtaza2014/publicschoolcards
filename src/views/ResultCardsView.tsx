import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Palette,
  Printer,
  Scissors,
  Search,
  Square,
  User,
  Users,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  DEFAULT_LOGO_URL,
  type Examination,
  type SchoolSettings,
  type StudentAwardRow,
} from '../types/school';
import {
  computeAwardList,
  formatPosition,
  getClassInchargeInfo,
  naturalCompareRoll,
} from '../utils/calculations';
import {
  exportPrintSheetsToPdf,
  generateResultCardsPdf,
  type ResultCardDesign,
  type ResultCardTheme,
} from '../utils/exportPdf';

interface Props {
  initialExamId?: string;
  initialStudentId?: string;
  onExamChange?: (examId: string) => void;
}

/**
 * Renders a single fixed-dimension Result Card (exact 194mm x 137mm inside an A4 portrait half-slot).
 */
const PrintableResultCardSlot: React.FC<{
  row: StudentAwardRow;
  exam: Examination;
  className: string;
  settings: SchoolSettings;
  totalClassStudents: number;
  customRemark?: string;
  cardTheme: ResultCardTheme;
  cardDesign: ResultCardDesign;
}> = ({
  row,
  exam,
  className,
  settings,
  totalClassStudents,
  customRemark,
  cardTheme,
  cardDesign,
}) => {
  const isBw = cardTheme === 'bw';
  const isTranscript = cardDesign === 'executive-transcript';
  const isRoyal = cardDesign === 'royal-seal';
  const subCount = row.orderedSubjects.length;
  const useTwoColTable = subCount > 11;
  const compactTier = subCount > 8 ? 'ultra' : subCount > 6 ? 'compact' : 'normal';

  const examSubtitle = exam.name;

  const rowTextClass =
    compactTier === 'ultra'
      ? 'text-[6.7pt] leading-tight'
      : compactTier === 'compact'
        ? 'text-[7.4pt] leading-tight'
        : 'text-[8pt] leading-snug';
  const cellPadClass =
    compactTier === 'ultra'
      ? 'py-[1px] px-1'
      : compactTier === 'compact'
        ? 'py-[1.5px] px-1.5'
        : 'py-[2px] px-2';

  // Eliminate empty gap inside the 137mm card by scaling table body row height to available height
  const effectiveBodyRows = useTwoColTable ? Math.ceil(subCount / 2) : subCount;
  const bodyRowHeightClass = (() => {
    if (effectiveBodyRows <= 4) return 'h-[12.2mm]';
    if (effectiveBodyRows === 5) return 'h-[12.0mm]';
    if (effectiveBodyRows === 6) return 'h-[10.0mm]';
    if (effectiveBodyRows === 7) return 'h-[8.6mm]';
    if (effectiveBodyRows === 8) return 'h-[7.5mm]';
    if (effectiveBodyRows === 9) return 'h-[6.6mm]';
    if (effectiveBodyRows === 10) return 'h-[5.9mm]';
    if (effectiveBodyRows === 11) return 'h-[5.3mm]';
    return 'h-[4.7mm]';
  })();

  const remarkText = customRemark?.trim() || row.remarks;

  // Theme tokens for Official Color vs Classic B&W + Card Design
  const innerFrameBorder = isBw ? 'border-neutral-800' : 'border-slate-300';
  const tableBorder = isBw ? 'border-black' : 'border-slate-300';
  const cellBorder = isBw ? 'border-neutral-800' : 'border-slate-300';
  const thPrimaryClass = isBw
    ? isTranscript
      ? 'bg-neutral-900 text-white'
      : 'bg-neutral-200 text-black'
    : 'bg-[#0F5132] text-white';
  const thSubHeaderClass = undefined;
  void thSubHeaderClass;
  const zebraClass = isBw ? 'bg-neutral-50' : 'bg-slate-50/80';

  const getStatusColors = (status: StudentAwardRow['status']) => {
    if (isBw) {
      return isTranscript && status === 'Pass'
        ? 'bg-neutral-900 text-white'
        : 'bg-neutral-100 text-black';
    }
    if (status === 'Pass') return 'bg-emerald-50 text-[#0F5132]';
    return 'bg-red-50 text-red-700';
  };

  const renderAbsentMark = (label = 'AB') => (
    <span className={isBw ? 'font-bold text-black' : 'font-bold text-red-700'}>{label}</span>
  );

  const cornerBracketColor = isBw ? 'border-black' : 'border-[#0F5132]';

  return (
    <div className={`a4-card-slot ${isBw ? 'a4-card-slot--bw' : ''}`}>
      {/* Inner Frame */}
      <div
        className={`relative h-full flex flex-col border-[0.6pt] ${
          isTranscript ? 'rounded-[0.3mm]' : 'rounded-[0.8mm]'
        } px-[2.4mm] py-[1.7mm] ${innerFrameBorder} ${isBw ? 'text-black' : 'text-slate-900'}`}
      >
        {/* Decorative Corner Brackets for Honor Crest & Seal Design */}
        {isRoyal && (
          <>
            <span className={`pointer-events-none absolute top-[1mm] left-[1mm] w-[3.5mm] h-[3.5mm] border-t-[1.5pt] border-l-[1.5pt] ${cornerBracketColor}`} />
            <span className={`pointer-events-none absolute top-[1mm] right-[1mm] w-[3.5mm] h-[3.5mm] border-t-[1.5pt] border-r-[1.5pt] ${cornerBracketColor}`} />
            <span className={`pointer-events-none absolute bottom-[1mm] left-[1mm] w-[3.5mm] h-[3.5mm] border-b-[1.5pt] border-l-[1.5pt] ${cornerBracketColor}`} />
            <span className={`pointer-events-none absolute bottom-[1mm] right-[1mm] w-[3.5mm] h-[3.5mm] border-b-[1.5pt] border-r-[1.5pt] ${cornerBracketColor}`} />
          </>
        )}

        <div>
          {/* HEADER VARIANT 1: Executive Board Transcript */}
          {isTranscript && (
            <>
              <div
                className={`flex items-center justify-between text-[5.7pt] font-mono-num font-bold uppercase tracking-wider pb-[0.8mm] ${
                  isBw ? 'text-neutral-800' : 'text-slate-600'
                }`}
              >
                <span>
                  Transcript No: {row.student.rollNumber}-{exam.session.replace(/\s+/g, '')}
                </span>
                <span className="font-sans tracking-[0.18em]">Official Examination Transcript</span>
                <span>Session {exam.session}</span>
              </div>

              <div
                className={`flex items-center gap-2.5 px-2.5 py-[1.4mm] ${
                  isBw
                    ? 'bg-white text-black border-t-[0.9pt] border-b-[1.4pt] border-black'
                    : 'bg-[#0F5132] text-white border-b-[1.6pt] border-b-amber-600'
                }`}
              >
                <div className="w-[11mm] h-[11mm] rounded-full bg-white p-[0.5mm] shrink-0 flex items-center justify-center overflow-hidden">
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
                <div className="flex-1 min-w-0 text-left">
                  <div
                    className={`font-display font-bold text-[9.5pt] leading-tight tracking-wide uppercase truncate ${
                      isBw ? 'text-black' : 'text-white'
                    }`}
                  >
                    {settings.schoolName}
                  </div>
                  <div
                    className={`text-[6.8pt] font-medium mt-[0.4mm] truncate ${
                      isBw ? 'text-neutral-700' : 'text-emerald-100'
                    }`}
                  >
                    {examSubtitle} · Exam Date: {exam.examDate || exam.session}
                  </div>
                </div>
                {row.student.photoUrl ? (
                  <div
                    className={`w-[10.5mm] h-[12.2mm] bg-white p-[0.4mm] shrink-0 overflow-hidden flex items-center justify-center ${
                      isBw ? 'border border-black' : ''
                    }`}
                  >
                    <img
                      src={row.student.photoUrl}
                      alt={row.student.studentName}
                      className={`w-full h-full object-cover ${isBw ? 'grayscale contrast-115' : ''}`}
                    />
                  </div>
                ) : (
                  <div
                    className={`w-[18mm] bg-white text-black shrink-0 py-[0.8mm] px-1 text-center ${
                      isBw ? 'border border-black' : ''
                    }`}
                  >
                    <div className="text-[5pt] font-bold uppercase tracking-wider text-neutral-600 leading-none">
                      Roll No.
                    </div>
                    <div className="font-mono-num font-bold text-[8.8pt] leading-tight mt-[0.4mm] truncate">
                      {row.student.rollNumber}
                    </div>
                  </div>
                )}
              </div>

              {/* 4-Box Student Dossier Strip */}
              <div
                className={`mt-[1.3mm] grid grid-cols-12 border ${tableBorder} text-[7.1pt] bg-white`}
              >
                <div className={`col-span-4 px-2 py-[0.8mm] border-r ${cellBorder} min-w-0`}>
                  <div className={`text-[5.2pt] font-bold uppercase tracking-wider ${isBw ? 'text-neutral-600' : 'text-slate-500'}`}>
                    Candidate Name
                  </div>
                  <div className="font-bold truncate">{row.student.studentName}</div>
                </div>
                <div className={`col-span-4 px-2 py-[0.8mm] border-r ${cellBorder} min-w-0`}>
                  <div className={`text-[5.2pt] font-bold uppercase tracking-wider ${isBw ? 'text-neutral-600' : 'text-slate-500'}`}>
                    Father / Guardian
                  </div>
                  <div className="font-semibold truncate">{row.student.fatherName}</div>
                </div>
                <div className={`col-span-2 px-2 py-[0.8mm] border-r ${cellBorder} min-w-0`}>
                  <div className={`text-[5.2pt] font-bold uppercase tracking-wider ${isBw ? 'text-neutral-600' : 'text-slate-500'}`}>
                    Class / Sec
                  </div>
                  <div className="font-bold truncate">
                    {className} ({row.student.section})
                  </div>
                </div>
                <div className="col-span-2 px-2 py-[0.8mm] min-w-0 text-right">
                  <div className={`text-[5.2pt] font-bold uppercase tracking-wider ${isBw ? 'text-neutral-600' : 'text-slate-500'}`}>
                    Roll No.
                  </div>
                  <div className="font-mono-num font-bold truncate">{row.student.rollNumber}</div>
                </div>
              </div>
            </>
          )}

          {/* HEADER VARIANT 2: Honor Crest & Seal */}
          {isRoyal && (
            <>
              <div
                className={
                  isBw
                    ? 'bg-white text-black border-b-[1.5pt] border-black pb-[1.3mm] px-1 flex items-center justify-between gap-2'
                    : 'bg-emerald-50/70 text-slate-900 border-b-[1.5pt] border-[#0F5132] pb-[1.3mm] px-2 pt-[0.6mm] rounded-t-[0.6mm] flex items-center justify-between gap-2'
                }
              >
                {/* Left Plaque: Roll No. */}
                <div
                  className={`w-[19mm] shrink-0 border rounded-[0.6mm] py-[0.8mm] px-1 text-center bg-white ${
                    isBw ? 'border-black' : 'border-[#0F5132]'
                  }`}
                >
                  <div className={`text-[5pt] font-bold uppercase tracking-wider leading-none ${isBw ? 'text-neutral-700' : 'text-[#0F5132]'}`}>
                    Roll Number
                  </div>
                  <div className="font-mono-num font-bold text-[8.8pt] leading-tight mt-[0.4mm] truncate">
                    {row.student.rollNumber}
                  </div>
                </div>

                {/* Center: Crest + School Name + Certificate Subtitle */}
                <div className="flex-1 min-w-0 flex items-center justify-center gap-2">
                  <div
                    className={`w-[11.5mm] h-[11.5mm] rounded-full bg-white p-[0.5mm] shrink-0 flex items-center justify-center overflow-hidden ${
                      isBw ? '' : 'border border-[#0F5132]'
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
                  <div className="min-w-0 text-center">
                    <div className={`font-display font-bold text-[9.4pt] leading-tight tracking-wide uppercase truncate ${isBw ? 'text-black' : 'text-[#0F5132]'}`}>
                      {settings.schoolName}
                    </div>
                    <div className={`text-[6.2pt] font-bold uppercase tracking-[0.16em] mt-[0.4mm] ${isBw ? 'text-neutral-800' : 'text-amber-700'}`}>
                      Certificate of Academic Progress
                    </div>
                    <div className={`text-[6.8pt] font-medium mt-[0.2mm] truncate ${isBw ? 'text-neutral-700' : 'text-slate-700'}`}>
                      {examSubtitle} · Session {exam.session}
                    </div>
                  </div>
                </div>

                {/* Right: Photo or Class/Sec Plaque */}
                {row.student.photoUrl ? (
                  <div className={`w-[11mm] h-[12.8mm] bg-white p-[0.4mm] shrink-0 overflow-hidden flex items-center justify-center border rounded-[0.5mm] ${isBw ? 'border-black' : 'border-[#0F5132]'}`}>
                    <img
                      src={row.student.photoUrl}
                      alt={row.student.studentName}
                      className={`w-full h-full object-cover ${isBw ? 'grayscale contrast-115' : ''}`}
                    />
                  </div>
                ) : (
                  <div
                    className={`w-[19mm] shrink-0 border rounded-[0.6mm] py-[0.8mm] px-1 text-center bg-white ${
                      isBw ? 'border-black' : 'border-[#0F5132]'
                    }`}
                  >
                    <div className={`text-[5pt] font-bold uppercase tracking-wider leading-none ${isBw ? 'text-neutral-700' : 'text-[#0F5132]'}`}>
                      Class / Sec
                    </div>
                    <div className="font-bold text-[7.6pt] leading-tight mt-[0.5mm] truncate">
                      {className}-{row.student.section}
                    </div>
                  </div>
                )}
              </div>

              {/* Centered Candidate Banner */}
              <div
                className={`mt-[1.3mm] border rounded-[0.6mm] px-2.5 py-[1mm] flex items-center justify-between gap-3 text-[7.2pt] ${tableBorder} ${
                  isBw ? 'bg-neutral-50' : 'bg-slate-50/70'
                }`}
              >
                <div className="min-w-0 truncate">
                  <span className={`font-semibold ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>Student: </span>
                  <span className="font-bold uppercase">{row.student.studentName}</span>
                  <span className={`mx-1.5 ${isBw ? 'text-neutral-500' : 'text-slate-400'}`}>|</span>
                  <span className={`font-semibold ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>S/O · D/O: </span>
                  <span className="font-semibold">{row.student.fatherName}</span>
                </div>
                <div className="shrink-0 font-mono-num text-[7pt]">
                  <span className={`font-semibold ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>Date: </span>
                  <span className="font-semibold">{exam.examDate || exam.session}</span>
                </div>
              </div>
            </>
          )}

          {/* HEADER VARIANT 3: Classic Institutional */}
          {cardDesign === 'classic-institutional' && (
            <>
              <div
                className={
                  isBw
                    ? 'bg-white text-black border-b-[1.5pt] border-black pb-[1.4mm] px-1 flex items-center gap-2.5'
                    : 'bg-[#0F5132] text-white rounded-[0.8mm] border-b-[1.8pt] border-b-amber-600 px-2.5 py-[1.5mm] flex items-center gap-2.5'
                }
              >
                <div
                  className={`w-[12mm] h-[12mm] rounded-full bg-white p-[0.6mm] shrink-0 flex items-center justify-center overflow-hidden ${
                    isBw ? '' : 'border border-amber-200/80'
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

                <div className="flex-1 min-w-0 text-center px-1">
                  <div
                    className={`font-display font-bold text-[9.8pt] leading-tight tracking-wide uppercase truncate ${
                      isBw ? 'text-black' : 'text-white'
                    }`}
                  >
                    {settings.schoolName}
                  </div>
                  <div
                    className={`text-[6.4pt] font-bold uppercase tracking-[0.16em] mt-[0.5mm] ${
                      isBw ? 'text-neutral-700' : 'text-amber-200'
                    }`}
                  >
                    Official Academic Result Card
                  </div>
                  <div
                    className={`text-[7pt] font-medium mt-[0.3mm] truncate ${
                      isBw ? 'text-neutral-800' : 'text-emerald-50'
                    }`}
                  >
                    {examSubtitle} · Session {exam.session}
                  </div>
                </div>

                {row.student.photoUrl ? (
                  <div
                    className={`w-[11mm] h-[13mm] bg-white p-[0.4mm] shrink-0 overflow-hidden flex items-center justify-center border rounded-[0.5mm] ${
                      isBw ? 'border-black' : 'border-white/90'
                    }`}
                  >
                    <img
                      src={row.student.photoUrl}
                      alt={row.student.studentName}
                      className={`w-full h-full object-cover ${isBw ? 'grayscale contrast-115' : ''}`}
                    />
                  </div>
                ) : (
                  <div
                    className={`w-[18.5mm] shrink-0 rounded-[0.6mm] border text-center py-[0.9mm] px-1 ${
                      isBw
                        ? 'bg-neutral-50 border-black text-black'
                        : 'bg-white border-amber-500/80 text-slate-900'
                    }`}
                  >
                    <div
                      className={`text-[5.2pt] font-bold uppercase tracking-wider leading-none ${
                        isBw ? 'text-neutral-700' : 'text-[#0F5132]'
                      }`}
                    >
                      Roll No.
                    </div>
                    <div className="font-mono-num font-bold text-[8.8pt] leading-tight mt-[0.5mm] truncate">
                      {row.student.rollNumber}
                    </div>
                  </div>
                )}
              </div>

              {/* Structured 2-Row Student Particulars Grid */}
              <div
                className={`mt-[1.4mm] border rounded-[0.7mm] overflow-hidden text-[7.3pt] ${tableBorder} ${
                  isBw ? 'bg-neutral-50 text-black' : 'bg-slate-50/70 text-slate-900'
                }`}
              >
                <div className={`grid grid-cols-12 border-b ${cellBorder}`}>
                  <div className={`col-span-6 px-2 py-[0.8mm] border-r ${cellBorder} min-w-0 truncate`}>
                    <span className={`font-semibold ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                      Student Name:{' '}
                    </span>
                    <span className="font-bold">{row.student.studentName}</span>
                  </div>
                  <div className="col-span-6 px-2 py-[0.8mm] min-w-0 truncate">
                    <span className={`font-semibold ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                      Father&apos;s Name:{' '}
                    </span>
                    <span className="font-medium">{row.student.fatherName}</span>
                  </div>
                </div>
                <div className="grid grid-cols-12 bg-white">
                  <div className={`col-span-3 px-2 py-[0.8mm] border-r ${cellBorder} min-w-0 truncate`}>
                    <span className={`font-semibold ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                      Roll No:{' '}
                    </span>
                    <span className="font-mono-num font-bold">{row.student.rollNumber}</span>
                  </div>
                  <div className={`col-span-5 px-2 py-[0.8mm] border-r ${cellBorder} min-w-0 truncate`}>
                    <span className={`font-semibold ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                      Class:{' '}
                    </span>
                    <span className="font-semibold">
                      {className} (Sec {row.student.section})
                    </span>
                  </div>
                  <div className="col-span-4 px-2 py-[0.8mm] min-w-0 truncate text-right">
                    <span className={`font-semibold ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                      Exam Date:{' '}
                    </span>
                    <span className="font-mono-num font-medium">{exam.examDate || exam.session}</span>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Subject-Wise Result Table */}
          <div className="mt-[1.4mm]">
            {useTwoColTable ? (
              <table className={`w-full border-collapse border ${tableBorder} text-[6.8pt]`}>
                <thead>
                  <tr className={thPrimaryClass}>
                    <th className={`border ${cellBorder} py-1 px-1.5 text-left`}>Subject</th>
                    <th className={`border ${cellBorder} py-1 px-1 text-center w-10`}>Total</th>
                    <th className={`border ${cellBorder} py-1 px-1 text-center w-10`}>Obt.</th>
                    <th className={`border ${cellBorder} py-1 px-1.5 text-left`}>Subject</th>
                    <th className={`border ${cellBorder} py-1 px-1 text-center w-10`}>Total</th>
                    <th className={`border ${cellBorder} py-1 px-1 text-center w-10`}>Obt.</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: Math.ceil(subCount / 2) }).map((_, i) => {
                    const left = row.orderedSubjects[i];
                    const right = row.orderedSubjects[i + Math.ceil(subCount / 2)];
                    return (
                      <tr
                        key={i}
                        className={`${bodyRowHeightClass} ${i % 2 === 1 ? zebraClass : 'bg-white'}`}
                      >
                        <td className={`border ${cellBorder} py-[1.4px] px-1.5 align-middle font-medium truncate max-w-[45mm]`}>
                          {left?.subjectName || ''}
                        </td>
                        <td className={`border ${cellBorder} py-[1.4px] px-1 align-middle text-center font-mono-num`}>
                          {left?.totalMax ?? ''}
                        </td>
                        <td className={`border ${cellBorder} py-[1.4px] px-1 align-middle text-center font-mono-num font-bold`}>
                          {left ? (left.isFullyAbsent ? renderAbsentMark('AB') : left.totalObtained) : ''}
                        </td>
                        <td className={`border ${cellBorder} py-[1.4px] px-1.5 align-middle font-medium truncate max-w-[45mm]`}>
                          {right?.subjectName || ''}
                        </td>
                        <td className={`border ${cellBorder} py-[1.4px] px-1 align-middle text-center font-mono-num`}>
                          {right?.totalMax ?? ''}
                        </td>
                        <td className={`border ${cellBorder} py-[1.4px] px-1 align-middle text-center font-mono-num font-bold`}>
                          {right ? (right.isFullyAbsent ? renderAbsentMark('AB') : right.totalObtained) : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <table className={`w-full table-fixed border-collapse border ${tableBorder} ${rowTextClass}`}>
                <thead>
                  <tr className={thPrimaryClass}>
                    <th className={`border ${cellBorder} ${cellPadClass} text-center w-[9mm]`}>Sr.</th>
                    <th className={`border ${cellBorder} ${cellPadClass} text-left`}>Subject</th>
                    <th className={`border ${cellBorder} ${cellPadClass} text-center w-[24mm]`}>
                      Total Marks
                    </th>
                    <th className={`border ${cellBorder} ${cellPadClass} text-center w-[26mm]`}>
                      Obtained Marks
                    </th>
                    <th className={`border ${cellBorder} ${cellPadClass} text-center w-[16mm]`}>%</th>
                  </tr>
                </thead>
                <tbody>
                  {row.orderedSubjects.map((sub, i) => {
                    const pct =
                      sub.totalMax > 0 ? Math.round((sub.totalObtained / sub.totalMax) * 100) : 0;
                    return (
                      <tr
                        key={sub.subjectId}
                        className={`${bodyRowHeightClass} ${i % 2 === 1 ? zebraClass : 'bg-white'}`}
                      >
                        <td
                          className={`border ${cellBorder} ${cellPadClass} align-middle text-center font-mono-num ${
                            isBw ? 'text-neutral-800' : 'text-slate-600'
                          }`}
                        >
                          {i + 1}
                        </td>
                        <td className={`border ${cellBorder} ${cellPadClass} align-middle font-medium truncate`}>
                          {sub.subjectName}
                        </td>
                        <td className={`border ${cellBorder} ${cellPadClass} align-middle text-center font-mono-num`}>
                          {sub.totalMax}
                        </td>
                        <td className={`border ${cellBorder} ${cellPadClass} align-middle text-center font-mono-num font-bold`}>
                          {sub.isFullyAbsent ? renderAbsentMark('Absent') : sub.totalObtained}
                        </td>
                        <td className={`border ${cellBorder} ${cellPadClass} align-middle text-center font-mono-num`}>
                          {sub.isFullyAbsent ? '—' : `${pct}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Bottom Summary + Remarks + Signatures */}
        <div className="pt-[1.4mm] flex-1 flex flex-col justify-between min-h-0">
          <div>
            {/* Single 6-Cell Executive Summary Strip */}
            <div className={`grid grid-cols-6 border ${tableBorder} rounded-[0.8mm] overflow-hidden text-center`}>
              <div className={`py-[1mm] px-1 ${zebraClass} border-r ${cellBorder}`}>
                <div className={`text-[5.9pt] font-semibold uppercase tracking-wide ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                  Grand Total
                </div>
                <div className="text-[8.4pt] font-mono-num font-bold mt-[0.2mm]">{row.grandTotal}</div>
              </div>
              <div className={`py-[1mm] px-1 ${zebraClass} border-r ${cellBorder}`}>
                <div className={`text-[5.9pt] font-semibold uppercase tracking-wide ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                  Obtained
                </div>
                <div className="text-[8.4pt] font-mono-num font-bold mt-[0.2mm]">
                  {row.status === 'Absent' ? 'Absent' : row.obtainedTotal}
                </div>
              </div>
              <div className={`py-[1mm] px-1 ${zebraClass} border-r ${cellBorder}`}>
                <div className={`text-[5.9pt] font-semibold uppercase tracking-wide ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                  Percentage
                </div>
                <div className="text-[8.4pt] font-mono-num font-bold mt-[0.2mm]">
                  {row.status === 'Absent' ? '0.00%' : `${row.percentage.toFixed(2)}%`}
                </div>
              </div>
              <div className={`py-[1mm] px-1 ${zebraClass} border-r ${cellBorder}`}>
                <div className={`text-[5.9pt] font-semibold uppercase tracking-wide ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                  Grade
                </div>
                <div className={`text-[8.4pt] font-bold mt-[0.2mm] ${isBw ? 'text-black' : 'text-[#0F5132]'}`}>
                  {row.grade}
                </div>
              </div>
              <div className={`py-[1mm] px-1 ${zebraClass} border-r ${cellBorder}`}>
                <div className={`text-[5.9pt] font-semibold uppercase tracking-wide ${isBw ? 'text-neutral-700' : 'text-slate-500'}`}>
                  Position
                </div>
                <div className="text-[8.4pt] font-mono-num font-bold mt-[0.2mm]">
                  {row.rank > 0 ? `${formatPosition(row.rank)} / ${totalClassStudents}` : '—'}
                </div>
              </div>
              <div className={`py-[1mm] px-1 ${getStatusColors(row.status)}`}>
                <div className={`text-[5.9pt] font-semibold uppercase tracking-wide ${isBw ? 'text-neutral-700' : 'opacity-80'}`}>
                  Status
                </div>
                <div className="text-[8.4pt] font-bold uppercase mt-[0.2mm]">{row.status}</div>
              </div>
            </div>

            {/* Remarks */}
            <div className="mt-[1.3mm] text-[7.1pt] flex items-baseline gap-1.5 min-w-0">
              <span className={`font-bold shrink-0 ${isBw ? 'text-black' : 'text-[#0F5132]'}`}>
                Remarks:
              </span>
              <span
                className={`flex-1 min-w-0 border-b italic truncate pb-[0.5px] ${
                  isBw ? 'border-black text-neutral-900' : 'border-slate-300 text-slate-800'
                }`}
              >
                {remarkText}
              </span>
            </div>
          </div>

          {/* FOOTER SIGNATURES VARIANT */}
          <div>
            {(() => {
              const classIncharge = getClassInchargeInfo(settings, exam.classId, exam.section);
              const inchargeLabel = classIncharge.name
                ? `Class Incharge (${classIncharge.name})`
                : 'Class Teacher';
              const headLabel = settings.headTeacherName
                ? `Head Teacher (${settings.headTeacherName})`
                : 'Head Teacher / Principal';

              if (isTranscript) {
                return (
                  <div className="mt-[1.4mm] grid grid-cols-12 gap-2 items-end">
                    <div className={`col-span-3 border ${cellBorder} px-1.5 pt-[1.2mm] pb-[0.6mm] text-center text-[6.1pt] font-semibold`}>
                      <div className="h-[3.8mm] flex items-end justify-center">
                        {classIncharge.signatureUrl && (
                          <img
                            src={classIncharge.signatureUrl}
                            alt="Class Incharge Signature"
                            className={`max-h-[3.8mm] max-w-full object-contain ${isBw ? 'grayscale contrast-150' : ''}`}
                          />
                        )}
                      </div>
                      <div className="truncate">{inchargeLabel}</div>
                    </div>
                    <div className={`col-span-3 border ${cellBorder} px-1.5 pt-[1.2mm] pb-[0.6mm] text-center text-[6.1pt] font-semibold`}>
                      <div className="h-[3.8mm]" />
                      <div className="truncate">Parent / Guardian</div>
                    </div>
                    <div className={`col-span-4 border ${cellBorder} px-1.5 pt-[1.2mm] pb-[0.6mm] text-center text-[6.1pt] font-semibold`}>
                      <div className="h-[3.8mm] flex items-end justify-center">
                        {settings.headTeacherSignature && (
                          <img
                            src={settings.headTeacherSignature}
                            alt="Head Teacher Signature"
                            className={`max-h-[3.8mm] max-w-full object-contain ${isBw ? 'grayscale contrast-150' : ''}`}
                          />
                        )}
                      </div>
                      <div className="truncate">{headLabel}</div>
                    </div>
                    <div
                      className={`col-span-2 border border-dashed ${cellBorder} px-1 pt-[3.4mm] pb-[0.6mm] text-center text-[5.8pt] font-bold uppercase tracking-wider truncate ${
                        isBw ? 'text-neutral-700' : 'text-slate-500'
                      }`}
                    >
                      Stamp
                    </div>
                  </div>
                );
              }

              if (isRoyal) {
                return (
                  <div className="mt-[1.4mm] grid grid-cols-12 gap-3 items-end">
                    <div className="col-span-3 text-center">
                      <div className="h-[3.6mm] flex items-end justify-center">
                        {classIncharge.signatureUrl && (
                          <img
                            src={classIncharge.signatureUrl}
                            alt="Class Incharge Signature"
                            className={`max-h-[3.6mm] max-w-full object-contain ${isBw ? 'grayscale contrast-150' : ''}`}
                          />
                        )}
                      </div>
                      <div
                        className={`border-t pt-[0.5mm] text-[6.3pt] font-semibold truncate ${
                          isBw ? 'border-black text-black' : 'border-slate-400 text-slate-800'
                        }`}
                      >
                        {inchargeLabel}
                      </div>
                    </div>
                    <div className="col-span-3 text-center">
                      <div className="h-[3.6mm]" />
                      <div
                        className={`border-t pt-[0.5mm] text-[6.3pt] font-semibold truncate ${
                          isBw ? 'border-black text-black' : 'border-slate-400 text-slate-800'
                        }`}
                      >
                        Parent / Guardian
                      </div>
                    </div>
                    <div className="col-span-4 text-center">
                      <div className="h-[3.6mm] flex items-end justify-center">
                        {settings.headTeacherSignature && (
                          <img
                            src={settings.headTeacherSignature}
                            alt="Head Teacher Signature"
                            className={`max-h-[3.6mm] max-w-full object-contain ${isBw ? 'grayscale contrast-150' : ''}`}
                          />
                        )}
                      </div>
                      <div
                        className={`border-t pt-[0.5mm] text-[6.3pt] font-semibold truncate ${
                          isBw ? 'border-black text-black' : 'border-slate-400 text-slate-800'
                        }`}
                      >
                        {settings.headTeacherName
                          ? `Head Teacher (${settings.headTeacherName})`
                          : "Head Teacher's Signature"}
                      </div>
                    </div>
                    <div
                      className={`col-span-2 border border-dashed rounded-[0.5mm] py-[1.4mm] text-center text-[5.5pt] font-bold uppercase tracking-wider ${
                        isBw ? 'border-neutral-700 text-neutral-700' : 'border-slate-400 text-slate-500'
                      }`}
                    >
                      Official Seal
                    </div>
                  </div>
                );
              }

              return (
                <div
                  className={`mt-[1.4mm] grid grid-cols-3 gap-5 text-center text-[6.5pt] font-semibold items-end ${
                    isBw ? 'text-black' : 'text-slate-800'
                  }`}
                >
                  <div>
                    <div className="h-[3.6mm] flex items-end justify-center">
                      {classIncharge.signatureUrl && (
                        <img
                          src={classIncharge.signatureUrl}
                          alt="Class Incharge Signature"
                          className={`max-h-[3.6mm] max-w-full object-contain ${isBw ? 'grayscale contrast-150' : ''}`}
                        />
                      )}
                    </div>
                    <div className={`border-t pt-[0.5mm] truncate ${isBw ? 'border-black' : 'border-slate-400'}`}>
                      {classIncharge.name ? `Class Incharge (${classIncharge.name})` : 'Class Teacher Signature'}
                    </div>
                  </div>
                  <div>
                    <div className="h-[3.6mm]" />
                    <div className={`border-t pt-[0.5mm] truncate ${isBw ? 'border-black' : 'border-slate-400'}`}>
                      Parent / Guardian Signature
                    </div>
                  </div>
                  <div>
                    <div className="h-[3.6mm] flex items-end justify-center">
                      {settings.headTeacherSignature && (
                        <img
                          src={settings.headTeacherSignature}
                          alt="Head Teacher Signature"
                          className={`max-h-[3.6mm] max-w-full object-contain ${isBw ? 'grayscale contrast-150' : ''}`}
                        />
                      )}
                    </div>
                    <div className={`border-t pt-[0.5mm] truncate ${isBw ? 'border-black' : 'border-slate-400'}`}>
                      {settings.headTeacherName
                        ? `Head Teacher (${settings.headTeacherName})`
                        : "Head Teacher's Signature"}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div
              className={`mt-[0.7mm] text-center text-[5.5pt] font-medium tracking-wider ${
                isBw ? 'text-neutral-700' : 'text-slate-500'
              }`}
            >
              Prepared by Ghulam Murtaza · 03457670878
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ResultCardsView: React.FC<Props> = ({
  initialExamId,
  initialStudentId,
  onExamChange,
}) => {
  const { settings, classes, students, examinations, markSheets, showToast } = useSchool();

  const [selectedExamId, setSelectedExamId] = useState<string>(initialExamId || '');
  const [cardDesign, setCardDesign] = useState<ResultCardDesign>('executive-transcript');
  const [cardTheme, setCardTheme] = useState<ResultCardTheme>('bw');
  const [mode, setMode] = useState<'class' | 'individual'>(initialStudentId ? 'individual' : 'class');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(initialStudentId || '');
  const [studentFilter, setStudentFilter] = useState('');
  const [sortBy, setSortBy] = useState<'roll' | 'rank'>('roll');
  const [customRemarks, setCustomRemarks] = useState<Record<string, string>>({});
  const [customSelectedIds, setCustomSelectedIds] = useState<Set<string> | null>(null);
  const [showStudentPicker, setShowStudentPicker] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<{ current: number; total: number } | null>(null);

  const sheetsContainerRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    setCustomSelectedIds(null);
  }, [selectedExamId]);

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

  useEffect(() => {
    if (initialStudentId) {
      setSelectedStudentId(initialStudentId);
      setMode('individual');
    }
  }, [initialStudentId]);

  const activeExam = useMemo(
    () => sortedExaminations.find((e) => e.id === selectedExamId) || null,
    [sortedExaminations, selectedExamId]
  );

  const activeClass = useMemo(
    () => (activeExam ? classes.find((c) => c.id === activeExam.classId) || null : null),
    [classes, activeExam]
  );

  const allClassRows = useMemo(() => {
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

  useEffect(() => {
    if (allClassRows.length > 0 && !allClassRows.some((r) => r.student.id === selectedStudentId)) {
      setSelectedStudentId(allClassRows[0].student.id);
    }
  }, [allClassRows, selectedStudentId]);

  const filteredClassRows = useMemo(() => {
    const q = studentFilter.trim().toLowerCase();
    if (!q) return allClassRows;
    return allClassRows.filter(
      (r) =>
        r.student.rollNumber.toLowerCase().includes(q) ||
        r.student.studentName.toLowerCase().includes(q) ||
        r.student.fatherName.toLowerCase().includes(q)
    );
  }, [allClassRows, studentFilter]);

  const displayedRows = useMemo(() => {
    if (mode === 'individual') {
      const found = allClassRows.find((r) => r.student.id === selectedStudentId);
      return found ? [found] : [];
    }
    if (customSelectedIds === null) return filteredClassRows;
    return filteredClassRows.filter((r) => customSelectedIds.has(r.student.id));
  }, [mode, allClassRows, selectedStudentId, filteredClassRows, customSelectedIds]);

  const toggleStudentSelection = (studentId: string) => {
    setCustomSelectedIds((prev) => {
      const next = new Set(prev ?? allClassRows.map((r) => r.student.id));
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next.size === allClassRows.length ? null : next;
    });
  };

  const selectAllVisibleStudents = () => {
    setCustomSelectedIds(null);
  };

  const clearSelectedStudents = () => {
    setCustomSelectedIds(new Set());
  };

  // Pair currently selected student(s) strictly into exact 2-cards-per-A4-page sheets
  const a4Sheets = useMemo(() => {
    const sheets: [StudentAwardRow, StudentAwardRow | null][] = [];
    for (let i = 0; i < displayedRows.length; i += 2) {
      sheets.push([displayedRows[i], displayedRows[i + 1] || null]);
    }
    return sheets;
  }, [displayedRows]);

  const buildPdfFilename = () => {
    if (!activeExam) return 'Result_Cards';
    if (displayedRows.length === 1) {
      const s = displayedRows[0].student;
      return `Result_Card_Roll_${s.rollNumber}_${s.studentName}`;
    }
    return `Result_Cards_${activeClass?.name || 'Class'}_Sec_${activeExam.section}_${activeExam.name}_${displayedRows.length}_Students`;
  };

  const handleExportPdf = async () => {
    if (!activeExam || displayedRows.length === 0) return;
    setGeneratingPdf(true);
    setPdfProgress({ current: 1, total: a4Sheets.length });

    const filename = buildPdfFilename();
    try {
      if (sheetsContainerRef.current) {
        try {
          const exportedPages = await exportPrintSheetsToPdf({
            containerEl: sheetsContainerRef.current,
            filename,
            onProgress: (current, total) => setPdfProgress({ current, total }),
          });
          showToast(
            displayedRows.length === 1
              ? `Exported high-quality PDF for ${displayedRows[0].student.studentName}.`
              : `Exported high-quality PDF (${displayedRows.length} selected cards across ${exportedPages} A4 page${exportedPages === 1 ? '' : 's'}).`
          );
          return;
        } catch {
          // Graceful fallback to vector jsPDF layout if DOM capture is blocked by browser constraints
        }
      }

      await generateResultCardsPdf({
        settings,
        exam: activeExam,
        className: activeClass?.name || 'Class',
        rows: displayedRows,
        totalClassStudents: allClassRows.length,
        customRemarks,
        filename,
        cardTheme,
        cardDesign,
        includeQrCode: false,
      });
      showToast(
        displayedRows.length === 1
          ? `Exported Result Card PDF for ${displayedRows[0].student.studentName}.`
          : `Exported PDF (${displayedRows.length} selected cards across ${a4Sheets.length} A4 page${a4Sheets.length === 1 ? '' : 's'}).`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setGeneratingPdf(false);
      setPdfProgress(null);
    }
  };

  const handlePrintSelected = () => {
    if (a4Sheets.length === 0) return;
    const prevTitle = document.title;
    const cleanTitle = buildPdfFilename().replace(/[^a-zA-Z0-9_-]+/g, '_');
    document.title = cleanTitle;

    const restoreTitle = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    window.print();
    window.setTimeout(restoreTitle, 3000);
  };

  const activeIndividualRow = allClassRows.find((r) => r.student.id === selectedStudentId) || null;

  return (
    <div className="print-view-root space-y-5">
      {/* Action Header (Hidden when printing) */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Student Result Cards — 2 Per A4 Page
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Generates official Student Result Cards with subject-wise marks, class position, and report summary, fitting 2 cards per A4 sheet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!activeExam || displayedRows.length === 0 || generatingPdf}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[#0F5132] bg-emerald-50/70 text-[#0F5132] text-xs sm:text-sm font-semibold hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            {generatingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {generatingPdf
              ? pdfProgress
                ? `Exporting PDF (${pdfProgress.current}/${pdfProgress.total})...`
                : 'Exporting PDF...'
              : displayedRows.length === 1
                ? 'Export PDF (1 Card)'
                : `Export PDF (${displayedRows.length} Cards · ${a4Sheets.length} Page${a4Sheets.length === 1 ? '' : 's'})`}
          </button>
          <button
            type="button"
            onClick={handlePrintSelected}
            disabled={a4Sheets.length === 0 || generatingPdf}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-xs sm:text-sm font-medium hover:bg-[#0c4228] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print ({displayedRows.length} Card{displayedRows.length === 1 ? '' : 's'})
          </button>
        </div>
      </div>

      {examinations.length === 0 ? (
        <div className="no-print bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <p className="text-base font-bold text-slate-900">No class assessments available</p>
          <p className="text-sm text-slate-600 mt-1">
            Add classes, subjects, and enter marks to generate printable A4 result cards.
          </p>
        </div>
      ) : (
        <>
          {/* Filter & Mode Toolbar (Hidden on Print) */}
          <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Class Assessment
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
                        {ex.name} — {cls?.name || 'Class'} (Sec {ex.section})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Card Design Template
                </label>
                <select
                  value={cardDesign}
                  onChange={(e) => setCardDesign(e.target.value as ResultCardDesign)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white font-medium"
                >
                  <option value="executive-transcript">Board Transcript (New)</option>
                  <option value="royal-seal">Honor Crest &amp; Seal (New)</option>
                  <option value="classic-institutional">Classic Institutional</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Card Style
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setCardTheme('bw')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-2.5 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                      cardTheme === 'bw' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Classic B&amp;W
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardTheme('color')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-2.5 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                      cardTheme === 'color' ? 'bg-white text-[#0F5132] shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <Palette className="w-3.5 h-3.5" />
                    Official Color
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  View Mode
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setMode('class')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                      mode === 'class' ? 'bg-white text-[#0F5132] shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    Full Class
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('individual')}
                    className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer ${
                      mode === 'individual' ? 'bg-white text-[#0F5132] shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    <User className="w-3.5 h-3.5" />
                    Single Student
                  </button>
                </div>
              </div>

              {mode === 'individual' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select Student
                  </label>
                  <select
                    value={selectedStudentId}
                    onChange={(e) => setSelectedStudentId(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {allClassRows.map((r) => (
                      <option key={r.student.id} value={r.student.id}>
                        Roll #{r.student.rollNumber} — {r.student.studentName}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Card Order &amp; Search
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={studentFilter}
                        onChange={(e) => setStudentFilter(e.target.value)}
                        placeholder="Filter roll/name..."
                        className="w-full pl-8 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as 'roll' | 'rank')}
                      className="px-2.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      <option value="roll">By Roll No.</option>
                      <option value="rank">By Rank</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {mode === 'individual' && activeIndividualRow && (
              <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2.5">
                <label className="text-xs font-semibold text-slate-700 shrink-0">
                  Custom Remark ({activeIndividualRow.student.studentName}):
                </label>
                <input
                  type="text"
                  value={customRemarks[activeIndividualRow.student.id] ?? ''}
                  onChange={(e) =>
                    setCustomRemarks((prev) => ({
                      ...prev,
                      [activeIndividualRow.student.id]: e.target.value,
                    }))
                  }
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  placeholder="Leave blank for automatic grade remarks"
                />
              </div>
            )}

            {mode === 'class' && filteredClassRows.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowStudentPicker((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5132] hover:underline cursor-pointer"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    Select Specific Students for PDF / Print (
                    {customSelectedIds === null
                      ? `All ${filteredClassRows.length} Selected`
                      : `${displayedRows.length} of ${filteredClassRows.length} Selected`}
                    )
                    {showStudentPicker ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {customSelectedIds !== null && (
                    <button
                      type="button"
                      onClick={selectAllVisibleStudents}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
                    >
                      Reset to All Students
                    </button>
                  )}
                </div>

                {showStudentPicker && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600">
                        Tick only the students you want included in the PDF &amp; Print sheets:
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={selectAllVisibleStudents}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-medium hover:bg-slate-100 cursor-pointer"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={clearSelectedStudents}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-medium hover:bg-slate-100 cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-44 overflow-y-auto pr-1">
                      {filteredClassRows.map((r) => {
                        const checked =
                          customSelectedIds === null || customSelectedIds.has(r.student.id);
                        return (
                          <button
                            key={r.student.id}
                            type="button"
                            onClick={() => toggleStudentSelection(r.student.id)}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                              checked
                                ? 'bg-white border-[#0F5132]/40 text-slate-900'
                                : 'bg-slate-100/70 border-slate-200 text-slate-500'
                            }`}
                          >
                            {checked ? (
                              <CheckSquare className="w-3.5 h-3.5 text-[#0F5132] shrink-0" />
                            ) : (
                              <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span className="font-mono-num font-semibold shrink-0">
                              #{r.student.rollNumber}
                            </span>
                            <span className="truncate">{r.student.studentName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 pt-2.5 border-t border-slate-100">
              <span>
                Layout:{' '}
                <strong className="text-slate-800">
                  A4 Portrait (2 Cards / Page ·{' '}
                  {cardDesign === 'executive-transcript'
                    ? 'Board Transcript'
                    : cardDesign === 'royal-seal'
                      ? 'Honor Crest & Seal'
                      : 'Classic Institutional'}{' '}
                  · {cardTheme === 'color' ? 'Official Color' : 'Classic Black & White'})
                </strong>
              </span>
              <span className="font-mono-num">
                {displayedRows.length} student{displayedRows.length === 1 ? '' : 's'} selected →{' '}
                {a4Sheets.length} A4 sheet{a4Sheets.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {activeExam && displayedRows.length === 0 && (
            <div className="no-print bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">
                No students currently selected for PDF or Print.
              </p>
              {mode === 'class' && allClassRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setStudentFilter('');
                    selectAllVisibleStudents();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
                >
                  Select All {allClassRows.length} Students
                </button>
              )}
            </div>
          )}

          {/* Exact A4 Portrait Sheets Preview & Direct Print / PDF Capture DOM */}
          {activeExam && a4Sheets.length > 0 && (
            <div ref={sheetsContainerRef} className="a4-preview-wrapper overflow-x-auto pb-8">
              <div className="a4-sheets-stack flex flex-col items-center gap-6 min-w-fit mx-auto">
                {a4Sheets.map(([topRow, bottomRow], sheetIdx) => (
                  <div
                    key={`${topRow.student.id}-${sheetIdx}`}
                    className="a4-sheet-item flex flex-col items-center"
                  >
                    <div className="no-print text-xs font-mono-num text-slate-500 mb-2">
                      A4 Portrait Sheet {sheetIdx + 1} of {a4Sheets.length} — Cards{' '}
                      {sheetIdx * 2 + 1}
                      {bottomRow ? ` & ${sheetIdx * 2 + 2}` : ''}
                    </div>

                    <div className="a4-sheet shadow-md border border-slate-300">
                      <PrintableResultCardSlot
                        row={topRow}
                        exam={activeExam}
                        className={activeClass?.name || 'Class'}
                        settings={settings}
                        totalClassStudents={allClassRows.length}
                        customRemark={customRemarks[topRow.student.id]}
                        cardTheme={cardTheme}
                        cardDesign={cardDesign}
                      />

                      <div className="a4-cut-line">
                        <span className="a4-cut-label inline-flex items-center gap-1.5">
                          <Scissors className="w-3 h-3" />
                          CUT ALONG THIS LINE
                        </span>
                      </div>

                      {bottomRow ? (
                        <PrintableResultCardSlot
                          row={bottomRow}
                          exam={activeExam}
                          className={activeClass?.name || 'Class'}
                          settings={settings}
                          totalClassStudents={allClassRows.length}
                          customRemark={customRemarks[bottomRow.student.id]}
                          cardTheme={cardTheme}
                          cardDesign={cardDesign}
                        />
                      ) : (
                        <div className="a4-card-slot border-dashed border-slate-300 items-center justify-center text-slate-400 text-xs no-print">
                          Second half of A4 sheet (odd student count — ready for next student)
                        </div>
                      )}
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
