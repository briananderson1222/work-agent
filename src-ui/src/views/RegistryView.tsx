import {
  type RegistryCatalogTab,
  useInstalledRegistryItemsQuery,
  usePluginRegistryInstallMutation,
  useRegistryAgentActionMutation,
  useRegistryIntegrationActionMutation,
  useRegistryItemsQuery,
} from '@stallion-ai/sdk';
import { useEffect, useMemo, useRef, useState } from 'react';
import { InstalledPluginsPanel } from './plugin-management/InstalledPluginsPanel';
import { RegistrySkillsTab } from './registry/RegistrySkillsTab';
import {
  getRegistryActionHint,
  getRegistryActionLabel,
  getRegistryItemId,
  getRegistrySourceLabel,
  matchesRegistrySearch,
  type RegistryItem,
  type RegistryTab,
} from './registry/registry-utils';
import './page-layout.css';

const TABS: { key: RegistryTab; label: string }[] = [
  { key: 'agents', label: 'Agents' },
  { key: 'skills', label: 'Skills' },
  { key: 'integrations', label: 'Integrations' },
  { key: 'plugins', label: 'Plugins' },
  { key: 'installed', label: 'Installed' },
];

function getTabSingularLabel(tab: RegistryCatalogTab) {
  return tab.slice(0, -1);
}

