import * as XLSX from 'xlsx';
import {
  type ClassResultSummary,
  type Examination,
  type ExamSubjectConfig,
  type MarkSheet,
  type SchoolClass,
  type Student,
  type StudentAwardRow,
} from '../types/school';
import {
  buildMarkSheetId,
  compareStudentsByRoll,
  getActiveSubjectsForScope,
} from './calculations';

export interface ParsedImportStudent {
  rowIndex: number;
  rollNumber: string;
  studentName: string;
  fatherName: string;
  className: string;
  section: string;
  admissionNumber: string;
  classId: string | null;
  error?: string;
  isDuplicateInFile?: boolean;
  isDuplicateInDb?: boolean;
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function pickField(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const foundKey = keys.find((k) => normalizeHeader(k) === cand);
    if (foundKey !== undefined && row[foundKey] !== null && row[foundKey] !== undefined) {
      return String(row[foundKey]).trim();
    }
  }
  // Partial match fallback
  for (const cand of candidates) {
    const foundKey = keys.find((k) => normalizeHeader(k).includes(cand));
    if (foundKey !== undefined && row[foundKey] !== null && row[foundKey] !== undefined) {
      return String(row[foundKey]).trim();
    }
  }
  return '';
}

function parseCsvMatrix(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((v) => v.trim().length > 0));
}

function validateImportRows(params: {
  rawRows: Record<string, unknown>[];
  classes: SchoolClass[];
  existingStudents: Student[];
  defaultClassId?: string;
  defaultSection?: string;
}): ParsedImportStudent[] {
  const { rawRows, classes, existingStudents, defaultClassId, defaultSection } = params;

  const existingKeys = new Set(
    existingStudents.map(
      (s) => `${s.classId}__${s.section.toLowerCase()}__${s.rollNumber.trim().toLowerCase()}`
    )
  );
  const seenInFile = new Set<string>();
  const defaultClass = classes.find((c) => c.id === defaultClassId) || null;

  return rawRows
    .map<ParsedImportStudent | null>((raw, idx) => {
      const rollNumber = pickField(raw, ['rollnumber', 'rollno', 'roll', 'rno', 'srno']);
      const studentName = pickField(raw, ['studentname', 'name', 'fullname', 'student']);
      const fatherName = pickField(raw, ['fathersname', 'fathername', 'father', 'guardianname', 'guardian']);
      const rawClass = pickField(raw, ['class', 'classname', 'grade', 'standard']);
      const rawSection = pickField(raw, ['section', 'sec', 'group']);
      const admissionNumber = pickField(raw, ['admissionnumber', 'admissionno', 'admno', 'regno', 'admission']);

      // Skip completely empty rows
      if (!rollNumber && !studentName && !fatherName && !rawClass && !rawSection && !admissionNumber) {
        return null;
      }

      let matchedClass: SchoolClass | null = null;
      if (rawClass) {
        const normRaw = rawClass.toLowerCase().replace(/^class\s*/i, '').trim();
        matchedClass =
          classes.find(
            (c) =>
              c.name.toLowerCase().trim() === rawClass.toLowerCase().trim() ||
              c.name.toLowerCase().replace(/^class\s*/i, '').trim() === normRaw
          ) || null;
      } else if (defaultClass) {
        matchedClass = defaultClass;
      }

      const section =
        rawSection ||
        defaultSection ||
        (matchedClass && matchedClass.sections[0]) ||
        'A';

      const className = matchedClass ? matchedClass.name : rawClass || (defaultClass?.name ?? '');
      const classId = matchedClass ? matchedClass.id : null;

      let error: string | undefined;
      if (!rollNumber) error = 'Missing Roll Number';
      else if (!studentName) error = 'Missing Student Name';
      else if (!fatherName) error = "Missing Father's Name";
      else if (!classId) error = `Class "${rawClass || '(blank)'}" not found`;
      else if (
        matchedClass &&
        !matchedClass.sections.some((sec) => sec.toLowerCase() === section.toLowerCase())
      ) {
        error = `Section "${section}" not in ${matchedClass.name}`;
      }

      const canonicalSection =
        matchedClass?.sections.find((sec) => sec.toLowerCase() === section.toLowerCase()) || section;

      const dupKey = classId
        ? `${classId}__${canonicalSection.toLowerCase()}__${rollNumber.toLowerCase()}`
        : '';

      const isDuplicateInFile = Boolean(dupKey && seenInFile.has(dupKey));
      const isDuplicateInDb = Boolean(dupKey && existingKeys.has(dupKey));

      if (dupKey && !isDuplicateInFile) {
        seenInFile.add(dupKey);
      }

      if (!error && isDuplicateInFile) {
        error = 'Duplicate Roll No. in uploaded file';
      } else if (!error && isDuplicateInDb) {
        error = 'Roll No. already exists in this class & section';
      }

      return {
        rowIndex: idx + 2,
        rollNumber,
        studentName,
        fatherName,
        className,
        section: canonicalSection,
        admissionNumber,
        classId,
        error,
        isDuplicateInFile,
        isDuplicateInDb,
      };
    })
    .filter((item): item is ParsedImportStudent => item !== null);
}

