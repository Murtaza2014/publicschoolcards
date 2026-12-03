import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase/config';
import {
  DEFAULT_GRADING_SCALE,
  DEFAULT_LOGO_URL,
  DEFAULT_SCHOOL_NAME,
  type Examination,
  type ExamSubjectConfig,
  type GradeRule,
  type MarkEntry,
  type MarkSheet,
  type SchoolClass,
  type SchoolSettings,
  type SiteMonthlySignup,
  type SiteRecentActivityItem,
  type SiteUserStats,
  type Student,
  type Subject,
} from '../types/school';
import { buildMarkSheetId } from '../utils/calculations';

function sanitizePublicDisplayName(rawName: unknown): string {
  const str = String(rawName ?? '').trim();
  if (!str) return 'School Member';
  // Never store raw email addresses in public aggregate stats (strip domain if email-like)
  const noEmail = str.includes('@') ? str.split('@')[0] : str;
  const normalized = noEmail
    .replace(/MurtazaEST/gi, 'MurtazaES-03457670878')
    .trim()
    .slice(0, 60);
  return normalized || 'School Member';
}

function toIsoDateOnly(ts: unknown, fallback: string): string {
  if (!ts) return fallback;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString().slice(0, 10);
    return fallback;
  }
  if (typeof ts === 'object') {
    const obj = ts as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        return obj.toDate().toISOString().slice(0, 10);
      } catch {
        return fallback;
      }
    }
    if (typeof obj.seconds === 'number') {
      return new Date(obj.seconds * 1000).toISOString().slice(0, 10);
    }
  }
  return fallback;
}

function diffDaysIso(laterIso: string, earlierIso: string): number {
  const t1 = Date.parse(laterIso);
  const t2 = Date.parse(earlierIso);
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 9999;
  return Math.floor((t1 - t2) / 86400000);
}

const BOOTSTRAPPED_ADMIN_EMAILS = new Set([
  'murtazaestscience@gmail.com',
  'ch.murtazaa@gmail.com',
]);

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(val: unknown, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  schoolSettings: Omit<SchoolSettings, 'id' | 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids'>;
  classes: Omit<SchoolClass, 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids'>[];
  students: Omit<Student, 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids'>[];
  subjects: Omit<Subject, 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids'>[];
  examinations: Omit<Examination, 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids'>[];
  markSheets: Omit<MarkSheet, 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids' | 'updatedByUid'>[];
}

export interface ExamMarksBackupPayload {
  type: 'exam-marks-backup';
  version: number;
  exportedAt: string;
  examId: string;
  examName: string;
  classId: string;
  className: string;
  section: string;
  paper1Name: string;
  paper2Name: string;
  subjects: ExamSubjectConfig[];
  studentRollMap: Record<string, string>;
  markSheets: Omit<MarkSheet, 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids' | 'updatedByUid'>[];
}

export interface AllMarksBackupPayload {
  type: 'all-marks-backup';
  version: number;
  exportedAt: string;
  schoolName: string;
  classes: Array<{ id: string; name: string }>;
  examinations: Omit<Examination, 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids'>[];
  studentRollMap: Record<string, string>;
  markSheets: Omit<MarkSheet, 'createdAt' | 'updatedAt' | 'ownerId' | 'memberUids' | 'updatedByUid'>[];
}

export interface RestoreSummary {
  classes: number;
  subjects: number;
  students: number;
  examinations: number;
  markSheets: number;
}

interface SchoolContextValue {
  user: User | null;
  authReady: boolean;
  dataLoading: boolean;
  isAdmin: boolean;
  workspaceOwnerId: string;
  availableWorkspaces: SchoolSettings[];
  switchWorkspace: (ownerId: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  settings: SchoolSettings;
  classes: SchoolClass[];
  students: Student[];
  subjects: Subject[];
  examinations: Examination[];
  markSheets: MarkSheet[];
  siteUserStats: SiteUserStats | null;
  siteUsersLoading: boolean;
  refreshSiteUserStats: () => Promise<void>;
  toast: { message: string; type: 'success' | 'error' | 'info' } | null;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;

  // Class operations
  addClass: (input: { name: string; sections: string[]; academicSession: string; description: string }) => Promise<string>;
  updateClass: (id: string, input: { name: string; sections: string[]; academicSession: string; description: string }) => Promise<void>;
  deleteClass: (id: string) => Promise<void>;

  // Student operations
  addStudent: (input: {
    rollNumber: string;
    studentName: string;
    fatherName: string;
    classId: string;
    section: string;
    admissionNumber?: string;
    photoUrl?: string;
  }) => Promise<string>;
  bulkAddStudents: (
    rows: {
      rollNumber: string;
      studentName: string;
      fatherName: string;
      classId: string;
      section: string;
      admissionNumber?: string;
    }[]
  ) => Promise<number>;
  updateStudent: (
    id: string,
    input: {
      rollNumber: string;
      studentName: string;
      fatherName: string;
      classId: string;
      section: string;
      admissionNumber: string;
      photoUrl?: string;
    }
  ) => Promise<void>;
  updateStudentPhoto: (id: string, photoUrl: string) => Promise<void>;
  bulkAssignStudentsSection: (
    studentIds: string[],
    targetSection: string,
    targetClassId?: string
  ) => Promise<number>;
  deleteStudent: (id: string) => Promise<void>;
  bulkDeleteStudents: (studentIds: string[]) => Promise<number>;

  // Subject operations
  addSubject: (input: {
    classId: string;
    name: string;
    paper1MaxMarks: number;
    paper2MaxMarks: number;
  }) => Promise<string>;
  updateSubject: (
    id: string,
    input: { name: string; paper1MaxMarks: number; paper2MaxMarks: number; orderIndex?: number }
  ) => Promise<void>;
  deleteSubject: (id: string) => Promise<void>;

  // Examination operations
  addExamination: (input: {
    name: string;
    paper1Name?: string;
    paper2Name?: string;
    classId: string;
    section: string;
    examDate: string;
    session: string;
    subjects: ExamSubjectConfig[];
  }) => Promise<string>;
  updateExamination: (
    id: string,
    input: {
      name: string;
      paper1Name?: string;
      paper2Name?: string;
      classId: string;
      section: string;
      examDate: string;
      session: string;
      subjects: ExamSubjectConfig[];
      status: 'active' | 'locked';
    }
  ) => Promise<void>;
  deleteExamination: (id: string) => Promise<void>;

  // MarkSheet operations
  saveMarkSheet: (input: {
    examId: string;
    classId: string;
    section: string;
    subjectId: string;
    paper: 1 | 2;
    totalMarks: number;
    entries: Record<string, MarkEntry>;
  }) => Promise<void>;
  deleteMarkSheet: (sheetId: string) => Promise<void>;
  updatePaperTotalMarks: (
    examId: string,
    subjectId: string,
    paper: 1 | 2,
    newTotalMarks: number
  ) => Promise<void>;
  deletePaperTest: (
    examId: string,
    subjectId: string,
    paper: 1 | 2,
    removeFromExam: boolean
  ) => Promise<{ examDeleted: boolean }>;

  // Settings & RBAC & Backup
  updateSettings: (input: {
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
  }) => Promise<void>;
  addAuthorizedTeacher: (teacherUid: string, teacherName: string) => Promise<void>;
  removeAuthorizedTeacher: (teacherUid: string) => Promise<void>;
  exportBackupJson: () => BackupPayload;
  restoreBackupJson: (payload: BackupPayload) => Promise<RestoreSummary>;
  exportExamMarksJson: (examId: string) => ExamMarksBackupPayload | null;
  restoreExamMarksJson: (
    examId: string,
    rawPayload: unknown
  ) => Promise<{ sheetsRestored: number; entriesRestored: number }>;
  exportAllMarksBackupJson: () => AllMarksBackupPayload;
  restoreAllMarksJson: (
    rawPayload: unknown
  ) => Promise<{ examsRestored: number; sheetsRestored: number; entriesRestored: number }>;
  seedStarterSchoolData: (studentCountPerSection?: number) => Promise<void>;
}

const SchoolContext = createContext<SchoolContextValue | null>(null);

export const SchoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [workspaceOwnerId, setWorkspaceOwnerId] = useState<string>('');
  const [availableWorkspaces, setAvailableWorkspaces] = useState<SchoolSettings[]>([]);