export function RegistryView({
  initialTab,
  initialItemId,
}: {
  initialTab?: RegistryTab;
  initialItemId?: string;
} = {}) {
  const [activeTab, setActiveTab] = useState<RegistryTab>(
    initialTab ?? 'agents',
  );
  const [message, setMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The skills tab registers its unsaved-changes guard here so tab switches
  // can confirm before discarding an in-progress skill edit.
  const tabGuardRef = useRef<((cb: () => void) => void) | null>(null);

  // Follow deep links (/skills, /plugins, /registry/<tab>) while mounted.
  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  const catalogTab: RegistryCatalogTab =
    activeTab === 'installed' || activeTab === 'skills' ? 'plugins' : activeTab;
  const catalogEnabled = activeTab !== 'installed' && activeTab !== 'skills';
  const {
    data: available = [],
    error: availableError,
    isLoading: loadingAvailable,
  } = useRegistryItemsQuery<RegistryItem>(catalogTab, {
    enabled: catalogEnabled,
  });
  const {
    data: installed = [],
    error: installedError,
    isLoading: loadingInstalled,
  } = useInstalledRegistryItemsQuery<RegistryItem>(catalogTab, {
    enabled: catalogEnabled,
  });
  const agentMutation = useRegistryAgentActionMutation();
  const integrationMutation = useRegistryIntegrationActionMutation();
  const pluginMutation = usePluginRegistryInstallMutation();

  const isLoading = catalogEnabled && (loadingAvailable || loadingInstalled);
  const loadError = catalogEnabled
    ? (availableError as Error | null) || (installedError as Error | null)
    : null;
  const installedIds = useMemo(
    () =>
      new Set(installed.map((item) => getRegistryItemId(item as RegistryItem))),
    [installed],
  );
  const filteredAvailable = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return available;
    return available.filter((item) => matchesRegistrySearch(item, query));
  }, [available, search]);
  const selectedItem = useMemo(() => {
    if (filteredAvailable.length === 0) return null;
    return (
      filteredAvailable.find(
        (item) => getRegistryItemId(item) === selectedId,
      ) ?? filteredAvailable[0]
    );
  }, [filteredAvailable, selectedId]);

  useEffect(() => {
    if (!catalogEnabled) return;
    if (filteredAvailable.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedItem) {
      setSelectedId(getRegistryItemId(filteredAvailable[0]));
    }
  }, [catalogEnabled, filteredAvailable, selectedItem]);

  const selectedItemId = selectedItem ? getRegistryItemId(selectedItem) : null;
  const selectedInstalled = selectedItem
    ? installedIds.has(selectedItemId ?? '') || !!selectedItem.installed
    : false;
  const pendingId =
    activeTab === 'agents'
      ? agentMutation.variables?.id
      : activeTab === 'integrations'
        ? integrationMutation.variables?.id
        : pluginMutation.variables?.id;
  const actionPending =
    (activeTab === 'agents'
      ? agentMutation.isPending
      : activeTab === 'integrations'
        ? integrationMutation.isPending
        : pluginMutation.isPending) && pendingId === selectedItemId;

  const switchTab = (tab: RegistryTab) => {
    const run = () => {
      setMessage(null);
      setSearch('');
      setActiveTab(tab);
    };
    if (tabGuardRef.current && activeTab === 'skills') {
      tabGuardRef.current(run);
    } else {
      run();
    }
  };

  const runAction = (
    item: RegistryItem,
    itemId: string,
    isInstalled: boolean,
  ) => {
    const action = isInstalled ? 'uninstall' : 'install';
    const callbacks = {
      onError: (error: Error) => setMessage(error.message),
      onSuccess: () =>
        setMessage(
          `${isInstalled ? 'Removed' : 'Installed'} ${item.displayName || itemId}`,
        ),
    };

    if (activeTab === 'agents') {
      agentMutation.mutate({ id: itemId, action }, callbacks);
      return;
    }
    if (activeTab === 'integrations') {
      integrationMutation.mutate({ id: itemId, action }, callbacks);
      return;
    }
    pluginMutation.mutate({ id: itemId, action }, callbacks);
  };

  return (
    <div className="page page--full">
      <div className="page__header page__header--sticky">
        <div className="page__header-text">
          <div className="page__label">Registry</div>
          <h2 className="page__title">Registry</h2>
          <p className="page__subtitle">
            Find, install, and manage agents, skills, integrations, and plugins
            — all in one place.
          </p>
        </div>
      </div>

      <div className="page__tabs">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={`page__tab${activeTab === tab.key ? ' page__tab--active' : ''}`}
            onClick={() => switchTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'installed' && (
        <InstalledPluginsPanel onBrowseCatalog={() => switchTab('plugins')} />
      )}

      {activeTab === 'skills' && (
        <RegistrySkillsTab
          initialItemId={initialItemId}
          registerGuard={(guard) => {
            tabGuardRef.current = guard;
          }}
        />
      )}

      {activeTab !== 'installed' && activeTab !== 'skills' && (
        <div className="page page__section-stack">
          <div className="page__search-row">
            <input
              type="text"
              className="page__search-input"
              placeholder={`Search ${activeTab}...`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={`Search ${activeTab}`}
            />
          </div>

          {message && <div className="page__message">{message}</div>}

          {isLoading && <div className="page__empty">Loading...</div>}

          {!isLoading && loadError && (
            <div className="page__empty">
              <p>Could not load {activeTab} right now.</p>
              <p className="page__subtitle">{loadError.message}</p>
            </div>
          )}

          {!isLoading && !loadError && available.length === 0 && (
            <div className="page__empty">
              <p>No {activeTab} available in the registry.</p>
            </div>
          )}

          {!isLoading &&
            !loadError &&
            available.length > 0 &&
            filteredAvailable.length === 0 && (
              <div className="page__empty">
                <p className="page__empty-title">No matching {activeTab}</p>
                <p className="page__empty-desc">
                  Adjust the search to browse more registry items.
                </p>
              </div>
            )}

          {!isLoading && !loadError && filteredAvailable.length > 0 && (
            <>
              {selectedItem && (
                <div className="page__card-loose" data-testid="registry-detail">
                  <div className="page__section-label">
                    Selected {getTabSingularLabel(catalogTab)}
                  </div>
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

                  {getRegistryActionHint(catalogTab, selectedInstalled) && (
                    <div className="page__subtitle">
                      {getRegistryActionHint(catalogTab, selectedInstalled)}
                    </div>
                  )}

                  <div className="page__card-footer">
                    <button
                      type="button"
                      className="page__btn-primary"
                      disabled={actionPending}
                      onClick={() => {
                        setMessage(null);
                        runAction(
                          selectedItem,
                          selectedItemId!,
                          selectedInstalled,
                        );
                      }}
                    >
                      {actionPending
                        ? 'Working...'
                        : getRegistryActionLabel(catalogTab, selectedInstalled)}
                    </button>
                  </div>
                </div>
              )}

              <div className="page__card-grid">
                {filteredAvailable.map((item) => {
                  const id = getRegistryItemId(item);
                  const isInstalled = installedIds.has(id) || !!item.installed;
                  const isSelected = id === selectedItemId;
                  const sourceLabel = getRegistrySourceLabel(item);

                  return (
                    // The selectable button is the name/description row only,
                    // so the card's action button is never inside the select
                    // target (clicking "select" must never trigger install or
                    // remove). Clicks elsewhere on the card still select via
                    // bubbling.
                    <div
                      key={id}
                      className={`page__card-loose${isSelected ? ' page__card-loose--selected' : ''}`}
                      onClick={() => {
                        setMessage(null);
                        setSelectedId(id);
                      }}
                    >
                      <div
                        role="button"
                        tabIndex={0}
                        className="page__card-row"
                        aria-pressed={isSelected}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            setMessage(null);
                            setSelectedId(id);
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
                        <div
                          className="page__subtitle"
                          style={{ marginTop: '0.75rem' }}
                        >
                          {`v${item.version}`}
                        </div>
                      )}

                      <div className="page__card-footer">
                        <div className="page__meta-row">
                          {sourceLabel && (
                            <span className="page__meta-pill">
                              {sourceLabel}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="page__btn-secondary"
                          onClick={(event) => {
                            event.stopPropagation();
                            setMessage(null);
                            setSelectedId(id);
                            runAction(item, id, isInstalled);
                          }}
                        >
                          {getRegistryActionLabel(catalogTab, isInstalled)}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
