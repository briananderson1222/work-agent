import {
  orchestrationQueries,
  type SessionBoardItem,
  telemetry,
  transitionOrchestrationSessionState,
  useProjectSessionBoardQuery,
} from '@stallion-ai/sdk';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigation } from '../contexts/NavigationContext';
import {
  filterSessionBoardItems,
  groupSessionBoardItems,
  nextQuickAction,
  SESSION_BOARD_STATE_ORDER,
  type SessionBoardFilters,
  sessionStateLabel,
  uniqueSorted,
} from './session-board-utils';
import './SessionBoardView.css';

interface SessionBoardViewProps {
  projectSlug: string;
}

const DEFAULT_FILTERS: SessionBoardFilters = {
  state: 'all',
  runtimeKind: 'all',
  agentType: 'all',
  assignedAgentSlug: 'all',
};

export function SessionBoardView({ projectSlug }: SessionBoardViewProps) {
  const queryClient = useQueryClient();
  const { navigate } = useNavigation();
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const {
    data: sessions = [],
    isLoading,
    error,
  } = useProjectSessionBoardQuery(projectSlug);
  const transitionMutation = useMutation({
    mutationFn: transitionOrchestrationSessionState,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: orchestrationQueries.sessionBoard(projectSlug).queryKey,
      });
      queryClient.invalidateQueries({
        queryKey: orchestrationQueries.sessions().queryKey,
      });
    },
  });

  const filtered = useMemo(
    () => filterSessionBoardItems(sessions, filters),
    [sessions, filters],
  );
  const groups = useMemo(() => groupSessionBoardItems(filtered), [filtered]);

  const runtimeOptions = uniqueSorted(sessions.map((item) => item.runtimeKind));
  const agentTypeOptions = uniqueSorted(sessions.map((item) => item.agentType));
  const assignedAgentOptions = uniqueSorted(
    sessions.map((item) => item.assignedAgentSlug),
  );

  function updateFilter(key: keyof SessionBoardFilters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function openSession(item: SessionBoardItem) {
    telemetry.track('ui.session_board.action', {
      action: 'open',
      outcome: 'requested',
      state: item.lifecycleState,
    });
    navigate(`/projects/${projectSlug}`, { chat: item.sessionId });
  }

  function transition(
    item: SessionBoardItem,
    state: SessionBoardItem['lifecycleState'],
    reason:
      | 'blocked_by_user'
      | 'retry_requested'
      | 'request_resolved'
      | 'manual_update',
  ) {
    telemetry.track('ui.session_board.action', {
      action: state,
      outcome: 'requested',
      state: item.lifecycleState,
    });
    transitionMutation.mutate({
      threadId: item.sessionId,
      state,
      reason,
      message:
        state === 'blocked' ? 'Marked blocked from session board' : undefined,
    });
  }

  return (
    <div className="session-board">
      <div className="session-board__header">
        <div>
          <p className="session-board__eyebrow">{projectSlug}</p>
          <h1>Session Board</h1>
        </div>
        <div className="session-board__summary">
          <strong>{filtered.length}</strong>
          <span>{filtered.length === 1 ? 'session' : 'sessions'}</span>
        </div>
      </div>

      <div className="session-board__filters" aria-label="Session filters">
        <FilterSelect
          label="State"
          value={filters.state}
          options={SESSION_BOARD_STATE_ORDER.map((state) => ({
            value: state,
            label: sessionStateLabel(state),
          }))}
          onChange={(value) => updateFilter('state', value)}
        />
        <FilterSelect
          label="Runtime"
          value={filters.runtimeKind}
          options={runtimeOptions.map((value) => ({ value, label: value }))}
          onChange={(value) => updateFilter('runtimeKind', value)}
        />
        <FilterSelect
          label="Agent type"
          value={filters.agentType}
          options={agentTypeOptions.map((value) => ({ value, label: value }))}
          onChange={(value) => updateFilter('agentType', value)}
        />
        <FilterSelect
          label="Assigned"
          value={filters.assignedAgentSlug}
          options={assignedAgentOptions.map((value) => ({
            value,
            label: value,
          }))}
          onChange={(value) => updateFilter('assignedAgentSlug', value)}
        />
      </div>

      {isLoading && <div className="session-board__empty">Loading...</div>}
      {error && (
        <div className="session-board__empty">
          {error instanceof Error ? error.message : 'Unable to load sessions'}
        </div>
      )}

      {!isLoading && !error && filtered.length === 0 && (
        <div className="session-board__empty">No project sessions found.</div>
      )}

      {!isLoading && !error && filtered.length > 0 && (
        <div className="session-board__columns">
          {SESSION_BOARD_STATE_ORDER.map((state) => {
            const items = groups[state];
            return (
              <section key={state} className="session-board__column">
                <div className="session-board__column-header">
                  <h2>{sessionStateLabel(state)}</h2>
                  <span>{items.length}</span>
                </div>
                <div className="session-board__cards">
                  {items.map((item) => (
                    <SessionCard
                      key={item.sessionId}
                      item={item}
                      busy={transitionMutation.isPending}
                      onOpen={() => openSession(item)}
                      onBlock={() =>
                        transition(item, 'blocked', 'blocked_by_user')
                      }
                      onResume={() =>
                        transition(item, 'running', 'request_resolved')
                      }
                      onRetry={() =>
                        transition(item, 'queued', 'retry_requested')
                      }
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="session-board__filter">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="all">All</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function SessionCard({
  item,
  busy,
  onOpen,
  onBlock,
  onResume,
  onRetry,
}: {
  item: SessionBoardItem;
  busy: boolean;
  onOpen: () => void;
  onBlock: () => void;
  onResume: () => void;
  onRetry: () => void;
}) {
  const quickAction = nextQuickAction(item);
  return (
    <article className="session-board-card">
      <div className="session-board-card__topline">
        <span>{item.provider}</span>
        <span>{item.agentType}</span>
      </div>
      <h3>{item.assignedAgentSlug ?? item.sessionId}</h3>
      <div className="session-board-card__meta">
        <span>{item.model ?? 'default model'}</span>
        <span>{new Date(item.updatedAt).toLocaleString()}</span>
      </div>
      {item.pendingReview && (
        <div className="session-board-card__notice">Review pending</div>
      )}
      {item.blockedReason && (
        <div className="session-board-card__notice">{item.blockedReason}</div>
      )}
      <div className="session-board-card__actions">
        <button type="button" onClick={onOpen}>
          Open
        </button>
        {item.lifecycleState !== 'blocked' &&
          item.lifecycleState !== 'completed' &&
          item.lifecycleState !== 'canceled' && (
            <button type="button" disabled={busy} onClick={onBlock}>
              Block
            </button>
          )}
        {quickAction === 'resume' && (
          <button type="button" disabled={busy} onClick={onResume}>
            Resume
          </button>
        )}
        {quickAction === 'retry' && (
          <button type="button" disabled={busy} onClick={onRetry}>
            Retry
          </button>
        )}
      </div>
    </article>
  );
}
