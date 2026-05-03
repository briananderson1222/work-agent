/**
 * @vitest-environment jsdom
 */

import type { ProposedChange } from '@stallion-ai/contracts/proposed-change';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { NavigationProvider } from '../contexts/NavigationContext';

const approve = vi.fn();
const reject = vi.fn();
const bulkApprove = vi.fn();
const bulkReject = vi.fn();
let changes: ProposedChange[] = [];

vi.mock('@stallion-ai/sdk', () => ({
  Button: ({ children, ...props }: any) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  LoadingState: ({ message }: { message: string }) => <div>{message}</div>,
  useApproveProposedChangeMutation: () => ({
    isPending: false,
    mutate: approve,
  }),
  useBulkApproveProposedChangesMutation: () => ({
    isPending: false,
    mutate: bulkApprove,
  }),
  useBulkRejectProposedChangesMutation: () => ({
    isPending: false,
    mutate: bulkReject,
  }),
  useProposedChangesQuery: () => ({
    data: changes,
    isLoading: false,
  }),
  useRejectProposedChangeMutation: () => ({
    isPending: false,
    mutate: reject,
  }),
}));

import { ReviewQueueView } from '../views/ReviewQueueView';

function makeChange(overrides: Partial<ProposedChange> = {}): ProposedChange {
  const now = new Date().toISOString();
  return {
    id: 'change-1',
    sessionId: 'session-1',
    projectId: 'project-a',
    path: 'src/index.ts',
    changeType: 'modify',
    contentKind: 'code',
    baseSnapshot: { content: 'const value = 1;' },
    proposedSnapshot: { content: 'const value = 2;' },
    createdAt: now,
    updatedAt: now,
    sourceRuntime: 'codex',
    status: 'pending',
    decisions: [],
    ...overrides,
  };
}

describe('ReviewQueueView', () => {
  beforeEach(() => {
    approve.mockReset();
    reject.mockReset();
    bulkApprove.mockReset();
    bulkReject.mockReset();
    changes = [makeChange()];
    vi.stubGlobal('matchMedia', () => ({
      addEventListener: vi.fn(),
      matches: false,
      removeEventListener: vi.fn(),
    }));
  });

  test('renders proposal details and single decision controls', () => {
    render(
      <NavigationProvider>
        <ReviewQueueView />
      </NavigationProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /src\/index\.ts/i }));

    const detail = screen.getByTestId('review-queue-detail');
    expect(within(detail).getByText('const value = 1;')).toBeTruthy();
    expect(within(detail).getByText('const value = 2;')).toBeTruthy();

    fireEvent.click(within(detail).getByRole('button', { name: 'Approve' }));
    expect(approve).toHaveBeenCalledWith({
      id: 'change-1',
      decision: { reason: 'Approved from review queue' },
    });
  });

  test('confirms bulk rejection for pending changes', () => {
    changes = [
      makeChange({ id: 'change-1' }),
      makeChange({ id: 'change-2', path: 'README.md' }),
    ];

    render(
      <NavigationProvider>
        <ReviewQueueView />
      </NavigationProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reject All' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject All' }));

    expect(bulkReject).toHaveBeenCalledWith({
      ids: ['change-1', 'change-2'],
      reason: 'Bulk rejected from review queue',
    });
  });
});
