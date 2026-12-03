import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  type ClassResultSummary,
  type Examination,
  type MarkSheet,
  type SchoolClass,
  type SchoolSettings,
  type Student,
  type StudentAwardRow,
} from '../types/school';
import {
  buildMarkSheetId,
  compareStudentsByRoll,
  computeClassSummary,
  formatPosition,
  getActiveSubjectsForScope,
  getClassInchargeInfo,
} from './calculations';
import { loadImageAsDataUrl } from './exportPdf';

export interface GazettePackageOptions {
  includeExecutiveSummary: boolean;
  includeToppers: boolean;
  includeSubjectReport: boolean;
  includeCombinedAwardList: boolean;
  includeSubjectAwardLists: boolean;
  includeStudentRemarks: boolean;
  sortBy: 'roll' | 'rank';
  theme: 'bw' | 'color';
}

export const DEFAULT_GAZETTE_OPTIONS: GazettePackageOptions = {
  includeExecutiveSummary: true,
  includeToppers: true,
  includeSubjectReport: true,
  includeCombinedAwardList: true,
  includeSubjectAwardLists: false,
  includeStudentRemarks: true,
  sortBy: 'roll',
  theme: 'bw',
};

export interface GradeDistributionRow {
  grade: string;
  criteriaLabel: string;
  remarks: string;
  count: number;
  pctOfTotal: number;
}

export interface ClassGazetteBundle {
  exam: Examination;
  className: string;
  summary: ClassResultSummary;
  combinedRows: StudentAwardRow[];
  lowestAppearedPct: number;
  passedRollEntries: {
    rollNumber: string;
    studentName: string;
    obtained: number;
    grandTotal: number;
    percentage: number;
    grade: string;
  }[];
  failedRollEntries: {
    rollNumber: string;
    studentName: string;
    obtained: number;
    grandTotal: number;
    percentage: number;
    weakSubjects: string[];
  }[];
  absentRollEntries: {
    rollNumber: string;
    studentName: string;
  }[];
  gradeDistribution: GradeDistributionRow[];
  subjectTopScorers: Record<string, { studentName: string; rollNumber: string; marks: number }[]>;
  studentWeakSubjects: Record<string, string[]>;
  meritList: StudentAwardRow[];
  orderedStudents: Student[];
}

export function buildClassGazetteBundle(params: {
  exam: Examination;
  classes: SchoolClass[];
  students: Student[];
  markSheets: MarkSheet[];
  settings: SchoolSettings;
  sortBy: 'roll' | 'rank';
}): ClassGazetteBundle {
  const { exam, classes, students, markSheets, settings, sortBy } = params;

  const summary = computeClassSummary({
    exam,
    classes,
    students,
    markSheets,
    gradingScale: settings.gradingScale,
    passPercentage: settings.passPercentage,
  });

  const combinedRows =
    sortBy === 'rank'
      ? summary.rows
      : [...summary.rows].sort((a, b) => compareStudentsByRoll(a.student, b.student));

  const orderedStudents = students
    .filter((s) => s.classId === exam.classId && s.section === exam.section)
    .sort(compareStudentsByRoll);

  const rollSortedRows = [...summary.rows].sort((a, b) =>
    compareStudentsByRoll(a.student, b.student)
  );

  const appearedRows = summary.rows.filter((r) => r.status !== 'Absent');
  const lowestAppearedPct =
    appearedRows.length > 0 ? Math.min(...appearedRows.map((r) => r.percentage)) : 0;

  const studentWeakSubjects: Record<string, string[]> = {};
  for (const row of rollSortedRows) {
    const weak: string[] = [];
    for (const sub of row.orderedSubjects) {
      if (sub.totalMax <= 0) continue;
      if (sub.isFullyAbsent) {
        weak.push(`${sub.subjectName} (AB)`);
      } else {
        const subPct = (sub.totalObtained / sub.totalMax) * 100;
        if (subPct < settings.passPercentage) {
          weak.push(`${sub.subjectName} (${sub.totalObtained}/${sub.totalMax})`);
        }
      }
    }
    studentWeakSubjects[row.student.id] = weak;
  }

  const passedRollEntries = rollSortedRows
    .filter((r) => r.status === 'Pass')
    .map((r) => ({
      rollNumber: r.student.rollNumber,
      studentName: r.student.studentName,
      obtained: r.obtainedTotal,
      grandTotal: r.grandTotal,
      percentage: r.percentage,
      grade: r.grade,
    }));

  const failedRollEntries = rollSortedRows
    .filter((r) => r.status === 'Fail')
    .map((r) => ({
      rollNumber: r.student.rollNumber,
      studentName: r.student.studentName,
      obtained: r.obtainedTotal,
      grandTotal: r.grandTotal,
      percentage: r.percentage,
      weakSubjects: studentWeakSubjects[r.student.id] || [],
    }));

  const absentRollEntries = rollSortedRows
    .filter((r) => r.status === 'Absent')
    .map((r) => ({
      rollNumber: r.student.rollNumber,
      studentName: r.student.studentName,
    }));

  const sortedScale = [...settings.gradingScale].sort(
    (a, b) => b.minPercentage - a.minPercentage
  );
  const totalCount = summary.totalStudents;
  const gradeDistribution: GradeDistributionRow[] = sortedScale.map((rule, idx) => {
    const prevMin = idx > 0 ? sortedScale[idx - 1].minPercentage : 100.01;
    const criteriaLabel =
      idx === 0 ? `>= ${rule.minPercentage}%` : `${rule.minPercentage}% – <${prevMin}%`;
    const count = summary.rows.filter(
      (r) => r.status !== 'Absent' && r.grade === rule.grade
    ).length;
    return {
      grade: rule.grade,
      criteriaLabel,
      remarks: rule.remarks,
      count,
      pctOfTotal: totalCount > 0 ? Math.round((count / totalCount) * 1000) / 10 : 0,
    };
  });

  gradeDistribution.push({
    grade: 'AB',
    criteriaLabel: 'Absent',
    remarks: 'Absent in Examination',
    count: summary.absentStudents,
    pctOfTotal: totalCount > 0 ? Math.round((summary.absentStudents / totalCount) * 1000) / 10 : 0,
  });

  // Top scorer(s) per subject
  const subjectTopScorers: Record<
    string,
    { studentName: string; rollNumber: string; marks: number }[]
  > = {};
  for (const st of summary.subjectStats) {
    if (st.appearedCount === 0) {
      subjectTopScorers[st.subjectId] = [];
      continue;
    }
    const tops: { studentName: string; rollNumber: string; marks: number }[] = [];
    for (const row of summary.rows) {
      const m = row.subjects[st.subjectId];
      if (m && !m.isFullyAbsent && m.totalObtained === st.highestMarks) {
        tops.push({
          studentName: row.student.studentName,
          rollNumber: row.student.rollNumber,
          marks: m.totalObtained,
        });
      }
    }
    subjectTopScorers[st.subjectId] = tops.slice(0, 3);
  }

  // Merit List (top 10 passed students, or top 5 rank holders including ties)
  const meritList = summary.rows
    .filter((r) => r.status === 'Pass' && r.rank > 0)
    .slice(0, 10);

  return {
    exam,
    className: summary.className,
    summary,
    combinedRows,
    lowestAppearedPct,
    passedRollEntries,
    failedRollEntries,
    absentRollEntries,
    gradeDistribution,
    subjectTopScorers,
    studentWeakSubjects,
    meritList,
    orderedStudents,
  };
}

