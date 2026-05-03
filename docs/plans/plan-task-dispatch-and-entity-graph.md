# Plan: Task Dispatch Orchestration + Entity Relation Graph

## Objective

Introduce task-driven session dispatch and a first-class relation graph linking tasks, sessions, files, agents, and playbooks.

## Problem Statement

Users need clearer orchestration around "what should run next" and better visibility into how work artifacts relate across project operations.

## Scope

### In Scope

- Task entity model and dispatch workflow
- Dispatch API and UI actions from project contexts
- Relation graph model (`task <-> session <-> files <-> agent <-> playbook`)
- SDK exposure for layout plugins
- Telemetry and verification

### Out Of Scope

- Complex DAG scheduler replacement
- Cross-project global optimization engine

## User Stories

1. As a user, I can create a task and dispatch it to an agent with one action.
2. As a reviewer, I can inspect all files/sessions linked to a task.
3. As a plugin author, I can query relation graph data through SDK hooks.

## Technical Design

### 1. Task Model

Fields:

- `id`
- `projectId`
- `title`
- `description`
- `priority`
- `status`
- `playbookId?`
- `agentId?`
- `createdBy`
- `createdAt`

Status:

- `todo`
- `queued`
- `running`
- `blocked`
- `done`
- `canceled`

### 2. Dispatch Workflow

- `dispatchTask(taskId, agentId?, runtimeConfig?)`
- Creates session with seeded context:
  - task description
  - related files
  - selected playbook

### 3. Relation Graph

- Link table/entity with:
  - `sourceType`
  - `sourceId`
  - `targetType`
  - `targetId`
  - `relationType`
  - `confidence`
  - `createdAt`
  - `source`
- Initial relation types:
  - `spawned_session`
  - `touches_file`
  - `uses_playbook`
  - `owned_by_agent`

### 4. SDK And UI

- SDK hooks:
  - `useTaskGraphQuery(taskId)`
  - `useSessionRelationsQuery(sessionId)`
- UI panels:
  - task detail relation timeline
  - reverse lookup from file to sessions/tasks

## Telemetry

### Metrics

- Counter: `stallion.task.dispatch.total`
  - attrs: `outcome`, `runtime_kind`, `source_surface`
- Histogram: `stallion.task.dispatch.start_latency_ms`
  - attrs: `runtime_kind`
- Counter: `stallion.graph.link.created.total`
  - attrs: `relation_type`, `source`, `outcome`
- Counter: `stallion.graph.query.total`
  - attrs: `query_type`, `result_bucket`

## Testing And Proof Lane

1. Unit: task status and dispatch validation.
2. Integration: dispatch creates session and graph links.
3. SDK tests: hook contracts and typed response validation.
4. E2E: create task, dispatch, session runs, and relation graph is visible.

## Rollout

1. Ship core task dispatch and minimal relation types.
2. Expose SDK hooks and basic UI timeline.
3. Expand relation inference and automation.

## Risks

- Graph bloat without retention/index strategy.
- Incorrect inferred links can reduce trust.

## Acceptance Criteria

- Users can dispatch tasks to sessions through API/UI.
- Relation graph links are persisted and queryable.
- SDK exposes stable hooks for plugin layouts.
- E2E lane proves task-to-session lifecycle end to end.
