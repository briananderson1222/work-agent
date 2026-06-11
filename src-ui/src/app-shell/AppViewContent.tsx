import { FullScreenLoader } from '@stallion-ai/sdk';
import { NewProjectModal } from '../components/NewProjectModal';
import { NotificationsPage } from '../pages/NotificationsPage';
import { ProfilePage } from '../pages/ProfilePage';
import type { AgentSummary, NavigationView } from '../types';
import { ACPConnectionsView } from '../views/ACPConnectionsView';
import { AgentsView } from '../views/AgentsView';
import { ConnectionsHub } from '../views/ConnectionsHub';
import { IntegrationsView } from '../views/IntegrationsView';
import { KnowledgeConnectionView } from '../views/KnowledgeConnectionView';
import { MonitoringViewWithBoundary as MonitoringView } from '../views/MonitoringView';
import { PlaybooksView } from '../views/PlaybooksView';
import { ProjectPage } from '../views/ProjectPage';
import { ProjectSettingsView } from '../views/ProjectSettingsView';
import { ProviderSettingsView } from '../views/ProviderSettingsView';
import { RegistryView } from '../views/RegistryView';
import { ReviewQueueView } from '../views/ReviewQueueView';
import { RuntimeConnectionView } from '../views/RuntimeConnectionView';
import { ScheduleView } from '../views/ScheduleView';
import { SessionBoardView } from '../views/SessionBoardView';
import { SettingsView } from '../views/SettingsView';
import { ToolManagementView } from '../views/ToolManagementView';
import { WorkflowManagementView } from '../views/WorkflowManagementView';
import { ProjectLayoutRenderer } from './ProjectLayoutRenderer';

export function AppViewContent({
  currentView,
  agents,
  apiBase,
  availableModels,
  defaultModel,
  onNavigate,
  onNavigateHome,
  onSettingsSaved,
}: {
  currentView: NavigationView;
  agents: AgentSummary[];
  apiBase: string;
  availableModels: unknown;
  defaultModel?: string;
  onNavigate: (view: NavigationView) => void;
  onNavigateHome: () => void;
  onSettingsSaved: () => void;
}) {
  if (currentView.type === 'home') {
    // Root route while the home effect resolves the last-viewed or seeded
    // project chat — never flash the project-creation form here.
    return <FullScreenLoader label="workspace" />;
  }
  if (
    currentView.type === 'agents' ||
    currentView.type === 'agent-detail' ||
    currentView.type === 'agent-new' ||
    currentView.type === 'agent-edit'
  ) {
    return (
      <AgentsView
        agents={agents}
        apiBase={apiBase}
        availableModels={availableModels}
        defaultModel={defaultModel}
        onNavigate={onNavigate}
      />
    );
  }

  if (currentView.type === 'playbooks' || currentView.type === 'prompts') {
    return <PlaybooksView />;
  }
  if (currentView.type === 'registry') {
    return (
      <RegistryView
        initialTab={currentView.tab}
        initialItemId={currentView.itemId}
      />
    );
  }
  if (currentView.type === 'review-queue') {
    return <ReviewQueueView />;
  }
  if (currentView.type === 'connections') {
    return <ConnectionsHub />;
  }
  if (currentView.type === 'connections-providers') {
    return <ProviderSettingsView onNavigate={onNavigate} />;
  }
  if (currentView.type === 'connections-provider-edit') {
    return (
      <ProviderSettingsView
        selectedProviderId={currentView.id}
        onNavigate={onNavigate}
      />
    );
  }
  if (currentView.type === 'connections-runtime-edit') {
    return (
      <RuntimeConnectionView
        selectedRuntimeId={currentView.id}
        onNavigate={onNavigate}
      />
    );
  }
  if (currentView.type === 'connections-runtimes') {
    return <RuntimeConnectionView onNavigate={onNavigate} />;
  }
  if (currentView.type === 'connections-acp') {
    return <ACPConnectionsView agents={agents} onNavigate={onNavigate} />;
  }
  if (
    currentView.type === 'connections-tools' ||
    currentView.type === 'connections-tool-edit'
  ) {
    return <IntegrationsView />;
  }
  if (currentView.type === 'connections-knowledge') {
    return <KnowledgeConnectionView />;
  }
  if (currentView.type === 'project-new') {
    return (
      <NewProjectModal
        isOpen
        onClose={() => {
          if (window.location.pathname === '/projects/new') {
            onNavigateHome();
          }
        }}
      />
    );
  }
  if (currentView.type === 'project-edit') {
    return <ProjectSettingsView slug={currentView.slug} />;
  }
  if (currentView.type === 'layout') {
    return (
      <ProjectLayoutRenderer
        projectSlug={currentView.projectSlug}
        layoutSlug={currentView.layoutSlug}
      />
    );
  }
  if (currentView.type === 'project') {
    return <ProjectPage slug={currentView.slug} />;
  }
  if (currentView.type === 'project-session-board') {
    return <SessionBoardView projectSlug={currentView.slug} />;
  }
  if (currentView.type === 'agent-tools') {
    return (
      <ToolManagementView
        apiBase={apiBase}
        agentSlug={currentView.slug}
        agentName={
          agents.find((agent) => agent.slug === currentView.slug)?.name ||
          currentView.slug
        }
        onBack={onNavigateHome}
      />
    );
  }
  if (currentView.type === 'workflows') {
    return (
      <WorkflowManagementView
        agentSlug={currentView.slug}
        agentName={
          agents.find((agent) => agent.slug === currentView.slug)?.name ||
          currentView.slug
        }
        onBack={onNavigateHome}
      />
    );
  }
  if (currentView.type === 'settings') {
    return (
      <SettingsView
        onBack={onNavigateHome}
        onSaved={onSettingsSaved}
        onNavigate={onNavigate}
      />
    );
  }
  if (currentView.type === 'profile') {
    return <ProfilePage />;
  }
  if (currentView.type === 'notifications') {
    return <NotificationsPage />;
  }
  if (currentView.type === 'monitoring') {
    return <MonitoringView />;
  }
  if (currentView.type === 'schedule') {
    return <ScheduleView />;
  }

  return null;
}
