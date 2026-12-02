import React, { useState } from 'react';
import { Key, Eye, EyeOff, X, Check, ShieldAlert, Lock, Loader2 } from 'lucide-react';
import { api, ApiError } from '../../api/client';
import type { AuthSession } from '../../types';
import styles from './ApiKeyModal.module.css';

interface ApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onKeySaved: (newKey: string, session?: AuthSession | null) => void;
  authSession?: AuthSession | null;
  promptReason?: string | null;
}

function getBadgeInfo(
  isConfigured: boolean,
  authSession?: AuthSession | null
): { label: string; className: string } {
  if (authSession && !authSession.authEnabled) {
    return { label: 'Open Access', className: styles.statusBadgeConfigured };
  }
  if (authSession?.authenticated && authSession.role) {
    const roleLabel =
      authSession.role.charAt(0).toUpperCase() + authSession.role.slice(1);
    return { label: `${roleLabel} Active`, className: styles.statusBadgeConfigured };
  }
  if (isConfigured) {
    return { label: 'Key Stored', className: styles.statusBadgeConfigured };
  }
  if (authSession?.publicReadAccess) {
    return { label: 'Read-Only', className: styles.statusBadgeReadOnly };
  }
  return { label: 'Unset', className: styles.statusBadgeMissing };
}

const ApiKeyModalContent: React.FC<{
  onClose: () => void;
  onKeySaved: (newKey: string, session?: AuthSession | null) => void;
  authSession?: AuthSession | null;
  promptReason?: string | null;
}> = ({ onClose, onKeySaved, authSession, promptReason }) => {
  const [keyInput, setKeyInput] = useState(() => api.getApiKey() || '');
  const [showKey, setShowKey] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(() => {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('cloudpulse_api_key'));
  });
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentKey = api.getApiKey();
  const isConfigured = Boolean(currentKey && currentKey.trim().length > 0);
  const badge = getBadgeInfo(isConfigured, authSession);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const cleanKey = keyInput.trim();

    if (!cleanKey) {
      api.setApiKey('', false);
      const nextSession = await api.getAuthSession().catch(() => null);
      onKeySaved('', nextSession);
      onClose();
      return;
    }

    setIsVerifying(true);
    try {
      const verifiedSession = await api.verifyApiKey(cleanKey);
      api.setApiKey(cleanKey, rememberDevice);
      onKeySaved(cleanKey, verifiedSession);
      onClose();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        setErrorMsg('Invalid API key. Double-check your Operator or Admin key and try again.');
      } else if (err instanceof Error) {
        setErrorMsg(`Could not verify API key: ${err.message}`);
      } else {
        setErrorMsg('Could not verify API key against backend.');
      }
    } finally {
      setIsVerifying(false);
    }
  }

  async function handleClear() {
    api.setApiKey('', false);
    setKeyInput('');
    setErrorMsg(null);
    const nextSession = await api.getAuthSession().catch(() => null);
    onKeySaved('', nextSession);
    onClose();
  }

  return (
    <div className={styles.overlay} onClick={onClose} role="dialog" aria-modal="true">
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <div className={styles.iconWrapper}>
              <Key size={15} />
            </div>
            <h3 className={styles.title}>API Authentication</h3>
            <span className={badge.className}>{badge.label}</span>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close dialog">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className={styles.body}>
            {promptReason ? (
              <div className={styles.infoBanner}>
                <Lock size={15} />
                <span>{promptReason}</span>
              </div>
            ) : authSession?.publicReadAccess ? (
              <div className={styles.infoBanner}>
                <Lock size={15} />
                <span>
                  Public read mode is active — telemetry views are open. Enter an{' '}
                  <strong>Operator</strong> key to manage incidents, or an{' '}
                  <strong>Admin</strong> key to add/edit services and alert rules.
                </span>
              </div>
            ) : null}

            {errorMsg && (
              <div className={styles.errorBanner} role="alert">
                <ShieldAlert size={15} />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className={styles.inputGroup}>
              <label className={styles.label} htmlFor="api-key-input">
                API Key / Bearer Token
              </label>
              <div className={styles.inputWrapper}>
                <input
                  id="api-key-input"
                  type={showKey ? 'text' : 'password'}
                  className={styles.input}
                  placeholder="Paste your Admin or Operator API key"
                  value={keyInput}
                  onChange={(e) => {
                    setKeyInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  autoFocus
                />
                <button
                  type="button"
                  className={styles.toggleVisibilityBtn}
                  onClick={() => setShowKey(!showKey)}
                  title={showKey ? 'Hide key' : 'Show key'}
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                >
                  {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            <label className={styles.checkboxGroup}>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
              />
              <span>Remember on this browser</span>
            </label>
          </div>

          <div className={styles.footer}>
            {isConfigured ? (
              <button
                type="button"
                className={styles.clearBtn}
                onClick={handleClear}
                disabled={isVerifying}
              >
                Clear Key
              </button>
            ) : (
              <div />
            )}
            <div className={styles.actionGroup}>
              <button
                type="button"
                className={styles.cancelBtn}
                onClick={onClose}
                disabled={isVerifying}
              >
                Cancel
              </button>
              <button type="submit" className={styles.saveBtn} disabled={isVerifying}>
                {isVerifying ? (
                  <>
                    <Loader2 size={14} className={styles.spinning} />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <Check size={14} />
                    <span>Verify &amp; Save</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen,
  onClose,
  onKeySaved,
  authSession,
  promptReason,
}) => {
  if (!isOpen) return null;
  return (
    <ApiKeyModalContent
      onClose={onClose}
      onKeySaved={onKeySaved}
      authSession={authSession}
      promptReason={promptReason}
    />
  );
};
