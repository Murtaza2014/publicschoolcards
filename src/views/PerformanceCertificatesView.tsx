import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckSquare,
  Download,
  Loader2,
  Medal,
  Printer,
  Scissors,
  Settings,
  Square,
  Trophy,
} from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import {
  DEFAULT_LOGO_URL,
  type NavTab,
  type SchoolSettings,
} from '../types/school';
import {
  computeAwardList,
  formatPosition,
  getClassInchargeInfo,
  naturalCompareRoll,
} from '../utils/calculations';
import {
  generatePerformanceCertificatesPdf,
  getPositionMedalTitle,
  type CertificateLayout,
  type CertificateTheme,
  type PositionCertificateItem,
} from '../utils/exportCertificates';

interface Props {
  initialExamId?: string;
  onNavigate?: (tab: NavTab) => void;
}

const CertificateCardContent: React.FC<{
  item: PositionCertificateItem;
  settings: SchoolSettings;
  theme: CertificateTheme;
  compact: boolean;
  certificateTitle: string;
  subtitleMotto: string;
  issueDate: string;
}> = ({ item, settings, theme, compact, certificateTitle, subtitleMotto, issueDate }) => {
  const isBw = theme === 'bw';
  const { exam, className, row, rank } = item;
  const effectiveDate =
    issueDate.trim() ||
    settings.certificateIssueDate?.trim() ||
    exam.examDate ||
    new Date().toISOString().slice(0, 10);
  const classIncharge = getClassInchargeInfo(settings, exam.classId, exam.section);
  const combinedNameLen = row.student.studentName.length + row.student.fatherName.length;

  const outerBorder = isBw ? 'border-black' : 'border-[#0F5132]';
  const innerBorder = isBw
    ? 'border-neutral-700'
    : rank === 1
      ? 'border-amber-600'
      : rank === 2
        ? 'border-slate-500'
        : 'border-amber-800';
  const bannerBg = isBw
    ? 'bg-white text-black border-2 border-black'
    : 'bg-[#0F5132] text-white';
  const sealBg = isBw
    ? 'bg-white border-black text-black'
    : rank === 1
      ? 'bg-amber-600 border-amber-700 text-white'
      : rank === 2
        ? 'bg-slate-600 border-slate-700 text-white'
        : 'bg-amber-800 border-amber-900 text-white';
  const accentText = isBw
    ? 'text-black'
    : rank === 1
      ? 'text-amber-700'
      : rank === 2
        ? 'text-slate-700'
        : 'text-amber-900';

  if (compact) {
    // 2-per-A4 Portrait half-slot certificate (fits inside 137mm height)
    return (
      <div className={`a4-card-slot ${isBw ? 'a4-card-slot--bw' : ''}`}>
        <div
          className={`relative h-full flex flex-col justify-between border-[1pt] ${innerBorder} px-4 py-2.5 bg-white ${
            isBw ? 'text-black' : 'text-slate-900'
          }`}
        >
          {/* Corner Brackets */}
          <span className={`pointer-events-none absolute top-1 left-1 w-4 h-4 border-t-2 border-l-2 ${outerBorder}`} />
          <span className={`pointer-events-none absolute top-1 right-1 w-4 h-4 border-t-2 border-r-2 ${outerBorder}`} />
          <span className={`pointer-events-none absolute bottom-1 left-1 w-4 h-4 border-b-2 border-l-2 ${outerBorder}`} />
          <span className={`pointer-events-none absolute bottom-1 right-1 w-4 h-4 border-b-2 border-r-2 ${outerBorder}`} />

          {/* Header */}
          <div className="flex items-center justify-between gap-3">
            <div className={`w-14 h-14 rounded-full p-1 bg-white shrink-0 overflow-hidden ${isBw ? '' : `border ${outerBorder}`}`}>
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

            <div className="flex-1 text-center min-w-0">
              <div className={`font-display font-bold text-xs uppercase tracking-wide truncate ${isBw ? 'text-black' : 'text-[#0F5132]'}`}>
                {settings.schoolName}
              </div>
              <div className={`inline-block mt-1 px-4 py-1 rounded text-[10pt] font-bold uppercase tracking-wider ${bannerBg}`}>
                {certificateTitle}
              </div>
              <div className={`text-[8.5pt] font-bold uppercase tracking-wider mt-1 ${accentText}`}>
                {item.medalTitle}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className={`w-14 h-14 rounded-full border-2 flex flex-col items-center justify-center text-center shadow-xs ${sealBg}`}>
                <span className="text-sm font-extrabold leading-none">{formatPosition(rank)}</span>
                <span className="text-[6pt] font-bold tracking-wider uppercase mt-0.5">Position</span>
              </div>
              {row.student.photoUrl && (
                <div className={`w-11 h-14 border p-0.5 bg-white overflow-hidden ${outerBorder}`}>
                  <img
                    src={row.student.photoUrl}
                    alt={row.student.studentName}
                    className={`w-full h-full object-cover ${isBw ? 'grayscale contrast-125' : ''}`}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Recipient & Citation */}
          <div className="text-center space-y-1 my-auto py-1">
            <p className="text-[7.5pt] uppercase tracking-[0.2em] text-slate-600 font-semibold">
              This Certificate is Proudly Presented To
            </p>
            <h3
              className={`${
                combinedNameLen > 38
                  ? 'text-[10.5pt]'
                  : combinedNameLen > 28
                    ? 'text-[12pt]'
                    : 'text-[13.5pt]'
              } font-extrabold uppercase tracking-wide border-b border-slate-400 inline-block px-5 pb-0.5 whitespace-nowrap max-w-full`}
            >
              {row.student.studentName} S/O {row.student.fatherName}
            </h3>
            <p className="text-[8.5pt] font-bold">
              Roll No. <span className="font-mono-num">{row.student.rollNumber}</span> · {className} (Sec {exam.section})
            </p>
            <p className="text-[8.2pt] leading-snug max-w-[162mm] mx-auto text-slate-800">
              For securing <strong>{formatPosition(rank)} Position</strong> in <strong>{exam.name}</strong> (Session{' '}
              {exam.session}) by obtaining{' '}
              <strong className="font-mono-num">
                {row.obtainedTotal}/{row.grandTotal}
              </strong>{' '}
              marks (<strong className="font-mono-num">{row.percentage.toFixed(2)}%</strong>, Grade{' '}
              <strong>{row.grade}</strong>).
            </p>
          </div>

          {/* Achievement Strip */}
          <div className={`grid grid-cols-4 border rounded text-center py-1.5 text-[8pt] ${isBw ? 'border-black bg-neutral-50' : 'border-slate-300 bg-slate-50'}`}>
            <div className="border-r border-slate-300 px-1">
              <div className="text-[6.2pt] uppercase text-slate-500 font-bold">Position</div>
              <div className={`font-bold font-mono-num ${accentText}`}>{formatPosition(rank)}</div>
            </div>
            <div className="border-r border-slate-300 px-1">
              <div className="text-[6.2pt] uppercase text-slate-500 font-bold">Marks</div>
              <div className="font-bold font-mono-num">
                {row.obtainedTotal}/{row.grandTotal}
              </div>
            </div>
            <div className="border-r border-slate-300 px-1">
              <div className="text-[6.2pt] uppercase text-slate-500 font-bold">Percentage</div>
              <div className="font-bold font-mono-num">{row.percentage.toFixed(2)}%</div>
            </div>
            <div className="px-1">
              <div className="text-[6.2pt] uppercase text-slate-500 font-bold">Grade</div>
              <div className="font-bold">{row.grade}</div>
            </div>
          </div>

          {/* Signatures */}
          <div className="pt-1 flex items-end justify-between gap-3 text-[6.8pt] font-bold text-center">
            <div className="flex-1">
              <div className="font-mono-num text-[6.8pt] font-normal mb-0.5">{effectiveDate}</div>
              <div className="border-t border-black pt-0.5">Issue Date</div>
            </div>
            <div className="flex-1">
              {classIncharge.signatureUrl && (
                <img
                  src={classIncharge.signatureUrl}
                  alt="Class Incharge Signature"
                  className={`h-6 mx-auto object-contain mb-0.5 ${isBw ? 'grayscale contrast-150' : ''}`}
                />
              )}
              <div className="border-t border-black pt-0.5 truncate">
                {classIncharge.name ? `Class Incharge (${classIncharge.name})` : 'Class Incharge'}
              </div>
            </div>
            <div className="flex-1">
              {settings.examInchargeSignature && (
                <img
                  src={settings.examInchargeSignature}
                  alt="Exam In-Charge Signature"
                  className={`h-6 mx-auto object-contain mb-0.5 ${isBw ? 'grayscale contrast-150' : ''}`}
                />
              )}
              <div className="border-t border-black pt-0.5 truncate">
                {settings.examInchargeName
                  ? `Exam In-Charge (${settings.examInchargeName})`
                  : 'Exam In-Charge'}
              </div>
            </div>
            <div className="flex-1">
              {settings.headTeacherSignature && (
                <img
                  src={settings.headTeacherSignature}
                  alt="Head Teacher Signature"
                  className={`h-6 mx-auto object-contain mb-0.5 ${isBw ? 'grayscale contrast-150' : ''}`}
                />
              )}
              <div className="border-t border-black pt-0.5 truncate">
                {settings.headTeacherName ? `Head Teacher (${settings.headTeacherName})` : 'Head Teacher'}
              </div>
            </div>
          </div>

          <div className="text-center text-[5.6pt] text-slate-500 mt-0.5">
            Prepared by Ghulam Murtaza · 03457670878
          </div>
        </div>
      </div>
    );
  }

  // Full A4 Landscape Performance Certificate (297mm x 210mm)
  return (
    <div className="cert-landscape-sheet border border-slate-300 shadow-sm">
      <div
        className={`relative h-full flex flex-col justify-between border-[3pt] ${outerBorder} p-2 bg-white ${
          isBw ? 'text-black' : 'text-slate-900'
        }`}
      >
        <div className={`relative h-full flex flex-col justify-between border-[1.2pt] ${innerBorder} px-10 py-6`}>
          {/* Ornamental Corner Brackets */}
          <span className={`pointer-events-none absolute top-2 left-2 w-7 h-7 border-t-[2.5pt] border-l-[2.5pt] ${outerBorder}`} />
          <span className={`pointer-events-none absolute top-2 right-2 w-7 h-7 border-t-[2.5pt] border-r-[2.5pt] ${outerBorder}`} />
          <span className={`pointer-events-none absolute bottom-2 left-2 w-7 h-7 border-b-[2.5pt] border-l-[2.5pt] ${outerBorder}`} />
          <span className={`pointer-events-none absolute bottom-2 right-2 w-7 h-7 border-b-[2.5pt] border-r-[2.5pt] ${outerBorder}`} />

          {/* Header Strip */}
          <div className="flex items-start justify-between gap-6">
            <div className={`w-24 h-24 rounded-full p-1.5 bg-white shrink-0 flex items-center justify-center overflow-hidden ${isBw ? '' : `border-2 ${outerBorder}`}`}>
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

            <div className="flex-1 text-center pt-1 min-w-0">
              <h2 className={`font-display text-xl font-extrabold uppercase tracking-wide ${isBw ? 'text-black' : 'text-[#0F5132]'}`}>
                {settings.schoolName}
              </h2>
              <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-slate-600 mt-1">
                Office of the Examination Committee · Academic Merit Roll
              </p>
              <div className={`inline-block mt-3 px-8 py-2 rounded-md text-base font-extrabold uppercase tracking-[0.14em] ${bannerBg}`}>
                {certificateTitle}
              </div>
              <p className="text-xs italic text-slate-600 mt-2">{subtitleMotto}</p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className={`w-24 h-24 rounded-full border-4 flex flex-col items-center justify-center text-center shadow-sm ${sealBg}`}>
                <Trophy className="w-5 h-5 mb-0.5 opacity-90" />
                <span className="text-lg font-extrabold leading-none">{formatPosition(rank)}</span>
                <span className="text-[8px] font-bold tracking-widest uppercase mt-0.5">Position</span>
              </div>
              {row.student.photoUrl && (
                <div className={`w-20 h-24 border-2 p-1 bg-white overflow-hidden ${outerBorder}`}>
                  <img
                    src={row.student.photoUrl}
                    alt={row.student.studentName}
                    className={`w-full h-full object-cover ${isBw ? 'grayscale contrast-125' : ''}`}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Center Citation Body */}
          <div className="text-center space-y-2.5 my-auto py-2">
            <div className={`inline-block px-5 py-1 rounded border text-xs font-bold uppercase tracking-widest ${isBw ? 'border-black bg-neutral-100 text-black' : 'border-amber-500 bg-amber-50 text-amber-800'}`}>
              {item.medalTitle}
            </div>

            <p className="text-xs uppercase tracking-[0.25em] text-slate-600 font-semibold pt-1">
              This Certificate is Proudly Awarded To
            </p>

            <div>
              <h3
                className={`${
                  combinedNameLen > 42
                    ? 'text-lg'
                    : combinedNameLen > 32
                      ? 'text-xl'
                      : 'text-2xl'
                } font-extrabold uppercase tracking-wider inline-block border-b-2 border-slate-500 px-8 pb-1 whitespace-nowrap max-w-full`}
              >
                {row.student.studentName} S/O {row.student.fatherName}
              </h3>
            </div>

            <p className="text-sm font-bold text-slate-800">
              Roll No. <span className="font-mono-num">{row.student.rollNumber}</span>
              {'  ·  '}
              {className} (Section {exam.section})
            </p>

            <p className="text-sm leading-relaxed max-w-3xl mx-auto text-slate-800">
              For demonstrating outstanding academic excellence and securing{' '}
              <strong className={accentText}>{formatPosition(rank)} Position</strong> in{' '}
              <strong>
                {className} (Section {exam.section})
              </strong>{' '}
              during the <strong>{exam.name}</strong> (Academic Session {exam.session}), achieving{' '}
              <strong className="font-mono-num">
                {row.obtainedTotal} out of {row.grandTotal}
              </strong>{' '}
              marks (<strong className="font-mono-num">{row.percentage.toFixed(2)}%</strong>, Grade{' '}
              <strong>{row.grade}</strong>).
            </p>
          </div>

          {/* 4-Column Achievement Metrics */}
          <div className={`grid grid-cols-4 border rounded-lg text-center py-2.5 max-w-4xl mx-auto w-full ${isBw ? 'border-black bg-neutral-50' : 'border-[#0F5132]/40 bg-slate-50'}`}>
            <div className="border-r border-slate-300 px-3">
              <div className="text-[10px] uppercase font-bold text-slate-500">Class &amp; Section</div>
              <div className="text-sm font-bold mt-0.5">
                {className} — Sec {exam.section}
              </div>
            </div>
            <div className="border-r border-slate-300 px-3">
              <div className="text-[10px] uppercase font-bold text-slate-500">Class Position</div>
              <div className={`text-sm font-extrabold font-mono-num mt-0.5 ${accentText}`}>
                {formatPosition(rank)} Position
              </div>
            </div>
            <div className="border-r border-slate-300 px-3">
              <div className="text-[10px] uppercase font-bold text-slate-500">Obtained Marks</div>
              <div className="text-sm font-bold font-mono-num mt-0.5">
                {row.obtainedTotal} / {row.grandTotal}
              </div>
            </div>
            <div className="px-3">
              <div className="text-[10px] uppercase font-bold text-slate-500">Percentage &amp; Grade</div>
              <div className="text-sm font-bold font-mono-num mt-0.5">
                {row.percentage.toFixed(2)}% ({row.grade})
              </div>
            </div>
          </div>

          {/* Signatures Footer */}
          <div className="pt-3">
            <div className="grid grid-cols-4 gap-8 text-xs font-bold text-center items-end">
              <div>
                <div className="font-mono-num font-semibold text-slate-700 mb-1">{effectiveDate}</div>
                <div className="border-t border-black pt-1">Date of Issue</div>
              </div>
              <div>
                {classIncharge.signatureUrl && (
                  <img
                    src={classIncharge.signatureUrl}
                    alt="Class Incharge Signature"
                    className={`h-9 mx-auto object-contain mb-1 ${isBw ? 'grayscale contrast-150' : ''}`}
                  />
                )}
                <div className="border-t border-black pt-1 truncate">
                  {classIncharge.name ? `Class Incharge (${classIncharge.name})` : 'Class Incharge'}
                </div>
              </div>
              <div>
                {settings.examInchargeSignature && (
                  <img
                    src={settings.examInchargeSignature}
                    alt="Exam In-Charge Signature"
                    className={`h-9 mx-auto object-contain mb-1 ${isBw ? 'grayscale contrast-150' : ''}`}
                  />
                )}
                <div className="border-t border-black pt-1 truncate">
                  {settings.examInchargeName
                    ? `Exam In-Charge (${settings.examInchargeName})`
                    : 'Exam In-Charge'}
                </div>
              </div>
              <div>
                {settings.headTeacherSignature && (
                  <img
                    src={settings.headTeacherSignature}
                    alt="Head Teacher Signature"
                    className={`h-9 mx-auto object-contain mb-1 ${isBw ? 'grayscale contrast-150' : ''}`}
                  />
                )}
                <div className="border-t border-black pt-1 truncate">
                  {settings.headTeacherName
                    ? `Head Teacher (${settings.headTeacherName})`
                    : 'Head Teacher / Principal'}
                </div>
              </div>
            </div>
            <div className="text-center text-[9px] text-slate-500 mt-2">
              {settings.schoolName} · Ref: {exam.session.replace(/\s+/g, '')}-{row.student.rollNumber}-P{rank} · Prepared by Ghulam Murtaza · 03457670878
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const PerformanceCertificatesView: React.FC<Props> = ({ initialExamId, onNavigate }) => {
  const { settings, classes, students, examinations, markSheets, showToast } = useSchool();

  const [classScope, setClassScope] = useState<'all-classes' | 'single-class'>('all-classes');
  const [selectedExamId, setSelectedExamId] = useState<string>(initialExamId || '');
  const [examBatchName, setExamBatchName] = useState<string>('all');
  const [includeRanks, setIncludeRanks] = useState<Record<1 | 2 | 3, boolean>>({
    1: true,
    2: true,
    3: true,
  });
  const [theme, setTheme] = useState<CertificateTheme>('bw');
  const [layout, setLayout] = useState<CertificateLayout>('landscape-single');
  const [certificateTitle, setCertificateTitle] = useState<string>(
    'Certificate of Academic Performance'
  );
  const [subtitleMotto, setSubtitleMotto] = useState<string>(
    'In Recognition of Outstanding Academic Excellence & Distinction'
  );
  const [issueDate, setIssueDate] = useState<string>(
    settings.certificateIssueDate?.trim() || new Date().toISOString().slice(0, 10)
  );
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    setIssueDate(settings.certificateIssueDate?.trim() || new Date().toISOString().slice(0, 10));
  }, [settings.certificateIssueDate]);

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

  useEffect(() => {
    if (sortedExaminations.length === 0) return;
    if (initialExamId && sortedExaminations.some((e) => e.id === initialExamId)) {
      setSelectedExamId(initialExamId);
      setClassScope('single-class');
    } else if (!selectedExamId || !sortedExaminations.some((e) => e.id === selectedExamId)) {
      const withMarks = new Set(markSheets.map((m) => m.examId));
      const preferred = sortedExaminations.find((e) => withMarks.has(e.id)) || sortedExaminations[0];
      setSelectedExamId(preferred.id);
    }
  }, [sortedExaminations, initialExamId, selectedExamId, markSheets]);

  const targetExams = useMemo(() => {
    if (classScope === 'single-class') {
      const found = sortedExaminations.find((e) => e.id === selectedExamId);
      return found ? [found] : [];
    }
    if (examBatchName === 'all') return sortedExaminations;
    return sortedExaminations.filter((e) => e.name.trim() === examBatchName);
  }, [classScope, sortedExaminations, selectedExamId, examBatchName]);

  const certificates = useMemo<PositionCertificateItem[]>(() => {
    const items: PositionCertificateItem[] = [];
    for (const exam of targetExams) {
      const hasSubjects = exam.subjects.some(
        (s) => (Number(s.paper1MaxMarks) || 0) + (Number(s.paper2MaxMarks) || 0) > 0
      );
      if (!hasSubjects) continue;

      const rows = computeAwardList({
        exam,
        students,
        markSheets,
        gradingScale: settings.gradingScale,
        passPercentage: settings.passPercentage,
        sortBy: 'rank',
        paperFilter: 'combined',
      });

      const className = classMap.get(exam.classId) || 'Class';

      // Include all 1st, 2nd, and 3rd position holders who have passed & scored > 0
      const positionHolders = rows.filter(
        (r) =>
          r.status === 'Pass' &&
          r.obtainedTotal > 0 &&
          (r.rank === 1 || r.rank === 2 || r.rank === 3) &&
          includeRanks[r.rank]
      );

      for (const row of positionHolders) {
        const rank = row.rank as 1 | 2 | 3;
        items.push({
          exam,
          className,
          row,
          rank,
          positionLabel: `${formatPosition(rank)} Position`,
          medalTitle: getPositionMedalTitle(rank),
        });
      }
    }
    return items;
  }, [
    targetExams,
    students,
    markSheets,
    settings.gradingScale,
    settings.passPercentage,
    classMap,
    includeRanks,
  ]);

  const portraitPages = useMemo(() => {
    const pages: PositionCertificateItem[][] = [];
    for (let i = 0; i < certificates.length; i += 2) {
      pages.push(certificates.slice(i, i + 2));
    }
    return pages;
  }, [certificates]);

  const positionCounts = useMemo(() => {
    let first = 0;
    let second = 0;
    let third = 0;
    for (const c of certificates) {
      if (c.rank === 1) first++;
      else if (c.rank === 2) second++;
      else if (c.rank === 3) third++;
    }
    const classesCount = new Set(certificates.map((c) => c.exam.id)).size;
    return { first, second, third, classesCount };
  }, [certificates]);

  const handleDownloadPdf = async (subset?: PositionCertificateItem[], customName?: string) => {
    const list = subset || certificates;
    if (list.length === 0) return;
    setExportingPdf(true);
    try {
      await generatePerformanceCertificatesPdf({
        settings,
        certificates: list,
        theme,
        layout,
        certificateTitle,
        subtitleMotto,
        issueDate,
        filename: customName,
      });
      showToast(
        list.length === 1
          ? `Performance Certificate PDF downloaded for ${list[0].row.student.studentName}.`
          : `${list.length} Performance Certificates PDF downloaded.`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to generate Performance Certificates PDF.',
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="print-view-root space-y-6">
      {/* Header */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Performance Certificates (1st, 2nd &amp; 3rd Positions)
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Automatically generate, preview, print, and download official Performance &amp; Merit Certificates for 1st, 2nd, and 3rd position holders of each class.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            disabled={certificates.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print Certificates
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadPdf()}
            disabled={certificates.length === 0 || exportingPdf}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-semibold hover:bg-[#0c4228] disabled:opacity-50 cursor-pointer"
          >
            {exportingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            {exportingPdf
              ? 'Generating PDF...'
              : `Download Certificates PDF (${certificates.length})`}
          </button>
        </div>
      </div>

      {/* Controls Panel */}
      <div className="no-print bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Class Selection Mode
            </label>
            <select
              value={classScope}
              onChange={(e) => setClassScope(e.target.value as 'all-classes' | 'single-class')}
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm font-medium"
            >
              <option value="all-classes">
                All Classes ({sortedExaminations.length} Exams)
              </option>
              <option value="single-class">Single Class Examination</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              {classScope === 'all-classes' ? 'Filter Examination' : 'Select Class & Examination'}
            </label>
            {classScope === 'all-classes' ? (
              <select
                value={examBatchName}
                onChange={(e) => setExamBatchName(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
              >
                <option value="all">All Examinations ({sortedExaminations.length})</option>
                {uniqueExamNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            ) : (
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
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Certificate Page Layout
            </label>
            <select
              value={layout}
              onChange={(e) => setLayout(e.target.value as CertificateLayout)}
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
            >
              <option value="landscape-single">1 Certificate per A4 Landscape (Grand Frame)</option>
              <option value="portrait-two-per-page">2 Certificates per A4 Portrait (Compact)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Certificate Style
            </label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as CertificateTheme)}
              className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-sm"
            >
              <option value="bw">Classic B&amp;W (Print Ready)</option>
              <option value="color">Official Color (Emerald &amp; Gold)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Positions Included
            </label>
            <div className="grid grid-cols-3 gap-2">
              {([1, 2, 3] as const).map((r) => {
                const active = includeRanks[r];
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() =>
                      setIncludeRanks((prev) => ({
                        ...prev,
                        [r]: !prev[r],
                      }))
                    }
                    className={`flex items-center justify-center gap-1.5 px-2.5 py-2.5 min-h-[44px] rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'border-[#0F5132] bg-emerald-50/70 text-[#0F5132]'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    {active ? (
                      <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {formatPosition(r)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Certificate Wording & Date */}
        <div className="pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Certificate Heading
            </label>
            <input
              type="text"
              value={certificateTitle}
              onChange={(e) => setCertificateTitle(e.target.value)}
              className="w-full px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs sm:text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Sub-heading / Motto
            </label>
            <input
              type="text"
              value={subtitleMotto}
              onChange={(e) => setSubtitleMotto(e.target.value)}
              className="w-full px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs sm:text-sm"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">
                Date of Issue (Controlled via Settings)
              </label>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F5132] hover:underline cursor-pointer"
                >
                  <Settings className="w-3 h-3" />
                  Edit Date &amp; Signatures in Settings
                </button>
              )}
            </div>
            <input
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
              className="w-full px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 text-xs sm:text-sm font-mono-num"
            />
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Classes Covered</p>
          <p className="text-2xl font-bold font-mono-num text-slate-900 mt-1">
            {positionCounts.classesCount}
          </p>
        </div>
        <div className="bg-white border border-amber-200 bg-amber-50/30 rounded-2xl p-4">
          <p className="text-xs font-semibold text-amber-800 flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5" /> 1st Position
          </p>
          <p className="text-2xl font-bold font-mono-num text-amber-700 mt-1">
            {positionCounts.first}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-600 flex items-center gap-1">
            <Medal className="w-3.5 h-3.5" /> 2nd Position
          </p>
          <p className="text-2xl font-bold font-mono-num text-slate-800 mt-1">
            {positionCounts.second}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-semibold text-amber-900 flex items-center gap-1">
            <Award className="w-3.5 h-3.5" /> 3rd Position
          </p>
          <p className="text-2xl font-bold font-mono-num text-amber-900 mt-1">
            {positionCounts.third}
          </p>
        </div>
      </div>

      {/* Quick Class-Wise Position Holders Directory */}
      {certificates.length > 0 && (
        <div className="no-print bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              Position Holders Ready for Certificates ({certificates.length})
            </h2>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Class / Section</th>
                  <th className="py-2.5 px-3">Examination</th>
                  <th className="py-2.5 px-3 text-center">Position</th>
                  <th className="py-2.5 px-3 text-center">Roll No.</th>
                  <th className="py-2.5 px-3">Student Name</th>
                  <th className="py-2.5 px-3">Father&apos;s Name</th>
                  <th className="py-2.5 px-3 text-right">Marks</th>
                  <th className="py-2.5 px-3 text-right">% / Grade</th>
                  <th className="py-2.5 px-4 text-right">Single PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {certificates.map((item) => (
                  <tr key={`${item.exam.id}-${item.row.student.id}`} className="hover:bg-slate-50/70">
                    <td className="py-2 px-4 font-semibold text-slate-900">
                      {item.className} (Sec {item.exam.section})
                    </td>
                    <td className="py-2 px-3 text-slate-600">{item.exam.name}</td>
                    <td className="py-2 px-3 text-center font-mono-num font-bold text-[#0F5132]">
                      {formatPosition(item.rank)}
                    </td>
                    <td className="py-2 px-3 text-center font-mono-num font-semibold">
                      {item.row.student.rollNumber}
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-900">
                      {item.row.student.studentName}
                    </td>
                    <td className="py-2 px-3 text-slate-600">{item.row.student.fatherName}</td>
                    <td className="py-2 px-3 text-right font-mono-num">
                      {item.row.obtainedTotal}/{item.row.grandTotal}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num font-bold">
                      {item.row.percentage.toFixed(1)}% ({item.row.grade})
                    </td>
                    <td className="py-2 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          void handleDownloadPdf(
                            [item],
                            `Certificate_${item.className}_${item.exam.section}_${formatPosition(item.rank)}_${item.row.student.studentName}`
                          )
                        }
                        className="inline-flex items-center gap-1 text-[#0F5132] font-semibold hover:underline cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Empty State or Live Print-Ready Certificate Sheets */}
      {certificates.length === 0 ? (
        <div className="no-print bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <Trophy className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">
            No passing 1st, 2nd, or 3rd position holders found
          </h2>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Enter student marks for your class examinations so passing position holders (1st, 2nd, and 3rd) appear automatically here for certificate printing and PDF export.
          </p>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('marks')}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] cursor-pointer"
            >
              Open Marks Entry
            </button>
          )}
        </div>
      ) : layout === 'landscape-single' ? (
        <div className="overflow-x-auto pb-4 space-y-6">
          {certificates.map((item) => (
            <div
              key={`${item.exam.id}-${item.row.student.id}`}
              className="cert-landscape-item mx-auto w-fit"
            >
              <CertificateCardContent
                item={item}
                settings={settings}
                theme={theme}
                compact={false}
                certificateTitle={certificateTitle}
                subtitleMotto={subtitleMotto}
                issueDate={issueDate}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="a4-preview-wrapper overflow-x-auto pb-4">
          <div className="a4-sheets-stack space-y-6">
            {portraitPages.map((pair, pageIdx) => (
              <div key={pageIdx} className="a4-sheet-item mx-auto w-fit">
                <div className="a4-sheet shadow-sm border border-slate-200">
                  <CertificateCardContent
                    item={pair[0]}
                    settings={settings}
                    theme={theme}
                    compact
                    certificateTitle={certificateTitle}
                    subtitleMotto={subtitleMotto}
                    issueDate={issueDate}
                  />
                  {pair[1] && (
                    <>
                      <div className="a4-cut-line">
                        <span className="a4-cut-label inline-flex items-center gap-1">
                          <Scissors className="w-3 h-3" /> CUT ALONG THIS LINE
                        </span>
                      </div>
                      <CertificateCardContent
                        item={pair[1]}
                        settings={settings}
                        theme={theme}
                        compact
                        certificateTitle={certificateTitle}
                        subtitleMotto={subtitleMotto}
                        issueDate={issueDate}
                      />
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
