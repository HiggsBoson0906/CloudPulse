import React, { useEffect, useState } from 'react';
import {
  Key,
  Eye,
  EyeOff,
  X,
  Check,
  ShieldAlert,
  Lock,
  Loader2,
  Trash2,
  Copy,
  Plus,
  User,
} from 'lucide-react';
import { api, ApiError } from '../../api/client';
import type { AuthRole, AuthSession, WorkspaceApiKey, WorkspaceInfo } from '../../types';
import styles from './ApiKeyModal.module.css';

interface ApiKeyModalProps {
  isOpen: boolean;
  onClose: () => void;
  onKeySaved: (newKey: string, session?: AuthSession | null) => void;
  onOpenAuthScreen?: () => void;
  authSession?: AuthSession | null;
  promptReason?: string | null;
}

function getKeyStrength(key: string): { label: string; isStrong: boolean } | null {
  const trimmed = key.trim();
  if (!trimmed) return null;
  if (trimmed.length >= 24) return { label: 'Strong key', isStrong: true };
  if (trimmed.length >= 12) return { label: 'Fair passphrase', isStrong: true };
  return { label: 'Short passphrase (easy to guess — fine for casual demos)', isStrong: false };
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
  onOpenAuthScreen?: () => void;
  authSession?: AuthSession | null;
  promptReason?: string | null;
}> = ({ onClose, onKeySaved, onOpenAuthScreen, authSession, promptReason }) => {
  const canManageKeys = Boolean(authSession?.canAdmin);
  const [activeTab, setActiveTab] = useState<'manage' | 'enter'>(
    canManageKeys ? 'manage' : 'enter'
  );

  // Enter Access Key state
  const [keyInput, setKeyInput] = useState(() => api.getApiKey() || '');
  const [showKey, setShowKey] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(() => {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem('cloudpulse_api_key'));
  });
  const [isVerifying, setIsVerifying] = useState(false);

  // Workspace shareable key management state
  const [workspaceInfo, setWorkspaceInfo] = useState<WorkspaceInfo | null>(null);
  const [workspaceKeys, setWorkspaceKeys] = useState<WorkspaceApiKey[]>([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyRole, setNewKeyRole] = useState<AuthRole>('admin');
  const [newKeySecret, setNewKeySecret] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedCreatedKey, setCopiedCreatedKey] = useState(false);
  const [isCreatingKey, setIsCreatingKey] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentKey = api.getApiKey();
  const isConfigured = Boolean(currentKey && currentKey.trim().length > 0);
  const badge = getBadgeInfo(isConfigured, authSession);
  const keyStrength = getKeyStrength(newKeySecret);

  useEffect(() => {
    let ignore = false;
    async function loadWorkspaceDetails() {
      if (!authSession?.canAdmin) return;
      try {
        const [ws, keys] = await Promise.all([
          api.getWorkspace().catch(() => null),
          api.listWorkspaceKeys().catch(() => []),
        ]);
        if (!ignore) {
          setWorkspaceInfo(ws);
          setWorkspaceKeys(keys);
        }
      } catch {
        // Ignore non-fatal load failures
      }
    }
    loadWorkspaceDetails();
    return () => {
      ignore = true;
    };
  }, [authSession?.canAdmin, authSession?.workspaceId]);

  async function handleSaveKey(e: React.FormEvent) {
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
        setErrorMsg('Invalid access key. Double-check your key and try again.');
      } else if (err instanceof Error) {
        setErrorMsg(`Could not verify access key: ${err.message}`);
      } else {
        setErrorMsg('Could not verify access key against backend.');
      }
    } finally {
      setIsVerifying(false);
    }
  }

  async function handleClearKey() {
    api.setApiKey('', false);
    setKeyInput('');
    setErrorMsg(null);
    const nextSession = await api.getAuthSession().catch(() => null);
    onKeySaved('', nextSession);
    onClose();
  }

  async function handleCreateWorkspaceKey(e: React.FormEvent) {
    e.preventDefault();
    if (!newKeyName.trim()) {
      setErrorMsg('Please give your access key a label (e.g. "My Key" or "Team").');
      return;
    }

    setErrorMsg(null);
    setIsCreatingKey(true);
    try {
      const created = await api.createWorkspaceKey({
        name: newKeyName.trim(),
        role: newKeyRole,
        key: newKeySecret.trim() || undefined,
      });
      setCreatedRawKey(created.rawKey);
      setCopiedCreatedKey(false);
      setWorkspaceKeys((prev) => [created.key, ...prev]);
      setNewKeyName('');
      setNewKeySecret('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create workspace key');
    } finally {
      setIsCreatingKey(false);
    }
  }

  async function handleDeleteWorkspaceKey(id: string) {
    setErrorMsg(null);
    try {
      await api.deleteWorkspaceKey(id);
      setWorkspaceKeys((prev) => prev.filter((k) => k.id !== id));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete key');
    }
  }

  return (
    <div className={styles.overlay} onClick={onClose} role="dialog" aria-modal="true">
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <div className={styles.iconWrapper}>
              <Key size={15} />
            </div>
            <h3 className={styles.title}>API &amp; Workspace Keys</h3>
            <span className={badge.className}>{badge.label}</span>
          </div>
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close dialog">
            <X size={16} />
          </button>
        </div>

        {canManageKeys && (
          <div className={styles.tabs}>
            <button
              type="button"
              className={`${styles.tabBtn} ${activeTab === 'manage' ? styles.tabBtnActive : ''}`}
              onClick={() => {
                setActiveTab('manage');
                setErrorMsg(null);
              }}
            >
              <Plus size={13} />
              <span>Workspace Keys</span>
            </button>
            <button
              type="button"
              className={`${styles.tabBtn} ${activeTab === 'enter' ? styles.tabBtnActive : ''}`}
              onClick={() => {
                setActiveTab('enter');
                setErrorMsg(null);
              }}
            >
              <Key size={13} />
              <span>Switch Active Key</span>
            </button>
          </div>
        )}

        {canManageKeys && activeTab === 'manage' ? (
          <div className={styles.body}>
            {errorMsg && (
              <div className={styles.errorBanner} role="alert">
                <ShieldAlert size={15} />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className={styles.workspaceCard}>
              <div className={styles.workspaceMeta}>
                <span className={styles.workspaceName}>
                  {workspaceInfo?.name || authSession?.workspaceName || 'Workspace'}
                </span>
                <span className={styles.workspaceSub}>
                  {workspaceInfo?.maxServices
                    ? `${workspaceInfo.serviceCount} / ${workspaceInfo.maxServices} services`
                    : `${workspaceInfo?.serviceCount ?? 0} services`}
                </span>
              </div>
            </div>

            <div className={styles.sectionTitle}>Create Shareable Key</div>
            <form
              onSubmit={handleCreateWorkspaceKey}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className={styles.keyCreateRow}>
                <input
                  type="text"
                  className={styles.input}
                  placeholder="Key label (e.g. Teammate)"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  style={{ paddingRight: 14 }}
                />
                <select
                  className={styles.select}
                  value={newKeyRole}
                  onChange={(e) => setNewKeyRole(e.target.value as AuthRole)}
                  aria-label="Key role"
                >
                  <option value="admin">Admin</option>
                  <option value="operator">Operator</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>

              <input
                type="text"
                className={styles.input}
                placeholder="Custom key (e.g. Potato) or leave blank to auto-generate"
                value={newKeySecret}
                onChange={(e) => setNewKeySecret(e.target.value)}
                style={{ paddingRight: 14 }}
              />

              {keyStrength && (
                <div className={styles.strengthRow}>
                  <span className={keyStrength.isStrong ? styles.strengthStrong : styles.strengthWeak}>
                    {keyStrength.label}
                  </span>
                </div>
              )}

              <button
                type="submit"
                className={styles.saveBtn}
                disabled={isCreatingKey}
                style={{ alignSelf: 'flex-end' }}
              >
                {isCreatingKey ? (
                  <Loader2 size={14} className={styles.spinning} />
                ) : (
                  <Plus size={14} />
                )}
                <span>{newKeySecret.trim() ? 'Save Custom Key' : 'Generate Key'}</span>
              </button>
            </form>

            {createdRawKey && (
              <div className={styles.createdKeyBox}>
                <span>{createdRawKey}</span>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => {
                    navigator.clipboard?.writeText(createdRawKey);
                    setCopiedCreatedKey(true);
                  }}
                  title="Copy key"
                  aria-label="Copy created key"
                >
                  {copiedCreatedKey ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            )}

            {workspaceKeys.length > 0 && (
              <>
                <div className={styles.sectionTitle}>Active Workspace Keys</div>
                <div className={styles.keyList}>
                  {workspaceKeys.map((k) => (
                    <div key={k.id} className={styles.keyItem}>
                      <div className={styles.keyItemInfo}>
                        <span className={styles.keyItemName}>{k.name}</span>
                        <span className={styles.keyItemMeta}>
                          {k.role.toUpperCase()} · {k.keyHint}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        onClick={() => handleDeleteWorkspaceKey(k.id)}
                        title="Revoke key"
                        aria-label={`Revoke ${k.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : (
          <form onSubmit={handleSaveKey}>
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
                    Paste a shared <strong>Workspace Key</strong> (e.g. <code>Potato</code>) or an{' '}
                    <strong>Admin / Operator Key</strong> to unlock write access.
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
                  Access Key / Bearer Token
                </label>
                <div className={styles.inputWrapper}>
                  <input
                    id="api-key-input"
                    type={showKey ? 'text' : 'password'}
                    className={styles.input}
                    placeholder="Paste your Workspace, Operator, or Admin key"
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

              {onOpenAuthScreen && authSession?.authMethod !== 'neon-auth' && (
                <button
                  type="button"
                  className={styles.inlineLinkBtn}
                  onClick={() => {
                    onClose();
                    onOpenAuthScreen();
                  }}
                >
                  <User size={12} style={{ marginRight: 5, verticalAlign: 'middle' }} />
                  Want your own private workspace? Sign in instead
                </button>
              )}
            </div>

            <div className={styles.footer}>
              {isConfigured ? (
                <button
                  type="button"
                  className={styles.clearBtn}
                  onClick={handleClearKey}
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
        )}
      </div>
    </div>
  );
};

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({
  isOpen,
  onClose,
  onKeySaved,
  onOpenAuthScreen,
  authSession,
  promptReason,
}) => {
  if (!isOpen) return null;
  return (
    <ApiKeyModalContent
      onClose={onClose}
      onKeySaved={onKeySaved}
      onOpenAuthScreen={onOpenAuthScreen}
      authSession={authSession}
      promptReason={promptReason}
    />
  );
};
