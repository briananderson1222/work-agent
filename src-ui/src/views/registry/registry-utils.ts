export interface RegistryItem {
  id: string;
  displayName?: string;
  description?: string;
  installed?: boolean;
  source?: string;
  version?: string;
  path?: string;
}

export type RegistryTab =
  | 'agents'
  | 'skills'
  | 'integrations'
  | 'plugins'
  | 'installed';

export function getRegistryItemId(item: RegistryItem) {
  return item.id || (item as any).name || (item as any).slug;
}

export function getRegistrySourceLabel(item: RegistryItem) {
  if (!item.source) return null;
  if (item.source === 'GitHub') return 'GitHub';
  if (item.source === 'local' || item.source.startsWith('/')) return 'Local';
  return item.source;
}

export function getRegistryActionLabel(
  tab: 'agents' | 'skills' | 'integrations' | 'plugins',
  isInstalled: boolean,
) {
  if (tab === 'skills') {
    return isInstalled ? 'Remove from workspace' : 'Install to workspace';
  }
  return isInstalled ? 'Remove' : 'Install';
}

export function getRegistryActionHint(
  tab: 'agents' | 'skills' | 'integrations' | 'plugins',
  isInstalled: boolean,
) {
  if (tab !== 'skills') return null;
  return isInstalled
    ? 'Removing deletes the workspace copy so the skill is no longer selectable in agent definitions.'
    : 'Installing copies this skill into the workspace so it becomes selectable in agent definitions.';
}

export function matchesRegistrySearch(item: RegistryItem, query: string) {
  if (!query) return true;
  const id = String(getRegistryItemId(item) ?? '').toLowerCase();
  return (
    id.includes(query) ||
    !!item.displayName?.toLowerCase().includes(query) ||
    !!item.description?.toLowerCase().includes(query) ||
    !!item.source?.toLowerCase().includes(query) ||
    !!item.version?.toLowerCase().includes(query)
  );
}
