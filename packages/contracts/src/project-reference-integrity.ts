import type { ProjectConfig } from './project.js';

export type ProjectReferenceIntegrityCode =
  | 'unknown_project_agent'
  | 'unknown_layout_agent'
  | 'layout_agent_outside_project_scope'
  | 'layout_default_agent_not_available';

export type ProjectReferenceIntegritySeverity = 'warning' | 'error';

export interface ProjectReferenceIntegrityDiagnostic {
  code: ProjectReferenceIntegrityCode;
  severity: ProjectReferenceIntegritySeverity;
  message: string;
  path: string;
  refType: 'agent';
  refId: string;
}

export interface ProjectReferenceIntegrityOptions {
  knownAgentSlugs: Iterable<string>;
  severity?: ProjectReferenceIntegritySeverity;
}

export interface LayoutAgentReferenceShape {
  config?: Record<string, unknown> | null;
}

export function normalizeProjectAgentScope(
  agents: readonly string[] | undefined,
): string[] | undefined {
  if (agents === undefined) return undefined;
  return [...new Set(agents.filter(Boolean))];
}

export function projectAllowsAgent(
  projectAgents: readonly string[] | undefined,
  agentSlug: string,
): boolean {
  return projectAgents === undefined || projectAgents.includes(agentSlug);
}

export function availableAgentSlugsForProject(
  projectAgents: readonly string[] | undefined,
  knownAgentSlugs: Iterable<string>,
): string[] {
  const known = [...knownAgentSlugs];
  if (projectAgents === undefined) return known;
  const scoped = new Set(projectAgents);
  return known.filter((slug) => scoped.has(slug));
}

export function validateProjectAgentScope(
  project: Pick<ProjectConfig, 'agents'>,
  options: ProjectReferenceIntegrityOptions,
): ProjectReferenceIntegrityDiagnostic[] {
  const severity = options.severity ?? 'error';
  const known = new Set(options.knownAgentSlugs);
  return (
    normalizeProjectAgentScope(project.agents)?.flatMap((agentSlug, index) =>
      known.has(agentSlug)
        ? []
        : [
            {
              code: 'unknown_project_agent' as const,
              severity,
              message: `Project references unknown agent '${agentSlug}'.`,
              path: `agents[${index}]`,
              refType: 'agent' as const,
              refId: agentSlug,
            },
          ],
    ) ?? []
  );
}

export function validateLayoutAgentReferences(
  project: Pick<ProjectConfig, 'agents'>,
  layout: LayoutAgentReferenceShape,
  options: ProjectReferenceIntegrityOptions,
): ProjectReferenceIntegrityDiagnostic[] {
  const severity = options.severity ?? 'error';
  const known = new Set(options.knownAgentSlugs);
  const availableByProject = new Set(
    availableAgentSlugsForProject(project.agents, known),
  );
  const config = layout.config ?? {};
  const availableAgents = Array.isArray(config.availableAgents)
    ? config.availableAgents.filter(
        (value): value is string => typeof value === 'string',
      )
    : [];
  const defaultAgent =
    typeof config.defaultAgent === 'string' ? config.defaultAgent : undefined;

  const diagnostics: ProjectReferenceIntegrityDiagnostic[] = [];
  availableAgents.forEach((agentSlug, index) => {
    if (!known.has(agentSlug)) {
      diagnostics.push({
        code: 'unknown_layout_agent',
        severity,
        message: `Layout references unknown agent '${agentSlug}'.`,
        path: `config.availableAgents[${index}]`,
        refType: 'agent',
        refId: agentSlug,
      });
      return;
    }
    if (!availableByProject.has(agentSlug)) {
      diagnostics.push({
        code: 'layout_agent_outside_project_scope',
        severity,
        message: `Layout agent '${agentSlug}' is outside the project agent scope.`,
        path: `config.availableAgents[${index}]`,
        refType: 'agent',
        refId: agentSlug,
      });
    }
  });

  if (defaultAgent) {
    const layoutAvailable =
      availableAgents.length > 0
        ? new Set(availableAgents)
        : availableByProject;
    if (!known.has(defaultAgent)) {
      diagnostics.push({
        code: 'unknown_layout_agent',
        severity,
        message: `Layout default agent '${defaultAgent}' is unknown.`,
        path: 'config.defaultAgent',
        refType: 'agent',
        refId: defaultAgent,
      });
    } else if (
      !availableByProject.has(defaultAgent) ||
      !layoutAvailable.has(defaultAgent)
    ) {
      diagnostics.push({
        code: 'layout_default_agent_not_available',
        severity,
        message: `Layout default agent '${defaultAgent}' is not available in this project layout.`,
        path: 'config.defaultAgent',
        refType: 'agent',
        refId: defaultAgent,
      });
    }
  }

  return diagnostics;
}