function safeSheetName(raw: string, fallback: string, usedNames: Set<string>): string {
  const base = raw.replace(/[\\/*?:[\]]+/g, '').trim().slice(0, 31) || fallback;
  if (!usedNames.has(base.toLowerCase())) {
    usedNames.add(base.toLowerCase());
    return base;
  }
  let counter = 2;
  while (
    usedNames.has(
      `${base.slice(0, 26)} (${counter})`.toLowerCase()
    )
  ) {
    counter++;
  }
  const unique = `${base.slice(0, 26)} (${counter})`.slice(0, 31);
  usedNames.add(unique.toLowerCase());
  return unique;
}

/**
 * Generates a Complete Official Examination Gazette PDF (Class-Wise or Multi-Class School Gazette).
 * Dynamically adapts between A4 Portrait (Cover, Summary, Reports, Subject Sheets, Student Dossier)
 * and A4/Legal Landscape (Full Subject-Matrix Award Lists) inside one seamless PDF file.
 */
export async function generateClassGazettePdf(params: {
  settings: SchoolSettings;
  bundles: ClassGazetteBundle[];
  markSheets: MarkSheet[];
  options: GazettePackageOptions;
  onProgress?: (label: string, current: number, total: number) => void;
}) {
  const { settings, bundles, markSheets, options, onProgress } = params;
  if (bundles.length === 0) return;

  const isBw = options.theme === 'bw';
  const primaryRgb: [number, number, number] = isBw ? [18, 18, 18] : [15, 81, 50];
  const headerFillRgb: [number, number, number] = isBw ? [232, 232, 232] : [236, 253, 245];
  const headerTextRgb: [number, number, number] = isBw ? [0, 0, 0] : [15, 81, 50];
  const lineRgb: [number, number, number] = isBw ? [35, 35, 35] : [148, 163, 184];
  const zebraRgb: [number, number, number] = isBw ? [248, 248, 248] : [248, 250, 252];

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const logoData = await loadImageAsDataUrl(settings.logoUrl, isBw);

  let isFirstPage = true;
  const ensurePage = (orientation: 'portrait' | 'landscape', format: 'a4' | 'legal' = 'a4') => {
    if (isFirstPage) {
      if (orientation === 'landscape' || format === 'legal') {
        doc.addPage(format, orientation);
        doc.deletePage(1);
      }
      isFirstPage = false;
      return;
    }
    doc.addPage(format, orientation);
  };

  const drawPortraitHeader = (title: string, subtitle: string) => {
    const pageW = doc.internal.pageSize.getWidth();
    const marginX = 10;
    if (isBw) {
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.6);
      doc.line(marginX, 23, pageW - marginX, 23);
      doc.setLineWidth(0.2);
      doc.line(marginX, 23.8, pageW - marginX, 23.8);
    } else {
      doc.setFillColor(...primaryRgb);
      doc.rect(0, 0, pageW, 23, 'F');
    }

    if (logoData) {
      try {
        if (!isBw) {
          doc.setFillColor(255, 255, 255);
          doc.circle(16, 11.5, 7, 'F');
        }
        doc.addImage(logoData, 'JPEG', 10.5, 6, 11, 11);
      } catch {
        // Ignore image errors
      }
    }

    doc.setTextColor(...(isBw ? ([0, 0, 0] as [number, number, number]) : ([255, 255, 255] as [number, number, number])));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(settings.schoolName.length > 46 ? 10.5 : 12);
    doc.text(settings.schoolName.toUpperCase(), pageW / 2 + 2, 10, {
      align: 'center',
      maxWidth: pageW - 42,
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...(isBw ? ([40, 40, 40] as [number, number, number]) : ([220, 252, 231] as [number, number, number])));
    doc.text(title.toUpperCase(), pageW / 2 + 2, 15.5, { align: 'center', maxWidth: pageW - 42 });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.text(subtitle, pageW / 2 + 2, 20.2, { align: 'center', maxWidth: pageW - 42 });
  };

  const drawPortraitFooter = (examLabel: string) => {
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const marginX = 10;

    doc.setDrawColor(...lineRgb);
    doc.setLineWidth(0.22);
    doc.line(marginX, pageH - 13, pageW - marginX, pageH - 13);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(30, 30, 30);
    doc.text('Class Teacher: __________________', marginX, pageH - 8);
    doc.text('Exam In-Charge: __________________', pageW / 2, pageH - 8, { align: 'center' });
    doc.text(
      `Head Teacher (${settings.headTeacherName || 'Signature'}): __________________`,
      pageW - marginX,
      pageH - 8,
      { align: 'right' }
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(90, 90, 90);
    const pageNumber = doc.getNumberOfPages();
    doc.text(
      `${examLabel}  •  Official Examination Gazette  •  Page ${pageNumber}`,
      pageW / 2,
      pageH - 3.6,
      { align: 'center' }
    );
  };

  // Multi-Class School Gazette Cover & Consolidated Index (when exporting 2+ classes)
  if (bundles.length > 1) {
    ensurePage('portrait', 'a4');
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const marginX = 10;

    doc.setDrawColor(...primaryRgb);
    doc.setLineWidth(0.9);
    doc.rect(7, 7, pageW - 14, pageH - 14, 'S');
    doc.setLineWidth(0.28);
    doc.rect(9.5, 9.5, pageW - 19, pageH - 19, 'S');

    let y = 22;
    if (logoData) {
      try {
        doc.addImage(logoData, 'JPEG', pageW / 2 - 12, y, 24, 24);
        y += 29;
      } catch {
        y += 4;
      }
    }

    doc.setTextColor(...primaryRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(settings.schoolName.toUpperCase(), pageW / 2, y, {
      align: 'center',
      maxWidth: pageW - 30,
    });
    y += 9;

    doc.setFontSize(12.5);
    doc.setTextColor(15, 23, 42);
    doc.text('COMPLETE SCHOOL EXAMINATION GAZETTE', pageW / 2, y, { align: 'center' });
    y += 6;

    const totalEnrolled = bundles.reduce((a, b) => a + b.summary.totalStudents, 0);
    const totalAppeared = bundles.reduce((a, b) => a + b.summary.appearedStudents, 0);
    const totalPassed = bundles.reduce((a, b) => a + b.summary.passedStudents, 0);
    const totalFailed = bundles.reduce((a, b) => a + b.summary.failedStudents, 0);
    const totalAbsent = bundles.reduce((a, b) => a + b.summary.absentStudents, 0);
    const schoolPassPct = totalAppeared > 0 ? ((totalPassed / totalAppeared) * 100).toFixed(1) : '0.0';

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
    doc.text(
      `Session: ${settings.defaultSession}  •  Classes Included: ${bundles.length}  •  Pass Criteria: >=${settings.passPercentage}%  •  School Pass Rate: ${schoolPassPct}%`,
      pageW / 2,
      y,
      { align: 'center', maxWidth: pageW - 28 }
    );
    y += 6;

    // Consolidated KPI Row
    autoTable(doc, {
      startY: y,
      head: [['Enrolled', 'Appeared', 'Passed', 'Failed', 'Absent', 'School Pass %']],
      body: [[totalEnrolled, totalAppeared, totalPassed, totalFailed, totalAbsent, `${schoolPassPct}%`]],
      theme: 'grid',
      tableWidth: pageW - 28,
      margin: { left: 14, right: 14 },
      styles: {
        halign: 'center',
        fontSize: 9.5,
        fontStyle: 'bold',
        cellPadding: 2.5,
        lineColor: lineRgb,
        textColor: [15, 23, 42],
      },
      headStyles: {
        fillColor: headerFillRgb,
        textColor: headerTextRgb,
        fontSize: 8,
      },
    });

    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 18) + 6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...primaryRgb);
    doc.text('CLASS-WISE GAZETTE INDEX & OVERALL RESULT SUMMARY', 14, y);
    y += 2.5;

    autoTable(doc, {
      startY: y,
      head: [['Sr.', 'Class / Sec', 'Examination', 'Tot', 'App', 'Pass', 'Fail', 'AB', 'Pass %', 'Avg %', '1st Position Holder']],
      body: bundles.map((b, idx) => [
        idx + 1,
        `${b.className} (${b.exam.section})`,
        b.exam.name,
        b.summary.totalStudents,
        b.summary.appearedStudents,
        b.summary.passedStudents,
        b.summary.failedStudents,
        b.summary.absentStudents,
        `${b.summary.passPercentage.toFixed(1)}%`,
        `${b.summary.averagePercentage.toFixed(1)}%`,
        b.summary.toppers[0]
          ? `${b.summary.toppers[0].student.studentName} (${b.summary.toppers[0].percentage.toFixed(1)}%)`
          : '—',
      ]),
      theme: 'grid',
      tableWidth: pageW - 28,
      margin: { left: 14, right: 14, bottom: 26 },
      styles: {
        fontSize: 7.6,
        cellPadding: 1.8,
        lineColor: lineRgb,
        textColor: [15, 23, 42],
      },
      headStyles: {
        fillColor: headerFillRgb,
        textColor: headerTextRgb,
        fontStyle: 'bold',
        halign: 'center',
      },
      alternateRowStyles: { fillColor: zebraRgb },
      columnStyles: {
        0: { halign: 'center', cellWidth: 8 },
        3: { halign: 'center', cellWidth: 10 },
        4: { halign: 'center', cellWidth: 10 },
        5: { halign: 'center', cellWidth: 10 },
        6: { halign: 'center', cellWidth: 10 },
        7: { halign: 'center', cellWidth: 9 },
        8: { halign: 'center', cellWidth: 14, fontStyle: 'bold' },
        9: { halign: 'center', cellWidth: 14 },
      },
    });

    drawPortraitFooter(`Complete School Gazette (${bundles.length} Classes)`);
  }

  for (let bIdx = 0; bIdx < bundles.length; bIdx++) {
    const bundle = bundles[bIdx];
    const { exam, className, summary } = bundle;
    const examSubtitle = `${exam.name}  •  ${className} (Section ${exam.section})  •  Session ${exam.session}${exam.examDate ? `  •  Date: ${exam.examDate}` : ''}`;

    onProgress?.(`${className} (Sec ${exam.section}) — ${exam.name}`, bIdx + 1, bundles.length);

    // ---------------------------------------------------------------------
    // SECTION 1 & 2: GAZETTE NOTIFICATION, KPI ABSTRACT, ROLL-NO. LISTS, GRADE DIST & MERIT LIST
    // ---------------------------------------------------------------------
    if (options.includeExecutiveSummary || options.includeToppers) {
      ensurePage('portrait', 'a4');
      drawPortraitHeader(
        `OFFICIAL CLASS EXAMINATION GAZETTE — ${className} (SEC ${exam.section})`,
        examSubtitle
      );

      let cursorY = 27.5;
      const pageW = doc.internal.pageSize.getWidth();
      const marginX = 10;
      const contentW = pageW - marginX * 2;

      if (options.includeExecutiveSummary) {
        // KPI Strip Table
        autoTable(doc, {
          startY: cursorY,
          head: [['Enrolled', 'Appeared', 'Passed', 'Failed', 'Absent', 'Pass %', 'Fail %', 'Class Avg %', 'Highest %']],
          body: [
            [
              summary.totalStudents,
              summary.appearedStudents,
              summary.passedStudents,
              summary.failedStudents,
              summary.absentStudents,
              `${summary.passPercentage.toFixed(1)}%`,
              `${summary.appearedStudents > 0 ? (100 - summary.passPercentage).toFixed(1) : '0.0'}%`,
              `${summary.averagePercentage.toFixed(1)}%`,
              `${summary.highestPercentage.toFixed(1)}%`,
            ],
          ],
          theme: 'grid',
          tableWidth: contentW,
          margin: { left: marginX, right: marginX },
          styles: {
            halign: 'center',
            fontSize: 8.4,
            fontStyle: 'bold',
            cellPadding: 2,
            lineColor: lineRgb,
            textColor: [15, 23, 42],
          },
          headStyles: {
            fillColor: headerFillRgb,
            textColor: headerTextRgb,
            fontSize: 7.4,
          },
        });
        cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 16) + 5;

        // Board-Gazette Style Roll Number Notification Box
        const passText =
          bundle.passedRollEntries.length > 0
            ? bundle.passedRollEntries
                .map((e) => `${e.rollNumber} (${e.obtained}/${e.grandTotal}, ${e.grade})`)
                .join(',   ')
            : 'None';
        const failText =
          bundle.failedRollEntries.length > 0
            ? bundle.failedRollEntries
                .map((e) => `${e.rollNumber} (${e.obtained}/${e.grandTotal}, ${e.percentage.toFixed(0)}%)`)
                .join(',   ')
            : 'None';
        const absentText =
          bundle.absentRollEntries.length > 0
            ? bundle.absentRollEntries.map((e) => `${e.rollNumber} (${e.studentName})`).join(',   ')
            : 'None';

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...primaryRgb);
        doc.text(
          `OFFICIAL RESULT NOTIFICATION (PASS CRITERIA: >= ${settings.passPercentage}%)`,
          marginX,
          cursorY
        );
        cursorY += 2;

        autoTable(doc, {
          startY: cursorY,
          head: [['Result Category', 'Count', 'Roll Numbers (With Obtained Marks / Grade)']],
          body: [
            ['PASSED / PROMOTED', bundle.passedRollEntries.length, passText],
            ['FAILED / NEEDS IMPROVEMENT', bundle.failedRollEntries.length, failText],
            ['ABSENT IN EXAMINATION', bundle.absentRollEntries.length, absentText],
          ],
          theme: 'grid',
          tableWidth: contentW,
          margin: { left: marginX, right: marginX, bottom: 18 },
          styles: {
            fontSize: 7.6,
            cellPadding: 2.2,
            lineColor: lineRgb,
            textColor: [15, 23, 42],
            valign: 'top',
          },
          headStyles: {
            fillColor: headerFillRgb,
            textColor: headerTextRgb,
            fontStyle: 'bold',
          },
          columnStyles: {
            0: { cellWidth: 42, fontStyle: 'bold' },
            1: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
            2: { cellWidth: contentW - 56 },
          },
          didDrawPage: () => {
            drawPortraitHeader(
              `OFFICIAL CLASS EXAMINATION GAZETTE — ${className} (SEC ${exam.section})`,
              examSubtitle
            );
            drawPortraitFooter(`${className} (Sec ${exam.section}) — ${exam.name}`);
          },
        });
        cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 24) + 5;

        // Grade Distribution Table
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...primaryRgb);
        doc.text('GRADE-WISE DISTRIBUTION SUMMARY', marginX, cursorY);
        cursorY += 2;

        autoTable(doc, {
          startY: cursorY,
          head: [['Grade', 'Percentage Range', 'Official Remarks', 'Students', '% of Class']],
          body: bundle.gradeDistribution.map((g) => [
            g.grade,
            g.criteriaLabel,
            g.remarks,
            g.count,
            `${g.pctOfTotal.toFixed(1)}%`,
          ]),
          theme: 'grid',
          tableWidth: contentW,
          margin: { left: marginX, right: marginX, bottom: 18 },
          styles: {
            fontSize: 7.8,
            cellPadding: 1.8,
            lineColor: lineRgb,
            textColor: [15, 23, 42],
          },
          headStyles: {
            fillColor: headerFillRgb,
            textColor: headerTextRgb,
            fontStyle: 'bold',
          },
          alternateRowStyles: { fillColor: zebraRgb },
          columnStyles: {
            0: { halign: 'center', cellWidth: 18, fontStyle: 'bold' },
            1: { halign: 'center', cellWidth: 34 },
            3: { halign: 'center', cellWidth: 20, fontStyle: 'bold' },
            4: { halign: 'center', cellWidth: 24 },
          },
          didDrawPage: () => {
            drawPortraitHeader(
              `OFFICIAL CLASS EXAMINATION GAZETTE — ${className} (SEC ${exam.section})`,
              examSubtitle
            );
            drawPortraitFooter(`${className} (Sec ${exam.section}) — ${exam.name}`);
          },
        });
        cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 30) + 5;
      }

      if (options.includeToppers) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(...primaryRgb);
        doc.text('MERIT HONOUR ROLL (CLASS TOP POSITION HOLDERS)', marginX, cursorY);
        cursorY += 2;

        const meritBody =
          bundle.meritList.length > 0
            ? bundle.meritList.map((r) => [
                formatPosition(r.rank),
                r.student.rollNumber,
                r.student.studentName,
                r.student.fatherName,
                `${r.obtainedTotal} / ${r.grandTotal}`,
                `${r.percentage.toFixed(2)}%`,
                r.grade,
                r.remarks,
              ])
            : [['—', '—', 'No passing merit positions recorded yet', '—', '—', '—', '—', '—']];

        autoTable(doc, {
          startY: cursorY,
          head: [['Pos', 'Roll No.', 'Student Name', "Father's Name", 'Marks', '%', 'Grade', 'Remarks']],
          body: meritBody,
          theme: 'grid',
          tableWidth: contentW,
          margin: { top: 27, left: marginX, right: marginX, bottom: 18 },
          styles: {
            fontSize: 7.7,
            cellPadding: 1.8,
            lineColor: lineRgb,
            textColor: [15, 23, 42],
          },
          headStyles: {
            fillColor: headerFillRgb,
            textColor: headerTextRgb,
            fontStyle: 'bold',
          },
          alternateRowStyles: { fillColor: zebraRgb },
          columnStyles: {
            0: { halign: 'center', cellWidth: 12, fontStyle: 'bold' },
            1: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
            4: { halign: 'center', cellWidth: 22 },
            5: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
            6: { halign: 'center', cellWidth: 13, fontStyle: 'bold' },
          },
          didDrawPage: () => {
            drawPortraitHeader(
              `OFFICIAL CLASS EXAMINATION GAZETTE — ${className} (SEC ${exam.section})`,
              examSubtitle
            );
            drawPortraitFooter(`${className} (Sec ${exam.section}) — ${exam.name}`);
          },
        });
      }

      drawPortraitFooter(`${className} (Sec ${exam.section}) — ${exam.name}`);
    }

    // ---------------------------------------------------------------------
    // SECTION 3: SUBJECT-WISE PERFORMANCE REPORT
    // ---------------------------------------------------------------------
    if (options.includeSubjectReport && summary.subjectStats.length > 0) {
      ensurePage('portrait', 'a4');
      drawPortraitHeader(
        `SUBJECT-WISE PERFORMANCE REPORT — ${className} (SEC ${exam.section})`,
        examSubtitle
      );

      const pageW = doc.internal.pageSize.getWidth();
      const marginX = 10;
      const contentW = pageW - marginX * 2;

      const subjectBody = summary.subjectStats.map((st, idx) => {
        const tops = bundle.subjectTopScorers[st.subjectId] || [];
        const topText =
          tops.length > 0
            ? tops.map((t) => `${t.studentName} (${t.marks})`).slice(0, 2).join(', ')
            : '—';
        return [
          idx + 1,
          st.subjectName,
          st.totalMax,
          st.appearedCount,
          st.absentCount,
          st.passCount,
          st.failCount,
          `${st.passPercentage.toFixed(1)}%`,
          st.averageMarks.toFixed(1),
          st.highestMarks,
          st.lowestMarks,
          topText,
        ];
      });

      autoTable(doc, {
        startY: 28,
        head: [
          [
            'Sr.',
            'Subject',
            'Max',
            'App.',
            'AB',
            'Pass',
            'Fail',
            'Pass %',
            'Avg',
            'High',
            'Low',
            'Subject Top Scorer(s)',
          ],
        ],
        body: subjectBody,
        theme: 'grid',
        tableWidth: contentW,
        margin: { top: 28, left: marginX, right: marginX, bottom: 18 },
        styles: {
          fontSize: 7.6,
          cellPadding: 2,
          lineColor: lineRgb,
          textColor: [15, 23, 42],
        },
        headStyles: {
          fillColor: headerFillRgb,
          textColor: headerTextRgb,
          fontStyle: 'bold',
          halign: 'center',
        },
        alternateRowStyles: { fillColor: zebraRgb },
        columnStyles: {
          0: { halign: 'center', cellWidth: 8 },
          1: { halign: 'left', fontStyle: 'bold' },
          2: { halign: 'center', cellWidth: 11 },
          3: { halign: 'center', cellWidth: 10 },
          4: { halign: 'center', cellWidth: 9 },
          5: { halign: 'center', cellWidth: 11 },
          6: { halign: 'center', cellWidth: 10 },
          7: { halign: 'center', cellWidth: 14, fontStyle: 'bold' },
          8: { halign: 'center', cellWidth: 12 },
          9: { halign: 'center', cellWidth: 11 },
          10: { halign: 'center', cellWidth: 11 },
          11: { halign: 'left', cellWidth: 42 },
        },
        didDrawPage: () => {
          drawPortraitHeader(
            `SUBJECT-WISE PERFORMANCE REPORT — ${className} (SEC ${exam.section})`,
            examSubtitle
          );
          drawPortraitFooter(`${className} (Sec ${exam.section}) — Subject Report`);
        },
      });
    }

    // ---------------------------------------------------------------------
    // SECTION 4: CLASS-WISE AWARD LIST IN LANDSCAPE
    // ---------------------------------------------------------------------
    if (options.includeCombinedAwardList && bundle.combinedRows.length > 0) {
      const scopedSubjects = getActiveSubjectsForScope(exam, 'combined');
      if (scopedSubjects.length > 0) {
        const title = 'Class-Wise Award List';
        const totalSubCols = scopedSubjects.length * 2;
        const format: 'a4' | 'legal' = totalSubCols > 14 || scopedSubjects.length > 8 ? 'legal' : 'a4';
        ensurePage('landscape', format);
        const pageW = doc.internal.pageSize.getWidth();
        const pageH = doc.internal.pageSize.getHeight();

        const drawAwardHeader = () => {
          if (isBw) {
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(0.55);
            doc.line(8, 22, pageW - 8, 22);
          } else {
            doc.setFillColor(...primaryRgb);
            doc.rect(0, 0, pageW, 22, 'F');
          }
          if (logoData) {
            try {
              doc.addImage(logoData, 'JPEG', 9, 3, 16, 16);
            } catch {
              // Ignore
            }
          }
          doc.setTextColor(...(isBw ? ([0, 0, 0] as [number, number, number]) : ([255, 255, 255] as [number, number, number])));
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(13);
          doc.text(settings.schoolName.toUpperCase(), pageW / 2, 9.5, { align: 'center' });
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.text(
            `${title.toUpperCase()}  •  ${exam.name}  •  ${className} (Sec ${exam.section})  •  Session ${exam.session}`,
            pageW / 2,
            16,
            { align: 'center' }
          );
        };

        const headRow1: {
          content: string;
          colSpan?: number;
          rowSpan?: number;
          styles?: Record<string, unknown>;
        }[] = [
          { content: 'Sr.', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: 'Roll\nNo.', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: 'Student Name', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
          { content: "Father's Name", rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
        ];
        const headRow2: { content: string; styles?: Record<string, unknown> }[] = [];

        for (const sub of scopedSubjects) {
          headRow1.push({
            content: sub.subjectName,
            colSpan: 2,
            styles: { halign: 'center', valign: 'middle' },
          });
          headRow2.push(
            { content: 'Tot', styles: { halign: 'center' } },
            { content: 'Obt', styles: { halign: 'center' } }
          );
        }

        headRow1.push(
          { content: 'Grand\nTot', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: 'Obt.\nMarks', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: '%', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: 'Grd', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: 'Rank', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
          { content: 'Status', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }
        );

        const body = bundle.combinedRows.map((r, idx) => {
          const line: (string | number)[] = [
            idx + 1,
            r.student.rollNumber,
            r.student.studentName,
            r.student.fatherName,
          ];
          for (const sub of scopedSubjects) {
            const m = r.subjects[sub.subjectId];
            const fallbackMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
            line.push(m ? m.totalMax : fallbackMax);
            line.push(m ? (m.isFullyAbsent ? 'A' : m.totalObtained) : 0);
          }
          line.push(
            r.grandTotal,
            r.status === 'Absent' ? 'A' : r.obtainedTotal,
            r.status === 'Absent' ? '0.0%' : `${r.percentage.toFixed(1)}%`,
            r.grade,
            r.rank > 0 ? formatPosition(r.rank) : '—',
            r.status
          );
          return line;
        });

        const baseFontSize = totalSubCols > 18 ? 6.0 : totalSubCols > 12 ? 6.6 : 7.5;

        autoTable(doc, {
          startY: 25,
          head: [headRow1, headRow2],
          body,
          theme: 'grid',
          styles: {
            fontSize: baseFontSize,
            cellPadding: totalSubCols > 16 ? 1.0 : 1.5,
            lineColor: lineRgb,
            lineWidth: 0.2,
            textColor: [15, 23, 42],
            valign: 'middle',
          },
          headStyles: {
            fillColor: headerFillRgb,
            textColor: headerTextRgb,
            fontStyle: 'bold',
            lineColor: lineRgb,
          },
          alternateRowStyles: { fillColor: zebraRgb },
          columnStyles: {
            0: { halign: 'center', cellWidth: 7 },
            1: { halign: 'center', cellWidth: 12, fontStyle: 'bold' },
            2: { halign: 'left' },
            3: { halign: 'left' },
          },
          margin: { top: 25, left: 8, right: 8, bottom: 16 },
          didDrawPage: () => {
            drawAwardHeader();
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(60, 60, 60);
            const classIncharge = getClassInchargeInfo(settings, exam.classId, exam.section);
            doc.text(
              classIncharge.name
                ? `Class Incharge (${classIncharge.name}): ______________`
                : 'Class Incharge Signature: ___________________',
              10,
              pageH - 7
            );
            doc.text(
              `Head Teacher (${settings.headTeacherName || 'Signature'}): ___________________`,
              pageW - 10,
              pageH - 7,
              { align: 'right' }
            );
            doc.setFont('helvetica', 'normal');
            doc.text(
              `${title}  •  Page ${doc.getNumberOfPages()}`,
              pageW / 2,
              pageH - 7,
              { align: 'center' }
            );
          },
        });
      }
    }

    // ---------------------------------------------------------------------
    // SECTION 6: STUDENT-WISE REMARKS & WEAK SUBJECTS DOSSIER
    // ---------------------------------------------------------------------
    if (options.includeStudentRemarks && bundle.combinedRows.length > 0) {
      ensurePage('portrait', 'a4');
      drawPortraitHeader(
        `STUDENT-WISE RESULT DOSSIER & WEAK SUBJECTS — ${className} (SEC ${exam.section})`,
        examSubtitle
      );

      const pageW = doc.internal.pageSize.getWidth();
      const marginX = 10;
      const contentW = pageW - marginX * 2;

      autoTable(doc, {
        startY: 28,
        head: [['Sr.', 'Roll', 'Student Name', "Father's Name", 'Marks', '%', 'Grd', 'Rank', 'Status', 'Weak / Absent Subjects (<' + settings.passPercentage + '%)']],
        body: bundle.combinedRows.map((r, idx) => {
          const weak = bundle.studentWeakSubjects[r.student.id] || [];
          return [
            idx + 1,
            r.student.rollNumber,
            r.student.studentName,
            r.student.fatherName,
            r.status === 'Absent' ? `AB/${r.grandTotal}` : `${r.obtainedTotal}/${r.grandTotal}`,
            r.status === 'Absent' ? '0.0%' : `${r.percentage.toFixed(1)}%`,
            r.grade,
            r.rank > 0 ? formatPosition(r.rank) : '—',
            r.status,
            weak.length > 0 ? weak.join(', ') : r.remarks,
          ];
        }),
        theme: 'grid',
        tableWidth: contentW,
        margin: { top: 28, left: marginX, right: marginX, bottom: 18 },
        styles: {
          fontSize: 7.2,
          cellPadding: 1.6,
          lineColor: lineRgb,
          textColor: [15, 23, 42],
          valign: 'middle',
        },
        headStyles: {
          fillColor: headerFillRgb,
          textColor: headerTextRgb,
          fontStyle: 'bold',
          halign: 'center',
        },
        alternateRowStyles: { fillColor: zebraRgb },
        columnStyles: {
          0: { halign: 'center', cellWidth: 8 },
          1: { halign: 'center', cellWidth: 12, fontStyle: 'bold' },
          4: { halign: 'center', cellWidth: 18 },
          5: { halign: 'center', cellWidth: 13 },
          6: { halign: 'center', cellWidth: 10, fontStyle: 'bold' },
          7: { halign: 'center', cellWidth: 11 },
          8: { halign: 'center', cellWidth: 12, fontStyle: 'bold' },
          9: { halign: 'left', cellWidth: 52 },
        },
        didDrawPage: () => {
          drawPortraitHeader(
            `STUDENT-WISE RESULT DOSSIER & WEAK SUBJECTS — ${className} (SEC ${exam.section})`,
            examSubtitle
          );
          drawPortraitFooter(`${className} (Sec ${exam.section}) — Student Dossier`);
        },
      });
    }

    // ---------------------------------------------------------------------
    // SECTION 7: INDIVIDUAL SUBJECT-WISE AWARD LISTS (WITH SAVED MARKS)
    // ---------------------------------------------------------------------
    if (options.includeSubjectAwardLists && exam.subjects.length > 0 && bundle.orderedStudents.length > 0) {
      const sheetById = new Map<string, MarkSheet>();
      for (const ms of markSheets) {
        if (ms.examId === exam.id) {
          sheetById.set(ms.id, ms);
        }
      }

      for (const sub of exam.subjects) {
        const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
        if (subMax <= 0) continue;

        ensurePage('portrait', 'a4');
        drawPortraitHeader(
          `SUBJECT AWARD LIST: ${sub.subjectName.toUpperCase()} — ${className} (SEC ${exam.section})`,
          examSubtitle
        );

        const pageW = doc.internal.pageSize.getWidth();
        const marginX = 10;
        const contentW = pageW - marginX * 2;

        const p1Sheet = sheetById.get(buildMarkSheetId(exam.id, sub.subjectId, 1));
        const p2Sheet = sheetById.get(buildMarkSheetId(exam.id, sub.subjectId, 2));

        const headRow: string[] = [
          'Sr.',
          'Roll No.',
          'Student Name',
          "Father's Name",
          'Max Marks',
          `Obtained (/${subMax})`,
          '%',
          'Result',
        ];

        const bodyRows = bundle.orderedStudents.map((stu, idx) => {
          const e1 = p1Sheet?.entries?.[stu.id];
          const e2 = p2Sheet?.entries?.[stu.id];
          const hasLegacySplit = sub.paper1MaxMarks > 0 && sub.paper2MaxMarks > 0;
          const isFullyAb = hasLegacySplit
            ? Boolean(e1?.absent) && Boolean(e2?.absent)
            : sub.paper1MaxMarks > 0
              ? Boolean(e1?.absent)
              : Boolean(e2?.absent);

          const v1 = e1 && !e1.absent && typeof e1.obtained === 'number' ? e1.obtained : 0;
          const v2 = e2 && !e2.absent && typeof e2.obtained === 'number' ? e2.obtained : 0;
          const tot = isFullyAb ? 0 : v1 + v2;
          const pct = subMax > 0 && !isFullyAb ? (tot / subMax) * 100 : 0;
          const resLabel = isFullyAb ? 'Absent' : pct >= settings.passPercentage ? 'Pass' : 'Fail';

          return [
            idx + 1,
            stu.rollNumber,
            stu.studentName,
            stu.fatherName,
            subMax,
            isFullyAb ? 'A' : tot,
            isFullyAb ? '0.0%' : `${pct.toFixed(1)}%`,
            resLabel,
          ];
        });

        autoTable(doc, {
          startY: 28,
          head: [headRow],
          body: bodyRows,
          theme: 'grid',
          tableWidth: contentW,
          margin: { top: 28, left: marginX, right: marginX, bottom: 18 },
          styles: {
            fontSize: 7.8,
            cellPadding: 1.7,
            lineColor: lineRgb,
            textColor: [15, 23, 42],
            valign: 'middle',
          },
          headStyles: {
            fillColor: headerFillRgb,
            textColor: headerTextRgb,
            fontStyle: 'bold',
            halign: 'center',
          },
          alternateRowStyles: { fillColor: zebraRgb },
          columnStyles: {
            0: { halign: 'center', cellWidth: 9 },
            1: { halign: 'center', cellWidth: 16, fontStyle: 'bold' },
            4: { halign: 'center', cellWidth: 20 },
            5: { halign: 'center', cellWidth: 26, fontStyle: 'bold' },
            6: { halign: 'center', cellWidth: 16 },
            7: { halign: 'center', cellWidth: 18, fontStyle: 'bold' },
          },
          didDrawPage: () => {
            drawPortraitHeader(
              `SUBJECT AWARD LIST: ${sub.subjectName.toUpperCase()} — ${className} (SEC ${exam.section})`,
              examSubtitle
            );
            drawPortraitFooter(`${className} (Sec ${exam.section}) — ${sub.subjectName}`);
          },
        });
      }
    }
  }

  const tag =
    bundles.length === 1
      ? `${bundles[0].className}_Sec_${bundles[0].exam.section}_${bundles[0].exam.name}`
      : `All_Classes_${bundles.length}_Exams`;
  const safeName = `Complete_Gazette_${tag}`.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 95);
  doc.save(`${safeName}.pdf`);
}

