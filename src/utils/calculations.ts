import {
  type AwardListScope,
  type ClassResultSummary,
  type CombinedSubjectMark,
  type Examination,
  type GradeRule,
  type MarkSheet,
  type SchoolClass,
  type SchoolSettings,
  type Student,
  type StudentAwardRow,
  type SubjectPerformanceStat,
} from '../types/school';

export function getClassInchargeKey(classId: string, section: string): string {
  return `${classId}__${String(section ?? '').trim() || 'A'}`;
}

export function getClassInchargeInfo(
  settings: SchoolSettings,
  classId: string,
  section: string
): { name: string; signatureUrl: string } {
  const key = getClassInchargeKey(classId, section);
  const name =
    settings.classInchargeNames?.[key]?.trim() ||
    settings.classInchargeNames?.[classId]?.trim() ||
    '';
  const signatureUrl =
    settings.classInchargeSignatures?.[key] ||
    settings.classInchargeSignatures?.[classId] ||
    '';
  return { name, signatureUrl };
}

export function naturalCompareRoll(a: string, b: string): number {
  return String(a ?? '')
    .trim()
    .localeCompare(String(b ?? '').trim(), undefined, { numeric: true, sensitivity: 'base' });
}

export function compareStudentsByRoll(
  a: Pick<Student, 'rollNumber' | 'studentName' | 'fatherName' | 'id'>,
  b: Pick<Student, 'rollNumber' | 'studentName' | 'fatherName' | 'id'>
): number {
  const rollCmp = naturalCompareRoll(a.rollNumber, b.rollNumber);
  if (rollCmp !== 0) return rollCmp;
  const rawRollCmp = String(a.rollNumber ?? '')
    .trim()
    .localeCompare(String(b.rollNumber ?? '').trim());
  if (rawRollCmp !== 0) return rawRollCmp;
  const nameCmp = String(a.studentName ?? '')
    .trim()
    .localeCompare(String(b.studentName ?? '').trim(), undefined, { sensitivity: 'base' });
  if (nameCmp !== 0) return nameCmp;
  const fatherCmp = String(a.fatherName ?? '')
    .trim()
    .localeCompare(String(b.fatherName ?? '').trim(), undefined, { sensitivity: 'base' });
  if (fatherCmp !== 0) return fatherCmp;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

export function resolveGrade(
  percentage: number,
  gradingScale: GradeRule[]
): { grade: string; remarks: string } {
  const sorted = [...gradingScale].sort((a, b) => b.minPercentage - a.minPercentage);
  for (const rule of sorted) {
    if (percentage >= rule.minPercentage) {
      return { grade: rule.grade, remarks: rule.remarks };
    }
  }
  const fallback = sorted[sorted.length - 1];
  return fallback
    ? { grade: fallback.grade, remarks: fallback.remarks }
    : { grade: 'E', remarks: 'Needs Improvement' };
}

export function formatPosition(rank: number): string {
  if (rank <= 0) return '—';
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  switch (rank % 10) {
    case 1:
      return `${rank}st`;
    case 2:
      return `${rank}nd`;
    case 3:
      return `${rank}rd`;
    default:
      return `${rank}th`;
  }
}

export function buildMarkSheetId(examId: string, subjectId: string, paper: 1 | 2): string {
  return `${examId}__${subjectId}__p${paper}`;
}

export function getPaperLabel(
  exam: Pick<Examination, 'paper1Name' | 'paper2Name'> | null | undefined,
  paper: 1 | 2
): string {
  if (paper === 1) {
    const label = exam?.paper1Name?.trim();
    if (!label || /^(sba|test\s*1|paper\s*1)$/i.test(label)) return 'Marks';
    return label;
  }
  return 'Marks';
}

export function getActiveSubjectsForScope(exam: Examination, _scope: AwardListScope = 'combined') {
  return exam.subjects.filter(
    (s) => (Number(s.paper1MaxMarks) || 0) + (Number(s.paper2MaxMarks) || 0) > 0
  );
}

export function computeAwardList(params: {
  exam: Examination;
  students: Student[];
  markSheets: MarkSheet[];
  gradingScale: GradeRule[];
  passPercentage: number;
  sortBy?: 'rank' | 'roll';
  paperFilter?: AwardListScope;
}): StudentAwardRow[] {
  const {
    exam,
    students,
    markSheets,
    gradingScale,
    passPercentage,
    sortBy = 'roll',
    paperFilter = 'combined',
  } = params;

  const examStudents = students.filter(
    (s) => s.classId === exam.classId && s.section === exam.section
  );

  // Index mark sheets for fast O(1) lookups even with 500+ students
  const sheetLookup = new Map<string, MarkSheet>();
  for (const ms of markSheets) {
    if (ms.examId === exam.id) {
      sheetLookup.set(`${ms.subjectId}__p${ms.paper}`, ms);
    }
  }

  const scopedSubjects = getActiveSubjectsForScope(exam, paperFilter);

  const rawRows: StudentAwardRow[] = examStudents.map((student) => {
    const subjectsMap: Record<string, CombinedSubjectMark> = {};
    const orderedSubjects: CombinedSubjectMark[] = [];

    let grandTotal = 0;
    let obtainedTotal = 0;
    let allSubjectsAbsent = scopedSubjects.length > 0;
    let anyMarkRecorded = false;

    for (const sub of scopedSubjects) {
      const p1Sheet = sheetLookup.get(`${sub.subjectId}__p1`);
      const p2Sheet = sheetLookup.get(`${sub.subjectId}__p2`);

      const p1Entry = p1Sheet?.entries?.[student.id];
      const p2Entry = p2Sheet?.entries?.[student.id];

      const rawP1Max = Number(sub.paper1MaxMarks) || 0;
      const rawP2Max = Number(sub.paper2MaxMarks) || 0;
      const totalMax = rawP1Max + rawP2Max;

      const p1Absent = Boolean(p1Entry?.absent);
      const p2Absent = Boolean(p2Entry?.absent);

      const p1Obtained =
        !p1Absent && typeof p1Entry?.obtained === 'number' ? p1Entry.obtained : null;
      const p2Obtained =
        !p2Absent && typeof p2Entry?.obtained === 'number' ? p2Entry.obtained : null;

      const combinedObtained = Math.min(totalMax, (p1Obtained ?? 0) + (p2Obtained ?? 0));

      const hasP1 = p1Obtained !== null || p1Absent;
      const hasP2 = p2Obtained !== null || p2Absent;
      const isFullyAbsent =
        (hasP1 && hasP2 && p1Absent && p2Absent) ||
        (hasP1 && !hasP2 && p1Absent) ||
        (hasP2 && !hasP1 && p2Absent);

      const hasAnyMark = hasP1 || hasP2;

      if (!isFullyAbsent) {
        allSubjectsAbsent = false;
      }
      if (hasAnyMark) {
        anyMarkRecorded = true;
      }

      grandTotal += totalMax;
      obtainedTotal += combinedObtained;

      const combined: CombinedSubjectMark = {
        subjectId: sub.subjectId,
        subjectName: sub.subjectName,
        paper1Max: totalMax,
        paper1Obtained: isFullyAbsent ? null : hasAnyMark ? combinedObtained : null,
        paper1Absent: isFullyAbsent,
        paper2Max: 0,
        paper2Obtained: null,
        paper2Absent: false,
        totalMax,
        totalObtained: combinedObtained,
        isFullyAbsent,
        hasAnyMark,
      };

      subjectsMap[sub.subjectId] = combined;
      orderedSubjects.push(combined);
    }

    const percentage =
      grandTotal > 0 ? Math.round((obtainedTotal / grandTotal) * 10000) / 100 : 0;

    const { grade, remarks } = resolveGrade(percentage, gradingScale);

    const status: 'Pass' | 'Fail' | 'Absent' =
      allSubjectsAbsent && anyMarkRecorded
        ? 'Absent'
        : percentage >= passPercentage
          ? 'Pass'
          : 'Fail';

    return {
      student,
      subjects: subjectsMap,
      orderedSubjects,
      grandTotal,
      obtainedTotal,
      percentage,
      grade: status === 'Absent' ? 'AB' : grade,
      remarks: status === 'Absent' ? 'Absent in Examination' : remarks,
      rank: 0,
      status,
    };
  });

  // Sort highest obtained marks to lowest for standard competition ranking (1, 2, 2, 4)
  const rankedOrder = [...rawRows].sort((a, b) => {
    if (a.status === 'Absent' && b.status !== 'Absent') return 1;
    if (b.status === 'Absent' && a.status !== 'Absent') return -1;
    if (b.obtainedTotal !== a.obtainedTotal) return b.obtainedTotal - a.obtainedTotal;
    if (b.percentage !== a.percentage) return b.percentage - a.percentage;
    return compareStudentsByRoll(a.student, b.student);
  });

  let currentRank = 0;
  let lastScore: number | null = null;
  rankedOrder.forEach((row, idx) => {
    if (row.status === 'Absent') {
      row.rank = 0;
      return;
    }
    if (lastScore === null || row.obtainedTotal !== lastScore) {
      currentRank = idx + 1;
      lastScore = row.obtainedTotal;
    }
    row.rank = currentRank;
  });

  if (sortBy === 'roll') {
    return [...rankedOrder].sort((a, b) => compareStudentsByRoll(a.student, b.student));
  }

  return rankedOrder;
}

export function computeClassSummary(params: {
  exam: Examination;
  classes: SchoolClass[];
  students: Student[];
  markSheets: MarkSheet[];
  gradingScale: GradeRule[];
  passPercentage: number;
}): ClassResultSummary {
  const { exam, classes, students, markSheets, gradingScale, passPercentage } = params;
  const cls = classes.find((c) => c.id === exam.classId);
  const className = cls ? cls.name : 'Unknown Class';

  const rows = computeAwardList({
    exam,
    students,
    markSheets,
    gradingScale,
    passPercentage,
    sortBy: 'rank',
  });

  const totalStudents = rows.length;
  const absentStudents = rows.filter((r) => r.status === 'Absent').length;
  const appearedStudents = totalStudents - absentStudents;
  const passedStudents = rows.filter((r) => r.status === 'Pass').length;
  const failedStudents = rows.filter((r) => r.status === 'Fail').length;
  const passPct =
    appearedStudents > 0
      ? Math.round((passedStudents / appearedStudents) * 10000) / 100
      : 0;

  const appearedRows = rows.filter((r) => r.status !== 'Absent');
  const highestPercentage =
    appearedRows.length > 0 ? Math.max(...appearedRows.map((r) => r.percentage)) : 0;
  const averagePercentage =
    appearedRows.length > 0
      ? Math.round(
          (appearedRows.reduce((acc, r) => acc + r.percentage, 0) / appearedRows.length) * 100
        ) / 100
      : 0;

  const toppers = appearedRows.filter((r) => r.rank > 0 && r.rank <= 3);

  const subjectStats: SubjectPerformanceStat[] = exam.subjects.map((sub) => {
    const totalMax = (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
    let appeared = 0;
    let absent = 0;
    let passCount = 0;
    let sum = 0;
    let highest = 0;
    let lowest = totalMax;

    for (const row of rows) {
      const m = row.subjects[sub.subjectId];
      if (!m || m.isFullyAbsent) {
        absent++;
        continue;
      }
      appeared++;
      sum += m.totalObtained;
      if (m.totalObtained > highest) highest = m.totalObtained;
      if (m.totalObtained < lowest) lowest = m.totalObtained;
      const pct = totalMax > 0 ? (m.totalObtained / totalMax) * 100 : 0;
      if (pct >= passPercentage) passCount++;
    }

    return {
      subjectId: sub.subjectId,
      subjectName: sub.subjectName,
      totalMax,
      appearedCount: appeared,
      absentCount: absent,
      passCount,
      failCount: appeared - passCount,
      passPercentage: appeared > 0 ? Math.round((passCount / appeared) * 10000) / 100 : 0,
      averageMarks: appeared > 0 ? Math.round((sum / appeared) * 100) / 100 : 0,
      highestMarks: appeared > 0 ? highest : 0,
      lowestMarks: appeared > 0 ? lowest : 0,
    };
  });

  return {
    exam,
    className,
    totalStudents,
    appearedStudents,
    absentStudents,
    passedStudents,
    failedStudents,
    passPercentage: passPct,
    highestPercentage,
    averagePercentage,
    toppers,
    rows,
    subjectStats,
  };
}
