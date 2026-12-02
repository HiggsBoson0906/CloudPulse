import React, { useEffect, useState } from 'react';
import { Clock, Key, Lock, ShieldCheck, User, RefreshCw, Sun, Moon, Menu } from 'lucide-react';
import type { AuthSession } from '../../types';
import styles from './Header.module.css';

/** Cloud-loop SVG logo matching the reference design */
function CloudLoopLogo({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Cloud body */}
      <path
        d="M6.5 19C4.01 19 2 16.99 2 14.5C2 12.29 3.61 10.45 5.74 10.07C5.72 9.88 5.71 9.69 5.71 9.5C5.71 6.46 8.17 4 11.21 4C13.58 4 15.62 5.47 16.5 7.55C16.73 7.52 16.96 7.5 17.2 7.5C19.85 7.5 22 9.65 22 12.3C22 14.61 20.38 16.56 18.2 17.07"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Loop/infinity path inside cloud */}
      <path
        d="M9 16C9 16 8 14.5 9.5 13.5C11 12.5 13 13.5 13 15C13 16.5 15 17.5 16.5 16.5C18 15.5 17 14 17 14"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface HeaderProps {
  autoRefreshInterval: number; // in seconds (0 = paused)
  onIntervalChange: (interval: number) => void;
  onManualRefresh: () => void;
  isRefreshing: boolean;
  hasApiKey: boolean;
  authSession?: AuthSession | null;
  onOpenKeyModal: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenMobileNav?: () => void;
}

function getKeyButtonState(hasApiKey: boolean, authSession?: AuthSession | null): {
  label: string;
  title: string;
  dotClass: string;
  icon: 'shield' | 'lock' | 'key' | 'user';
} {
  if (authSession && !authSession.authEnabled) {
    return {
      label: 'Open Mode',
      title: 'Authentication is disabled on the backend',
      dotClass: styles.keyDotActive,
      icon: 'shield',
    };
  }

  if (authSession?.authenticated && authSession.authMethod === 'neon-auth') {
    const display = authSession.user?.name || 'Workspace';
    return {
      label: display.length > 16 ? `${display.slice(0, 15)}…` : display,
      title: `Signed in to ${authSession.workspaceName || 'your workspace'} (Click to manage keys & account)`,
      dotClass: styles.keyDotActive,
      icon: 'user',
    };
  }

  if (authSession?.authenticated && authSession.role) {
    const roleLabel = authSession.role.charAt(0).toUpperCase() + authSession.role.slice(1);
    return {
      label: `${roleLabel} Key`,
      title: `Authenticated as ${authSession.name} (${authSession.workspaceName || 'Workspace'})`,
      dotClass: authSession.role === 'viewer' ? styles.keyDotReadOnly : styles.keyDotActive,
      icon: authSession.role === 'admin' ? 'shield' : 'key',
    };
  }

  if (hasApiKey) {
    return {
      label: 'Key Active',
      title: 'API Key Configured (Click to change)',
      dotClass: styles.keyDotActive,
      icon: 'key',
    };
  }

  if (authSession?.publicReadAccess) {
    return {
      label: 'Read-Only',
      title: 'Public demo read-only — click to sign in or enter an access key',
      dotClass: styles.keyDotReadOnly,
      icon: 'lock',
    };
  }

  return {
    label: 'Set API Key',
    title: 'API Key Missing (Click to configure)',
    dotClass: styles.keyDotMissing,
    icon: 'key',
  };
}

export const Header: React.FC<HeaderProps> = ({
  autoRefreshInterval,
  onIntervalChange,
  onManualRefresh,
  isRefreshing,
  hasApiKey,
  authSession,
  onOpenKeyModal,
  theme,
  onToggleTheme,
  onOpenMobileNav,
}) => {
  const [utcTime, setUtcTime] = useState<string>('');
  const keyState = getKeyButtonState(hasApiKey, authSession);

  useEffect(() => {
    function updateClock() {
      const now = new Date();
      const hours = String(now.getUTCHours()).padStart(2, '0');
      const mins = String(now.getUTCMinutes()).padStart(2, '0');
      const secs = String(now.getUTCSeconds()).padStart(2, '0');
      setUtcTime(`${hours}:${mins}:${secs} UTC`);
    }

    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header className={styles.header}>
      <div className={styles.leftSection}>
        {onOpenMobileNav && (
          <button
            className={styles.mobileMenuBtn}
            onClick={onOpenMobileNav}
            aria-label="Open Navigation Rail"
            title="Open navigation rail"
          >
            <Menu size={18} />
          </button>
        )}
        <div className={styles.brand}>
          <CloudLoopLogo size={24} />
          <span>CloudPulse</span>
        </div>
      </div>

      <div className={styles.rightSection}>
        <div className={styles.clock} title="Platform synchronized UTC time">
          <Clock size={14} />
          <span>{utcTime}</span>
        </div>

        <div className={styles.refreshControls}>
          <select
            className={styles.refreshSelect}
            value={autoRefreshInterval}
            onChange={(e) => onIntervalChange(Number(e.target.value))}
            aria-label="Telemetry polling rate"
          >
            <option value={5}>Poll: 5s</option>
            <option value={15}>Poll: 15s (Default)</option>
            <option value={30}>Poll: 30s</option>
            <option value={0}>Polling: Paused</option>
          </select>

          <button
            className={styles.refreshBtn}
            onClick={onManualRefresh}
            disabled={isRefreshing}
            title="Refresh telemetry immediately"
            aria-label="Refresh telemetry data"
          >
            <RefreshCw size={14} className={isRefreshing ? styles.spinning : ''} />
            <span>Refresh</span>
          </button>

          <button
            className={styles.keyBtn}
            onClick={onOpenKeyModal}
            title={keyState.title}
            aria-label="Configure API authentication key"
          >
            {keyState.icon === 'shield' ? (
              <ShieldCheck size={14} />
            ) : keyState.icon === 'user' ? (
              <User size={14} />
            ) : keyState.icon === 'lock' ? (
              <Lock size={14} />
            ) : (
              <Key size={14} />
            )}
            <span>{keyState.label}</span>
            <span className={keyState.dotClass} />
          </button>

          <button
            className={styles.themeBtn}
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to Warm Parchment Light Theme' : 'Switch to Obsidian Black Dark Theme'}
            aria-label={theme === 'dark' ? 'Switch to Warm Parchment Light Theme' : 'Switch to Obsidian Black Dark Theme'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </div>
    </header>
  );
};
