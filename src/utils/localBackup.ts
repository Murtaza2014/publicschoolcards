import type { BackupPayload } from '../context/SchoolContext';

export type SnapshotReason = 'manual' | 'auto-before-bulk-delete' | 'auto-before-restore';

export interface LocalBackupSnapshot {
  id: string;
  createdAt: string;
  reason: SnapshotReason;
  label: string;
  counts: {
    classes: number;
    subjects: number;
    students: number;
    examinations: number;
    markSheets: number;
  };
  payload: BackupPayload;
}

const STORAGE_PREFIX = 'ghs_backup_snapshots_v1_';
const MAX_SNAPSHOTS = 5;

function getStorageKey(workspaceOwnerId: string): string {
  const safeKey = (workspaceOwnerId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${STORAGE_PREFIX}${safeKey}`;
}

export function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function listLocalBackupSnapshots(workspaceOwnerId: string): LocalBackupSnapshot[] {
  if (typeof window === 'undefined' || !workspaceOwnerId) return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(workspaceOwnerId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalBackupSnapshot =>
        Boolean(item && typeof item === 'object' && item.id && item.payload)
    );
  } catch {
    return [];
  }
}

function stripHeavyMediaForSnapshot(payload: BackupPayload): BackupPayload {
  return {
    ...payload,
    schoolSettings: {
      ...payload.schoolSettings,
      logoUrl:
        payload.schoolSettings.logoUrl && payload.schoolSettings.logoUrl.startsWith('data:')
          ? ''
          : payload.schoolSettings.logoUrl,
    },
    students: (payload.students || []).map(({ photoUrl: _photo, ...rest }) => rest),
  };
}

export function saveLocalBackupSnapshot(
  workspaceOwnerId: string,
  payload: BackupPayload,
  reason: SnapshotReason,
  customLabel?: string
): LocalBackupSnapshot | null {
  if (typeof window === 'undefined' || !workspaceOwnerId) return null;

  const defaultLabel =
    reason === 'auto-before-bulk-delete'
      ? 'Auto Backup (Before Bulk Delete)'
      : reason === 'auto-before-restore'
        ? 'Auto Backup (Before Restore)'
        : 'Manual Recovery Snapshot';

  const buildSnapshot = (snapPayload: BackupPayload): LocalBackupSnapshot => ({
    id: `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    reason,
    label: customLabel || defaultLabel,
    counts: {
      classes: snapPayload.classes?.length || 0,
      subjects: snapPayload.subjects?.length || 0,
      students: snapPayload.students?.length || 0,
      examinations: snapPayload.examinations?.length || 0,
      markSheets: snapPayload.markSheets?.length || 0,
    },
    payload: snapPayload,
  });

  const existing = listLocalBackupSnapshots(workspaceOwnerId);
  const key = getStorageKey(workspaceOwnerId);

  const tryPersist = (list: LocalBackupSnapshot[]): boolean => {
    try {
      window.localStorage.setItem(key, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  };

  // First try full snapshot
  const fullSnap = buildSnapshot(payload);
  const fullList = [fullSnap, ...existing].slice(0, MAX_SNAPSHOTS);
  if (tryPersist(fullList)) return fullSnap;

  // Fallback: strip embedded base64 photos/logos so student/class/marks records still fit comfortably
  const leanSnap = buildSnapshot(stripHeavyMediaForSnapshot(payload));
  for (let limit = MAX_SNAPSHOTS; limit >= 1; limit--) {
    const leanList = [leanSnap, ...existing.map((s) => ({
      ...s,
      payload: stripHeavyMediaForSnapshot(s.payload),
    }))].slice(0, limit);
    if (tryPersist(leanList)) return leanSnap;
  }

  return null;
}

export function deleteLocalBackupSnapshot(
  workspaceOwnerId: string,
  snapshotId: string
): LocalBackupSnapshot[] {
  if (typeof window === 'undefined' || !workspaceOwnerId) return [];
  const next = listLocalBackupSnapshots(workspaceOwnerId).filter((s) => s.id !== snapshotId);
  try {
    window.localStorage.setItem(getStorageKey(workspaceOwnerId), JSON.stringify(next));
  } catch {
    // Ignore storage write error
  }
  return next;
}