/**
 * Exports a Complete Official Examination Gazette Workbook (.xlsx)
 * with Executive Summary, Roll-No. Gazette Lists, Grade Distribution, Subject Analytics,
 * Class Award List, Student Remarks/Weak Subjects, and optional Subject Sheets.
 */
export function exportClassGazetteExcel(params: {
  settings: SchoolSettings;
  bundles: ClassGazetteBundle[];
  markSheets: MarkSheet[];
  options: GazettePackageOptions;
}) {
  const { settings, bundles, markSheets, options } = params;
  if (bundles.length === 0) return;

  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  if (bundles.length > 1) {
    // School-Wide Index & Grade Heatmap sheet
    const indexRows = bundles.map((b, idx) => ({
      'Sr. No.': idx + 1,
      Class: b.className,
      Section: b.exam.section,
      Examination: b.exam.name,
      Session: b.exam.session,
      Enrolled: b.summary.totalStudents,
      Appeared: b.summary.appearedStudents,
      Passed: b.summary.passedStudents,
      Failed: b.summary.failedStudents,
      Absent: b.summary.absentStudents,
      'Pass %': `${b.summary.passPercentage.toFixed(2)}%`,
      'Average %': `${b.summary.averagePercentage.toFixed(2)}%`,
      'Highest %': `${b.summary.highestPercentage.toFixed(2)}%`,
      '1st Position': b.summary.toppers[0]?.student.studentName || '—',
    }));
    const wsIdx = XLSX.utils.json_to_sheet(indexRows);
    XLSX.utils.book_append_sheet(wb, wsIdx, safeSheetName('School Gazette Index', 'Index', usedNames));

    const heatmapRows = bundles.map((b) => {
      const rec: Record<string, string | number> = {
        Class: `${b.className} (Sec ${b.exam.section})`,
        Examination: b.exam.name,
        Total: b.summary.totalStudents,
      };
      for (const gd of b.gradeDistribution) {
        rec[gd.grade] = gd.count;
      }
      rec['Pass %'] = `${b.summary.passPercentage.toFixed(1)}%`;
      return rec;
    });
    const wsHeat = XLSX.utils.json_to_sheet(heatmapRows);
    XLSX.utils.book_append_sheet(wb, wsHeat, safeSheetName('Grade Heatmap', 'Heatmap', usedNames));
  }

  for (const bundle of bundles) {
    const { exam, className, summary } = bundle;
    const prefix = bundles.length > 1 ? `${className.replace(/^Class\s*/i, 'C')}${exam.section} ` : '';

    if (options.includeExecutiveSummary) {
      const summaryAoa: (string | number)[][] = [
        [settings.schoolName.toUpperCase()],
        [`OFFICIAL EXAMINATION GAZETTE SUMMARY — ${className} (Section ${exam.section}) — ${exam.name} (${exam.session})`],
        [],
        ['Enrolled', 'Appeared', 'Passed', 'Failed', 'Absent', 'Pass %', 'Fail %', 'Average %', 'Highest %', 'Lowest %'],
        [
          summary.totalStudents,
          summary.appearedStudents,
          summary.passedStudents,
          summary.failedStudents,
          summary.absentStudents,
          `${summary.passPercentage.toFixed(2)}%`,
          `${summary.appearedStudents > 0 ? (100 - summary.passPercentage).toFixed(2) : '0.00'}%`,
          `${summary.averagePercentage.toFixed(2)}%`,
          `${summary.highestPercentage.toFixed(2)}%`,
          `${bundle.lowestAppearedPct.toFixed(2)}%`,
        ],
        [],
        ['OFFICIAL ROLL-NUMBER GAZETTE NOTIFICATION'],
        [
          'PASSED ROLL NUMBERS',
          bundle.passedRollEntries.length,
          bundle.passedRollEntries.map((e) => `${e.rollNumber} (${e.obtained}/${e.grandTotal}, ${e.grade})`).join(', ') || 'None',
        ],
        [
          'FAILED ROLL NUMBERS',
          bundle.failedRollEntries.length,
          bundle.failedRollEntries.map((e) => `${e.rollNumber} (${e.obtained}/${e.grandTotal})`).join(', ') || 'None',
        ],
        [
          'ABSENT ROLL NUMBERS',
          bundle.absentRollEntries.length,
          bundle.absentRollEntries.map((e) => `${e.rollNumber} (${e.studentName})`).join(', ') || 'None',
        ],
        [],
        ['GRADE DISTRIBUTION'],
        ['Grade', 'Percentage Range', 'Remarks', 'Count', '% of Class'],
        ...bundle.gradeDistribution.map((g) => [g.grade, g.criteriaLabel, g.remarks, g.count, `${g.pctOfTotal.toFixed(1)}%`]),
      ];

      if (options.includeToppers) {
        summaryAoa.push(
          [],
          ['CLASS MERIT & POSITION HOLDERS'],
          ['Rank', 'Roll No.', 'Student Name', "Father's Name", 'Obtained', 'Grand Total', 'Percentage', 'Grade'],
          ...bundle.meritList.map((r) => [
            formatPosition(r.rank),
            r.student.rollNumber,
            r.student.studentName,
            r.student.fatherName,
            r.obtainedTotal,
            r.grandTotal,
            `${r.percentage.toFixed(2)}%`,
            r.grade,
          ])
        );
      }

      const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa);
      XLSX.utils.book_append_sheet(
        wb,
        wsSummary,
        safeSheetName(`${prefix}Gazette Summary`, 'Gazette Summary', usedNames)
      );
    }

    if (options.includeSubjectReport && summary.subjectStats.length > 0) {
      const subRows = summary.subjectStats.map((st, idx) => ({
        'Sr.': idx + 1,
        Subject: st.subjectName,
        'Max Marks': st.totalMax,
        Appeared: st.appearedCount,
        Absent: st.absentCount,
        Passed: st.passCount,
        Failed: st.failCount,
        'Pass %': `${st.passPercentage.toFixed(1)}%`,
        'Average Marks': st.averageMarks,
        'Highest Marks': st.highestMarks,
        'Lowest Marks': st.lowestMarks,
        'Top Scorer(s)':
          (bundle.subjectTopScorers[st.subjectId] || [])
            .map((t) => `${t.studentName} (${t.marks})`)
            .join(', ') || '—',
      }));
      const wsSub = XLSX.utils.json_to_sheet(subRows);
      XLSX.utils.book_append_sheet(
        wb,
        wsSub,
        safeSheetName(`${prefix}Subject Report`, 'Subject Report', usedNames)
      );
    }

    if (options.includeCombinedAwardList) {
      const scopedSubjects = getActiveSubjectsForScope(exam, 'combined');
      if (scopedSubjects.length > 0 && bundle.combinedRows.length > 0) {
        const headers: string[] = ['Sr.', 'Roll No.', 'Student Name', "Father's Name"];
        for (const sub of scopedSubjects) {
          headers.push(`${sub.subjectName} Total`, `${sub.subjectName} Obt.`);
        }
        headers.push('Grand Total', 'Obtained', '%', 'Grade', 'Rank', 'Status');

        const body = bundle.combinedRows.map((r, idx) => {
          const line: (string | number)[] = [
            idx + 1,
            r.student.rollNumber,
            r.student.studentName,
            r.student.fatherName,
          ];
          for (const sub of scopedSubjects) {
            const m = r.subjects[sub.subjectId];
            const fallbackMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
            line.push(m ? m.totalMax : fallbackMax);
            line.push(m ? (m.isFullyAbsent ? 'A' : m.totalObtained) : 0);
          }
          line.push(
            r.grandTotal,
            r.status === 'Absent' ? 'A' : r.obtainedTotal,
            r.status === 'Absent' ? '0.00%' : `${r.percentage.toFixed(2)}%`,
            r.grade,
            r.rank > 0 ? r.rank : '—',
            r.status
          );
          return line;
        });

        const ws = XLSX.utils.aoa_to_sheet([
          [settings.schoolName],
          [`Class-Wise Award List  |  ${exam.name}  |  ${className} (Sec ${exam.section})  |  Session ${exam.session}`],
          [],
          headers,
          ...body,
        ]);
        XLSX.utils.book_append_sheet(
          wb,
          ws,
          safeSheetName(`${prefix}Award List`, 'Award List', usedNames)
        );
      }
    }

    if (options.includeStudentRemarks && bundle.combinedRows.length > 0) {
      const dossierRows = bundle.combinedRows.map((r, idx) => ({
        'Sr.': idx + 1,
        'Roll No.': r.student.rollNumber,
        'Student Name': r.student.studentName,
        "Father's Name": r.student.fatherName,
        Obtained: r.status === 'Absent' ? 'A' : r.obtainedTotal,
        'Grand Total': r.grandTotal,
        'Percentage': r.status === 'Absent' ? '0.00%' : `${r.percentage.toFixed(2)}%`,
        Grade: r.grade,
        Rank: r.rank > 0 ? formatPosition(r.rank) : '—',
        Status: r.status,
        'Weak / Absent Subjects': (bundle.studentWeakSubjects[r.student.id] || []).join(', ') || 'None',
        Remarks: r.remarks,
      }));
      const wsDos = XLSX.utils.json_to_sheet(dossierRows);
      XLSX.utils.book_append_sheet(
        wb,
        wsDos,
        safeSheetName(`${prefix}Remarks & Gaps`, 'Remarks', usedNames)
      );
    }

    if (options.includeSubjectAwardLists && bundles.length === 1) {
      const sheetById = new Map<string, MarkSheet>();
      for (const ms of markSheets) {
        if (ms.examId === exam.id) sheetById.set(ms.id, ms);
      }
      for (const sub of exam.subjects) {
        const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
        if (subMax <= 0) continue;
        const p1Sheet = sheetById.get(buildMarkSheetId(exam.id, sub.subjectId, 1));
        const p2Sheet = sheetById.get(buildMarkSheetId(exam.id, sub.subjectId, 2));

        const subSheetRows = bundle.orderedStudents.map((stu, idx) => {
          const e1 = p1Sheet?.entries?.[stu.id];
          const e2 = p2Sheet?.entries?.[stu.id];
          const hasLegacySplit = sub.paper1MaxMarks > 0 && sub.paper2MaxMarks > 0;
          const isAb = hasLegacySplit
            ? Boolean(e1?.absent) && Boolean(e2?.absent)
            : sub.paper1MaxMarks > 0
              ? Boolean(e1?.absent)
              : Boolean(e2?.absent);
          const v1 = e1 && !e1.absent && typeof e1.obtained === 'number' ? e1.obtained : 0;
          const v2 = e2 && !e2.absent && typeof e2.obtained === 'number' ? e2.obtained : 0;
          const tot = isAb ? 0 : v1 + v2;
          const pct = subMax > 0 && !isAb ? (tot / subMax) * 100 : 0;
          return {
            'Sr.': idx + 1,
            'Roll No.': stu.rollNumber,
            'Student Name': stu.studentName,
            "Father's Name": stu.fatherName,
            'Max Marks': subMax,
            [`Obtained (/${subMax})`]: isAb ? 'A' : tot,
            '%': isAb ? '0.0%' : `${pct.toFixed(1)}%`,
            Result: isAb ? 'Absent' : pct >= settings.passPercentage ? 'Pass' : 'Fail',
          };
        });
        const wsSubject = XLSX.utils.json_to_sheet(subSheetRows);
        XLSX.utils.book_append_sheet(
          wb,
          wsSubject,
          safeSheetName(`Sub ${sub.subjectName}`, 'Subject', usedNames)
        );
      }
    }
  }

  const tag =
    bundles.length === 1
      ? `${bundles[0].className}_Sec_${bundles[0].exam.section}_${bundles[0].exam.name}`
      : `All_Classes_${bundles.length}_Exams`;
  const safeFile = `Complete_Gazette_${tag}`.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 90);
  XLSX.writeFile(wb, `${safeFile}.xlsx`);
}
