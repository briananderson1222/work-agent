import type { ProposedChange } from '@stallion-ai/contracts/proposed-change';
import {
  useApproveProposedChangeMutation,
  useBulkApproveProposedChangesMutation,
  useBulkRejectProposedChangesMutation,
  useProposedChangesQuery,
  useRejectProposedChangeMutation,
} from '@stallion-ai/sdk';
import { useMemo, useState } from 'react';
import { Button } from '../components/Button';
import { ConfirmModal } from '../components/ConfirmModal';
import { SplitPaneLayout } from '../components/SplitPaneLayout';
import './ReviewQueueView.css';
import './page-layout.css';

type BulkAction = 'approve' | 'reject' | null;

export function ReviewQueueView() {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bulkAction, setBulkAction] = useState<BulkAction>(null);
  const { data: changes = [], isLoading } = useProposedChangesQuery({
    status: ['pending'],
  });
  const approveMutation = useApproveProposedChangeMutation();
  const rejectMutation = useRejectProposedChangeMutation();
  const bulkApproveMutation = useBulkApproveProposedChangesMutation();
  const bulkRejectMutation = useBulkRejectProposedChangesMutation();

  const filteredChanges = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return changes;
    return changes.filter((change) =>
      [change.path, change.projectId, change.sessionId, change.sourceRuntime]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
  }, [changes, search]);

  const selectedChange =
    filteredChanges.find((change) => change.id === selectedId) ?? null;
  const pendingIds = changes.map((change) => change.id);
  const bulkPending =
    bulkApproveMutation.isPending || bulkRejectMutation.isPending;

  function decide(change: ProposedChange, decision: 'approve' | 'reject') {
    const reason = `${decision === 'approve' ? 'Approved' : 'Rejected'} from review queue`;
    if (decision === 'approve') {
      approveMutation.mutate({ id: change.id, decision: { reason } });
    } else {
      rejectMutation.mutate({ id: change.id, decision: { reason } });
    }
  }

  function confirmBulk() {
    if (!bulkAction || pendingIds.length === 0) return;
    const input = {
      ids: pendingIds,
      reason: `${bulkAction === 'approve' ? 'Bulk approved' : 'Bulk rejected'} from review queue`,
    };
    if (bulkAction === 'approve') {
      bulkApproveMutation.mutate(input);
    } else {
      bulkRejectMutation.mutate(input);
    }
    setBulkAction(null);
    setSelectedId(null);
  }

  return (
    <div className="page page--full">
      <SplitPaneLayout
        label="review queue"
        title="Review Queue"
        subtitle="Pending AI-proposed changes awaiting a human decision"
        items={filteredChanges.map((change) => ({
          id: change.id,
          name: change.path,
          subtitle: `${change.projectId} | ${change.sourceRuntime} | ${change.contentKind}`,
          section: change.projectId,
        }))}
        loading={isLoading}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onDeselect={() => setSelectedId(null)}
        onSearch={setSearch}
        searchPlaceholder="Search proposed changes..."
        listEmptyTitle="No pending changes"
        listEmptyDescription="When an agent wants to make a change that needs your approval, it shows up here."
        emptyIcon="R"
        emptyTitle="Select a change"
        emptyDescription="Review the before and after snapshots, then approve or reject."
        sidebarActions={
          pendingIds.length > 0 ? (
            <div className="review-queue__bulk-actions">
              <Button
                size="sm"
                variant="secondary"
                disabled={bulkPending}
                onClick={() => setBulkAction('approve')}
              >
                Approve All
              </Button>
              <Button
                size="sm"
                variant="danger-outline"
                disabled={bulkPending}
                onClick={() => setBulkAction('reject')}
              >
                Reject All
              </Button>
            </div>
          ) : null
        }
      >
        {selectedChange && (
          <ReviewQueueDetail
            change={selectedChange}
            pending={approveMutation.isPending || rejectMutation.isPending}
            onApprove={() => decide(selectedChange, 'approve')}
            onReject={() => decide(selectedChange, 'reject')}
          />
        )}
      </SplitPaneLayout>

      <ConfirmModal
        isOpen={bulkAction !== null}
        title={
          bulkAction === 'approve'
            ? 'Approve pending changes'
            : 'Reject pending changes'
        }
        message={`Apply this decision to ${pendingIds.length} pending proposed change${pendingIds.length === 1 ? '' : 's'}?`}
        confirmLabel={bulkAction === 'approve' ? 'Approve All' : 'Reject All'}
        variant={bulkAction === 'reject' ? 'danger' : 'warning'}
        onConfirm={confirmBulk}
        onCancel={() => setBulkAction(null)}
      />
    </div>
  );
}

function ReviewQueueDetail({
  change,
  pending,
  onApprove,
  onReject,
}: {
  change: ProposedChange;
  pending: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <section className="review-queue-detail" data-testid="review-queue-detail">
      <header className="review-queue-detail__header">
        <div>
          <p className="review-queue-detail__eyebrow">{change.contentKind}</p>
          <h2>{change.path}</h2>
          <p>
            {change.changeType} from {change.sourceRuntime} in session{' '}
            {change.sessionId}
          </p>
        </div>
        <div className="review-queue-detail__actions">
          <Button variant="secondary" disabled={pending} onClick={onApprove}>
            Approve
          </Button>
          <Button
            variant="danger-outline"
            disabled={pending}
            onClick={onReject}
          >
            Reject
          </Button>
        </div>
      </header>

      <div className="review-queue-detail__meta">
        <span>Project {change.projectId}</span>
        <span>Created {new Date(change.createdAt).toLocaleString()}</span>
        <span>Status {change.status}</span>
      </div>

      <div className="review-queue-diff" data-kind={change.contentKind}>
        <SnapshotPanel
          label="Before"
          content={change.baseSnapshot?.content ?? ''}
        />
        <SnapshotPanel
          label="After"
          content={change.proposedSnapshot?.content ?? ''}
        />
      </div>
    </section>
  );
}

function SnapshotPanel({ label, content }: { label: string; content: string }) {
  return (
    <div className="review-queue-diff__panel">
      <div className="review-queue-diff__label">{label}</div>
      <pre>{content || 'No snapshot content'}</pre>
    </div>
  );
}
