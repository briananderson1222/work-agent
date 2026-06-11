/**
 * Registry "Skills" tab — the single home for skills.
 *
 * Browses skills from the registry catalog AND manages installed skills:
 * create, edit, and delete local skills, show source labels, and convert a
 * skill into a playbook. (The agent editor keeps its own Skills tab for
 * assigning skills to an agent.)
 */
import {
  useConvertSkillToPlaybookMutation,
  useCreateLocalSkillMutation,
  useInstalledRegistryItemsQuery,
  useRegistryItemsQuery,
  useRegistrySkillActionMutation,
  useSkillQuery,
  useUpdateLocalSkillMutation,
} from '@stallion-ai/sdk';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigation } from '../../contexts/NavigationContext';
import { useToast } from '../../contexts/ToastContext';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { GuidanceConversionModal } from '../GuidanceConversionModal';
import '../page-layout.css';
import '../editor-layout.css';
import '../skills-view.css';
import {
  getRegistryActionHint,
  getRegistryActionLabel,
  getRegistryItemId,
  getRegistrySourceLabel,
  matchesRegistrySearch,
  type RegistryItem,
} from './registry-utils';

interface SkillForm {
  name: string;
  description: string;
  body: string;
  tags: string;
  category: string;
  agent: string;
  global: boolean;
}

const EMPTY_SKILL_FORM: SkillForm = {
  name: '',
  description: '',
  body: '',
  tags: '',
  category: '',
  agent: '',
  global: false,
};

const NEW_SKILL_ID = '__new__';

