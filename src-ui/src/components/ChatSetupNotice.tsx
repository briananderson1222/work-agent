/**
 * ChatSetupNotice — the model-setup CTA folded into the chat empty state.
 * Replaces the blocking first-run setup launcher: the user sees the chat
 * first and the next step (connect a model) second. Renders nothing once a
 * chat-ready model is configured.
 */

import { useNavigation } from '../contexts/NavigationContext';
import { useSystemStatus } from '../hooks/useSystemStatus';
import {
  buildChatSetupNoticeContent,
  setupTargetPath,
} from './onboardingGateUtils';
import './ChatSetupNotice.css';

export function ChatSetupNotice() {
  const { data: status } = useSystemStatus();
  const { navigate } = useNavigation();

  const content = status ? buildChatSetupNoticeContent(status) : null;
  if (!content) return null;

  return (
    <div className="chat-setup-notice" data-testid="chat-setup-notice">
      <div className="chat-setup-notice__title">{content.title}</div>
      <p className="chat-setup-notice__description">{content.description}</p>
      {content.badges.length > 0 && (
        <div className="chat-setup-notice__badges">
          {content.badges.map((badge) => (
            <span key={badge} className="chat-setup-notice__badge">
              {badge}
            </span>
          ))}
        </div>
      )}
      <div className="chat-setup-notice__actions">
        <button
          type="button"
          className="chat-setup-notice__primary"
          onClick={() => navigate(setupTargetPath(content.actionTarget))}
        >
          {content.actionLabel}
        </button>
        <button
          type="button"
          className="chat-setup-notice__secondary"
          onClick={() => navigate('/connections')}
        >
          View All Connections
        </button>
      </div>
    </div>
  );
}
