/**
 * OnboardingGate keeps initial server-connect failures blocking, but backend
 * setup is now non-blocking so the rest of the app remains usable while
 * testing provider integrations. Model-setup guidance lives in the chat empty
 * state (ChatSetupNotice), not here.
 */

import { ConnectionManagerModal, useConnections } from '@stallion-ai/connect';
import { FullScreenError, FullScreenLoader } from '@stallion-ai/sdk';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useSystemStatus } from '../hooks/useSystemStatus';
import { checkServerHealth } from '../lib/serverHealth';
import './OnboardingGate.css';

export function OnboardingGate({ children }: { children: ReactNode }) {
  const { data: status, isLoading, isError } = useSystemStatus();
  const { apiBase, activeConnection } = useConnections();
  const [showModal, setShowModal] = useState(false);

  const wasConnected = useRef(false);
  const hasShownError = useRef(false);

  useEffect(() => {
    if (status?.ready) {
      wasConnected.current = true;
      hasShownError.current = false;
    }
  }, [status]);

  if (isLoading && !hasShownError.current) {
    return <FullScreenLoader label="loading" />;
  }

  if (isError || !status) {
    hasShownError.current = true;

    if (wasConnected.current) {
      return (
        <>
          <ReconnectBanner
            serverName={activeConnection?.name || apiBase}
            onManage={() => setShowModal(true)}
          />
          {children}
          <ConnectionManagerModal
            isOpen={showModal}
            onClose={() => setShowModal(false)}
            checkHealth={checkServerHealth}
          />
        </>
      );
    }

    return (
      <>
        <FullScreenError
          title="Can't reach server"
          description={`Could not connect to ${apiBase}. If connecting from another device, use your server's IP address instead of localhost.`}
          onRetry={() => setShowModal(true)}
          retryLabel="Manage Connections"
        />
        <ConnectionManagerModal
          isOpen={showModal}
          onClose={() => setShowModal(false)}
          checkHealth={checkServerHealth}
        />
      </>
    );
  }

  return (
    <>
      {children}
      <ConnectionManagerModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        checkHealth={checkServerHealth}
      />
    </>
  );
}

function ReconnectBanner({
  serverName,
  onManage,
}: {
  serverName: string;
  onManage: () => void;
}) {
  return (
    <div className="onboarding-reconnect-banner">
      <span>
        Lost connection to <strong>{serverName}</strong>. The app is still
        usable; changes may not save.
      </span>
      <button
        type="button"
        onClick={onManage}
        className="onboarding-reconnect-banner__manage"
      >
        Manage
      </button>
    </div>
  );
}
