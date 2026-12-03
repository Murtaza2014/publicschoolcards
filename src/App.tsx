import React, { useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  FilePenLine,
  FileSpreadsheet,
  FolderKanban,
  GraduationCap,
  IdCard,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  MoreVertical,
  NotebookText,
  PenLine,
  ScanLine,
  ScrollText,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SchoolProvider, useSchool } from './context/SchoolContext';
import { AUTHOR_CREDIT, DEFAULT_LOGO_URL, DEFAULT_SCHOOL_NAME, type NavTab } from './types/school';
import { downloadJsonFile, saveLocalBackupSnapshot } from './utils/localBackup';
import { AwardListEmptyView } from './views/AwardListEmptyView';
import { AwardListView } from './views/AwardListView';
import { ClassesView } from './views/ClassesView';
import { DashboardView } from './views/DashboardView';
import { GazetteView } from './views/GazetteView';
import { MarkingByScanView } from './views/MarkingByScanView';
import { MarksByAwardListView } from './views/MarksByAwardListView';
import { MarksEntryView } from './views/MarksEntryView';
import { PerformanceCertificatesView } from './views/PerformanceCertificatesView';
import { ResultCardsView } from './views/ResultCardsView';
import { SchoolResultView } from './views/SchoolResultView';
import { SettingsView } from './views/SettingsView';
import { SiteUsersReportView } from './views/SiteUsersReportView';
import { StudentsView } from './views/StudentsView';
import { SubjectsView } from './views/SubjectsView';

type NavGroupId = 'records' | 'assessment' | 'reports' | 'admin';

interface NavItem {
  id: NavTab;
  groupId: NavGroupId;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  id: NavGroupId;
  label: string;
  summary: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'records',
    label: 'School & Records',
    summary: 'Dashboard, classes, students & subjects',
    icon: FolderKanban,
  },
  {
    id: 'assessment',
    label: 'Marks & Scanning',
    summary: 'Manual entry, award sheets & OCR scan',
    icon: PenLine,
  },
  {
    id: 'reports',
    label: 'Results & Reports',
    summary: 'Award lists, result cards, certificates & gazette',
    icon: FileSpreadsheet,
  },
  {
    id: 'admin',
    label: 'Administration',
    summary: 'School profile, signatures & backups',
    icon: Settings,
  },
];

const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    groupId: 'records',
    label: 'Dashboard',
    shortLabel: 'Home',
    description: 'School overview and pass statistics',
    icon: LayoutDashboard,
  },
  {
    id: 'classes',
    groupId: 'records',
    label: 'Classes',
    shortLabel: 'Classes',
    description: 'Classes, sections & assessment structure',
    icon: GraduationCap,
  },
  {
    id: 'students',
    groupId: 'records',
    label: 'Students',
    shortLabel: 'Students',
    description: 'Student profiles, roll numbers & photos',
    icon: Users,
  },
  {
    id: 'subjects',
    groupId: 'records',
    label: 'Subjects',
    shortLabel: 'Subjects',
    description: 'Class-wise subjects and max marks',
    icon: BookOpen,
  },
  {
    id: 'marks',
    groupId: 'assessment',
    label: 'Marks Entry',
    shortLabel: 'Marks',
    description: 'Enter subject marks student by student',
    icon: PenLine,
  },
  {
    id: 'marks-by-award-list',
    groupId: 'assessment',
    label: 'Marks by Award List',
    shortLabel: 'Award Marks',
    description: 'Fast batch entry on class award sheet',
    icon: FilePenLine,
  },
  {
    id: 'marking-by-scan',
    groupId: 'assessment',
    label: 'Marking by Scan Upload',
    shortLabel: 'Scan Marks',
    description: 'Scan printed sheets to auto-fill marks',
    icon: ScanLine,
  },
  {
    id: 'award-list',
    groupId: 'reports',
    label: 'Award Lists',
    shortLabel: 'Awards',
    description: 'Subject and consolidated mark sheets',
    icon: FileSpreadsheet,
  },
  {
    id: 'award-list-empty',
    groupId: 'reports',
    label: 'Award List Empty',
    shortLabel: 'Empty List',
    description: 'Blank printable sheets for invigilators',
    icon: NotebookText,
  },
  {
    id: 'school-result',
    groupId: 'reports',
    label: 'School-Wide Result',
    shortLabel: 'School',
    description: 'All-classes pass & grade summary',
    icon: Building2,
  },
  {
    id: 'result-cards',
    groupId: 'reports',
    label: 'Student Result Card',
    shortLabel: 'Cards',
    description: 'Two-per-A4 printable result cards',
    icon: IdCard,
  },
  {
    id: 'certificates',
    groupId: 'reports',
    label: 'Performance Certificates',
    shortLabel: 'Certificates',
    description: 'Position holder merit certificates',
    icon: Award,
  },
  {
    id: 'gazette',
    groupId: 'reports',
    label: 'Gazette',
    shortLabel: 'Gazette',
    description: 'Official school result register',
    icon: ScrollText,
  },
  {
    id: 'site-users',
    groupId: 'reports',
    label: 'Site Users Report',
    shortLabel: 'Users',
    description: 'Total registered & active site users',
    icon: BarChart3,
  },
  {
    id: 'settings',
    groupId: 'admin',
    label: 'Settings',
    shortLabel: 'Settings',
    description: 'School crest, signatures & cloud backup',
    icon: Settings,
  },
];