export function parseStudentsCsvText(params: {
  csvText: string;
  classes: SchoolClass[];
  existingStudents: Student[];
  defaultClassId?: string;
  defaultSection?: string;
}): ParsedImportStudent[] {
  const matrix = parseCsvMatrix(params.csvText);
  if (matrix.length < 2) return [];

  const headers = matrix[0].map((h) => h.trim());
  const rawRows: Record<string, unknown>[] = matrix.slice(1).map((cols) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = cols[i] ?? '';
    });
    return obj;
  });

  return validateImportRows({
    rawRows,
    classes: params.classes,
    existingStudents: params.existingStudents,
    defaultClassId: params.defaultClassId,
    defaultSection: params.defaultSection,
  });
}

export async function parseStudentsSpreadsheet(params: {
  file: File;
  classes: SchoolClass[];
  existingStudents: Student[];
  defaultClassId?: string;
  defaultSection?: string;
}): Promise<ParsedImportStudent[]> {
  const { file, classes, existingStudents, defaultClassId, defaultSection } = params;

  // Use dedicated RFC-4180 CSV parser for .csv files so leading zeros in roll/admission numbers are preserved
  if (file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv') {
    const text = await file.text();
    return parseStudentsCsvText({
      csvText: text,
      classes,
      existingStudents,
      defaultClassId,
      defaultSection,
    });
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];

  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheet], {
    defval: '',
    raw: false,
  });

  return validateImportRows({
    rawRows,
    classes,
    existingStudents,
    defaultClassId,
    defaultSection,
  });
}