  const [settings, setSettings] = useState<SchoolSettings>({
    id: '',
    schoolName: DEFAULT_SCHOOL_NAME,
    headTeacherName: '',
    examInchargeName: '',
    certificateIssueDate: new Date().toISOString().slice(0, 10),
    headTeacherSignature: '',
    examInchargeSignature: '',
    classInchargeNames: {},
    classInchargeSignatures: {},
    defaultSession: '2026-2027',
    logoUrl: DEFAULT_LOGO_URL,
    passPercentage: 40,
    gradingScale: DEFAULT_GRADING_SCALE,
    teacherNames: {},
    ownerId: '',
    memberUids: [],
  });

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [examinations, setExaminations] = useState<Examination[]>([]);
  const [markSheets, setMarkSheets] = useState<MarkSheet[]>([]);
  const [siteUserStats, setSiteUserStats] = useState<SiteUserStats | null>(null);
  const [siteUsersLoading, setSiteUsersLoading] = useState<boolean>(false);
  const [snapshotsReady, setSnapshotsReady] = useState(false);
  const autoSyncingRef = useRef(false);
  const lastSyncSigRef = useRef('');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const reconcileSiteUserStatsAsAdmin = useCallback(async (): Promise<SiteUserStats | null> => {
    const todayDate = new Date().toISOString().slice(0, 10);
    const [usersSnap, settingsSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'schoolSettings')),
    ]);

    const adminWorkspaceOwnerIds = new Set<string>();
    const workspaceMembers = new Set<string>();
    settingsSnap.forEach((d) => {
      const data = d.data() as Partial<SchoolSettings>;
      if (data.ownerId) adminWorkspaceOwnerIds.add(data.ownerId);
      if (Array.isArray(data.memberUids)) {
        data.memberUids.forEach((m) => workspaceMembers.add(String(m)));
      }
    });

    const monthlyMap = new Map<string, number>();
    const activityList: Array<SiteRecentActivityItem & { sortKey: string }> = [];
    let activeTodayCount = 0;
    let activeLast7DaysCount = 0;
    let activeLast30DaysCount = 0;

    usersSnap.forEach((d) => {
      const data = d.data() as {
        uid?: string;
        displayName?: string;
        workspaceOwnerId?: string;
        lastActiveDate?: string;
        createdAt?: unknown;
        updatedAt?: unknown;
      };
      const joinedDate = toIsoDateOnly(data.createdAt, todayDate);
      const lastActiveDate =
        typeof data.lastActiveDate === 'string' && data.lastActiveDate.length >= 8
          ? data.lastActiveDate.slice(0, 10)
          : toIsoDateOnly(data.updatedAt, joinedDate);

      if (lastActiveDate === todayDate) activeTodayCount += 1;
      const daysAgo = diffDaysIso(todayDate, lastActiveDate);
      if (daysAgo <= 7) activeLast7DaysCount += 1;
      if (daysAgo <= 30) activeLast30DaysCount += 1;

      const monthKey = joinedDate.slice(0, 7);
      monthlyMap.set(monthKey, (monthlyMap.get(monthKey) || 0) + 1);

      const uid = data.uid || d.id;
      const isWorkspaceAdminUser =
        (data.workspaceOwnerId && data.workspaceOwnerId === uid) ||
        adminWorkspaceOwnerIds.has(uid);

      activityList.push({
        name: sanitizePublicDisplayName(data.displayName),
        accountRole: isWorkspaceAdminUser ? 'Administrator' : 'Teacher',
        joinedDate,
        lastActiveDate,
        sortKey: `${lastActiveDate}_${joinedDate}`,
      });
    });

    const monthlySignups: SiteMonthlySignup[] = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-24)
      .map(([month, count]) => ({ month, count }));

    const recentActivity: SiteRecentActivityItem[] = activityList
      .sort((a, b) => b.sortKey.localeCompare(a.sortKey))
      .slice(0, 25)
      .map(({ name, accountRole, joinedDate, lastActiveDate }) => ({
        name,
        accountRole,
        joinedDate,
        lastActiveDate,
      }));

    const payload: SiteUserStats = {
      totalUsers: usersSnap.size,
      totalWorkspaces: settingsSnap.size,
      activeTodayDate: todayDate,
      activeTodayCount,
      activeLast7DaysCount,
      activeLast30DaysCount,
      monthlySignups,
      recentActivity,
    };

    await setDoc(doc(db, 'siteStats', 'users'), {
      ...payload,
      updatedAt: serverTimestamp(),
    });

    return payload;
  }, []);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const isBootstrappedAdmin = Boolean(
    user?.emailVerified && BOOTSTRAPPED_ADMIN_EMAILS.has(user.email?.toLowerCase() || '')
  );

  const isAdmin = Boolean(
    user && (user.uid === workspaceOwnerId || isBootstrappedAdmin)
  );

  // 1. Auth Listener & Profile Bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (!fbUser) {
        setWorkspaceOwnerId('');
        setClasses([]);
        setStudents([]);
        setSubjects([]);
        setExaminations([]);
        setMarkSheets([]);
        setAvailableWorkspaces([]);
        setSiteUserStats(null);
        setSiteUsersLoading(false);
        setSnapshotsReady(false);
        lastSyncSigRef.current = '';
        setAuthReady(true);
        return;
      }

      try {
        const todayDate = new Date().toISOString().slice(0, 10);
        // Ensure user profile & private PII doc exist
        const userRef = doc(db, 'users', fbUser.uid);
        const userSnap = await getDoc(userRef);
        let activeOwnerId = fbUser.uid;
        const wasNewUser = !userSnap.exists();
        let wasNewDay = false;
        let joinedDate = todayDate;

        if (!userSnap.exists()) {
          wasNewDay = true;
          await setDoc(userRef, {
            uid: fbUser.uid,
            displayName: clampStr(fbUser.displayName, 120) || 'School Administrator',
            workspaceOwnerId: fbUser.uid,
            lastActiveDate: todayDate,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = userSnap.data();
          if (typeof data.workspaceOwnerId === 'string' && data.workspaceOwnerId) {
            activeOwnerId = data.workspaceOwnerId;
          }
          joinedDate = toIsoDateOnly(data.createdAt, todayDate);
          const prevActive = typeof data.lastActiveDate === 'string' ? data.lastActiveDate : '';
          wasNewDay = prevActive !== todayDate;
          if (wasNewDay) {
            await updateDoc(userRef, {
              lastActiveDate: todayDate,
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Write isolated private email doc
        const privateRef = doc(db, 'users', fbUser.uid, 'private', 'info');
        await setDoc(
          privateRef,
          {
            email: clampStr(fbUser.email, 200) || 'user@school.local',
            updatedAt: serverTimestamp(),
          },
          { merge: false }
        );

        // Ensure own schoolSettings doc exists
        const ownSettingsRef = doc(db, 'schoolSettings', fbUser.uid);
        const ownSettingsSnap = await getDoc(ownSettingsRef);
        const wasNewWorkspace = !ownSettingsSnap.exists();
        if (!ownSettingsSnap.exists()) {
          await setDoc(ownSettingsRef, {
            schoolName: DEFAULT_SCHOOL_NAME,
            headTeacherName: '',
            defaultSession: '2026-2027',
            logoUrl: DEFAULT_LOGO_URL,
            passPercentage: 40,
            gradingScale: DEFAULT_GRADING_SCALE,
            teacherNames: {},
            ownerId: fbUser.uid,
            memberUids: [],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const isBootstrappedAdminUser = Boolean(
          fbUser.emailVerified && BOOTSTRAPPED_ADMIN_EMAILS.has((fbUser.email || '').toLowerCase())
        );

        // Sync public non-PII Site Users Report aggregate (/siteStats/users)
        try {
          if (isBootstrappedAdminUser) {
            await reconcileSiteUserStatsAsAdmin();
          } else {
            const statsRef = doc(db, 'siteStats', 'users');
            const statsSnap = await getDoc(statsRef);
            const publicName = sanitizePublicDisplayName(fbUser.displayName || fbUser.email);
            const monthKey = joinedDate.slice(0, 7);

            if (!statsSnap.exists()) {
              await setDoc(statsRef, {
                totalUsers: 1,
                totalWorkspaces: 1,
                activeTodayDate: todayDate,
                activeTodayCount: 1,
                activeLast7DaysCount: 1,
                activeLast30DaysCount: 1,
                monthlySignups: [{ month: monthKey, count: 1 }],
                recentActivity: [
                  {
                    name: publicName,
                    accountRole: activeOwnerId === fbUser.uid ? 'Administrator' : 'Teacher',
                    joinedDate,
                    lastActiveDate: todayDate,
                  },
                ],
                updatedAt: serverTimestamp(),
              });
            } else if (wasNewUser || wasNewWorkspace || wasNewDay) {
              const cur = statsSnap.data() as SiteUserStats;
              const isSameDay = cur.activeTodayDate === todayDate;
              const nextTotalUsers = (cur.totalUsers || 0) + (wasNewUser ? 1 : 0);
              const nextTotalWorkspaces = (cur.totalWorkspaces || 0) + (wasNewWorkspace ? 1 : 0);
              const nextTodayCount = isSameDay
                ? (cur.activeTodayCount || 0) + (wasNewDay ? 1 : 0)
                : 1;
              const next7Count = Math.max(
                nextTodayCount,
                (cur.activeLast7DaysCount || 0) + (wasNewDay ? 1 : 0)
              );
              const next30Count = Math.max(
                next7Count,
                (cur.activeLast30DaysCount || 0) + (wasNewDay ? 1 : 0)
              );

              const nextMonthly = Array.isArray(cur.monthlySignups) ? [...cur.monthlySignups] : [];
              if (wasNewUser) {
                const idx = nextMonthly.findIndex((m) => m.month === monthKey);
                if (idx >= 0) {
                  nextMonthly[idx] = { month: monthKey, count: (nextMonthly[idx].count || 0) + 1 };
                } else {
                  nextMonthly.push({ month: monthKey, count: 1 });
                }
              }

              const existingRecent = Array.isArray(cur.recentActivity) ? cur.recentActivity : [];
              const filteredRecent = existingRecent.filter(
                (item) => item.name.toLowerCase() !== publicName.toLowerCase()
              );
              const nextRecent: SiteRecentActivityItem[] = [
                {
                  name: publicName,
                  accountRole: (activeOwnerId === fbUser.uid ? 'Administrator' : 'Teacher') as
                    | 'Administrator'
                    | 'Teacher',
                  joinedDate,
                  lastActiveDate: todayDate,
                },
                ...filteredRecent,
              ].slice(0, 25);

              await updateDoc(statsRef, {
                totalUsers: nextTotalUsers,
                totalWorkspaces: nextTotalWorkspaces,
                activeTodayDate: todayDate,
                activeTodayCount: nextTodayCount,
                activeLast7DaysCount: Math.min(nextTotalUsers, next7Count),
                activeLast30DaysCount: Math.min(nextTotalUsers, next30Count),
                monthlySignups: nextMonthly.slice(-24),
                recentActivity: nextRecent,
                updatedAt: serverTimestamp(),
              });
            }
          }
        } catch (statsErr) {
          console.warn('Site user stats sync skipped:', statsErr);
        }

        // Discover workspaces accessible to this user (all school workspaces for bootstrapped admins)
        const workspaces: SchoolSettings[] = [];
        const seenWorkspaceIds = new Set<string>();
        const ownDoc = await getDoc(ownSettingsRef);
        if (ownDoc.exists()) {
          workspaces.push({ id: ownDoc.id, ...(ownDoc.data() as Omit<SchoolSettings, 'id'>) });
          seenWorkspaceIds.add(ownDoc.id);
        }

        const discoveredSnap = isBootstrappedAdminUser
          ? await getDocs(collection(db, 'schoolSettings'))
          : await getDocs(
              query(collection(db, 'schoolSettings'), where('memberUids', 'array-contains', fbUser.uid))
            );
        discoveredSnap.forEach((d) => {
          if (!seenWorkspaceIds.has(d.id)) {
            workspaces.push({ id: d.id, ...(d.data() as Omit<SchoolSettings, 'id'>) });
            seenWorkspaceIds.add(d.id);
          }
        });
        setAvailableWorkspaces(workspaces);

        // Validate activeOwnerId is still accessible
        if (!workspaces.some((w) => w.ownerId === activeOwnerId)) {
          activeOwnerId = fbUser.uid;
        }

        // If a bootstrapped admin starts on their own empty workspace while another school workspace
        // already has classes/data, automatically connect them to the populated school workspace.
        if (isBootstrappedAdminUser && activeOwnerId === fbUser.uid && workspaces.length > 1) {
          const ownClassesSnap = await getDocs(
            query(collection(db, 'classes'), where('ownerId', '==', fbUser.uid))
          );
          if (ownClassesSnap.empty) {
            const otherWorkspaces = workspaces.filter((w) => w.ownerId !== fbUser.uid);
            let populatedWorkspace: SchoolSettings | undefined;
            for (const ws of otherWorkspaces) {
              const wsClassesSnap = await getDocs(
                query(collection(db, 'classes'), where('ownerId', '==', ws.ownerId))
              );
              if (!wsClassesSnap.empty) {
                populatedWorkspace = ws;
                break;
              }
            }
            if (populatedWorkspace) {
              activeOwnerId = populatedWorkspace.ownerId;
              await updateDoc(userRef, {
                workspaceOwnerId: activeOwnerId,
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        setWorkspaceOwnerId(activeOwnerId);
      } catch (err) {
        console.error('Auth bootstrap error:', err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, [reconcileSiteUserStatsAsAdmin]);

  // 2. Real-time Firestore Subscriptions scoped strictly to workspace
  useEffect(() => {
    if (!authReady || !user || !workspaceOwnerId) return;

    setDataLoading(true);
    setSnapshotsReady(false);
    lastSyncSigRef.current = '';
    const isOwnWorkspace = user.uid === workspaceOwnerId;

    const loadedCols = {
      classes: false,
      subjects: false,
      examinations: false,
      markSheets: false,
    };
    const markColReady = (col: keyof typeof loadedCols) => {
      loadedCols[col] = true;
      if (
        loadedCols.classes &&
        loadedCols.subjects &&
        loadedCols.examinations &&
        loadedCols.markSheets
      ) {
        setSnapshotsReady(true);
        setDataLoading(false);
      }
    };

    const buildWorkspaceQuery = (colName: string) => {
      if (isOwnWorkspace || isBootstrappedAdmin) {
        return query(collection(db, colName), where('ownerId', '==', workspaceOwnerId));
      }
      return query(collection(db, colName), where('memberUids', 'array-contains', user.uid));
    };

    const settingsRef = doc(db, 'schoolSettings', workspaceOwnerId);
    const unsubSettings = onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          setSettings({ id: snap.id, ...(snap.data() as Omit<SchoolSettings, 'id'>) });
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `schoolSettings/${workspaceOwnerId}`)
    );

    const unsubClasses = onSnapshot(
      buildWorkspaceQuery('classes'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<SchoolClass, 'id'>) }))
          .filter((item) => item.ownerId === workspaceOwnerId)
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        setClasses(list);
        markColReady('classes');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'classes')
    );

    const unsubStudents = onSnapshot(
      buildWorkspaceQuery('students'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          .filter((item) => item.ownerId === workspaceOwnerId);
        setStudents(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'students')
    );

    const unsubSubjects = onSnapshot(
      buildWorkspaceQuery('subjects'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Subject, 'id'>) }))
          .filter((item) => item.ownerId === workspaceOwnerId)
          .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
        setSubjects(list);
        markColReady('subjects');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'subjects')
    );

    const unsubExams = onSnapshot(
      buildWorkspaceQuery('examinations'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Examination, 'id'>) }))
          .filter((item) => item.ownerId === workspaceOwnerId);
        setExaminations(list);
        markColReady('examinations');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'examinations')
    );

    const unsubMarks = onSnapshot(
      buildWorkspaceQuery('markSheets'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MarkSheet, 'id'>) }))
          .filter((item) => item.ownerId === workspaceOwnerId);
        setMarkSheets(list);
        markColReady('markSheets');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'markSheets')
    );

    setSiteUsersLoading(true);
    const unsubSiteStats = onSnapshot(
      doc(db, 'siteStats', 'users'),
      (snap) => {
        if (snap.exists()) {
          setSiteUserStats(snap.data() as SiteUserStats);
        }
        setSiteUsersLoading(false);
      },
      (err) => {
        setSiteUsersLoading(false);
        handleFirestoreError(err, OperationType.GET, 'siteStats/users');
      }
    );

    return () => {
      unsubSettings();
      unsubClasses();
      unsubStudents();
      unsubSubjects();
      unsubExams();
      unsubMarks();
      unsubSiteStats();
    };
  }, [authReady, user, workspaceOwnerId, isBootstrappedAdmin]);

  // 3. Automatic Class Assessment Sync & Legacy Two-Paper Migration (Admin only)
  // Keeps every class+section automatically ready for Marks Entry, Scan Upload, Award Lists, and Result Cards
  // without requiring a separate Examination Setup step.
  useEffect(() => {
    if (!authReady || !snapshotsReady || !user || !isAdmin || !workspaceOwnerId) return;
    if (autoSyncingRef.current) return;

    const currentMemberUids = settings.memberUids || [];

    const sig = JSON.stringify({
      w: workspaceOwnerId,
      m: currentMemberUids,
      c: classes.map((c) => [c.id, c.name, c.sections, c.academicSession]),
      s: subjects.map((s) => [s.id, s.classId, s.name, s.paper1MaxMarks, s.paper2MaxMarks, s.orderIndex]),
      e: examinations.map((e) => [
        e.id,
        e.classId,
        e.section,
        e.status,
        e.paper1Name,
        e.paper2Name,
        e.subjects.map((sub) => [sub.subjectId, sub.subjectName, sub.paper1MaxMarks, sub.paper2MaxMarks]),
      ]),
      ms: markSheets.map((m) => [m.id, m.examId, m.subjectId, m.paper, m.totalMarks, m.enteredCount]),
    });

    if (lastSyncSigRef.current === sig) return;

    // Determine exact updates needed
    const subUpdates: Array<{ id: string; totalMax: number }> = [];
    for (const sub of subjects) {
      const p1 = Number(sub.paper1MaxMarks) || 0;
      const p2 = Number(sub.paper2MaxMarks) || 0;
      const total = Math.max(1, Math.min(500, p1 + p2));
      if (p2 !== 0 || p1 !== total) {
        subUpdates.push({ id: sub.id, totalMax: total });
      }
    }

    const subjectsByClass = new Map<string, Subject[]>();
    for (const sub of subjects) {
      const arr = subjectsByClass.get(sub.classId) || [];
      arr.push(sub);
      subjectsByClass.set(sub.classId, arr);
    }

    const classById = new Map(classes.map((c) => [c.id, c]));
    const existingExamIds = new Set(examinations.map((e) => e.id));

    const examCreates: Array<{
      id: string;
      data: Record<string, unknown>;
    }> = [];
    const examUpdates: Array<{
      id: string;
      subjects: ExamSubjectConfig[];
    }> = [];
    const examDeletes: string[] = [];

    const validPairs = new Set<string>();

    for (const cls of classes) {
      const clsSubs = (subjectsByClass.get(cls.id) || []).slice(0, 25);
      const targetExamSubs: ExamSubjectConfig[] = clsSubs.map((s) => ({
        subjectId: s.id,
        subjectName: clampStr(s.name, 100),
        paper1MaxMarks: Math.max(1, Math.min(500, (Number(s.paper1MaxMarks) || 0) + (Number(s.paper2MaxMarks) || 0))),
        paper2MaxMarks: 0,
      }));

      for (const rawSec of cls.sections) {
        const sec = clampStr(rawSec, 40) || 'A';
        validPairs.add(`${cls.id}__${sec}`);
        const matchingExams = examinations.filter(
          (e) => e.classId === cls.id && e.section === sec
        );

        if (targetExamSubs.length === 0) {
          for (const ex of matchingExams) {
            examDeletes.push(ex.id);
          }
          continue;
        }

        if (matchingExams.length === 0) {
          const safeSecSlug = sec.replace(/[^a-zA-Z0-9_-]/g, '_') || 'A';
          let candidateId = `exm_${cls.id}_${safeSecSlug}`.slice(0, 128);
          if (existingExamIds.has(candidateId)) {
            candidateId = generateSafeId('exm');
          }
          existingExamIds.add(candidateId);
          examCreates.push({
            id: candidateId,
            data: {
              name: clampStr(`${cls.name} Assessment`, 120),
              paper1Name: 'Marks',
              paper2Name: 'Marks',
              classId: cls.id,
              section: sec,
              examDate: new Date().toISOString().slice(0, 10),
              session: clampStr(cls.academicSession || settings.defaultSession, 40) || '2026-2027',
              subjects: targetExamSubs,
              status: 'active',
              ownerId: workspaceOwnerId,
              memberUids: currentMemberUids,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
        } else {
          for (const ex of matchingExams) {
            const subsDiffer =
              ex.subjects.length !== targetExamSubs.length ||
              ex.subjects.some((cur, idx) => {
                const nxt = targetExamSubs[idx];
                return (
                  !nxt ||
                  cur.subjectId !== nxt.subjectId ||
                  cur.subjectName !== nxt.subjectName ||
                  (Number(cur.paper1MaxMarks) || 0) !== nxt.paper1MaxMarks ||
                  (Number(cur.paper2MaxMarks) || 0) !== 0
                );
              });
            if (
              subsDiffer ||
              ex.status !== 'active' ||
              ex.paper1Name !== 'Marks' ||
              ex.paper2Name !== 'Marks'
            ) {
              examUpdates.push({ id: ex.id, subjects: targetExamSubs });
            }
          }
        }
      }
    }

    // Orphaned exams whose class/section no longer exists
    for (const ex of examinations) {
      if (!classById.has(ex.classId) || !validPairs.has(`${ex.classId}__${ex.section}`)) {
        if (!examDeletes.includes(ex.id)) {
          examDeletes.push(ex.id);
        }
      }
    }

    const deletedExamIdSet = new Set(examDeletes);
    const examSubjectMaxMap = new Map<string, Map<string, { totalMax: number; classId: string; section: string; ownerId: string; memberUids: string[] }>>();
    for (const cls of classes) {
      const clsSubs = (subjectsByClass.get(cls.id) || []).slice(0, 25);
      const subMaxMap = new Map<string, number>();
      for (const s of clsSubs) {
        subMaxMap.set(
          s.id,
          Math.max(1, Math.min(500, (Number(s.paper1MaxMarks) || 0) + (Number(s.paper2MaxMarks) || 0)))
        );
      }
      for (const ex of examinations) {
        if (ex.classId === cls.id && !deletedExamIdSet.has(ex.id)) {
          const perSub = new Map<string, { totalMax: number; classId: string; section: string; ownerId: string; memberUids: string[] }>();
          subMaxMap.forEach((totalMax, subjectId) => {
            perSub.set(subjectId, {
              totalMax,
              classId: ex.classId,
              section: ex.section,
              ownerId: ex.ownerId,
              memberUids: ex.memberUids,
            });
          });
          examSubjectMaxMap.set(ex.id, perSub);
        }
      }
    }

    // Legacy Paper 2 markSheet consolidation & orphaned markSheet cleanup
    const sheetOps: Array<
      | { type: 'delete'; id: string }
      | { type: 'update'; id: string; data: Record<string, unknown> }
      | { type: 'set'; id: string; data: Record<string, unknown> }
    > = [];

    const sheetsByExamSub = new Map<string, { p1?: MarkSheet; p2?: MarkSheet }>();
    for (const ms of markSheets) {
      if (deletedExamIdSet.has(ms.examId)) {
        sheetOps.push({ type: 'delete', id: ms.id });
        continue;
      }
      const subMeta = examSubjectMaxMap.get(ms.examId)?.get(ms.subjectId);
      if (!subMeta) {
        sheetOps.push({ type: 'delete', id: ms.id });
        continue;
      }
      const key = `${ms.examId}__${ms.subjectId}`;
      const bucket = sheetsByExamSub.get(key) || {};
      if (ms.paper === 2) bucket.p2 = ms;
      else bucket.p1 = ms;
      sheetsByExamSub.set(key, bucket);
    }

    sheetsByExamSub.forEach((pair, key) => {
      const [examId, subjectId] = key.split('__');
      const subMeta = examSubjectMaxMap.get(examId)?.get(subjectId);
      if (!subMeta) return;
      const { p1, p2 } = pair;
      const totalMax = subMeta.totalMax;

      if (p2) {
        const mergedEntries: Record<string, MarkEntry> = {};
        const allStudentIds = new Set<string>([
          ...Object.keys(p1?.entries || {}),
          ...Object.keys(p2.entries || {}),
        ]);
        let enteredCount = 0;
        let absentCount = 0;

        allStudentIds.forEach((stuId) => {
          const e1 = p1?.entries?.[stuId];
          const e2 = p2.entries?.[stuId];
          const hasE1 = Boolean(e1 && (e1.absent || typeof e1.obtained === 'number'));
          const hasE2 = Boolean(e2 && (e2.absent || typeof e2.obtained === 'number'));
          if (!hasE1 && !hasE2) return;

          const a1 = Boolean(e1?.absent);
          const a2 = Boolean(e2?.absent);
          const o1 = !a1 && typeof e1?.obtained === 'number' ? e1.obtained : null;
          const o2 = !a2 && typeof e2?.obtained === 'number' ? e2.obtained : null;

          const allAbsent =
            (hasE1 && hasE2 && a1 && a2) ||
            (hasE1 && !hasE2 && a1) ||
            (hasE2 && !hasE1 && a2);

          if (allAbsent) {
            mergedEntries[stuId] = { obtained: null, absent: true };
            enteredCount++;
            absentCount++;
          } else {
            const sum = Math.max(0, Math.min(totalMax, Math.round(((o1 ?? 0) + (o2 ?? 0)) * 100) / 100));
            mergedEntries[stuId] = { obtained: sum, absent: false };
            enteredCount++;
          }
        });

        const p1Id = buildMarkSheetId(examId, subjectId, 1);
        if (p1) {
          sheetOps.push({
            type: 'update',
            id: p1.id,
            data: {
              totalMarks: totalMax,
              entries: mergedEntries,
              enteredCount,
              absentCount,
              updatedByUid: user.uid,
              updatedAt: serverTimestamp(),
            },
          });
        } else {
          sheetOps.push({
            type: 'set',
            id: p1Id,
            data: {
              examId,
              classId: subMeta.classId,
              section: subMeta.section,
              subjectId,
              paper: 1,
              totalMarks: totalMax,
              entries: mergedEntries,
              enteredCount,
              absentCount,
              updatedByUid: user.uid,
              ownerId: subMeta.ownerId,
              memberUids: subMeta.memberUids,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
        }
        sheetOps.push({ type: 'delete', id: p2.id });
      } else if (p1 && p1.totalMarks !== totalMax) {
        const clampedEntries: Record<string, MarkEntry> = {};
        let enteredCount = 0;
        let absentCount = 0;
        for (const [stuId, entry] of Object.entries(p1.entries || {})) {
          if (entry.absent) {
            clampedEntries[stuId] = { obtained: null, absent: true };
            enteredCount++;
            absentCount++;
          } else if (typeof entry.obtained === 'number' && !Number.isNaN(entry.obtained)) {
            clampedEntries[stuId] = {
              obtained: Math.max(0, Math.min(totalMax, entry.obtained)),
              absent: false,
            };
            enteredCount++;
          }
        }
        sheetOps.push({
          type: 'update',
          id: p1.id,
          data: {
            totalMarks: totalMax,
            entries: clampedEntries,
            enteredCount,
            absentCount,
            updatedByUid: user.uid,
            updatedAt: serverTimestamp(),
          },
        });
      }
    });

    if (
      subUpdates.length === 0 &&
      examCreates.length === 0 &&
      examUpdates.length === 0 &&
      examDeletes.length === 0 &&
      sheetOps.length === 0
    ) {
      lastSyncSigRef.current = sig;
      return;
    }

    autoSyncingRef.current = true;
    lastSyncSigRef.current = sig;

    const runSync = async () => {
      try {
        const phase1Ops: Array<() => void> = [];
        let activeBatch = writeBatch(db);
        let opsInBatch = 0;
        const batches: ReturnType<typeof writeBatch>[] = [];

        const pushOp = (fn: (b: ReturnType<typeof writeBatch>) => void) => {
          if (opsInBatch >= 400) {
            batches.push(activeBatch);
            activeBatch = writeBatch(db);
            opsInBatch = 0;
          }
          fn(activeBatch);
          opsInBatch++;
        };

        for (const su of subUpdates) {
          pushOp((b) =>
            b.update(doc(db, 'subjects', su.id), {
              paper1MaxMarks: su.totalMax,
              paper2MaxMarks: 0,
              updatedAt: serverTimestamp(),
            })
          );
        }
        for (const ec of examCreates) {
          pushOp((b) => b.set(doc(db, 'examinations', ec.id), ec.data));
        }
        for (const eu of examUpdates) {
          pushOp((b) =>
            b.update(doc(db, 'examinations', eu.id), {
              paper1Name: 'Marks',
              paper2Name: 'Marks',
              subjects: eu.subjects,
              status: 'active',
              updatedAt: serverTimestamp(),
            })
          );
        }
        for (const op of sheetOps) {
          pushOp((b) => {
            const ref = doc(db, 'markSheets', op.id);
            if (op.type === 'delete') b.delete(ref);
            else if (op.type === 'update') b.update(ref, op.data);
            else b.set(ref, op.data);
          });
        }
        for (const edId of examDeletes) {
          pushOp((b) => b.delete(doc(db, 'examinations', edId)));
        }

        if (opsInBatch > 0) batches.push(activeBatch);
        void phase1Ops;

        for (const b of batches) {
          await b.commit();
        }
      } catch (err) {
        console.error('Auto assessment sync error:', err);
      } finally {
        autoSyncingRef.current = false;
      }
    };

    void runSync();
  }, [
    authReady,
    snapshotsReady,
    user,
    isAdmin,
    workspaceOwnerId,
    classes,
    subjects,
    examinations,
    markSheets,
    settings.defaultSession,
    settings.memberUids,
  ]);

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in successfully');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      showToast(msg, 'error');
    }
  }, [showToast]);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    showToast('Signed out', 'info');
  }, [showToast]);

  const switchWorkspace = useCallback(
    async (newOwnerId: string) => {
      if (!user) return;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          workspaceOwnerId: newOwnerId,
          updatedAt: serverTimestamp(),
        });
        setWorkspaceOwnerId(newOwnerId);
        showToast('Switched school workspace');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user, showToast]
  );

  const memberUids = useMemo(() => settings.memberUids || [], [settings.memberUids]);

  // --- Classes CRUD ---
  const addClass = useCallback(
    async (input: { name: string; sections: string[]; academicSession: string; description: string }) => {
      const id = generateSafeId('cls');
      const cleanedSections = Array.from(
        new Set(input.sections.map((s) => clampStr(s, 40)).filter(Boolean))
      ).slice(0, 20);
      if (cleanedSections.length === 0) cleanedSections.push('A');

      try {
        await setDoc(doc(db, 'classes', id), {
          name: clampStr(input.name, 80),
          sections: cleanedSections,
          academicSession: clampStr(input.academicSession || settings.defaultSession, 40),
          description: clampStr(input.description, 200),
          ownerId: workspaceOwnerId,
          memberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `classes/${id}`);
      }
    },
    [workspaceOwnerId, memberUids, settings.defaultSession]
  );

  const updateClass = useCallback(
    async (id: string, input: { name: string; sections: string[]; academicSession: string; description: string }) => {
      const cleanedSections = Array.from(
        new Set(input.sections.map((s) => clampStr(s, 40)).filter(Boolean))
      ).slice(0, 20);
      if (cleanedSections.length === 0) cleanedSections.push('A');
      try {
        await updateDoc(doc(db, 'classes', id), {
          name: clampStr(input.name, 80),
          sections: cleanedSections,
          academicSession: clampStr(input.academicSession, 40),
          description: clampStr(input.description, 200),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `classes/${id}`);
      }
    },
    []
  );

  const deleteClass = useCallback(async (id: string) => {
    try {
      await deleteDoc(doc(db, 'classes', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `classes/${id}`);
    }
  }, []);

  // --- Students CRUD + High-Speed Batched Bulk Registration (500+ students) ---
  const addStudent = useCallback(
    async (input: {
      rollNumber: string;
      studentName: string;
      fatherName: string;
      classId: string;
      section: string;
      admissionNumber?: string;
      photoUrl?: string;
    }) => {
      const id = generateSafeId('stu');
      const cleanPhoto = clampStr(input.photoUrl || '', 120000);
      try {
        await setDoc(doc(db, 'students', id), {
          rollNumber: clampStr(input.rollNumber, 40),
          studentName: clampStr(input.studentName, 120),
          fatherName: clampStr(input.fatherName, 120),
          classId: clampStr(input.classId, 128),
          section: clampStr(input.section, 40),
          admissionNumber: clampStr(input.admissionNumber || '', 60),
          ...(cleanPhoto ? { photoUrl: cleanPhoto } : {}),
          ownerId: workspaceOwnerId,
          memberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `students/${id}`);
      }
    },
    [workspaceOwnerId, memberUids]
  );

  const bulkAddStudents = useCallback(
    async (
      rows: {
        rollNumber: string;
        studentName: string;
        fatherName: string;
        classId: string;
        section: string;
        admissionNumber?: string;
      }[]
    ) => {
      if (rows.length === 0) return 0;
      const CHUNK_SIZE = 420; // Safe margin below Firestore 500-write batch limit
      let committed = 0;

      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const chunk = rows.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((row, idx) => {
          const id = generateSafeId(`stu${i + idx}`);
          batch.set(doc(db, 'students', id), {
            rollNumber: clampStr(row.rollNumber, 40),
            studentName: clampStr(row.studentName, 120),
            fatherName: clampStr(row.fatherName, 120),
            classId: clampStr(row.classId, 128),
            section: clampStr(row.section, 40),
            admissionNumber: clampStr(row.admissionNumber || '', 60),
            ownerId: workspaceOwnerId,
            memberUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        try {
          await batch.commit();
          committed += chunk.length;
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'students/bulk');
        }
      }
      return committed;
    },
    [workspaceOwnerId, memberUids]
  );

  const updateStudent = useCallback(
    async (
      id: string,
      input: {
        rollNumber: string;
        studentName: string;
        fatherName: string;
        classId: string;
        section: string;
        admissionNumber: string;
        photoUrl?: string;
      }
    ) => {
      const payload: Record<string, unknown> = {
        rollNumber: clampStr(input.rollNumber, 40),
        studentName: clampStr(input.studentName, 120),
        fatherName: clampStr(input.fatherName, 120),
        classId: clampStr(input.classId, 128),
        section: clampStr(input.section, 40),
        admissionNumber: clampStr(input.admissionNumber, 60),
        updatedAt: serverTimestamp(),
      };
      if (input.photoUrl !== undefined) {
        payload.photoUrl = clampStr(input.photoUrl, 120000);
      }
      try {
        await updateDoc(doc(db, 'students', id), payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
      }
    },
    []
  );

  const updateStudentPhoto = useCallback(async (id: string, photoUrl: string) => {
    try {
      await updateDoc(doc(db, 'students', id), {
        photoUrl: clampStr(photoUrl, 120000),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
    }
  }, []);

  const bulkAssignStudentsSection = useCallback(
    async (studentIds: string[], targetSection: string, targetClassId?: string) => {
      if (studentIds.length === 0) return 0;
      const cleanSection = clampStr(targetSection, 40);
      const cleanClassId = targetClassId ? clampStr(targetClassId, 128) : undefined;
      const CHUNK_SIZE = 420;
      let updated = 0;

      for (let i = 0; i < studentIds.length; i += CHUNK_SIZE) {
        const chunk = studentIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          const payload: Record<string, unknown> = {
            section: cleanSection,
            updatedAt: serverTimestamp(),
          };
          if (cleanClassId) {
            payload.classId = cleanClassId;
          }
          batch.update(doc(db, 'students', id), payload);
        });
        try {
          await batch.commit();
          updated += chunk.length;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, 'students/bulk-assign-section');
        }
      }
      return updated;
    },
    []
  );

  const deleteStudent = useCallback(async (id: string) => {
    try {
      await deleteDoc(doc(db, 'students', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `students/${id}`);
    }
  }, []);

  const bulkDeleteStudents = useCallback(async (studentIds: string[]) => {
    const uniqueIds = Array.from(
      new Set(studentIds.map((id) => clampStr(id, 128)).filter(Boolean))
    );
    if (uniqueIds.length === 0) return 0;
    const CHUNK_SIZE = 420;
    let deleted = 0;

    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((id) => {
        batch.delete(doc(db, 'students', id));
      });
      try {
        await batch.commit();
        deleted += chunk.length;
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'students/bulk-delete');
      }
    }
    return deleted;
  }, []);

  // --- Subjects CRUD (Strictly Class-Wise) ---
  const addSubject = useCallback(
    async (input: { classId: string; name: string; paper1MaxMarks: number; paper2MaxMarks: number }) => {
      const id = generateSafeId('sub');
      const existingCount = subjects.filter((s) => s.classId === input.classId).length;
      try {
        await setDoc(doc(db, 'subjects', id), {
          classId: clampStr(input.classId, 128),
          name: clampStr(input.name, 100),
          paper1MaxMarks: Math.max(0, Math.min(500, Number(input.paper1MaxMarks) || 0)),
          paper2MaxMarks: Math.max(0, Math.min(500, Number(input.paper2MaxMarks) || 0)),
          orderIndex: Math.min(200, existingCount),
          ownerId: workspaceOwnerId,
          memberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `subjects/${id}`);
      }
    },
    [subjects, workspaceOwnerId, memberUids]
  );

  const updateSubject = useCallback(
    async (
      id: string,
      input: { name: string; paper1MaxMarks: number; paper2MaxMarks: number; orderIndex?: number }
    ) => {
      try {
        const updatePayload: Record<string, unknown> = {
          name: clampStr(input.name, 100),
          paper1MaxMarks: Math.max(0, Math.min(500, Number(input.paper1MaxMarks) || 0)),
          paper2MaxMarks: Math.max(0, Math.min(500, Number(input.paper2MaxMarks) || 0)),
          updatedAt: serverTimestamp(),
        };
        if (typeof input.orderIndex === 'number') {
          updatePayload.orderIndex = Math.max(0, Math.min(200, input.orderIndex));
        }
        await updateDoc(doc(db, 'subjects', id), updatePayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `subjects/${id}`);
      }
    },
    []
  );

  const deleteSubject = useCallback(async (id: string) => {
    try {
      await deleteDoc(doc(db, 'subjects', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `subjects/${id}`);
    }
  }, []);

  // --- Examinations CRUD ---
  const addExamination = useCallback(
    async (input: {
      name: string;
      paper1Name?: string;
      paper2Name?: string;
      classId: string;
      section: string;
      examDate: string;
      session: string;
      subjects: ExamSubjectConfig[];
    }) => {
      const id = generateSafeId('exm');
      const cleanedSubs = input.subjects.slice(0, 25).map((s) => ({
        subjectId: clampStr(s.subjectId, 128),
        subjectName: clampStr(s.subjectName, 100),
        paper1MaxMarks: Math.max(0, Math.min(500, Number(s.paper1MaxMarks) || 0)),
        paper2MaxMarks: Math.max(0, Math.min(500, Number(s.paper2MaxMarks) || 0)),
      }));
      const safeP1Name = clampStr(input.paper1Name || 'Marks', 80) || 'Marks';
      const safeP2Name = clampStr(input.paper2Name || 'Marks', 80) || 'Marks';
      try {
        await setDoc(doc(db, 'examinations', id), {
          name: clampStr(input.name, 120),
          paper1Name: safeP1Name,
          paper2Name: safeP2Name,
          classId: clampStr(input.classId, 128),
          section: clampStr(input.section, 40),
          examDate: clampStr(input.examDate, 40),
          session: clampStr(input.session || settings.defaultSession, 40),
          subjects: cleanedSubs,
          status: 'active',
          ownerId: workspaceOwnerId,
          memberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `examinations/${id}`);
      }
    },
    [workspaceOwnerId, memberUids, settings.defaultSession]
  );

  const updateExamination = useCallback(
    async (
      id: string,
      input: {
        name: string;
        paper1Name?: string;
        paper2Name?: string;
        classId: string;
        section: string;
        examDate: string;
        session: string;
        subjects: ExamSubjectConfig[];
        status: 'active' | 'locked';
      }
    ) => {
      const cleanedSubs = input.subjects.slice(0, 25).map((s) => ({
        subjectId: clampStr(s.subjectId, 128),
        subjectName: clampStr(s.subjectName, 100),
        paper1MaxMarks: Math.max(0, Math.min(500, Number(s.paper1MaxMarks) || 0)),
        paper2MaxMarks: Math.max(0, Math.min(500, Number(s.paper2MaxMarks) || 0)),
      }));
      const safeP1Name = clampStr(input.paper1Name || 'Marks', 80) || 'Marks';
      const safeP2Name = clampStr(input.paper2Name || 'Marks', 80) || 'Marks';
      try {
        await updateDoc(doc(db, 'examinations', id), {
          name: clampStr(input.name, 120),
          paper1Name: safeP1Name,
          paper2Name: safeP2Name,
          classId: clampStr(input.classId, 128),
          section: clampStr(input.section, 40),
          examDate: clampStr(input.examDate, 40),
          session: clampStr(input.session, 40),
          subjects: cleanedSubs,
          status: input.status,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `examinations/${id}`);
      }
    },
    []
  );

  const deleteExamination = useCallback(
    async (id: string) => {
      try {
        const relatedSheets = markSheets.filter((m) => m.examId === id);
        const batch = writeBatch(db);
        relatedSheets.forEach((s) => batch.delete(doc(db, 'markSheets', s.id)));
        batch.delete(doc(db, 'examinations', id));
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `examinations/${id}`);
      }
    },
    [markSheets]
  );

  // --- MarkSheets (Separate Paper 1 & Paper 2 Storage, Auto-Save & Update) ---
  const saveMarkSheet = useCallback(
    async (input: {
      examId: string;
      classId: string;
      section: string;
      subjectId: string;
      paper: 1 | 2;
      totalMarks: number;
      entries: Record<string, MarkEntry>;
    }) => {
      if (!user) return;
      const sheetId = buildMarkSheetId(input.examId, input.subjectId, input.paper);
      const safeTotal = Math.max(1, Math.min(500, Number(input.totalMarks) || 1));

      // Sanitize entries & enforce obtained <= totalMarks strictly
      const sanitizedEntries: Record<string, MarkEntry> = {};
      let enteredCount = 0;
      let absentCount = 0;

      for (const [stuId, entry] of Object.entries(input.entries)) {
        if (enteredCount >= 1000) break;
        if (!entry || typeof entry !== 'object') continue;
        if (entry.absent) {
          sanitizedEntries[stuId] = { obtained: null, absent: true };
          enteredCount++;
          absentCount++;
        } else if (typeof entry.obtained === 'number' && !Number.isNaN(entry.obtained)) {
          const clamped = Math.max(0, Math.min(safeTotal, Math.round(entry.obtained * 100) / 100));
          sanitizedEntries[stuId] = { obtained: clamped, absent: false };
          enteredCount++;
        }
      }

      const ref = doc(db, 'markSheets', sheetId);
      let existingSheet = Boolean(markSheets.find((m) => m.id === sheetId));
      if (!existingSheet) {
        try {
          const remoteSnap = await getDoc(ref);
          existingSheet = remoteSnap.exists();
        } catch {
          // Non-fatal: fall through to create attempt if not found
        }
      }

      try {
        if (existingSheet) {
          const payload: Record<string, unknown> = {
            entries: sanitizedEntries,
            enteredCount,
            absentCount,
            updatedByUid: user.uid,
            updatedAt: serverTimestamp(),
          };
          if (isAdmin) {
            payload.totalMarks = safeTotal;
          }
          await updateDoc(ref, payload);
        } else {
          const parentExam = examinations.find((e) => e.id === input.examId);
          await setDoc(ref, {
            examId: clampStr(input.examId, 128),
            classId: clampStr(input.classId, 128),
            section: clampStr(input.section, 40),
            subjectId: clampStr(input.subjectId, 128),
            paper: input.paper,
            totalMarks: safeTotal,
            entries: sanitizedEntries,
            enteredCount,
            absentCount,
            updatedByUid: user.uid,
            ownerId: parentExam?.ownerId || workspaceOwnerId,
            memberUids: parentExam?.memberUids || memberUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, existingSheet ? OperationType.UPDATE : OperationType.CREATE, `markSheets/${sheetId}`);
      }
    },
    [user, markSheets, examinations, isAdmin, workspaceOwnerId, memberUids]
  );

  const deleteMarkSheet = useCallback(async (sheetId: string) => {
    try {
      await deleteDoc(doc(db, 'markSheets', sheetId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `markSheets/${sheetId}`);
    }
  }, []);

  const updatePaperTotalMarks = useCallback(
    async (examId: string, subjectId: string, _paper: 1 | 2, newTotalMarks: number) => {
      if (!user) return;
      const exam = examinations.find((e) => e.id === examId);
      if (!exam) return;
      const safeMax = Math.max(1, Math.min(500, Math.round(Number(newTotalMarks) || 1)));

      const nextSubjects = exam.subjects.map((sub) =>
        sub.subjectId === subjectId
          ? {
              ...sub,
              paper1MaxMarks: safeMax,
              paper2MaxMarks: 0,
            }
          : sub
      );

      const sheetId = buildMarkSheetId(examId, subjectId, 1);
      const existingSheet = markSheets.find((m) => m.id === sheetId);
      const subjectDoc = subjects.find((s) => s.id === subjectId);

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'examinations', examId), {
          subjects: nextSubjects,
          updatedAt: serverTimestamp(),
        });

        if (subjectDoc) {
          batch.update(doc(db, 'subjects', subjectId), {
            paper1MaxMarks: safeMax,
            paper2MaxMarks: 0,
            updatedAt: serverTimestamp(),
          });
        }

        if (existingSheet) {
          const clampedEntries: Record<string, MarkEntry> = {};
          let enteredCount = 0;
          let absentCount = 0;
          for (const [stuId, entry] of Object.entries(existingSheet.entries || {})) {
            if (entry.absent) {
              clampedEntries[stuId] = { obtained: null, absent: true };
              enteredCount++;
              absentCount++;
            } else if (typeof entry.obtained === 'number' && !Number.isNaN(entry.obtained)) {
              clampedEntries[stuId] = {
                obtained: Math.min(safeMax, Math.max(0, entry.obtained)),
                absent: false,
              };
              enteredCount++;
            }
          }
          batch.update(doc(db, 'markSheets', sheetId), {
            totalMarks: safeMax,
            entries: clampedEntries,
            enteredCount,
            absentCount,
            updatedByUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `examinations/${examId}`);
      }
    },
    [user, examinations, markSheets, subjects]
  );

  const deletePaperTest = useCallback(
    async (examId: string, subjectId: string, paper: 1 | 2, removeFromExam: boolean) => {
      const exam = examinations.find((e) => e.id === examId);
      if (!exam) return { examDeleted: false };

      const sheetId = buildMarkSheetId(examId, subjectId, paper);
      const existingSheet = markSheets.find((m) => m.id === sheetId);

      try {
        const batch = writeBatch(db);
        if (existingSheet) {
          batch.delete(doc(db, 'markSheets', sheetId));
        }

        if (!removeFromExam) {
          if (existingSheet) {
            await batch.commit();
          }
          return { examDeleted: false };
        }

        const updatedSubjects = exam.subjects
          .map((sub) =>
            sub.subjectId === subjectId
              ? {
                  ...sub,
                  paper1MaxMarks: paper === 1 ? 0 : sub.paper1MaxMarks,
                  paper2MaxMarks: paper === 2 ? 0 : sub.paper2MaxMarks,
                }
              : sub
          )
          .filter((sub) => sub.paper1MaxMarks + sub.paper2MaxMarks > 0);

        if (updatedSubjects.length === 0) {
          // Last remaining paper test in this exam removed -> delete the entire exam cleanly
          markSheets
            .filter((m) => m.examId === examId && m.id !== sheetId)
            .forEach((m) => batch.delete(doc(db, 'markSheets', m.id)));
          batch.delete(doc(db, 'examinations', examId));
          await batch.commit();
          return { examDeleted: true };
        }

        batch.update(doc(db, 'examinations', examId), {
          subjects: updatedSubjects,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        return { examDeleted: false };
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `markSheets/${sheetId}`);
      }
    },
    [examinations, markSheets]
  );

  // --- Settings & Authorized Teachers Propagation ---
  const updateSettings = useCallback(
    async (input: {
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
    }) => {
      const cleanedScale = input.gradingScale
        .slice(0, 12)
        .map((r) => ({
          grade: clampStr(r.grade, 10),
          minPercentage: Math.max(0, Math.min(100, Number(r.minPercentage) || 0)),
          remarks: clampStr(r.remarks, 120),
        }))
        .sort((a, b) => b.minPercentage - a.minPercentage);

      const cleanInchargeNames: Record<string, string> = {};
      if (input.classInchargeNames && typeof input.classInchargeNames === 'object') {
        for (const [k, v] of Object.entries(input.classInchargeNames)) {
          if (Object.keys(cleanInchargeNames).length >= 60) break;
          const cleanKey = clampStr(k, 160);
          const cleanVal = clampStr(v, 120);
          if (cleanKey && cleanVal) cleanInchargeNames[cleanKey] = cleanVal;
        }
      }

      const cleanInchargeSigs: Record<string, string> = {};
      if (input.classInchargeSignatures && typeof input.classInchargeSignatures === 'object') {
        for (const [k, v] of Object.entries(input.classInchargeSignatures)) {
          if (Object.keys(cleanInchargeSigs).length >= 40) break;
          const cleanKey = clampStr(k, 160);
          const cleanVal = clampStr(v, 30000);
          if (cleanKey && cleanVal) cleanInchargeSigs[cleanKey] = cleanVal;
        }
      }

      const updatePayload: Record<string, unknown> = {
        schoolName: clampStr(input.schoolName, 200),
        headTeacherName: clampStr(input.headTeacherName, 120),
        defaultSession: clampStr(input.defaultSession, 40),
        logoUrl: clampStr(input.logoUrl, 200000),
        passPercentage: Math.max(0, Math.min(100, Number(input.passPercentage) || 0)),
        gradingScale: cleanedScale.length > 0 ? cleanedScale : DEFAULT_GRADING_SCALE,
        updatedAt: serverTimestamp(),
      };

      if (input.examInchargeName !== undefined) {
        updatePayload.examInchargeName = clampStr(input.examInchargeName, 120);
      }
      if (input.certificateIssueDate !== undefined) {
        updatePayload.certificateIssueDate = clampStr(input.certificateIssueDate, 40);
      }
      if (input.headTeacherSignature !== undefined) {
        updatePayload.headTeacherSignature = clampStr(input.headTeacherSignature, 60000);
      }
      if (input.examInchargeSignature !== undefined) {
        updatePayload.examInchargeSignature = clampStr(input.examInchargeSignature, 60000);
      }
      if (input.classInchargeNames !== undefined) {
        updatePayload.classInchargeNames = cleanInchargeNames;
      }
      if (input.classInchargeSignatures !== undefined) {
        updatePayload.classInchargeSignatures = cleanInchargeSigs;
      }

      try {
        await updateDoc(doc(db, 'schoolSettings', workspaceOwnerId), updatePayload);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `schoolSettings/${workspaceOwnerId}`);
      }
    },
    [workspaceOwnerId]
  );

  const propagateMembersToWorkspace = useCallback(
    async (nextMemberUids: string[], nextTeacherNames: Record<string, string>) => {
      const allRefs: { col: string; id: string }[] = [
        ...classes.map((c) => ({ col: 'classes', id: c.id })),
        ...students.map((s) => ({ col: 'students', id: s.id })),
        ...subjects.map((s) => ({ col: 'subjects', id: s.id })),
        ...examinations.map((e) => ({ col: 'examinations', id: e.id })),
        ...markSheets.map((m) => ({ col: 'markSheets', id: m.id })),
      ];

      await updateDoc(doc(db, 'schoolSettings', workspaceOwnerId), {
        memberUids: nextMemberUids,
        teacherNames: nextTeacherNames,
        updatedAt: serverTimestamp(),
      });

      const CHUNK = 400;
      for (let i = 0; i < allRefs.length; i += CHUNK) {
        const batch = writeBatch(db);
        allRefs.slice(i, i + CHUNK).forEach((item) => {
          batch.update(doc(db, item.col, item.id), {
            memberUids: nextMemberUids,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
    },
    [workspaceOwnerId, classes, students, subjects, examinations, markSheets]
  );

  const addAuthorizedTeacher = useCallback(
    async (teacherUid: string, teacherName: string) => {
      const cleanUid = clampStr(teacherUid, 128).replace(/[^a-zA-Z0-9_-]/g, '');
      if (!cleanUid) throw new Error('Invalid Teacher User ID');
      if (memberUids.length >= 20) throw new Error('Maximum of 20 authorized teachers reached.');
      const nextUids = Array.from(new Set([...memberUids, cleanUid]));
      const nextNames = { ...settings.teacherNames, [cleanUid]: clampStr(teacherName || 'Teacher', 60) };
      try {
        await propagateMembersToWorkspace(nextUids, nextNames);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `schoolSettings/${workspaceOwnerId}`);
      }
    },
    [memberUids, settings.teacherNames, propagateMembersToWorkspace, workspaceOwnerId]
  );

  const removeAuthorizedTeacher = useCallback(
    async (teacherUid: string) => {
      const nextUids = memberUids.filter((u) => u !== teacherUid);
      const nextNames = { ...settings.teacherNames };
      delete nextNames[teacherUid];
      try {
        await propagateMembersToWorkspace(nextUids, nextNames);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `schoolSettings/${workspaceOwnerId}`);
      }
    },
    [memberUids, settings.teacherNames, propagateMembersToWorkspace, workspaceOwnerId]
  );

  // --- Full Database Backup & Topological Restore ---
  const exportBackupJson = useCallback((): BackupPayload => {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      schoolSettings: {
        schoolName: settings.schoolName,
        headTeacherName: settings.headTeacherName,
        examInchargeName: settings.examInchargeName || '',
        certificateIssueDate: settings.certificateIssueDate || '',
        headTeacherSignature: settings.headTeacherSignature || '',
        examInchargeSignature: settings.examInchargeSignature || '',
        classInchargeNames: settings.classInchargeNames || {},
        classInchargeSignatures: settings.classInchargeSignatures || {},
        defaultSession: settings.defaultSession,
        logoUrl: settings.logoUrl,
        passPercentage: settings.passPercentage,
        gradingScale: settings.gradingScale,
        teacherNames: settings.teacherNames,
      },
      classes: classes.map(({ createdAt: _c, updatedAt: _u, ownerId: _o, memberUids: _m, ...rest }) => rest),
      students: students.map(({ createdAt: _c, updatedAt: _u, ownerId: _o, memberUids: _m, ...rest }) => rest),
      subjects: subjects.map(({ createdAt: _c, updatedAt: _u, ownerId: _o, memberUids: _m, ...rest }) => rest),
      examinations: examinations.map(({ createdAt: _c, updatedAt: _u, ownerId: _o, memberUids: _m, ...rest }) => rest),
      markSheets: markSheets.map(
        ({ createdAt: _c, updatedAt: _u, ownerId: _o, memberUids: _m, updatedByUid: _b, ...rest }) => rest
      ),
    };
  }, [settings, classes, students, subjects, examinations, markSheets]);

  const restoreBackupJson = useCallback(
    async (payload: BackupPayload): Promise<RestoreSummary> => {
      if (!user || !workspaceOwnerId) {
        return { classes: 0, subjects: 0, students: 0, examinations: 0, markSheets: 0 };
      }

      // 1. Update Settings
      if (payload.schoolSettings) {
        await updateSettings(payload.schoolSettings);
      }

      const sanitizeDocId = (rawId: unknown, fallbackPrefix: string) =>
        clampStr(rawId, 128).replace(/[^a-zA-Z0-9_-]/g, '') || generateSafeId(fallbackPrefix);

      const sanitizeMarkEntries = (rawEntries: unknown, maxMarks: number) => {
        const sanitized: Record<string, MarkEntry> = {};
        let enteredCount = 0;
        let absentCount = 0;
        if (rawEntries && typeof rawEntries === 'object' && !Array.isArray(rawEntries)) {
          for (const [stuId, val] of Object.entries(rawEntries as Record<string, unknown>)) {
            if (enteredCount >= 1000) break;
            if (!val || typeof val !== 'object') continue;
            const entry = val as Partial<MarkEntry>;
            if (entry.absent) {
              sanitized[stuId] = { obtained: null, absent: true };
              enteredCount++;
              absentCount++;
            } else if (typeof entry.obtained === 'number' && !Number.isNaN(entry.obtained)) {
              const clamped = Math.max(0, Math.min(maxMarks, Math.round(entry.obtained * 100) / 100));
              sanitized[stuId] = { obtained: clamped, absent: false };
              enteredCount++;
            }
          }
        }
        return { entries: sanitized, enteredCount, absentCount };
      };

      const existingClassIds = new Set(classes.map((c) => c.id));
      const existingSubjectIds = new Set(subjects.map((s) => s.id));
      const existingStudentIds = new Set(students.map((s) => s.id));
      const existingExamIds = new Set(examinations.map((e) => e.id));
      const existingMarkSheetIds = new Set(markSheets.map((m) => m.id));

      const commitUpsertBatched = async <T extends { id: string }>(
        colName: string,
        items: T[],
        existingIds: Set<string>,
        buildCreateData: (item: T) => Record<string, unknown>,
        buildUpdateData: (item: T) => Record<string, unknown>
      ): Promise<string[]> => {
        const committedIds: string[] = [];
        const CHUNK = 400;
        for (let i = 0; i < items.length; i += CHUNK) {
          const batch = writeBatch(db);
          items.slice(i, i + CHUNK).forEach((item) => {
            const safeId = sanitizeDocId(item.id, colName.slice(0, 3));
            const ref = doc(db, colName, safeId);
            if (existingIds.has(safeId)) {
              // Strictly update only rule-allowed mutable keys, preserving createdAt & ownerId
              batch.update(ref, {
                ...buildUpdateData(item),
                memberUids,
                updatedAt: serverTimestamp(),
              });
            } else {
              batch.set(ref, {
                ...buildCreateData(item),
                ownerId: workspaceOwnerId,
                memberUids,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            committedIds.push(safeId);
          });
          await batch.commit();
        }
        return committedIds;
      };

      // 2. Classes FIRST (relational parent for students, subjects, exams)
      const cleanClasses = (payload.classes || []).filter((c) => c && clampStr(c.name, 80).length > 0);
      const restoredClassIds = await commitUpsertBatched(
        'classes',
        cleanClasses,
        existingClassIds,
        (c) => ({
          name: clampStr(c.name, 80),
          sections: (Array.isArray(c.sections) && c.sections.length > 0 ? c.sections : ['A'])
            .map((sec) => clampStr(sec, 40))
            .filter(Boolean)
            .slice(0, 20),
          academicSession: clampStr(c.academicSession || settings.defaultSession, 40) || settings.defaultSession,
          description: clampStr(c.description || '', 200),
        }),
        (c) => ({
          name: clampStr(c.name, 80),
          sections: (Array.isArray(c.sections) && c.sections.length > 0 ? c.sections : ['A'])
            .map((sec) => clampStr(sec, 40))
            .filter(Boolean)
            .slice(0, 20),
          academicSession: clampStr(c.academicSession || settings.defaultSession, 40) || settings.defaultSession,
          description: clampStr(c.description || '', 200),
        })
      );

      const validClassIds = new Set<string>([...existingClassIds, ...restoredClassIds]);

      // 3. Subjects & Students
      const cleanSubjects = (payload.subjects || []).filter((s) => {
        if (!s) return false;
        const cid = sanitizeDocId(s.classId, 'cls');
        const p1 = Math.max(0, Math.min(500, Number(s.paper1MaxMarks) || 0));
        const p2 = Math.max(0, Math.min(500, Number(s.paper2MaxMarks) || 0));
        return validClassIds.has(cid) && clampStr(s.name, 100).length > 0 && p1 + p2 > 0;
      });

      const restoredSubjectIds = await commitUpsertBatched(
        'subjects',
        cleanSubjects,
        existingSubjectIds,
        (s) => ({
          classId: sanitizeDocId(s.classId, 'cls'),
          name: clampStr(s.name, 100),
          paper1MaxMarks: Math.max(0, Math.min(500, Number(s.paper1MaxMarks) || 0)),
          paper2MaxMarks: Math.max(0, Math.min(500, Number(s.paper2MaxMarks) || 0)),
          orderIndex: Math.max(0, Math.min(200, Number(s.orderIndex) || 0)),
        }),
        // Note: classId is immutable on subject update in firestore.rules
        (s) => ({
          name: clampStr(s.name, 100),
          paper1MaxMarks: Math.max(0, Math.min(500, Number(s.paper1MaxMarks) || 0)),
          paper2MaxMarks: Math.max(0, Math.min(500, Number(s.paper2MaxMarks) || 0)),
          orderIndex: Math.max(0, Math.min(200, Number(s.orderIndex) || 0)),
        })
      );

      const cleanStudents = (payload.students || []).filter((s) => {
        if (!s) return false;
        const cid = sanitizeDocId(s.classId, 'cls');
        return (
          validClassIds.has(cid) &&
          clampStr(s.rollNumber, 40).length > 0 &&
          clampStr(s.studentName, 120).length > 0 &&
          clampStr(s.fatherName, 120).length > 0
        );
      });

      const restoredStudentIds = await commitUpsertBatched(
        'students',
        cleanStudents,
        existingStudentIds,
        (s) => ({
          rollNumber: clampStr(s.rollNumber, 40),
          studentName: clampStr(s.studentName, 120),
          fatherName: clampStr(s.fatherName, 120),
          classId: sanitizeDocId(s.classId, 'cls'),
          section: clampStr(s.section || 'A', 40) || 'A',
          admissionNumber: clampStr(s.admissionNumber || '', 60),
          ...(s.photoUrl ? { photoUrl: clampStr(s.photoUrl, 120000) } : {}),
        }),
        (s) => ({
          rollNumber: clampStr(s.rollNumber, 40),
          studentName: clampStr(s.studentName, 120),
          fatherName: clampStr(s.fatherName, 120),
          classId: sanitizeDocId(s.classId, 'cls'),
          section: clampStr(s.section || 'A', 40) || 'A',
          admissionNumber: clampStr(s.admissionNumber || '', 60),
          ...(s.photoUrl !== undefined ? { photoUrl: clampStr(s.photoUrl, 120000) } : {}),
        })
      );

      // 4. Examinations
      const cleanExams = (payload.examinations || []).filter((e) => {
        if (!e) return false;
        const cid = sanitizeDocId(e.classId, 'cls');
        return (
          validClassIds.has(cid) &&
          clampStr(e.name, 120).length > 0 &&
          Array.isArray(e.subjects) &&
          e.subjects.length > 0
        );
      });

      const restoredExamIds = await commitUpsertBatched(
        'examinations',
        cleanExams,
        existingExamIds,
        (e) => ({
          name: clampStr(e.name, 120),
          paper1Name: 'Marks',
          paper2Name: 'Marks',
          classId: sanitizeDocId(e.classId, 'cls'),
          section: clampStr(e.section || 'A', 40) || 'A',
          examDate: clampStr(e.examDate || '', 40),
          session: clampStr(e.session || settings.defaultSession, 40) || settings.defaultSession,
          subjects: (e.subjects || []).slice(0, 25).map((sub) => ({
            subjectId: sanitizeDocId(sub.subjectId, 'sub'),
            subjectName: clampStr(sub.subjectName, 100),
            paper1MaxMarks: Math.max(0, Math.min(500, Number(sub.paper1MaxMarks) || 0)),
            paper2MaxMarks: Math.max(0, Math.min(500, Number(sub.paper2MaxMarks) || 0)),
          })),
          status: e.status === 'locked' ? 'locked' : 'active',
        }),
        (e) => ({
          name: clampStr(e.name, 120),
          paper1Name: 'Marks',
          paper2Name: 'Marks',
          classId: sanitizeDocId(e.classId, 'cls'),
          section: clampStr(e.section || 'A', 40) || 'A',
          examDate: clampStr(e.examDate || '', 40),
          session: clampStr(e.session || settings.defaultSession, 40) || settings.defaultSession,
          subjects: (e.subjects || []).slice(0, 25).map((sub) => ({
            subjectId: sanitizeDocId(sub.subjectId, 'sub'),
            subjectName: clampStr(sub.subjectName, 100),
            paper1MaxMarks: Math.max(0, Math.min(500, Number(sub.paper1MaxMarks) || 0)),
            paper2MaxMarks: Math.max(0, Math.min(500, Number(sub.paper2MaxMarks) || 0)),
          })),
          status: e.status === 'locked' ? 'locked' : 'active',
        })
      );

      const validExamIds = new Set<string>([...existingExamIds, ...restoredExamIds]);

      // 5. MarkSheets LAST (relational child of examinations — restores complete Marks Entry data!)
      const cleanMarkSheets = (payload.markSheets || []).filter((m) => {
        if (!m) return false;
        const eid = sanitizeDocId(m.examId, 'exm');
        const sid = sanitizeDocId(m.subjectId, 'sub');
        return validExamIds.has(eid) && sid.length > 0;
      });

      const restoredMarkSheetIds = await commitUpsertBatched(
        'markSheets',
        cleanMarkSheets.map((m) => {
          const safeExamId = sanitizeDocId(m.examId, 'exm');
          const safeSubId = sanitizeDocId(m.subjectId, 'sub');
          const safePaper: 1 | 2 = m.paper === 2 ? 2 : 1;
          return {
            ...m,
            id: sanitizeDocId(m.id || buildMarkSheetId(safeExamId, safeSubId, safePaper), 'ms'),
            examId: safeExamId,
            subjectId: safeSubId,
            paper: safePaper,
          };
        }),
        existingMarkSheetIds,
        (m) => {
          const safeTotal = Math.max(1, Math.min(500, Number(m.totalMarks) || 50));
          const { entries, enteredCount, absentCount } = sanitizeMarkEntries(m.entries, safeTotal);
          return {
            examId: m.examId,
            classId: sanitizeDocId(m.classId, 'cls'),
            section: clampStr(m.section || 'A', 40) || 'A',
            subjectId: m.subjectId,
            paper: m.paper,
            totalMarks: safeTotal,
            entries,
            enteredCount,
            absentCount,
            updatedByUid: user.uid,
          };
        },
        // Strictly match firestore.rules admin update allowlist for markSheets!
        (m) => {
          const safeTotal = Math.max(1, Math.min(500, Number(m.totalMarks) || 50));
          const { entries, enteredCount, absentCount } = sanitizeMarkEntries(m.entries, safeTotal);
          return {
            totalMarks: safeTotal,
            entries,
            enteredCount,
            absentCount,
            updatedByUid: user.uid,
          };
        }
      );

      return {
        classes: restoredClassIds.length,
        subjects: restoredSubjectIds.length,
        students: restoredStudentIds.length,
        examinations: restoredExamIds.length,
        markSheets: restoredMarkSheetIds.length,
      };
    },
    [
      user,
      workspaceOwnerId,
      memberUids,
      settings.defaultSession,
      updateSettings,
      classes,
      subjects,
      students,
      examinations,
      markSheets,
    ]
  );

  // --- Exam-Level Marks Entry Backup & Restore ---
  const exportExamMarksJson = useCallback(
    (examId: string): ExamMarksBackupPayload | null => {
      const exam = examinations.find((e) => e.id === examId);
      if (!exam) return null;
      const cls = classes.find((c) => c.id === exam.classId);
      const examStudents = students.filter(
        (s) => s.classId === exam.classId && s.section === exam.section
      );
      const studentRollMap: Record<string, string> = {};
      for (const st of examStudents) {
        studentRollMap[st.id] = st.rollNumber;
      }

      const sheets = markSheets
        .filter((m) => m.examId === exam.id)
        .map(
          ({ createdAt: _c, updatedAt: _u, ownerId: _o, memberUids: _m, updatedByUid: _b, ...rest }) =>
            rest
        );

      return {
        type: 'exam-marks-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        examId: exam.id,
        examName: exam.name,
        classId: exam.classId,
        className: cls?.name || 'Class',
        section: exam.section,
        paper1Name: 'Marks',
        paper2Name: 'Marks',
        subjects: exam.subjects,
        studentRollMap,
        markSheets: sheets,
      };
    },
    [examinations, classes, students, markSheets]
  );

  const restoreExamMarksJson = useCallback(
    async (
      examId: string,
      rawPayload: unknown
    ): Promise<{ sheetsRestored: number; entriesRestored: number }> => {
      const targetExam = examinations.find((e) => e.id === examId);
      if (!targetExam) throw new Error('Selected examination not found.');
      if (!rawPayload || typeof rawPayload !== 'object') {
        throw new Error('Invalid marks backup file.');
      }

      const payload = rawPayload as {
        type?: string;
        examId?: string;
        studentRollMap?: Record<string, string>;
        students?: Array<{ id?: string; rollNumber?: string }>;
        subjects?: Array<{ subjectId?: string; subjectName?: string; id?: string; name?: string }>;
        examinations?: Array<{ subjects?: Array<{ subjectId?: string; subjectName?: string }> }>;
        markSheets?: Array<{
          examId?: string;
          subjectId?: string;
          paper?: number;
          entries?: Record<string, { absent?: boolean; obtained?: number | null }>;
        }>;
      };
      const sourceSheets = Array.isArray(payload.markSheets) ? payload.markSheets : [];
      if (sourceSheets.length === 0) {
        throw new Error('No mark sheets found inside this backup file.');
      }

      // Build student lookup for target exam (direct studentId match + rollNumber fallback)
      const targetStudents = students.filter(
        (s) => s.classId === targetExam.classId && s.section === targetExam.section
      );
      const targetStudentIds = new Set(targetStudents.map((s) => s.id));
      const targetStudentIdByRoll = new Map<string, string>();
      for (const st of targetStudents) {
        targetStudentIdByRoll.set(st.rollNumber.trim().toLowerCase(), st.id);
      }

      // Source studentId -> rollNumber lookup (from ExamMarksBackupPayload or full BackupPayload)
      const sourceRollByStudentId = new Map<string, string>();
      if (payload.studentRollMap && typeof payload.studentRollMap === 'object') {
        for (const [stuId, roll] of Object.entries(payload.studentRollMap)) {
          if (typeof roll === 'string' && roll.trim()) {
            sourceRollByStudentId.set(stuId, roll.trim().toLowerCase());
          }
        }
      }
      if (Array.isArray(payload.students)) {
        for (const st of payload.students) {
          if (st?.id && st?.rollNumber) {
            sourceRollByStudentId.set(st.id, String(st.rollNumber).trim().toLowerCase());
          }
        }
      }

      // Source subjectId -> subjectName lookup (for cross-exam / recreated-exam matching)
      const sourceSubjectNameById = new Map<string, string>();
      if (Array.isArray(payload.subjects)) {
        for (const s of payload.subjects) {
          const sid = 'subjectId' in s ? s.subjectId : (s as Subject).id;
          const sname = 'subjectName' in s ? s.subjectName : (s as Subject).name;
          if (sid && sname) {
            sourceSubjectNameById.set(sid, String(sname).trim().toLowerCase());
          }
        }
      }
      if (Array.isArray(payload.examinations)) {
        for (const ex of payload.examinations) {
          if (Array.isArray(ex?.subjects)) {
            for (const s of ex.subjects) {
              if (s?.subjectId && s?.subjectName) {
                sourceSubjectNameById.set(s.subjectId, String(s.subjectName).trim().toLowerCase());
              }
            }
          }
        }
      }

      // Prefer sheets belonging directly to this examId; fallback to matching subjects if exam was recreated
      const directSheets = sourceSheets.filter((ms) => ms?.examId === targetExam.id);
      const candidateSheets = directSheets.length > 0 ? directSheets : sourceSheets;

      const targetSubById = new Map(targetExam.subjects.map((s) => [s.subjectId, s]));
      const targetSubByName = new Map(
        targetExam.subjects.map((s) => [s.subjectName.trim().toLowerCase(), s])
      );

      let sheetsRestored = 0;
      let entriesRestored = 0;
      const handledKeys = new Set<string>();

      for (const sheet of candidateSheets) {
        if (!sheet || !sheet.subjectId || (sheet.paper !== 1 && sheet.paper !== 2)) continue;
        const paper: 1 | 2 = sheet.paper;

        let targetSub = targetSubById.get(sheet.subjectId);
        if (!targetSub) {
          const sourceName = sourceSubjectNameById.get(sheet.subjectId);
          if (sourceName) {
            targetSub = targetSubByName.get(sourceName);
          }
        }
        if (!targetSub) continue;

        const maxMarks = paper === 1 ? targetSub.paper1MaxMarks : targetSub.paper2MaxMarks;
        if (maxMarks <= 0) continue;

        const dedupeKey = `${targetSub.subjectId}__${paper}`;
        if (handledKeys.has(dedupeKey)) continue;

        const mappedEntries: Record<string, MarkEntry> = {};
        if (sheet.entries && typeof sheet.entries === 'object') {
          for (const [srcStuId, rawEntry] of Object.entries(sheet.entries)) {
            if (!rawEntry || typeof rawEntry !== 'object') continue;
            let resolvedStuId: string | undefined;
            if (targetStudentIds.has(srcStuId)) {
              resolvedStuId = srcStuId;
            } else {
              const roll = sourceRollByStudentId.get(srcStuId);
              if (roll) {
                resolvedStuId = targetStudentIdByRoll.get(roll);
              }
            }
            if (!resolvedStuId) continue;

            if (rawEntry.absent) {
              mappedEntries[resolvedStuId] = { obtained: null, absent: true };
            } else if (typeof rawEntry.obtained === 'number' && !Number.isNaN(rawEntry.obtained)) {
              mappedEntries[resolvedStuId] = {
                obtained: Math.max(0, Math.min(maxMarks, Math.round(rawEntry.obtained * 100) / 100)),
                absent: false,
              };
            }
          }
        }

        const count = Object.keys(mappedEntries).length;
        if (count === 0 && directSheets.length === 0) continue;

        await saveMarkSheet({
          examId: targetExam.id,
          classId: targetExam.classId,
          section: targetExam.section,
          subjectId: targetSub.subjectId,
          paper,
          totalMarks: maxMarks,
          entries: mappedEntries,
        });

        handledKeys.add(dedupeKey);
        sheetsRestored++;
        entriesRestored += count;
      }

      if (sheetsRestored === 0) {
        throw new Error(
          'No matching subjects or student marks in this backup matched the selected examination.'
        );
      }

      return { sheetsRestored, entriesRestored };
    },
    [examinations, students, saveMarkSheet]
  );

  // --- School-Wide Marks-Only Backup & Restore ---
  const exportAllMarksBackupJson = useCallback((): AllMarksBackupPayload => {
    const studentRollMap: Record<string, string> = {};
    for (const st of students) {
      studentRollMap[st.id] = st.rollNumber;
    }

    return {
      type: 'all-marks-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      schoolName: settings.schoolName,
      classes: classes.map((c) => ({ id: c.id, name: c.name })),
      examinations: examinations.map(
        ({ createdAt: _c, updatedAt: _u, ownerId: _o, memberUids: _m, ...rest }) => rest
      ),
      studentRollMap,
      markSheets: markSheets.map(
        ({ createdAt: _c, updatedAt: _u, ownerId: _o, memberUids: _m, updatedByUid: _b, ...rest }) =>
          rest
      ),
    };
  }, [settings.schoolName, classes, examinations, students, markSheets]);

  const restoreAllMarksJson = useCallback(
    async (
      rawPayload: unknown
    ): Promise<{ examsRestored: number; sheetsRestored: number; entriesRestored: number }> => {
      if (!rawPayload || typeof rawPayload !== 'object') {
        throw new Error('Invalid marks backup file.');
      }

      const payload = rawPayload as {
        type?: string;
        examId?: string;
        markSheets?: Array<{ examId?: string }>;
      };
      const sourceSheets = Array.isArray(payload.markSheets) ? payload.markSheets : [];
      if (sourceSheets.length === 0) {
        throw new Error('No mark sheets found inside this backup file.');
      }

      // If this is a single-exam marks backup, route directly to that exam
      if (payload.type === 'exam-marks-backup' && payload.examId) {
        const res = await restoreExamMarksJson(payload.examId, rawPayload);
        return {
          examsRestored: 1,
          sheetsRestored: res.sheetsRestored,
          entriesRestored: res.entriesRestored,
        };
      }

      const examIdsInBackup = new Set<string>();
      for (const sheet of sourceSheets) {
        if (sheet?.examId) examIdsInBackup.add(sheet.examId);
      }

      let examsRestored = 0;
      let sheetsRestored = 0;
      let entriesRestored = 0;

      for (const exam of examinations) {
        if (!examIdsInBackup.has(exam.id)) continue;
        try {
          const res = await restoreExamMarksJson(exam.id, rawPayload);
          if (res.sheetsRestored > 0) {
            examsRestored++;
            sheetsRestored += res.sheetsRestored;
            entriesRestored += res.entriesRestored;
          }
        } catch {
          // Skip exams whose subjects/students did not match
        }
      }

      if (sheetsRestored === 0) {
        throw new Error(
          'No mark sheets in this backup matched any existing examination in this workspace.'
        );
      }

      return { examsRestored, sheetsRestored, entriesRestored };
    },
    [examinations, restoreExamMarksJson]
  );

  // --- Optional Starter Data / 500-Student Stress Test Seeder (triggered manually by Admin) ---
  const seedStarterSchoolData = useCallback(
    async (studentCountPerSection = 12) => {
      if (!user || !workspaceOwnerId) return;
      const firstNames = [
        'Muhammad Ali', 'Ahmed Hassan', 'Bilal Raza', 'Usman Tariq', 'Hamza Khalid',
        'Zain Abbas', 'Danish Iqbal', 'Saad Mahmood', 'Fahad Nawaz', 'Ahsan Javed',
        'Talha Farooq', 'Umer Shahzad', 'Awais Qadir', 'Salman Ashraf', 'Huzaifa Naeem',
        'Asadullah Khan', 'Waqas Ahmad', 'Kamran Latif', 'Arslan Yousaf', 'Noman Sadiq',
      ];
      const fatherNames = [
        'Muhammad Akram', 'Ghulam Mustafa', 'Raza Hussain', 'Tariq Mehmood', 'Khalid Pervaiz',
        'Abbas Ali', 'Muhammad Iqbal', 'Mahmood ul Hassan', 'Nawaz Sharif', 'Javed Akhtar',
        'Farooq Ahmed', 'Shahzad Anwar', 'Abdul Qadir', 'Ashraf Ali', 'Naeem Akhtar',
        'Zafarullah Khan', 'Shabbir Ahmad', 'Abdul Latif', 'Muhammad Yousaf', 'Sadiq Hussain',
      ];

      // 1. Create Class 6 and Class 7 with distinct subjects
      const cls6Id = generateSafeId('cls6');
      const cls7Id = generateSafeId('cls7');

      const clsBatch = writeBatch(db);
      clsBatch.set(doc(db, 'classes', cls6Id), {
        name: 'Class 6',
        sections: ['A', 'B'],
        academicSession: settings.defaultSession,
        description: 'Middle Section — Grade 6',
        ownerId: workspaceOwnerId,
        memberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      clsBatch.set(doc(db, 'classes', cls7Id), {
        name: 'Class 7',
        sections: ['A', 'B'],
        academicSession: settings.defaultSession,
        description: 'Middle Section — Grade 7',
        ownerId: workspaceOwnerId,
        memberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await clsBatch.commit();

      // 2. Class-wise distinct subjects (single Total Marks per subject)
      const cls6SubDefs = [
        { name: 'English', total: 100 },
        { name: 'Urdu', total: 100 },
        { name: 'Mathematics', total: 100 },
        { name: 'General Science', total: 100 },
        { name: 'Computer Science', total: 50 },
        { name: 'Islamiat', total: 50 },
      ];
      const cls7SubDefs = [
        { name: 'English', total: 100 },
        { name: 'Urdu', total: 100 },
        { name: 'Mathematics', total: 100 },
        { name: 'General Science', total: 100 },
        { name: 'Computer Science', total: 75 },
        { name: 'Islamiat', total: 50 },
        { name: 'History & Geography', total: 80 },
      ];

      const subBatch = writeBatch(db);
      const cls6Subjects: ExamSubjectConfig[] = cls6SubDefs.map((s, idx) => {
        const sid = generateSafeId(`sub6_${idx}`);
        subBatch.set(doc(db, 'subjects', sid), {
          classId: cls6Id,
          name: s.name,
          paper1MaxMarks: s.total,
          paper2MaxMarks: 0,
          orderIndex: idx,
          ownerId: workspaceOwnerId,
          memberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return { subjectId: sid, subjectName: s.name, paper1MaxMarks: s.total, paper2MaxMarks: 0 };
      });

      const cls7Subjects: ExamSubjectConfig[] = cls7SubDefs.map((s, idx) => {
        const sid = generateSafeId(`sub7_${idx}`);
        subBatch.set(doc(db, 'subjects', sid), {
          classId: cls7Id,
          name: s.name,
          paper1MaxMarks: s.total,
          paper2MaxMarks: 0,
          orderIndex: idx,
          ownerId: workspaceOwnerId,
          memberUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return { subjectId: sid, subjectName: s.name, paper1MaxMarks: s.total, paper2MaxMarks: 0 };
      });
      await subBatch.commit();

      // 3. Create Students across Class 6 (A, B) and Class 7 (A, B)
      const createdStudents: { id: string; classId: string; section: string }[] = [];
      const allStudentDocs: {
        id: string;
        data: Record<string, unknown>;
        classId: string;
        section: string;
      }[] = [];

      const combos = [
        { classId: cls6Id, section: 'A', rollStart: 601 },
        { classId: cls6Id, section: 'B', rollStart: 651 },
        { classId: cls7Id, section: 'A', rollStart: 701 },
        { classId: cls7Id, section: 'B', rollStart: 751 },
      ];

      combos.forEach((combo, cIdx) => {
        for (let i = 0; i < studentCountPerSection; i++) {
          const sid = generateSafeId(`st_${cIdx}_${i}`);
          const fname = firstNames[(i + cIdx * 3) % firstNames.length];
          const suffix = i >= firstNames.length ? ` ${Math.floor(i / firstNames.length) + 1}` : '';
          allStudentDocs.push({
            id: sid,
            classId: combo.classId,
            section: combo.section,
            data: {
              rollNumber: String(combo.rollStart + i),
              studentName: `${fname}${suffix}`,
              fatherName: fatherNames[(i + cIdx * 5) % fatherNames.length],
              classId: combo.classId,
              section: combo.section,
              admissionNumber: `GHS-${combo.rollStart + i}`,
              ownerId: workspaceOwnerId,
              memberUids,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
          createdStudents.push({ id: sid, classId: combo.classId, section: combo.section });
        }
      });

      const CHUNK = 400;
      for (let i = 0; i < allStudentDocs.length; i += CHUNK) {
        const b = writeBatch(db);
        allStudentDocs.slice(i, i + CHUNK).forEach((s) => b.set(doc(db, 'students', s.id), s.data));
        await b.commit();
      }

      // 4. Create Class Assessments for Class 7 Section A and Class 6 Section A
      const exam7Id = generateSafeId('exm7');
      const exam6Id = generateSafeId('exm6');
      const examBatch = writeBatch(db);
      examBatch.set(doc(db, 'examinations', exam7Id), {
        name: 'Class 7 Assessment',
        paper1Name: 'Marks',
        paper2Name: 'Marks',
        classId: cls7Id,
        section: 'A',
        examDate: '2026-11-15',
        session: settings.defaultSession,
        subjects: cls7Subjects,
        status: 'active',
        ownerId: workspaceOwnerId,
        memberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      examBatch.set(doc(db, 'examinations', exam6Id), {
        name: 'Class 6 Assessment',
        paper1Name: 'Marks',
        paper2Name: 'Marks',
        classId: cls6Id,
        section: 'A',
        examDate: '2026-11-15',
        session: settings.defaultSession,
        subjects: cls6Subjects,
        status: 'active',
        ownerId: workspaceOwnerId,
        memberUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await examBatch.commit();

      // 5. Populate realistic marks for Class 7A & Class 6A
      const populateExamMarks = async (
        examId: string,
        classId: string,
        section: string,
        subs: ExamSubjectConfig[]
      ) => {
        const secStudents = createdStudents.filter((s) => s.classId === classId && s.section === section);
        const mBatch = writeBatch(db);
        subs.forEach((sub, sIdx) => {
          const max = sub.paper1MaxMarks + sub.paper2MaxMarks;
          if (max <= 0) return;
          const entries: Record<string, MarkEntry> = {};
          let enteredCount = 0;
          let absentCount = 0;
          secStudents.forEach((st, idx) => {
            if (idx === secStudents.length - 1 && secStudents.length >= 6) {
              entries[st.id] = { obtained: null, absent: true };
              enteredCount++;
              absentCount++;
            } else {
              const seedFactor = idx === 1 ? 0.88 : idx === 2 ? 0.88 : 0.48 + ((idx * 17 + sIdx * 11) % 46) / 100;
              const val = Math.min(max, Math.max(Math.round(max * 0.35), Math.round(max * seedFactor)));
              entries[st.id] = { obtained: val, absent: false };
              enteredCount++;
            }
          });
          const sheetId = buildMarkSheetId(examId, sub.subjectId, 1);
          mBatch.set(doc(db, 'markSheets', sheetId), {
            examId,
            classId,
            section,
            subjectId: sub.subjectId,
            paper: 1,
            totalMarks: max,
            entries,
            enteredCount,
            absentCount,
            updatedByUid: user.uid,
            ownerId: workspaceOwnerId,
            memberUids,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        await mBatch.commit();
      };

      await populateExamMarks(exam7Id, cls7Id, 'A', cls7Subjects);
      await populateExamMarks(exam6Id, cls6Id, 'A', cls6Subjects);
    },
    [user, workspaceOwnerId, memberUids, settings.defaultSession]
  );

  const refreshSiteUserStats = useCallback(async () => {
    if (!user) return;
    setSiteUsersLoading(true);
    try {
      if (isBootstrappedAdmin) {
        const updated = await reconcileSiteUserStatsAsAdmin();
        if (updated) setSiteUserStats(updated);
      } else {
        const snap = await getDoc(doc(db, 'siteStats', 'users'));
        if (snap.exists()) {
          setSiteUserStats(snap.data() as SiteUserStats);
        }
      }
    } finally {
      setSiteUsersLoading(false);
    }
  }, [user, isBootstrappedAdmin, reconcileSiteUserStatsAsAdmin]);

  const value = useMemo<SchoolContextValue>(
    () => ({
      user,
      authReady,
      dataLoading,
      isAdmin,
      workspaceOwnerId,
      availableWorkspaces,
      switchWorkspace,
      signInWithGoogle,
      signOutUser,
      settings,
      classes,
      students,
      subjects,
      examinations,
      markSheets,
      siteUserStats,
      siteUsersLoading,
      refreshSiteUserStats,
      toast,
      showToast,
      addClass,
      updateClass,
      deleteClass,
      addStudent,
      bulkAddStudents,
      updateStudent,
      updateStudentPhoto,
      bulkAssignStudentsSection,
      deleteStudent,
      bulkDeleteStudents,
      addSubject,
      updateSubject,
      deleteSubject,
      addExamination,
      updateExamination,
      deleteExamination,
      saveMarkSheet,
      deleteMarkSheet,
      updatePaperTotalMarks,
      deletePaperTest,
      updateSettings,
      addAuthorizedTeacher,
      removeAuthorizedTeacher,
      exportBackupJson,
      restoreBackupJson,
      exportExamMarksJson,
      restoreExamMarksJson,
      exportAllMarksBackupJson,
      restoreAllMarksJson,
      seedStarterSchoolData,
    }),
    [
      user,
      authReady,
      dataLoading,
      isAdmin,
      workspaceOwnerId,
      availableWorkspaces,
      switchWorkspace,
      signInWithGoogle,
      signOutUser,
      settings,
      classes,
      students,
      subjects,
      examinations,
      markSheets,
      siteUserStats,
      siteUsersLoading,
      refreshSiteUserStats,
      toast,
      showToast,
      addClass,
      updateClass,
      deleteClass,
      addStudent,
      bulkAddStudents,
      updateStudent,
      updateStudentPhoto,
      bulkAssignStudentsSection,
      deleteStudent,
      bulkDeleteStudents,
      addSubject,
      updateSubject,
      deleteSubject,
      addExamination,
      updateExamination,
      deleteExamination,
      saveMarkSheet,
      deleteMarkSheet,
      updatePaperTotalMarks,
      deletePaperTest,
      updateSettings,
      addAuthorizedTeacher,
      removeAuthorizedTeacher,
      exportBackupJson,
      restoreBackupJson,
      exportExamMarksJson,
      restoreExamMarksJson,
      exportAllMarksBackupJson,
      restoreAllMarksJson,
      seedStarterSchoolData,
    ]
  );

  return <SchoolContext.Provider value={value}>{children}</SchoolContext.Provider>;
};

export function useSchool() {
  const ctx = useContext(SchoolContext);
  if (!ctx) throw new Error('useSchool must be used inside SchoolProvider');
  return ctx;
}
