import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Edit3, Plus, Trash2, X } from 'lucide-react';
import { SubjectPerformanceChart } from '../components/SubjectPerformanceChart';
import { useSchool } from '../context/SchoolContext';
import { type NavTab, type Subject } from '../types/school';

interface Props {
  initialClassId?: string;
  initialExamId?: string;
  highlightedSubjectId?: string;
  focusNonce?: number;
  onExamChange?: (examId: string) => void;
  onNavigate?: (tab: NavTab) => void;
}

export const SubjectsView: React.FC<Props> = ({
  initialClassId,
  initialExamId,
  highlightedSubjectId,
  focusNonce,
  onExamChange,
  onNavigate,
}) => {
  const {
    classes,
    subjects,
    examinations,
    markSheets,
    students,
    settings,
    isAdmin,
    addSubject,
    updateSubject,
    deleteSubject,
    showToast,
  } = useSchool();

  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId || '');
  const [selectedExamId, setSelectedExamId] = useState<string>(initialExamId || '');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Subject | null>(null);
  const [name, setName] = useState('');
  const [totalMaxMarks, setTotalMaxMarks] = useState('100');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (initialExamId) {
      setSelectedExamId(initialExamId);
    }
  }, [initialExamId, focusNonce]);

  const handleSelectExamId = (examId: string) => {
    setSelectedExamId(examId);
    onExamChange?.(examId);
  };

  useEffect(() => {
    if (initialClassId && classes.some((c) => c.id === initialClassId)) {
      setSelectedClassId(initialClassId);
    } else if (!selectedClassId && classes.length > 0) {
      setSelectedClassId(classes[0].id);
    }
  }, [initialClassId, classes, selectedClassId, focusNonce]);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || null,
    [classes, selectedClassId]
  );

  // Strictly filtered to the selected class ONLY — never shared across classes
  const classSubjects = useMemo(
    () =>
      subjects
        .filter((s) => s.classId === selectedClassId)
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    [subjects, selectedClassId]
  );

  const totalCombinedMarks = useMemo(
    () => classSubjects.reduce((acc, s) => acc + s.paper1MaxMarks + s.paper2MaxMarks, 0),
    [classSubjects]
  );

  const openAdd = () => {
    setEditing(null);
    setName('');
    setTotalMaxMarks('100');
    setShowModal(true);
  };

  const openEdit = (sub: Subject) => {
    setEditing(sub);
    setName(sub.name);
    setTotalMaxMarks(String((Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0)));
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId) return;
    const total = Number(totalMaxMarks) || 0;
    if (!name.trim()) {
      showToast('Enter a subject name.', 'error');
      return;
    }
    if (total <= 0 || total > 500) {
      showToast('Total marks must be between 1 and 500.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateSubject(editing.id, {
          name: name.trim(),
          paper1MaxMarks: total,
          paper2MaxMarks: 0,
        });
        showToast(`Updated ${name.trim()} (${total} marks)`);
      } else {
        await addSubject({
          classId: selectedClassId,
          name: name.trim(),
          paper1MaxMarks: total,
          paper2MaxMarks: 0,
        });
        showToast(`Added ${name.trim()} to ${activeClass?.name || 'class'}`);
      }
      setShowModal(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save subject', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteSubject(id);
      setConfirmDeleteId(null);
      showToast('Subject removed from class');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete subject', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Class-Wise Subject Management
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Define subjects independently for each class with total marks. Subjects added to one class never appear in another.
          </p>
        </div>
        {isAdmin && activeClass && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={openAdd}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Subject
            </button>
          </div>
        )}
      </div>

      {classes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
          <p className="text-base font-bold text-slate-900">Create a class first</p>
          <p className="text-sm text-slate-600 mt-1">
            Add classes in the Classes menu before configuring class-wise subjects.
          </p>
        </div>
      ) : (
        <>
          {/* Class Selector Segmented Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3 flex items-center gap-2 overflow-x-auto">
            {classes.map((cls) => {
              const count = subjects.filter((s) => s.classId === cls.id).length;
              const active = cls.id === selectedClassId;
              return (
                <button
                  key={cls.id}
                  onClick={() => setSelectedClassId(cls.id)}
                  className={`px-4 py-2.5 min-h-[44px] rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#0F5132] text-white'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {cls.name} ({count})
                </button>
              );
            })}
          </div>

          {/* Subjects Table for Selected Class */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {activeClass?.name} Subjects
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Isolated to {activeClass?.name} only · Class grand total:{' '}
                  <strong className="font-mono-num text-slate-900">{totalCombinedMarks} marks</strong>
                </p>
              </div>
              <span className="text-xs font-mono-num text-slate-600">
                {classSubjects.length} subject{classSubjects.length === 1 ? '' : 's'}
              </span>
            </div>

            {classSubjects.length === 0 ? (
              <div className="p-10 text-center">
                <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-900">
                  No subjects added to {activeClass?.name} yet
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  Add subjects with total marks (e.g., English 100 marks).
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 w-14">Sr.</th>
                      <th className="py-3 px-4">Subject Name</th>
                      <th className="py-3 px-4 text-right">Total Marks</th>
                      {isAdmin && <th className="py-3 px-4 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {classSubjects.map((sub, idx) => {
                      const isHighlighted = highlightedSubjectId === sub.id;
                      const subTotal =
                        (Number(sub.paper1MaxMarks) || 0) + (Number(sub.paper2MaxMarks) || 0);
                      return (
                        <tr
                          key={sub.id}
                          className={
                            isHighlighted
                              ? 'bg-emerald-50/90 ring-1 ring-inset ring-[#0F5132]/30'
                              : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="py-3.5 px-4 font-mono-num text-slate-500">{idx + 1}</td>
                          <td className="py-3.5 px-4 font-semibold text-slate-900">
                            {sub.name}
                            {isHighlighted && (
                              <span className="ml-2 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#0F5132] text-white">
                                Selected
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num font-bold text-[#0F5132]">
                            {subTotal}
                          </td>
                          {isAdmin && (
                            <td className="py-3.5 px-4 text-right">
                              {confirmDeleteId === sub.id ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 text-slate-700 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    onClick={() => handleDelete(sub.id)}
                                    className="px-2.5 py-1 text-xs rounded-lg bg-red-600 text-white font-medium cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    onClick={() => openEdit(sub)}
                                    className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
                                    title="Edit subject"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => setConfirmDeleteId(sub.id)}
                                    className="p-2 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                                    title="Delete subject"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                      <td colSpan={2} className="py-3 px-4 text-xs">
                        Class Grand Total ({classSubjects.length} Subjects)
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-sm text-[#0F5132]">
                        {totalCombinedMarks}
                      </td>
                      {isAdmin && <td />}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {activeClass && (
            <SubjectPerformanceChart
              classId={activeClass.id}
              className={activeClass.name}
              examinations={examinations}
              markSheets={markSheets}
              students={students}
              gradingScale={settings.gradingScale}
              passPercentage={settings.passPercentage}
              selectedExamId={selectedExamId}
              onSelectExamId={handleSelectExamId}
              highlightedSubjectId={highlightedSubjectId}
              onNavigate={onNavigate}
            />
          )}
        </>
      )}

      {/* Add / Edit Subject Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {editing ? 'Edit Subject' : `Add Subject to ${activeClass?.name}`}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically available in Marks Entry, Award Lists, and Result Cards.
                </p>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Subject Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., English, Mathematics, Islamiat"
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Total Marks *
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  required
                  value={totalMaxMarks}
                  onChange={(e) => setTotalMaxMarks(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono-num"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl border border-slate-300 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F5132] text-white text-sm font-medium hover:bg-[#0c4228] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editing ? 'Update Subject' : 'Add Subject'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