function escapeCsvField(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerCsvDownload(csvContent: string, filename: string) {
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadStudentCsvTemplate(className = 'Class 6', section = 'A') {
  const headers = [
    'Roll Number',
    'Student Name',
    "Father's Name",
    'Class',
    'Section',
    'Admission Number',
  ];
  const sampleRows = [
    ['101', 'Muhammad Ali', 'Muhammad Akram', className, section, 'ADM-2026-001'],
    ['102', 'Ahmed Hassan', 'Ghulam Mustafa', className, section, 'ADM-2026-002'],
    ['103', 'Bilal Raza', 'Raza Hussain', className, section, 'ADM-2026-003'],
  ];
  const csvLines = [
    headers.map(escapeCsvField).join(','),
    ...sampleRows.map((row) => row.map(escapeCsvField).join(',')),
  ].join('\r\n');

  const safeClass = className.replace(/[^a-zA-Z0-9_-]+/g, '_');
  triggerCsvDownload(csvLines, `Student_Import_Template_${safeClass}.csv`);
}

export function downloadImportErrorsCsv(errorRows: ParsedImportStudent[]) {
  if (errorRows.length === 0) return;
  const headers = [
    'Row',
    'Roll Number',
    'Student Name',
    "Father's Name",
    'Class',
    'Section',
    'Admission Number',
    'Validation Issue',
  ];
  const lines = [
    headers.map(escapeCsvField).join(','),
    ...errorRows.map((r) =>
      [
        String(r.rowIndex),
        r.rollNumber,
        r.studentName,
        r.fatherName,
        r.className,
        r.section,
        r.admissionNumber,
        r.error || '',
      ]
        .map(escapeCsvField)
        .join(',')
    ),
  ].join('\r\n');
  triggerCsvDownload(lines, 'Skipped_Student_Import_Rows.csv');
}

export function downloadStudentTemplate(className = 'Class 6', section = 'A') {
  const sampleRows = [
    {
      'Roll Number': '101',
      'Student Name': 'Muhammad Ali',
      "Father's Name": 'Muhammad Akram',
      Class: className,
      Section: section,
      'Admission Number': 'ADM-2026-001',
    },
    {
      'Roll Number': '102',
      'Student Name': 'Ahmed Hassan',
      "Father's Name": 'Ghulam Mustafa',
      Class: className,
      Section: section,
      'Admission Number': 'ADM-2026-002',
    },
    {
      'Roll Number': '103',
      'Student Name': 'Bilal Raza',
      "Father's Name": 'Raza Hussain',
      Class: className,
      Section: section,
      'Admission Number': 'ADM-2026-003',
    },
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 24 },
    { wch: 24 },
    { wch: 14 },
    { wch: 10 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Students');
  XLSX.writeFile(wb, `Student_Import_Template_${className.replace(/\s+/g, '_')}.xlsx`);
}

export function exportStudentsExcel(students: Student[], classes: SchoolClass[]) {
  const classMap = new Map(classes.map((c) => [c.id, c.name]));
  const rows = students.map((s, i) => ({
    'Sr. No.': i + 1,
    'Roll Number': s.rollNumber,
    'Student Name': s.studentName,
    "Father's Name": s.fatherName,
    Class: classMap.get(s.classId) || s.classId,
    Section: s.section,
    'Admission Number': s.admissionNumber || '',
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Registered Students');
  XLSX.writeFile(wb, `Registered_Students_List.xlsx`);
}

function safeSheetName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[\\/*?:[\]]+/g, '').trim().slice(0, 31);
  return cleaned || fallback;
}

function buildAwardWorksheet(params: {
  schoolName: string;
  exam: Examination;
  className: string;
  title: string;
  rows: StudentAwardRow[];
}) {
  const { schoolName, exam, className, title, rows } = params;
  const scopedSubjects = getActiveSubjectsForScope(exam, 'combined');

  const headerRow1 = [schoolName];
  const headerRow2 = [
    `${title}  |  ${exam.name}  |  ${className} — Section ${exam.section}  |  Session: ${exam.session}${exam.examDate ? `  |  Date: ${exam.examDate}` : ''}`,
  ];
  const colHeaders: string[] = ['Sr. No.', 'Roll No.', 'Student Name', "Father's Name"];
  for (const sub of scopedSubjects) {
    colHeaders.push(`${sub.subjectName} Total`);
    colHeaders.push(`${sub.subjectName} Obt.`);
  }
  colHeaders.push('Grand Total', 'Obtained Marks', 'Percentage (%)', 'Grade', 'Class Rank', 'Status');

  const dataRows = rows.map((r, idx) => {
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

  const footerRow = ['', 'Prepared by Ghulam Murtaza · 03457670878'];
  const sheetRows = [headerRow1, headerRow2, [], colHeaders, ...dataRows, [], footerRow];
  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  const footerIdx = sheetRows.length - 1;
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: colHeaders.length - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: colHeaders.length - 1 } },
    { s: { r: footerIdx, c: 1 }, e: { r: footerIdx, c: colHeaders.length - 1 } },
  ];
  return ws;
}

export function exportAwardListExcel(params: {
  schoolName: string;
  exam: Examination;
  className: string;
  combinedRows: StudentAwardRow[];
}) {
  const { schoolName, exam, className, combinedRows } = params;

  const wb = XLSX.utils.book_new();
  const ws = buildAwardWorksheet({
    schoolName,
    exam,
    className,
    title: 'Class-Wise Award List',
    rows: combinedRows,
  });
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName('Award List', 'Award List'));

  const safeFile = `Award_List_${className}_${exam.section}_${exam.name}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 80);
  XLSX.writeFile(wb, `${safeFile}.xlsx`);
}

export function exportSchoolSummaryExcel(
  schoolName: string,
  summaries: ClassResultSummary[]
) {
  const rows = summaries.map((s, idx) => ({
    'Sr. No.': idx + 1,
    Examination: s.exam.name,
    Class: s.className,
    Section: s.exam.section,
    Session: s.exam.session,
    'Total Students': s.totalStudents,
    Appeared: s.appearedStudents,
    Absent: s.absentStudents,
    Passed: s.passedStudents,
    Failed: s.failedStudents,
    'Pass %': `${s.passPercentage.toFixed(2)}%`,
    'Class Avg %': `${s.averagePercentage.toFixed(2)}%`,
    'Highest %': `${s.highestPercentage.toFixed(2)}%`,
    'Class Topper': s.toppers[0]?.student.studentName || '—',
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'School Summary');
  XLSX.writeFile(
    wb,
    `${schoolName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 30)}_School_Result_Summary.xlsx`
  );
}

/**
 * Exports a Subject-Wise Manual Award List Excel workbook (.xlsx) with ONE dedicated sheet per subject.
 * Strictly preserves the exact Roll Number sequence (`naturalCompareRoll`) and column order
 * (`Sr. No.`, `Roll No.`, `Student Name`, `Father's Name`) used in the system's Marks Entry Sheet.
 */
export function exportSubjectWiseManualAwardListExcel(params: {
  schoolName: string;
  headTeacherName?: string;
  exam: Examination;
  className: string;
  students: Student[];
  subjects?: ExamSubjectConfig[];
  includeSavedMarks?: boolean;
  markSheets?: MarkSheet[];
  extraBlankRows?: number;
}) {
  const {
    schoolName,
    headTeacherName,
    exam,
    className,
    students,
    includeSavedMarks = false,
    markSheets = [],
    extraBlankRows = 0,
  } = params;

  const orderedStudents = students
    .filter((s) => s.classId === exam.classId && s.section === exam.section)
    .sort(compareStudentsByRoll);

  const safeExtraRows = Math.max(0, Math.min(30, Math.floor(extraBlankRows || 0)));
  if (orderedStudents.length === 0 && safeExtraRows === 0) return;

  const baseSubjects = params.subjects && params.subjects.length > 0 ? params.subjects : exam.subjects;
  const targetSubjects = baseSubjects.filter(
    (sub) => (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0) > 0
  );

  if (targetSubjects.length === 0) return;

  const sheetById = new Map<string, MarkSheet>();
  if (includeSavedMarks) {
    for (const ms of markSheets) {
      if (ms.examId === exam.id) {
        sheetById.set(ms.id, ms);
      }
    }
  }

  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const uniqueSheetName = (candidate: string, fallback: string) => {
    const base = safeSheetName(candidate, fallback);
    if (!usedNames.has(base.toLowerCase())) {
      usedNames.add(base.toLowerCase());
      return base;
    }
    let counter = 2;
    while (usedNames.has(safeSheetName(`${base.slice(0, 26)} (${counter})`, fallback).toLowerCase())) {
      counter++;
    }
    const finalName = safeSheetName(`${base.slice(0, 26)} (${counter})`, fallback);
    usedNames.add(finalName.toLowerCase());
    return finalName;
  };

  for (const sub of targetSubjects) {
    const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
    const p1Sheet = includeSavedMarks
      ? sheetById.get(buildMarkSheetId(exam.id, sub.subjectId, 1))
      : undefined;
    const p2Sheet = includeSavedMarks
      ? sheetById.get(buildMarkSheetId(exam.id, sub.subjectId, 2))
      : undefined;

    const colHeaders: string[] = [
      'Sr. No.',
      'Roll No.',
      'Student Name',
      "Father's Name",
      'Total Marks',
      `Obtained (/${subMax})`,
      'Remarks / Absent (A)',
    ];

    const dataRows: (string | number)[][] = orderedStudents.map((stu, idx) => {
      let obtainedCell: string | number = '';
      if (includeSavedMarks) {
        const e1 = p1Sheet?.entries?.[stu.id];
        const e2 = p2Sheet?.entries?.[stu.id];
        const has1Num = typeof e1?.obtained === 'number';
        const has2Num = typeof e2?.obtained === 'number';
        if (has1Num || has2Num) {
          obtainedCell = (has1Num ? (e1!.obtained as number) : 0) + (has2Num ? (e2!.obtained as number) : 0);
        } else if (e1?.absent || e2?.absent) {
          obtainedCell = 'A';
        }
      }

      return [
        idx + 1,
        stu.rollNumber,
        stu.studentName,
        stu.fatherName,
        subMax,
        obtainedCell,
        '',
      ];
    });

    for (let extra = 0; extra < safeExtraRows; extra++) {
      const sr = orderedStudents.length + extra + 1;
      dataRows.push([sr, '', '', '', subMax, '', '']);
    }

    const aoa: (string | number)[][] = [
      [schoolName.toUpperCase()],
      [
        `SUBJECT-WISE MANUAL AWARD LIST  |  Subject: ${sub.subjectName}  |  ${exam.name}  |  ${className} — Section ${exam.section}  |  Session: ${exam.session}`,
      ],
      [
        `Roll No. Sequence (Same as Marks Entry Sheet)  |  Total Marks: ${subMax}  |  Subject Teacher: ______________________`,
      ],
      [],
      colHeaders,
      ...dataRows,
      [],
      [
        `Total Students: ${orderedStudents.length}   |   Present: _______   |   Absent: _______   |   Pass: _______   |   Fail: _______`,
      ],
      [
        `Subject Teacher: __________________      Class Teacher: __________________      Head Teacher (${headTeacherName || 'Signature'}): __________________`,
      ],
      ['Prepared by Ghulam Murtaza · 03457670878'],
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const lastCol = colHeaders.length - 1;
    const footerRow1 = 5 + dataRows.length + 1;
    const footerRow2 = footerRow1 + 1;
    const footerRow3 = footerRow2 + 1;

    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: lastCol } },
      { s: { r: footerRow1, c: 0 }, e: { r: footerRow1, c: lastCol } },
      { s: { r: footerRow2, c: 0 }, e: { r: footerRow2, c: lastCol } },
      { s: { r: footerRow3, c: 0 }, e: { r: footerRow3, c: lastCol } },
    ];

    ws['!cols'] = [
      { wch: 8 },
      { wch: 12 },
      { wch: 26 },
      { wch: 26 },
      { wch: 13 },
      { wch: 18 },
      { wch: 20 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, uniqueSheetName(sub.subjectName, 'Subject'));
  }

  const subjectTag =
    targetSubjects.length === 1 ? targetSubjects[0].subjectName : 'All_Subjects';
  const modeTag = includeSavedMarks ? 'With_Marks' : 'Manual_Blank';
  const safeFile = `Subject_Award_List_${className}_${exam.section}_${subjectTag}_${modeTag}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 85);
  XLSX.writeFile(wb, `${safeFile}.xlsx`);
}

/**
 * Exports a Class-Wise Empty Award List Excel workbook (.xlsx) with blank mark cells
 * for every subject in exact Roll Number sequence.
 */
export function exportClassWiseEmptyAwardListExcel(params: {
  schoolName: string;
  headTeacherName?: string;
  exam: Examination;
  className: string;
  students: Student[];
  extraBlankRows?: number;
}) {
  const {
    schoolName,
    headTeacherName,
    exam,
    className,
    students,
    extraBlankRows = 0,
  } = params;

  const orderedStudents = students
    .filter((s) => s.classId === exam.classId && s.section === exam.section)
    .sort(compareStudentsByRoll);

  const scopedSubjects = getActiveSubjectsForScope(exam, 'combined');
  const safeExtraRows = Math.max(0, Math.min(30, Math.floor(extraBlankRows || 0)));

  if (scopedSubjects.length === 0 || (orderedStudents.length === 0 && safeExtraRows === 0)) {
    return;
  }

  const grandTotal = scopedSubjects.reduce(
    (sum, sub) => sum + (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0),
    0
  );

  const colHeaders: string[] = ['Sr. No.', 'Roll No.', 'Student Name', "Father's Name"];
  for (const sub of scopedSubjects) {
    const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
    colHeaders.push(`${sub.subjectName} (/${subMax})`);
  }
  colHeaders.push(
    `Obtained (/${grandTotal})`,
    'Percentage (%)',
    'Grade',
    'Class Rank',
    'Remarks'
  );

  const blankSubjectCells = () => scopedSubjects.map(() => '');

  const dataRows: (string | number)[][] = orderedStudents.map((stu, idx) => [
    idx + 1,
    stu.rollNumber,
    stu.studentName,
    stu.fatherName,
    ...blankSubjectCells(),
    '',
    '',
    '',
    '',
    '',
  ]);

  for (let extra = 0; extra < safeExtraRows; extra++) {
    dataRows.push([
      orderedStudents.length + extra + 1,
      '',
      '',
      '',
      ...blankSubjectCells(),
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  const aoa: (string | number)[][] = [
    [schoolName.toUpperCase()],
    [
      `CLASS-WISE EMPTY AWARD LIST  |  ${exam.name}  |  ${className} — Section ${exam.section}  |  Session: ${exam.session}${exam.examDate ? `  |  Date: ${exam.examDate}` : ''}`,
    ],
    [
      `Grand Total: ${grandTotal}  |  Total Students: ${orderedStudents.length}  |  Roll No. Sequence (Matches Marks Entry Sheet)`,
    ],
    [],
    colHeaders,
    ...dataRows,
    [],
    [
      `Total Students: ${orderedStudents.length}   |   Present: _______   |   Absent: _______   |   Passed: _______   |   Failed: _______   |   Pass %: _______`,
    ],
    [
      `Class Teacher Signature: _______________________      Head Teacher (${headTeacherName || 'Signature'}): _______________________`,
    ],
    ['Prepared by Ghulam Murtaza · 03457670878'],
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastCol = colHeaders.length - 1;
  const footerRow1 = 5 + dataRows.length + 1;
  const footerRow2 = footerRow1 + 1;
  const footerRow3 = footerRow2 + 1;

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: lastCol } },
    { s: { r: footerRow1, c: 0 }, e: { r: footerRow1, c: lastCol } },
    { s: { r: footerRow2, c: 0 }, e: { r: footerRow2, c: lastCol } },
    { s: { r: footerRow3, c: 0 }, e: { r: footerRow3, c: lastCol } },
  ];

  ws['!cols'] = [
    { wch: 8 },
    { wch: 11 },
    { wch: 24 },
    { wch: 24 },
    ...colHeaders.slice(4).map(() => ({ wch: 15 })),
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName(`${className} Sec ${exam.section}`, 'Empty Award List'));

  const safeFile = `Empty_Class_Award_List_${className}_${exam.section}_${exam.name}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 85);
  XLSX.writeFile(wb, `${safeFile}.xlsx`);
}

/**
 * Exports a multi-class Subject-Wise Empty Award Register Excel workbook (.xlsx)
 * with one clean blank sheet per (Class/Section + Subject), strictly in Roll Number order with no marks.
 */
export function exportPortraitEmptyRegisterExcel(params: {
  schoolName: string;
  headTeacherName?: string;
  entries: { exam: Examination; className: string; subjects?: ExamSubjectConfig[] }[];
  students: Student[];
  extraBlankRows?: number;
}) {
  const {
    schoolName,
    headTeacherName,
    entries,
    students,
    extraBlankRows = 0,
  } = params;

  const safeExtraRows = Math.max(0, Math.min(30, Math.floor(extraBlankRows || 0)));
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const uniqueSheetName = (candidate: string, fallback: string) => {
    const base = safeSheetName(candidate, fallback);
    if (!usedNames.has(base.toLowerCase())) {
      usedNames.add(base.toLowerCase());
      return base;
    }
    let counter = 2;
    while (usedNames.has(safeSheetName(`${base.slice(0, 26)} (${counter})`, fallback).toLowerCase())) {
      counter++;
    }
    const finalName = safeSheetName(`${base.slice(0, 26)} (${counter})`, fallback);
    usedNames.add(finalName.toLowerCase());
    return finalName;
  };

  let sheetCount = 0;

  for (const entry of entries) {
    const { exam, className } = entry;
    const orderedStudents = students
      .filter((s) => s.classId === exam.classId && s.section === exam.section)
      .sort(compareStudentsByRoll);

    if (orderedStudents.length === 0 && safeExtraRows === 0) continue;

    const baseSubjects = entry.subjects && entry.subjects.length > 0 ? entry.subjects : exam.subjects;
    const targetSubjects = baseSubjects.filter(
      (sub) => (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0) > 0
    );

    for (const sub of targetSubjects) {
      const subMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
      const colHeaders: string[] = [
        'Sr. No.',
        'Roll No.',
        'Student Name',
        "Father's Name",
        'Total Marks',
        `Obtained (/${subMax})`,
        'Remarks / Absent (A)',
      ];

      const dataRows: (string | number)[][] = orderedStudents.map((stu, idx) => [
        idx + 1,
        stu.rollNumber,
        stu.studentName,
        stu.fatherName,
        subMax,
        '',
        '',
      ]);

      for (let extra = 0; extra < safeExtraRows; extra++) {
        const sr = orderedStudents.length + extra + 1;
        dataRows.push([sr, '', '', '', subMax, '', '']);
      }

      const aoa: (string | number)[][] = [
        [schoolName.toUpperCase()],
        [
          `SUBJECT-WISE EMPTY AWARD LIST REGISTER  |  Subject: ${sub.subjectName}  |  ${exam.name}  |  ${className} — Section ${exam.section}  |  Session: ${exam.session}`,
        ],
        [
          `Total Marks: ${subMax}  |  Roll No. Sequence  |  Subject Teacher: ______________________`,
        ],
        [],
        colHeaders,
        ...dataRows,
        [],
        [
          `Total Students: ${orderedStudents.length}   |   Present: _______   |   Absent: _______   |   Pass: _______   |   Fail: _______`,
        ],
        [
          `Subject Teacher: __________________      Class Teacher: __________________      Head Teacher (${headTeacherName || 'Signature'}): __________________`,
        ],
        ['Prepared by Ghulam Murtaza · 03457670878'],
      ];

      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const lastCol = colHeaders.length - 1;
      const footerRow1 = 5 + dataRows.length + 1;
      const footerRow2 = footerRow1 + 1;
      const footerRow3 = footerRow2 + 1;

      ws['!merges'] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
        { s: { r: 2, c: 0 }, e: { r: 2, c: lastCol } },
        { s: { r: footerRow1, c: 0 }, e: { r: footerRow1, c: lastCol } },
        { s: { r: footerRow2, c: 0 }, e: { r: footerRow2, c: lastCol } },
        { s: { r: footerRow3, c: 0 }, e: { r: footerRow3, c: lastCol } },
      ];

      ws['!cols'] = [
        { wch: 8 },
        { wch: 12 },
        { wch: 26 },
        { wch: 26 },
        { wch: 13 },
        { wch: 18 },
        { wch: 20 },
      ];

      const shortClass = className.replace(/^Class\s*/i, 'C').slice(0, 8);
      const sheetLabel = entries.length > 1
        ? `${shortClass}${exam.section} ${sub.subjectName}`
        : sub.subjectName;
      XLSX.utils.book_append_sheet(wb, ws, uniqueSheetName(sheetLabel, `Sheet${sheetCount + 1}`));
      sheetCount++;
    }
  }

  if (sheetCount === 0) return;

  const tag =
    entries.length === 1
      ? `${entries[0].className}_Sec_${entries[0].exam.section}_${entries[0].exam.name}`
      : `All_Classes_${entries.length}_Exams`;
  const safeFile = `Empty_Award_Register_${tag}`.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 85);
  XLSX.writeFile(wb, `${safeFile}.xlsx`);
}
