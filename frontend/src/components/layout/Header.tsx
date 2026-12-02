import React, { useEffect, useState } from 'react';
import { Clock, Key, Lock, ShieldCheck, User, RefreshCw, Sun, Moon, Menu } from 'lucide-react';
import type { AuthSession } from '../../types';
import {
  formatClockTime,
  TIMEZONE_OPTIONS,
  type TimezoneId,
} from '../../utils/timezone';
import styles from './Header.module.css';

interface HeaderProps {
  autoRefreshInterval: number;
  onIntervalChange: (interval: number) => void;
  onManualRefresh: () => void;
  isRefreshing: boolean;
  hasApiKey: boolean;
  authSession?: AuthSession | null;
  timezone: TimezoneId;
  onTimezoneChange: (tz: TimezoneId) => void;
  onOpenAuthScreen: () => void;
  onOpenKeyModal: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenMobileNav?: () => void;
}

function getKeyButtonState(hasApiKey: boolean, authSession?: AuthSession | null): {
  label: string;
  title: string;
  dotClass: string;
  icon: 'shield' | 'lock' | 'key';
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
    return {
      label: 'Workspace Keys',
      title: 'Create and manage shareable API keys for your workspace',
      dotClass: styles.keyDotActive,
      icon: 'key',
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
      label: 'Access Key',
      title: 'Public demo read-only — enter an Admin, Operator, or Workspace key',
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
  timezone,
  onTimezoneChange,
  onOpenAuthScreen,
  onOpenKeyModal,
  theme,
  onToggleTheme,
  onOpenMobileNav,
}) => {
  const [clockText, setClockText] = useState<string>(() => formatClockTime(new Date(), timezone));
  const keyState = getKeyButtonState(hasApiKey, authSession);

  const isSignedInAccount = Boolean(
    authSession?.authenticated && authSession.authMethod === 'neon-auth'
  );
  const accountLabel = isSignedInAccount
    ? (() => {
        const raw = authSession?.user?.name || 'Account';
        return raw.length > 14 ? `${raw.slice(0, 13)}…` : raw;
      })()
    : 'Sign In';

  const workspaceLabel = authSession?.workspaceName || 'Public Demo Workspace';

  useEffect(() => {
    function updateClock() {
      setClockText(formatClockTime(new Date(), timezone));
    }

    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [timezone]);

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
        <div className={styles.brand} aria-label="CloudPulse">
          <span className={styles.wordmarkText}>
            <span className={styles.wordmarkGlowChar}>C</span>
            <span>loud</span>
            <span className={styles.wordmarkGlowChar}>P</span>
            <span>ulse</span>
          </span>
          <svg
            className={styles.wordmarkCloudPulseLine}
            viewBox="0 0 112 8"
            fill="none"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="cpWordmarkGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.25" />
                <stop offset="45%" stopColor="#34D399" stopOpacity="0.95" />
                <stop offset="78%" stopColor="#10B981" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.25" />
              </linearGradient>
            </defs>
            <path
              d="M1 6 H28 Q34 1.5 41 4 Q48 0.5 55 4.2 Q61 2 66 5.5 L72 5.5 L75 1.5 L79 7 L82.5 5.5 H111"
              stroke="url(#cpWordmarkGrad)"
              strokeWidth="1.45"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <div
          className={styles.workspaceTag}
          title={
            autoRefreshInterval > 0
              ? `${workspaceLabel} · Polling every ${autoRefreshInterval}s`
              : `${workspaceLabel} · Polling paused`
          }
        >
          <span
            className={`${styles.liveStreamDot} ${
              autoRefreshInterval === 0 ? styles.liveStreamPaused : ''
            }`}
          />
          <span>{workspaceLabel}</span>
        </div>
      </div>

      <div className={styles.rightSection}>
        <div className={styles.telemetryGroup} title="Platform clock & display timezone">
          <div className={styles.clockSegment}>
            <Clock size={13} className={styles.clockIcon} />
            <span>{clockText}</span>
          </div>
          <select
            className={styles.tzSelect}
            value={timezone}
            onChange={(e) => onTimezoneChange(e.target.value as TimezoneId)}
            aria-label="Display timezone"
            title="Change display timezone"
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.id} value={tz.id}>
                {tz.label}
              </option>
            ))}
          </select>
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
            <RefreshCw size={13} className={isRefreshing ? styles.spinning : ''} />
            <span>Refresh</span>
          </button>

          <span className={styles.headerDivider} aria-hidden="true" />

          <button
            className={styles.keyBtn}
            onClick={onOpenKeyModal}
            title={keyState.title}
            aria-label="Configure API or workspace access key"
          >
            {keyState.icon === 'shield' ? (
              <ShieldCheck size={14} />
            ) : keyState.icon === 'lock' ? (
              <Lock size={14} />
            ) : (
              <Key size={14} />
            )}
            <span>{keyState.label}</span>
            <span className={keyState.dotClass} />
          </button>

          <button
            className={isSignedInAccount ? styles.keyBtn : styles.accountBtn}
            onClick={onOpenAuthScreen}
            title={
              isSignedInAccount
                ? `Signed in to ${authSession?.workspaceName || 'your workspace'}`
                : 'Sign in or create a private CloudPulse workspace'
            }
            aria-label={isSignedInAccount ? 'Manage account' : 'Sign in or create account'}
          >
            <User size={14} />
            <span>{accountLabel}</span>
            {isSignedInAccount && <span className={styles.keyDotActive} />}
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
