export type DockSnapResult =
  | { type: 'collapse' }
  | { type: 'height'; height: number };

/** Below this drag height the mobile bottom sheet collapses to the peek bar. */
export const DOCK_SNAP_COLLAPSE_THRESHOLD = 140;

/**
 * Mobile bottom-sheet snap points: peek bar (collapse), half screen, or full
 * screen (viewport minus toolbar). Returns the snap nearest to the height the
 * user released the drag at.
 */
export function snapDockHeight(
  value: number,
  viewportHeight: number,
  toolbarHeight: number,
): DockSnapResult {
  if (value < DOCK_SNAP_COLLAPSE_THRESHOLD) return { type: 'collapse' };
  const half = Math.round(viewportHeight * 0.5);
  const full = Math.max(half, viewportHeight - toolbarHeight);
  return {
    type: 'height',
    height: Math.abs(value - half) <= Math.abs(value - full) ? half : full,
  };
}

export interface WorkingDirectoryParts {
  parentPath: string;
  leafName: string;
  hasWorkingDirectory: boolean;
}

export function splitWorkingDirectoryPath(
  workingDirectory: string | null | undefined,
): WorkingDirectoryParts {
  if (!workingDirectory) {
    return {
      parentPath: '',
      leafName: '',
      hasWorkingDirectory: false,
    };
  }

  const parts = workingDirectory.replace(/\/+$/, '').split('/');
  const leafName = parts.pop() || '';
  const parentPath = parts.length ? `${parts.join('/')}/` : '';

  return {
    parentPath,
    leafName,
    hasWorkingDirectory: true,
  };
}
