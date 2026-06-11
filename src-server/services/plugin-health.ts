/**
 * Plugin load-health tracking.
 *
 * The provider loaders (runtime startup and the routes path) and the manifest
 * resolver report structured load problems here. The installed-plugins listing
 * reads the latest outcome per plugin so the UI can show why a plugin is not
 * working (broken provider module, invalid manifest, SDK version mismatch)
 * instead of failing silently. State is in-memory only — it reflects the
 * current process and is rebuilt on every load sweep.
 */

export type PluginHealthStatus = 'ok' | 'error' | 'incompatible';

export interface PluginHealthIssue {
  /** Where the problem happened: manifest validation or provider loading. */
  stage: 'manifest' | 'provider';
  /** Provider entry type when the issue came from a provider load. */
  providerType?: string;
  /** Actionable message (e.g. the sdkVersion mismatch text). */
  message: string;
}

export interface PluginHealth {
  status: PluginHealthStatus;
  errors: PluginHealthIssue[];
}

const issuesByPlugin = new Map<string, PluginHealthIssue[]>();

/** Clear recorded issues for every plugin (start of a full load sweep). */
export function resetAllPluginHealth(): void {
  issuesByPlugin.clear();
}

/** Clear recorded issues for one plugin (start of a per-plugin reload). */
export function resetPluginHealth(pluginName: string): void {
  issuesByPlugin.delete(pluginName);
}

export function recordPluginHealthIssue(
  pluginName: string,
  issue: PluginHealthIssue,
): void {
  const existing = issuesByPlugin.get(pluginName) ?? [];
  // Avoid stacking duplicates when a loader retries the same entry.
  if (
    existing.some(
      (entry) =>
        entry.stage === issue.stage &&
        entry.providerType === issue.providerType &&
        entry.message === issue.message,
    )
  ) {
    return;
  }
  existing.push(issue);
  issuesByPlugin.set(pluginName, existing);
}

export function getPluginHealthIssues(pluginName: string): PluginHealthIssue[] {
  return issuesByPlugin.get(pluginName) ?? [];
}

/**
 * Build the health summary for a plugin.
 *
 * @param incompatibleReason set when the manifest's sdkVersion does not work
 * with this host — wins over recorded load errors because every other failure
 * is a likely consequence of it.
 */
export function getPluginHealth(
  pluginName: string,
  options?: { incompatibleReason?: string },
): PluginHealth {
  const errors = [...getPluginHealthIssues(pluginName)];
  if (options?.incompatibleReason) {
    return {
      status: 'incompatible',
      errors: [
        {
          stage: 'manifest',
          message: options.incompatibleReason,
        },
        ...errors,
      ],
    };
  }
  return { status: errors.length > 0 ? 'error' : 'ok', errors };
}