const MOBILE_PRIMARY_TABS: NavTab[] = ['dashboard', 'students', 'marks', 'award-list'];

const AppShell: React.FC = () => {
  const {
    user,
    authReady,
    dataLoading,
    isAdmin,
    workspaceOwnerId,
    settings,
    signInWithGoogle,
    signOutUser,
    exportBackupJson,
    showToast,
    toast,
  } = useSchool();

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [expandedGroup, setExpandedGroup] = useState<NavGroupId | null>(null);
  const [menuSearch, setMenuSearch] = useState('');

  // Cross-module deep-link context
  const [focusedClassId, setFocusedClassId] = useState<string | undefined>(undefined);
  const [focusedSection, setFocusedSection] = useState<string | undefined>(undefined);
  const [focusedSearch, setFocusedSearch] = useState<string | undefined>(undefined);
  const [focusedExamId, setFocusedExamId] = useState<string | undefined>(undefined);
  const [focusedSubjectId, setFocusedSubjectId] = useState<string | undefined>(undefined);
  const [focusedStudentId, setFocusedStudentId] = useState<string | undefined>(undefined);
  const [focusNonce, setFocusNonce] = useState(0);

  const openMobileMenu = () => {
    setExpandedGroup(null);
    setMenuSearch('');
    setMobileMenuOpen(true);
  };

  const closeMobileMenu = () => {
    setMobileMenuOpen(false);
    setMenuSearch('');
  };

  const navigate = (tab: NavTab) => {
    setActiveTab(tab);
    closeMobileMenu();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const filteredMenuItems = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    if (!q) return [];
    return NAV_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
    );
  }, [menuSearch]);

  const handleQuickBackup = () => {
    const payload = exportBackupJson();
    downloadJsonFile(`GHS_School_Backup_${new Date().toISOString().slice(0, 10)}.json`, payload);
    saveLocalBackupSnapshot(workspaceOwnerId, payload, 'manual');
    showToast('Complete school & marks backup downloaded (.json).');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <Loader2 className="w-7 h-7 text-[#0F5132] animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-600">Loading School Examination System...</p>
      </div>
    );
  }

  if (!user) {

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-7 sm:p-8 shadow-sm text-center">
          <div className="w-24 h-24 mx-auto rounded-2xl border border-slate-200 bg-white p-1.5 flex items-center justify-center overflow-hidden">
            <img
              src={DEFAULT_LOGO_URL}
              alt="Government High School Darbar Dhunday Shah Chiniot Crest"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>

          <p className="text-xs font-semibold text-[#0F5132] mt-5">
            {DEFAULT_SCHOOL_NAME}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 mt-1.5 leading-tight">
            School Award List &amp; Result Card Manager
          </h1>
          <p className="text-sm text-slate-600 mt-2.5 leading-relaxed">
            Manage permanent student records, class-wise subjects, automatic award lists, and exact two-per-A4 printable result cards with cloud &amp; offline synchronization.
          </p>

          <div className="mt-6 space-y-3">
            <button
              onClick={signInWithGoogle}
              className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 min-h-[48px] rounded-xl bg-[#0F5132] text-white text-sm font-semibold hover:bg-[#0c4228] transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Sign in with Google
            </button>

            <div className="flex justify-center">
              <PWAInstallButton />
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500 space-y-1">
            <p>Secured with role-based Administrator &amp; Teacher access</p>
            <p>Supports offline marks entry with automatic cloud sync</p>
            <p className="font-medium text-slate-600 pt-1">{AUTHOR_CREDIT}</p>
          </div>
        </div>
      </div>
    );
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const displayUserName =
    user.email?.toLowerCase() === 'murtazaestscience@gmail.com'
      ? 'MurtazaES-03457670878'
      : (user.displayName || user.email || 'School User').replace(
          /MurtazaEST/gi,
          'MurtazaES-03457670878'
        );

  return (
    <div className="print-shell min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar Navigation */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl border border-slate-200 bg-white p-0.5 shrink-0 flex items-center justify-center overflow-hidden">
            <img
              src={settings.logoUrl || DEFAULT_LOGO_URL}
              alt="School Crest"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO_URL;
              }}
            />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 truncate">GHS Result Manager</div>
            <div className="text-[11px] text-slate-500 truncate">Darbar Dhunday Shah</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
          {NAV_GROUPS.map((group) => {
            const groupItems = NAV_ITEMS.filter((item) => item.groupId === group.id);
            return (
              <div key={group.id}>
                <div className="px-3 mb-1 text-[11px] font-semibold text-slate-400">
                  {group.label}
                </div>
                <div className="space-y-0.5">
                  {groupItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => navigate(item.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2 min-h-[40px] rounded-xl text-sm font-medium transition-colors text-left cursor-pointer ${
                          active
                            ? 'bg-[#0F5132] text-white'
                            : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-2">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={handleQuickBackup}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 min-h-[40px] rounded-xl border border-emerald-200 bg-emerald-50/70 text-xs font-semibold text-[#0F5132] hover:bg-emerald-100/70 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Backup Data (.json)
          </button>
          <div className="px-2 py-1">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {user.email?.toLowerCase() === 'murtazaestscience@gmail.com'
                ? 'MurtazaES-03457670878'
                : (user.displayName || user.email || 'School User').replace(
                    /MurtazaEST/gi,
                    'MurtazaES-03457670878'
                  )}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {isAdmin ? 'Administrator' : 'Authorized Teacher'}
            </p>
          </div>
          <button
            onClick={signOutUser}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 min-h-[40px] rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Viewport Area */}
      <div className="print-content-col flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Compact Top Bar */}
        <header className="no-print sticky top-0 z-20 h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden w-8 h-8 rounded-lg border border-slate-200 bg-white p-0.5 shrink-0 flex items-center justify-center overflow-hidden">
              <img
                src={settings.logoUrl || DEFAULT_LOGO_URL}
                alt="School Crest"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = DEFAULT_LOGO_URL;
                }}
              />
            </div>
            <span className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {activeNavMeta.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>
            <button
              onClick={() => navigate('award-list-empty')}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <NotebookText className="w-3.5 h-3.5 text-[#0F5132]" />
              Award List Empty
            </button>
            <button
              onClick={() => navigate('result-cards')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-[#0F5132] text-white text-xs font-semibold hover:bg-[#0c4228] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <IdCard className="w-3.5 h-3.5" />
              Result Cards
            </button>
            <button
              type="button"
              onClick={openMobileMenu}
              className="lg:hidden p-2 -mr-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Open module categories menu"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Active Module Content */}
        <main className="print-main flex-1 px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {dataLoading ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 flex flex-col items-center justify-center">
              <Loader2 className="w-6 h-6 text-[#0F5132] animate-spin mb-2" />
              <p className="text-sm text-slate-600">Syncing school records...</p>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && <DashboardView onNavigate={navigate} />}
              {activeTab === 'classes' && (
                <ClassesView
                  onNavigate={navigate}
                  onSelectClassForStudents={(cid) => {
                    setFocusedClassId(cid);
                    setFocusedSection('all');
                    setFocusedSearch('');
                    setFocusNonce((n) => n + 1);
                    navigate('students');
                  }}
                  onSelectClassForSubjects={(cid) => {
                    setFocusedClassId(cid);
                    setFocusedSubjectId(undefined);
                    setFocusNonce((n) => n + 1);
                    navigate('subjects');
                  }}
                />
              )}
              {activeTab === 'students' && (
                <StudentsView
                  initialClassId={focusedClassId}
                  initialSection={focusedSection}
                  initialSearch={focusedSearch}
                  focusNonce={focusNonce}
                  onOpenStudentResultCard={(eid, sid) => {
                    setFocusedExamId(eid);
                    setFocusedStudentId(sid);
                    navigate('result-cards');
                  }}
                />
              )}
              {activeTab === 'subjects' && (
                <SubjectsView
                  initialClassId={focusedClassId}
                  initialExamId={focusedExamId}
                  highlightedSubjectId={focusedSubjectId}
                  focusNonce={focusNonce}
                  onExamChange={setFocusedExamId}
                  onNavigate={navigate}
                />
              )}
              {activeTab === 'marks' && (
                <MarksEntryView
                  initialExamId={focusedExamId}
                  initialSubjectId={focusedSubjectId}
                  onExamChange={setFocusedExamId}
                  onNavigate={navigate}
                />
              )}
              {activeTab === 'marks-by-award-list' && (
                <MarksByAwardListView
                  initialExamId={focusedExamId}
                  onExamChange={setFocusedExamId}
                  onNavigate={navigate}
                  onOpenClassAwardList={(eid) => {
                    setFocusedExamId(eid);
                    setFocusNonce((n) => n + 1);
                    navigate('award-list');
                  }}
                />
              )}
              {activeTab === 'marking-by-scan' && (
                <MarkingByScanView
                  initialExamId={focusedExamId}
                  onExamChange={setFocusedExamId}
                  onNavigate={navigate}
                  onOpenClassAwardList={(eid) => {
                    setFocusedExamId(eid);
                    setFocusNonce((n) => n + 1);
                    navigate('award-list');
                  }}
                />
              )}
              {activeTab === 'award-list' && (
                <AwardListView
                  initialExamId={focusedExamId}
                  focusNonce={focusNonce}
                  onExamChange={setFocusedExamId}
                />
              )}
              {activeTab === 'award-list-empty' && <AwardListEmptyView onNavigate={navigate} />}
              {activeTab === 'school-result' && <SchoolResultView />}
              {activeTab === 'result-cards' && (
                <ResultCardsView
                  initialExamId={focusedExamId}
                  initialStudentId={focusedStudentId}
                  onExamChange={setFocusedExamId}
                />
              )}
              {activeTab === 'certificates' && (
                <PerformanceCertificatesView
                  initialExamId={focusedExamId}
                  onNavigate={navigate}
                />
              )}
              {activeTab === 'gazette' && (
                <GazetteView
                  onOpenStudentCard={(eid, sid) => {
                    setFocusedExamId(eid);
                    setFocusedStudentId(sid);
                    navigate('result-cards');
                  }}
                  onNavigate={navigate}
                />
              )}
              {activeTab === 'site-users' && <SiteUsersReportView />}
              {activeTab === 'settings' && <SettingsView />}
            </>
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (Android Thumb-Zone) */}
      <nav className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="grid grid-cols-5 h-15">
          {MOBILE_PRIMARY_TABS.map((tabId) => {
            const item = NAV_ITEMS.find((n) => n.id === tabId)!;
            const Icon = item.icon;
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                onClick={() => navigate(tabId)}
                className={`flex flex-col items-center justify-center min-h-[48px] transition-colors cursor-pointer ${
                  active ? 'text-[#0F5132]' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-semibold mt-0.5">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={openMobileMenu}
            className={`flex flex-col items-center justify-center min-h-[48px] transition-colors cursor-pointer ${
              !MOBILE_PRIMARY_TABS.includes(activeTab) ? 'text-[#0F5132]' : 'text-slate-500'
            }`}
            aria-label="More modules"
          >
            <MoreVertical className="w-5 h-5" />
            <span className="text-[10px] font-semibold mt-0.5">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile Categorized Progressive-Disclosure Navigation Sheet */}
      {mobileMenuOpen && (
        <div
          className="no-print lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end"
          onClick={closeMobileMenu}
        >
          <div
            className="w-full bg-white rounded-t-3xl max-h-[85vh] flex flex-col shadow-2xl pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header & Drag Handle */}
            <div className="px-5 pt-3 pb-3.5 border-b border-slate-100 shrink-0">
              <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-3.5" />
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 truncate">School Navigation</h2>
                  <p className="text-xs text-slate-500 truncate">
                    Active: {activeNavMeta.label} · {settings.schoolName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeMobileMenu}
                  className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
                  aria-label="Close navigation menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Quick Module Search */}
              <div className="relative mt-3">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                  placeholder="Find a module (e.g. Gazette, Scan, Cards)..."
                  className="w-full pl-10 pr-9 py-2.5 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F5132]"
                />
                {menuSearch && (
                  <button
                    type="button"
                    onClick={() => setMenuSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Body: Search Results OR Single-Open Category Accordion */}
            <div className="flex-1 overflow-y-auto px-5 py-3">
              {menuSearch.trim() ? (
                filteredMenuItems.length > 0 ? (
                  <div className="divide-y divide-slate-100">
                    {filteredMenuItems.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigate(item.id)}
                          className="w-full flex items-center gap-3.5 py-3 min-h-[58px] text-left hover:bg-slate-50/80 rounded-xl px-2 -mx-2 transition-colors cursor-pointer"
                        >
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              active
                                ? 'bg-[#0F5132] text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            <Icon className="w-4.5 h-4.5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-sm font-semibold truncate ${
                                  active ? 'text-[#0F5132]' : 'text-slate-900'
                                }`}
                              >
                                {item.label}
                              </span>
                              {active && (
                                <span className="text-[11px] font-medium text-[#0F5132] shrink-0">
                                  · Current
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 truncate mt-0.5">
                              {item.description}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-10 text-center">
                    <p className="text-sm font-medium text-slate-700">
                      No module matches &ldquo;{menuSearch.trim()}&rdquo;
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Try searching for Students, Marks, Award, Cards, or Gazette.
                    </p>
                  </div>
                )
              ) : (
                <div className="divide-y divide-slate-100">
                  {NAV_GROUPS.map((group) => {
                    const GroupIcon = group.icon;
                    const groupItems = NAV_ITEMS.filter((item) => item.groupId === group.id);
                    const isOpen = expandedGroup === group.id;
                    const hasActiveChild = groupItems.some((item) => item.id === activeTab);

                    return (
                      <div key={group.id} className="py-1.5">
                        <button
                          type="button"
                          onClick={() => setExpandedGroup(isOpen ? null : group.id)}
                          aria-expanded={isOpen}
                          className="w-full flex items-center gap-3.5 py-2.5 px-2 -mx-2 min-h-[58px] rounded-xl text-left hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                              isOpen || hasActiveChild
                                ? 'bg-emerald-50 text-[#0F5132] border border-emerald-200/80'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            <GroupIcon className="w-4.5 h-4.5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-semibold text-slate-900 truncate">
                                {group.label}
                              </span>
                              <span className="text-xs text-slate-400 tabular-nums shrink-0">
                                · {groupItems.length}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 truncate mt-0.5">
                              {group.summary}
                            </p>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
                              isOpen ? 'rotate-180 text-[#0F5132]' : ''
                            }`}
                          />
                        </button>

                        {isOpen && (
                          <div className="mt-1 mb-2 pl-4 border-l border-slate-200 ml-5 space-y-1">
                            {groupItems.map((item) => {
                              const Icon = item.icon;
                              const active = activeTab === item.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => navigate(item.id)}
                                  className={`w-full flex items-center gap-3 px-3 py-2.5 min-h-[50px] rounded-xl text-left transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#0F5132] text-white'
                                      : 'text-slate-800 hover:bg-slate-100'
                                  }`}
                                >
                                  <Icon className="w-4 h-4 shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <div className="text-xs font-semibold truncate">
                                      {item.label}
                                    </div>
                                    <div
                                      className={`text-[11px] truncate ${
                                        active ? 'text-emerald-100' : 'text-slate-500'
                                      }`}
                                    >
                                      {item.description}
                                    </div>
                                  </div>
                                  <ChevronRight
                                    className={`w-4 h-4 shrink-0 ${
                                      active ? 'text-emerald-100' : 'text-slate-400'
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer User & Utility Actions */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {displayUserName}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {isAdmin ? 'Administrator' : 'Authorized Teacher'} · Darbar Dhunday Shah
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleQuickBackup}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl border border-emerald-200 bg-white text-xs font-semibold text-[#0F5132] hover:bg-emerald-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Backup (.json)
                  </button>
                  <button
                    type="button"
                    onClick={signOutUser}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
              <p className="text-[11px] font-medium text-slate-500 text-center">{AUTHOR_CREDIT}</p>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`no-print fixed top-16 right-4 z-50 max-w-sm px-4 py-3 rounded-xl shadow-lg text-xs sm:text-sm font-medium text-white ${
            toast.type === 'error'
              ? 'bg-red-700'
              : toast.type === 'info'
                ? 'bg-slate-800'
                : 'bg-[#0F5132]'
          }`}
        >
          {toast.message}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <SchoolProvider>
        <AppShell />
      </SchoolProvider>
    </ErrorBoundary>
  );
}
