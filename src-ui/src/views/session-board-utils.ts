import type { SessionBoardItem } from '@stallion-ai/sdk';

export const SESSION_BOARD_STATE_ORDER: SessionBoardItem['lifecycleState'][] = [
  'queued',
  'running',
  'needs_input',
  'review_pending',
  'blocked',
  'failed',
  'completed',
  'canceled',
];

export interface SessionBoardFilters {
  state: string;
  runtimeKind: string;
  agentType: string;
  assignedAgentSlug: string;
}

export function filterSessionBoardItems(
  items: SessionBoardItem[],
  filters: SessionBoardFilters,
): SessionBoardItem[] {
  return items.filter((item) => {
    if (filters.state !== 'all' && item.lifecycleState !== filters.state) {
      return false;
    }
    if (
      filters.runtimeKind !== 'all' &&
      item.runtimeKind !== filters.runtimeKind
    ) {
      return false;
    }
    if (filters.agentType !== 'all' && item.agentType !== filters.agentType) {
      return false;
    }
    if (
      filters.assignedAgentSlug !== 'all' &&
      item.assignedAgentSlug !== filters.assignedAgentSlug
    ) {
      return false;
    }
    return true;
  });
}

export function groupSessionBoardItems(
  items: SessionBoardItem[],
): Record<SessionBoardItem['lifecycleState'], SessionBoardItem[]> {
  const groups = Object.fromEntries(
    SESSION_BOARD_STATE_ORDER.map((state) => [state, []]),
  ) as Record<SessionBoardItem['lifecycleState'], SessionBoardItem[]>;

  for (const item of items) {
    groups[item.lifecycleState].push(item);
  }

  return groups;
}

export function uniqueSorted(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter(Boolean) as string[])].sort((a, b) =>
    a.localeCompare(b),
  );
}

export function sessionStateLabel(
  state: SessionBoardItem['lifecycleState'],
): string {
  return state
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function nextQuickAction(
  item: SessionBoardItem,
): 'resume' | 'retry' | null {
  if (
    item.lifecycleState === 'needs_input' ||
    item.lifecycleState === 'review_pending' ||
    item.lifecycleState === 'blocked'
  ) {
    return 'resume';
  }
  if (item.lifecycleState === 'failed') {
    return 'retry';
  }
  return null;
}
