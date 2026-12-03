import { Timestamp } from 'firebase/firestore';

export type NavTab =
  | 'dashboard'
  | 'classes'
  | 'students'
  | 'subjects'
  | 'marks'
  | 'marks-by-award-list'
  | 'marking-by-scan'
  | 'award-list'
  | 'award-list-empty'
  | 'school-result'
  | 'result-cards'
  | 'certificates'
  | 'gazette'
  | 'site-users'
  | 'settings';

export interface SiteMonthlySignup {
  month: string;
  count: number;
}

export interface SiteRecentActivityItem {
  name: string;
  accountRole: 'Administrator' | 'Teacher';
  joinedDate: string;
  lastActiveDate: string;
}

export interface SiteUserStats {
  totalUsers: number;
  totalWorkspaces: number;
  activeTodayDate: string;
  activeTodayCount: number;
  activeLast7DaysCount: number;
  activeLast30DaysCount: number;
  monthlySignups: SiteMonthlySignup[];
  recentActivity: SiteRecentActivityItem[];
  updatedAt?: Timestamp | null;
}

export interface GradeRule {
  grade: string;
  minPercentage: number;
  remarks: string;
}

export interface SchoolSettings {
  id: string;
  schoolName: string;
  headTeacherName: string;
  examInchargeName?: string;
  certificateIssueDate?: string;
  headTeacherSignature?: string;
  examInchargeSignature?: string;
  classInchargeNames?: Record<string, string>;
  classInchargeSignatures?: Record<string, string>;
  defaultSession: string;
  logoUrl: string;
  passPercentage: number;
  gradingScale: GradeRule[];
  teacherNames: Record<string, string>;
  ownerId: string;
  memberUids: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SchoolClass {
  id: string;
  name: string;
  sections: string[];
  academicSession: string;
  description: string;
  ownerId: string;
  memberUids: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Student {
  id: string;
  rollNumber: string;
  studentName: string;
  fatherName: string;
  classId: string;
  section: string;
  admissionNumber: string;
  photoUrl?: string;
  ownerId: string;
  memberUids: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Subject {
  id: string;
  classId: string;
  name: string;
  paper1MaxMarks: number;
  paper2MaxMarks: number;
  orderIndex: number;
  ownerId: string;
  memberUids: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ExamSubjectConfig {
  subjectId: string;
  subjectName: string;
  paper1MaxMarks: number;
  paper2MaxMarks: number;
}

export type AwardListScope = 'combined';

export interface Examination {
  id: string;
  name: string;
  paper1Name?: string;
  paper2Name?: string;
  classId: string;
  section: string;
  examDate: string;
  session: string;
  subjects: ExamSubjectConfig[];
  status: 'active' | 'locked';
  ownerId: string;
  memberUids: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MarkEntry {
  obtained: number | null;
  absent: boolean;
}

export interface MarkSheet {
  id: string;
  examId: string;
  classId: string;
  section: string;
  subjectId: string;
  paper: 1 | 2;
  totalMarks: number;
  entries: Record<string, MarkEntry>;
  enteredCount: number;
  absentCount: number;
  updatedByUid: string;
  ownerId: string;
  memberUids: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CombinedSubjectMark {
  subjectId: string;
  subjectName: string;
  paper1Max: number;
  paper1Obtained: number | null;
  paper1Absent: boolean;
  paper2Max: number;
  paper2Obtained: number | null;
  paper2Absent: boolean;
  totalMax: number;
  totalObtained: number;
  isFullyAbsent: boolean;
  hasAnyMark: boolean;
}

export interface StudentAwardRow {
  student: Student;
  subjects: Record<string, CombinedSubjectMark>;
  orderedSubjects: CombinedSubjectMark[];
  grandTotal: number;
  obtainedTotal: number;
  percentage: number;
  grade: string;
  remarks: string;
  rank: number;
  status: 'Pass' | 'Fail' | 'Absent';
}

export interface SubjectPerformanceStat {
  subjectId: string;
  subjectName: string;
  totalMax: number;
  appearedCount: number;
  absentCount: number;
  passCount: number;
  failCount: number;
  passPercentage: number;
  averageMarks: number;
  highestMarks: number;
  lowestMarks: number;
}

export interface ClassResultSummary {
  exam: Examination;
  className: string;
  totalStudents: number;
  appearedStudents: number;
  absentStudents: number;
  passedStudents: number;
  failedStudents: number;
  passPercentage: number;
  highestPercentage: number;
  averagePercentage: number;
  toppers: StudentAwardRow[];
  rows: StudentAwardRow[];
  subjectStats: SubjectPerformanceStat[];
}

export const DEFAULT_SCHOOL_NAME = 'Government High School Darbar Dhunday Shah Chiniot';
export const DEFAULT_LOGO_URL = '/src/assets/images/school_emblem_crest_1795838190946.jpg';
export const AUTHOR_CREDIT = 'Prepared by Ghulam Murtaza · 03457670878';

export const DEFAULT_GRADING_SCALE: GradeRule[] = [
  { grade: 'A+', minPercentage: 90, remarks: 'Outstanding Performance' },
  { grade: 'A', minPercentage: 80, remarks: 'Excellent Performance' },
  { grade: 'B', minPercentage: 70, remarks: 'Very Good Effort' },
  { grade: 'C', minPercentage: 60, remarks: 'Good Progress' },
  { grade: 'D', minPercentage: 50, remarks: 'Satisfactory — Keep Improving' },
  { grade: 'E', minPercentage: 0, remarks: 'Needs Special Attention & Hard Work' },
];
