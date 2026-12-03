import React, { useState } from 'react';
import { BookOpen, Edit3, Plus, Trash2, Users, X } from 'lucide-react';
import { useSchool } from '../context/SchoolContext';
import { type NavTab, type SchoolClass } from '../types/school';

interface Props {
  onSelectClassForStudents: (classId: string) => void;
  onSelectClassForSubjects: (classId: string) => void;
  onNavigate: (tab: NavTab) => void;
}

export const ClassesView: React.FC<Props> = ({
  onSelectClassForStudents,
  onSelectClassForSubjects,
}) => {
  const {
    classes,
    students,
    subjects,
    settings,
    isAdmin,
    addClass,
    updateClass,
    deleteClass,
    showToast,
  } = useSchool();

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<SchoolClass | null>(null);
  const [name, setName] = useState('');
  const [sectionsText, setSectionsText] = useState('A, B');
  const [academicSession, setAcademicSession] = useState(settings.defaultSession);
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openNew = () => {
    setEditing(null);
    setName('');
    setSectionsText('A, B');
    setAcademicSession(settings.defaultSession);
    setDescription('');
    setShowForm(true);
  };

  const openEdit = (cls: SchoolClass) => {
    setEditing(cls);
    setName(cls.name);
    setSectionsText(cls.sections.join(', '));
    setAcademicSession(cls.academicSession);
    setDescription(cls.description);
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast('Please enter a class name (e.g., Class 6).', 'error');
      return;
    }
    const sections = sectionsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (sections.length === 0) {
      showToast('Please enter at least one section (e.g., A).', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateClass(editing.id, {
          name: name.trim(),
          sections,
          academicSession: academicSession.trim() || settings.defaultSession,
          description: description.trim(),
        });
        showToast(`Updated ${name.trim()}`);
      } else {
        await addClass({
          name: name.trim(),
          sections,
          academicSession: academicSession.trim() || settings.defaultSession,
          description: description.trim(),
        });
        showToast(`Created ${name.trim()} with sections ${sections.join(', ')}`);
      }
      setShowForm(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save class', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteClass(id);
      setConfirmDeleteId(null);
      showToast('Class deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete class', 'error');
    }
  };

  const handleQuickAddStandard = async () => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      const defaults = ['Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10'];
      let added = 0;
      for (const clsName of defaults) {
        if (!classes.some((c) => c.name.toLowerCase() === clsName.toLowerCase())) {
          await addClass({
            name: clsName,
            sections: ['A', 'B'],
            academicSession: settings.defaultSession,
            description: `Government High School — ${clsName}`,
          });
          added++;
        }
      }
      showToast(added > 0 ? `Added ${added} standard classes (Classes 6–10).` : 'Standard classes already exist.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Class Management</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Create classes, manage multiple sections, and jump directly to students or class-wise subjects.
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2.5">
            {classes.length === 0 && (
              <button
                onClick={handleQuickAddStandard}
                disabled={saving}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Quick-Add Classes 6–10
              </button>
            )}
            <button
              onClick={openNew}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Class
            </button>
          </div>
        )}
      </div>

      {/* Add / Edit Class Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? `Edit ${editing.name}` : 'Add New Class'}
              </h2>
              <button
                onClick={() => setShowForm(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Class Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Class 6, Class 7, Class 9 Science"
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Sections (comma separated) *
                </label>
                <input
                  type="text"
                  required
                  value={sectionsText}
                  onChange={(e) => setSectionsText(e.target.value)}
                  placeholder="e.g., A, B, C or Iqbal, Jinnah"
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                />
                <p className="text-xs text-slate-500 mt-1">
                  Enter multiple section names separated by commas.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Academic Session *
                  </label>
                  <input
                    type="text"
                    required
                    value={academicSession}
                    onChange={(e) => setAcademicSession(e.target.value)}
                    placeholder="2026-2027"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Notes (optional)
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Middle / Secondary Wing"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30 focus:border-[#0F5132]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editing ? 'Update Class' : 'Create Class'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Classes List */}
      {classes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <p className="text-base font-bold text-slate-900">No classes created yet</p>
          <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
            Start by adding your school classes (Class 6, 7, 8, 9, 10) and their sections. Once added, you can bulk-import students and assign class-wise subjects.
          </p>
          {isAdmin && (
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                onClick={openNew}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] cursor-pointer"
              >
                Create First Class
              </button>
              <button
                onClick={handleQuickAddStandard}
                className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-slate-800 text-sm font-medium hover:bg-slate-50 cursor-pointer"
              >
                Quick-Add Classes 6–10
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {classes.map((cls) => {
            const classStudents = students.filter((s) => s.classId === cls.id);
            const classSubjects = subjects.filter((s) => s.classId === cls.id);
            return (
              <div
                key={cls.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500">Session {cls.academicSession}</p>
                      <h3 className="text-lg font-bold text-slate-900 mt-0.5">{cls.name}</h3>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => openEdit(cls)}
                          className="p-2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                          title="Edit class"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(cls.id)}
                          className="p-2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                          title="Delete class"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {cls.description && (
                    <p className="text-xs text-slate-600 mt-1">{cls.description}</p>
                  )}

                  {/* Section Breakdown */}
                  <div className="mt-4 pt-4 border-t border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500">Registered Students</span>
                      <span className="font-mono-num font-bold text-slate-900">
                        {classStudents.length}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500">Assigned Subjects</span>
                      <span className="font-mono-num font-bold text-slate-900">
                        {classSubjects.length}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 pt-1">
                      <span className="text-slate-500">Sections: </span>
                      {cls.sections.map((sec, idx) => {
                        const secCount = classStudents.filter((s) => s.section === sec).length;
                        return (
                          <span key={sec} className="font-mono-num">
                            {idx > 0 ? ' · ' : ''}
                            {sec} ({secCount})
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Confirm Delete Inline */}
                {confirmDeleteId === cls.id ? (
                  <div className="mt-4 pt-3 border-t border-red-200 flex items-center justify-between gap-2">
                    <span className="text-xs text-red-700 font-medium">Delete this class?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 text-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleDelete(cls.id)}
                        className="px-2.5 py-1.5 text-xs rounded-lg bg-red-600 text-white font-medium cursor-pointer"
                      >
                        Confirm
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 gap-2">
                    <button
                      onClick={() => onSelectClassForStudents(cls.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 text-xs font-medium text-slate-800 transition-colors cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Students
                    </button>
                    <button
                      onClick={() => onSelectClassForSubjects(cls.id)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 text-xs font-medium text-slate-800 transition-colors cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Subjects
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