export function RegistrySkillsTab({
  initialItemId,
  registerGuard,
}: {
  /** Deep-linked skill to preselect (e.g. /skills/<name>). */
  initialItemId?: string;
  /** Lets the Registry page route tab switches through the unsaved guard. */
  registerGuard?: (guard: ((cb: () => void) => void) | null) => void;
}) {
  const { navigate } = useNavigation();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialItemId ?? null,
  );
  const [form, setForm] = useState<SkillForm>(EMPTY_SKILL_FORM);
  const [dirty, setDirty] = useState(false);
  const [showConvertModal, setShowConvertModal] = useState(false);

  const {
    data: available = [],
    error: availableError,
    isLoading: loadingAvailable,
  } = useRegistryItemsQuery<RegistryItem>('skills');
  const {
    data: installed = [],
    error: installedError,
    isLoading: loadingInstalled,
  } = useInstalledRegistryItemsQuery<RegistryItem>('skills');

  const skillMutation = useRegistrySkillActionMutation();
  const createLocalMutation = useCreateLocalSkillMutation();
  const updateLocalMutation = useUpdateLocalSkillMutation();
  const convertToPlaybookMutation = useConvertSkillToPlaybookMutation();
  const { guard, DiscardModal } = useUnsavedGuard(dirty);

  useEffect(() => {
    registerGuard?.(guard);
    return () => registerGuard?.(null);
  }, [guard, registerGuard]);

  useEffect(() => {
    if (initialItemId) setSelectedId(initialItemId);
  }, [initialItemId]);

  const isLoading = loadingAvailable || loadingInstalled;
  const loadError =
    (availableError as Error | null) || (installedError as Error | null);

  const installedIds = useMemo(
    () => new Set(installed.map((item) => getRegistryItemId(item))),
    [installed],
  );

  // Single home: registry catalog plus installed skills the catalog does not
  // list (locally created skills, plugin-provided skills, ...).
  const allItems = useMemo(() => {
    const catalogIds = new Set(
      available.map((item) => getRegistryItemId(item)),
    );
    const installedOnly = installed
      .filter((item) => !catalogIds.has(getRegistryItemId(item)))
      .map((item) => ({
        ...item,
        id: getRegistryItemId(item),
        installed: true,
        source: item.source || 'local',
      }));
    return [...available, ...installedOnly];
  }, [available, installed]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return allItems.filter((item) => matchesRegistrySearch(item, query));
  }, [allItems, search]);

  const isCreating = selectedId === NEW_SKILL_ID;
  const selectedItem = useMemo(() => {
    if (isCreating || filtered.length === 0) return null;
    return (
      filtered.find((item) => getRegistryItemId(item) === selectedId) ??
      filtered[0]
    );
  }, [filtered, isCreating, selectedId]);

  useEffect(() => {
    // Don't reconcile the selection while the lists are still loading: that
    // would wipe a deep-linked selection (e.g. /skills/<name>) before the
    // data it refers to has arrived.
    if (isCreating || isLoading) return;
    if (filtered.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedItem) {
      setSelectedId(getRegistryItemId(filtered[0]));
    }
  }, [filtered, isCreating, isLoading, selectedItem]);

  const selectedItemId = selectedItem ? getRegistryItemId(selectedItem) : null;
  const selectedInstalled = selectedItem
    ? installedIds.has(selectedItemId ?? '') || !!selectedItem.installed
    : false;
  const installedRecord = selectedItemId
    ? installed.find((item) => getRegistryItemId(item) === selectedItemId)
    : undefined;

  const { data: skillDetail } = useSkillQuery(
    selectedInstalled && !isCreating
      ? (selectedItemId ?? undefined)
      : undefined,
    { enabled: selectedInstalled && !isCreating && !!selectedItemId },
  );

  useEffect(() => {
    if (isCreating) {
      setForm(EMPTY_SKILL_FORM);
      setDirty(false);
      return;
    }
    if (skillDetail) {
      setForm({
        name: skillDetail.name ?? '',
        description: skillDetail.description ?? '',
        body: skillDetail.body ?? '',
        tags: Array.isArray(skillDetail.tags)
          ? skillDetail.tags.join(', ')
          : '',
        category: skillDetail.category ?? '',
        agent: skillDetail.agent ?? '',
        global: !!skillDetail.global,
      });
      setDirty(false);
    }
  }, [skillDetail, isCreating]);

  const skillSource =
    (skillDetail as any)?.source || installedRecord?.source || 'local';
  const skillPath = (skillDetail as any)?.path || installedRecord?.path;
  const editable = isCreating || (selectedInstalled && skillSource === 'local');
  const hasBody = !!skillDetail?.body?.trim();
  const actionPending =
    skillMutation.isPending && skillMutation.variables?.id === selectedItemId;

  function updateForm(updates: Partial<SkillForm>) {
    setForm((current) => ({ ...current, ...updates }));
    setDirty(true);
  }

  function selectSkill(id: string) {
    guard(() => {
      setMessage(null);
      setSelectedId(id);
      setDirty(false);
    });
  }

  function startCreate() {
    guard(() => {
      setMessage(null);
      setSelectedId(NEW_SKILL_ID);
      setForm(EMPTY_SKILL_FORM);
      setDirty(false);
    });
  }

  function runRegistryAction(item: RegistryItem, isInstalled: boolean) {
    const id = getRegistryItemId(item);
    skillMutation.mutate(
      { id, action: isInstalled ? 'uninstall' : 'install' },
      {
        onSuccess: () => {
          setMessage(
            `${isInstalled ? 'Removed' : 'Installed'} ${item.displayName || id}`,
          );
          queryClient.invalidateQueries();
        },
        onError: (error: Error) => setMessage(error.message),
      },
    );
  }

  async function handleSave() {
    if (!form.name.trim() || !form.body.trim()) {
      setMessage('Name and body are required');
      return;
    }
    const tags = form.tags
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
    const payload = {
      name: form.name.trim(),
      body: form.body,
      description: form.description || undefined,
      category: form.category || undefined,
      tags: tags.length > 0 ? tags : undefined,
      agent: form.agent || undefined,
      global: form.global || undefined,
    };
    try {
      if (isCreating) {
        await createLocalMutation.mutateAsync(payload);
        setSelectedId(payload.name);
      } else {
        await updateLocalMutation.mutateAsync(payload);
      }
      setDirty(false);
      setMessage('Skill saved');
      queryClient.invalidateQueries();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Failed to save skill',
      );
    }
  }

  const savePending =
    createLocalMutation.isPending || updateLocalMutation.isPending;

  return (
    <div className="page page__section-stack">
      <div className="page__search-row">
        <input
          type="text"
          className="page__search-input"
          placeholder="Search skills..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search skills"
        />
        <button
          type="button"
          className="page__btn-secondary"
          onClick={startCreate}
        >
          + New Skill
        </button>
      </div>

      {message && <div className="page__message">{message}</div>}

      {isLoading && <div className="page__empty">Loading...</div>}

      {!isLoading && loadError && (
        <div className="page__empty">
          <p>Could not load skills right now.</p>
          <p className="page__subtitle">{loadError.message}</p>
        </div>
      )}

      {!isLoading && !loadError && (
        <>
          {isCreating && (
            <div className="page__card-loose" data-testid="registry-detail">
              <div className="page__section-label">New skill</div>
              <SkillEditorFields
                form={form}
                editable
                nameEditable
                onUpdate={updateForm}
              />
              <div className="page__card-footer">
                <button
                  type="button"
                  className="page__btn-primary"
                  disabled={savePending}
                  onClick={handleSave}
                >
                  {savePending ? 'Saving…' : 'Create'}
                </button>
              </div>
            </div>
          )}

          {!isCreating && selectedItem && (
            <div className="page__card-loose" data-testid="registry-detail">
              <div className="page__section-label">Selected skill</div>
              <div className="page__card-row">
                <div className="page__card-text">
                  <div className="page__card-name">
                    {selectedItem.displayName || selectedItemId}
                  </div>
                  {selectedItem.description && (
                    <div className="page__card-desc">
                      {selectedItem.description}
                    </div>
                  )}
                </div>
                <span
                  className={`page__tag${selectedInstalled ? ' page__tag--accent' : ''}`}
                >
                  {selectedInstalled ? 'Installed' : 'Available'}
                </span>
              </div>

              {getRegistrySourceLabel(selectedItem) && (
                <div className="page__meta-row">
                  <span className="page__meta-pill">
                    {getRegistrySourceLabel(selectedItem)}
                  </span>
                </div>
              )}

              {selectedItem.version && (
                <div className="page__subtitle">{`v${selectedItem.version}`}</div>
              )}

              {!selectedInstalled && (
                <>
                  <div className="page__subtitle">
                    {getRegistryActionHint('skills', false)}
                  </div>
                  <div className="page__card-footer">
                    <button
                      type="button"
                      className="page__btn-primary"
                      disabled={actionPending}
                      onClick={() => {
                        setMessage(null);
                        runRegistryAction(selectedItem, false);
                      }}
                    >
                      {actionPending
                        ? 'Working...'
                        : getRegistryActionLabel('skills', false)}
                    </button>
                  </div>
                </>
              )}

              {selectedInstalled && (
                <>
                  <div className="skill-detail__meta">
                    <span>Source: {skillSource}</span>
                    {skillPath && <span>Path: {skillPath}</span>}
                    {dirty && <span>unsaved</span>}
                  </div>
                  <SkillEditorFields
                    form={form}
                    editable={editable}
                    nameEditable={false}
                    onUpdate={updateForm}
                  />
                  <div className="page__card-footer">
                    <div className="page__meta-row">
                      <button
                        type="button"
                        className="page__btn-secondary"
                        disabled={!hasBody}
                        onClick={() => setShowConvertModal(true)}
                      >
                        Create Playbook
                      </button>
                      <button
                        type="button"
                        className="page__btn-secondary"
                        disabled={actionPending}
                        onClick={() => {
                          setMessage(null);
                          runRegistryAction(selectedItem, true);
                        }}
                      >
                        {getRegistryActionLabel('skills', true)}
                      </button>
                    </div>
                    {editable && (
                      <button
                        type="button"
                        className="page__btn-primary"
                        disabled={savePending}
                        onClick={handleSave}
                      >
                        {savePending ? 'Saving…' : 'Save'}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {allItems.length === 0 && !isCreating && (
            <div className="page__empty">
              <p>No skills yet.</p>
              <p className="page__subtitle">
                Create a skill to add reusable capabilities that agents can
                select, or install one from the registry.
              </p>
            </div>
          )}

          {allItems.length > 0 && filtered.length === 0 && (
            <div className="page__empty">
              <p className="page__empty-title">No matching skills</p>
              <p className="page__empty-desc">
                Adjust the search to browse more registry items.
              </p>
            </div>
          )}

          {filtered.length > 0 && (
            <div className="page__card-grid">
              {filtered.map((item) => {
                const id = getRegistryItemId(item);
                const isInstalled = installedIds.has(id) || !!item.installed;
                const isSelected = !isCreating && id === selectedItemId;
                const sourceLabel = getRegistrySourceLabel(item);

                return (
                  // The selectable button is the name/description row only, so
                  // the card's action button is never inside the select
                  // target (clicking "select" must never trigger the action).
                  // Clicks elsewhere on the card still select via bubbling.
                  <div
                    key={id}
                    className={`page__card-loose${isSelected ? ' page__card-loose--selected' : ''}`}
                    onClick={() => selectSkill(id)}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      className="page__card-row"
                      aria-pressed={isSelected}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          selectSkill(id);
                        }
                      }}
                    >
                      <div className="page__card-text">
                        <div className="page__card-name">
                          {item.displayName || id}
                        </div>
                        {item.description && (
                          <div className="page__card-desc">
                            {item.description}
                          </div>
                        )}
                      </div>
                      <span
                        className={`page__tag${isInstalled ? ' page__tag--accent' : ''}`}
                      >
                        {isInstalled ? 'Installed' : 'Available'}
                      </span>
                    </div>

                    {item.version && (
                      <div className="page__subtitle">{`v${item.version}`}</div>
                    )}

                    <div className="page__card-footer">
                      <div className="page__meta-row">
                        {sourceLabel && (
                          <span className="page__meta-pill">{sourceLabel}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="page__btn-secondary"
                        onClick={(event) => {
                          event.stopPropagation();
                          guard(() => {
                            setMessage(null);
                            setSelectedId(id);
                            setDirty(false);
                            runRegistryAction(item, isInstalled);
                          });
                        }}
                      >
                        {getRegistryActionLabel('skills', isInstalled)}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <GuidanceConversionModal
        isOpen={showConvertModal}
        title="Create Playbook From Skill"
        sourceName={form.name}
        destinationLabel="Playbook"
        confirmLabel="Create Playbook"
        defaultName={form.name}
        pending={convertToPlaybookMutation.isPending}
        notes={[
          'Body, description, tags, category, and scope are copied.',
          'The Skill remains unchanged.',
          'The new Playbook records this Skill as its source.',
        ]}
        onCancel={() => setShowConvertModal(false)}
        onConfirm={(playbookName) => {
          if (!form.name) return;
          convertToPlaybookMutation.mutate(
            { name: form.name, playbookName },
            {
              onSuccess: (playbook: any) => {
                setShowConvertModal(false);
                // Global toast: this view unmounts immediately on navigation,
                // so a local page message would never be seen.
                showToast('Playbook created');
                navigate(`/playbooks/${encodeURIComponent(playbook.id)}`);
              },
              onError: (error) =>
                setMessage(
                  error instanceof Error
                    ? error.message
                    : 'Failed to create playbook',
                ),
            },
          );
        }}
      />
      <DiscardModal />
    </div>
  );
}

function SkillEditorFields({
  form,
  editable,
  nameEditable,
  onUpdate,
}: {
  form: SkillForm;
  editable: boolean;
  nameEditable: boolean;
  onUpdate: (updates: Partial<SkillForm>) => void;
}) {
  return (
    <div className="skill-detail" data-testid="skill-editor">
      <div className="editor-field">
        <label className="editor-label">Name</label>
        <input
          className="editor-input"
          value={form.name}
          disabled={!nameEditable}
          onChange={(e) => onUpdate({ name: e.target.value })}
        />
      </div>
      <div className="editor-field">
        <label className="editor-label">Description</label>
        <input
          className="editor-input"
          value={form.description}
          disabled={!editable}
          onChange={(e) => onUpdate({ description: e.target.value })}
        />
      </div>
      <div className="editor-field">
        <label className="editor-label">Body</label>
        <textarea
          className="editor-textarea editor-textarea--tall editor-textarea--mono"
          value={form.body}
          disabled={!editable}
          onChange={(e) => onUpdate({ body: e.target.value })}
        />
      </div>
      <details className="editor__expandable">
        <summary className="editor__expandable-header">
          <span className="editor__section-title">Metadata</span>
        </summary>
        <div className="editor__expandable-content">
          <div className="editor-field">
            <label className="editor-label">Category</label>
            <input
              className="editor-input"
              value={form.category}
              disabled={!editable}
              onChange={(e) => onUpdate({ category: e.target.value })}
            />
          </div>
          <div className="editor-field">
            <label className="editor-label">Tags</label>
            <input
              className="editor-input"
              value={form.tags}
              disabled={!editable}
              onChange={(e) => onUpdate({ tags: e.target.value })}
            />
          </div>
          <div className="editor-field">
            <label className="editor-label">Agent</label>
            <input
              className="editor-input"
              value={form.agent}
              disabled={!editable}
              onChange={(e) => onUpdate({ agent: e.target.value })}
            />
          </div>
          <div className="editor-field editor-field--row">
            <input
              type="checkbox"
              checked={form.global}
              disabled={!editable}
              onChange={(e) => onUpdate({ global: e.target.checked })}
            />
            <span className="editor-label">Global</span>
          </div>
        </div>
      </details>
    </div>
  );
}
