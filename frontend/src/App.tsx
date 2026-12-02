import { useState, useEffect, useCallback, useRef } from 'react';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import type { TabId } from './components/layout/Sidebar';
import { OverviewView } from './views/OverviewView';
import { ServicesView } from './views/ServicesView';
import { ServiceDetailView } from './views/ServiceDetailView';
import { AlertsView } from './views/AlertsView';
import { IncidentsView } from './views/IncidentsView';
import { Toast, type ToastMessage } from './components/common/Toast';
import { ApiKeyModal } from './components/common/ApiKeyModal';
import { AuthScreen } from './components/auth/AuthScreen';
import { api, ApiError } from './api/client';
import { getNeonJwtToken, isNeonAuthConfigured } from './lib/neon-auth';
import { fetchLatestChecksBounded } from './utils/health-cache';
import { getSavedTimezone, saveTimezone, type TimezoneId } from './utils/timezone';
import type {
  Alert,
  AlertRule,
  AuthSession,
  CreateAlertRuleInput,
  CreateServiceInput,
  DashboardSummary,
  HealthCheckResult,
  Incident,
  ServiceRecord,
  UpdateServiceInput,
} from './types';
import appStyles from './components/layout/AppShell.module.css';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (tabParam === 'services' || tabParam === 'alerts' || tabParam === 'incidents' || tabParam === 'overview') {
        return tabParam;
      }
    }
    return 'overview';
  });
  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [isAuthScreenOpen, setIsAuthScreenOpen] = useState(false);
  const [authPromptReason, setAuthPromptReason] = useState<string | null>(null);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [keyPromptReason, setKeyPromptReason] = useState<string | null>(null);
  const [hasApiKey, setHasApiKey] = useState(() => Boolean(api.getApiKey()));
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);

  // Theme Management (Dark / Light Mode)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const themeParam = params.get('theme');
      if (themeParam === 'light' || themeParam === 'dark') return themeParam;
    }
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('cloudpulse_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('cloudpulse_theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Display Timezone Management (IST default, user switchable)
  const [timezone, setTimezone] = useState<TimezoneId>(() => getSavedTimezone());

  const handleTimezoneChange = useCallback((tz: TimezoneId) => {
    setTimezone(tz);
    saveTimezone(tz);
  }, []);

  // Platform Telemetry State
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [latestChecks, setLatestChecks] = useState<Record<string, HealthCheckResult | null>>({});

  // Polling, Tab Visibility & Concurrency Guards
  const [autoRefreshInterval, setAutoRefreshInterval] = useState<number>(15); // Approved 15s default
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [isTabActive, setIsTabActive] = useState<boolean>(!document.hidden);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState<boolean>(false);
  const isFetchingRef = useRef<boolean>(false);

  // Toast Feedback State
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Register Neon Auth JWT provider when VITE_NEON_AUTH_URL is configured
  useEffect(() => {
    if (isNeonAuthConfigured) {
      api.setTokenProvider(getNeonJwtToken);
    }
    return () => api.setTokenProvider(null);
  }, []);

  // Comprehensive Telemetry Polling (guards against overlapping requests)
  const fetchAllData = useCallback(async (isManual = false) => {
    if (isFetchingRef.current) {
      // Overlapping request prevented
      return;
    }
    isFetchingRef.current = true;

    try {
      if (isManual) setIsRefreshing(true);
      const [sessionData, sumData, svcData, incData, altData, ruleData] = await Promise.all([
        api.getAuthSession().catch(() => null),
        api.getDashboardSummary().catch(() => null),
        api.getServices().catch(() => []),
        api.getIncidents().catch(() => []),
        api.getAlerts().catch(() => []),
        api.getAlertRules().catch(() => []),
      ]);

      if (sessionData) {
        setAuthSession(sessionData);
      }
      setSummary(sumData);
      setServices(svcData);
      setIncidents(incData);
      setAlerts(altData);
      setRules(ruleData);
      setLastRefreshedAt(new Date());

      // Bounded concurrency fetch for each service's latest probe check
      if (svcData.length > 0) {
        const checksMap = await fetchLatestChecksBounded(svcData, 3);
        setLatestChecks(checksMap);
      }
    } catch (err: unknown) {
      console.error('Failed to poll platform telemetry:', err);
    } finally {
      isFetchingRef.current = false;
      if (isManual) setIsRefreshing(false);
      setIsLoading(false);
    }
  }, []);

  // Initial Load with cleanup
  useEffect(() => {
    let ignore = false;
    async function loadInitial() {
      isFetchingRef.current = true;
      try {
        const searchParams =
          typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const oauthError = searchParams?.get('error_description') || searchParams?.get('error');
        const hadOAuthVerifier = Boolean(searchParams?.has('neon_auth_session_verifier'));

        let sessionData = await api.getAuthSession().catch(() => null);

        if (!ignore && oauthError) {
          showToast('error', `Google sign-in failed: ${oauthError}`);
          if (typeof window !== 'undefined') {
            const cleaned = new URL(window.location.href);
            cleaned.searchParams.delete('error');
            cleaned.searchParams.delete('error_description');
            window.history.replaceState(window.history.state, '', cleaned.href);
          }
        } else if (!ignore && hadOAuthVerifier && (!sessionData || !sessionData.authenticated)) {
          showToast(
            'error',
            'Google sign-in returned a verifier, but session exchange failed. Check Neon Auth Trusted Domains & Google OAuth settings.'
          );
        }

        if (!ignore && sessionData && sessionData.keyProvided && sessionData.keyValid === false) {
          api.setApiKey('', false);
          setHasApiKey(false);
          showToast(
            'info',
            sessionData.publicReadAccess
              ? 'Saved API key was invalid and cleared. Switched to read-only mode.'
              : 'Saved API key was invalid and cleared.'
          );
          sessionData = await api.getAuthSession().catch(() => null);
        }

        const [sumData, svcData, incData, altData, ruleData] = await Promise.all([
          api.getDashboardSummary().catch(() => null),
          api.getServices().catch(() => []),
          api.getIncidents().catch(() => []),
          api.getAlerts().catch(() => []),
          api.getAlertRules().catch(() => []),
        ]);

        if (!ignore) {
          setAuthSession(sessionData);
          setSummary(sumData);
          setServices(svcData);
          setIncidents(incData);
          setAlerts(altData);
          setRules(ruleData);
          setLastRefreshedAt(new Date());

          if (svcData.length > 0) {
            const checksMap = await fetchLatestChecksBounded(svcData, 3);
            if (!ignore) setLatestChecks(checksMap);
          }

          const requiresKeyForReads = sessionData
            ? sessionData.authEnabled && !sessionData.publicReadAccess
            : true;

          if (!ignore && requiresKeyForReads && !api.getApiKey()) {
            showToast('info', 'No API key configured. Click "Set API Key" in the top bar to connect.');
          }
        }
      } catch (err: unknown) {
        console.error('Failed to load initial platform telemetry:', err);
      } finally {
        isFetchingRef.current = false;
        if (!ignore) setIsLoading(false);
      }
    }

    loadInitial();
    return () => {
      ignore = true;
    };
  }, [showToast]);

  // Tab Visibility Change Listener: pauses polling when hidden, resumes immediately when visible
  useEffect(() => {
    function handleVisibilityChange() {
      const active = !document.hidden;
      setIsTabActive(active);
      if (active) {
        // Immediately refresh telemetry when returning to the tab
        fetchAllData(false);
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [fetchAllData]);

  // Polling Effect (respects interval and active tab state)
  useEffect(() => {
    if (autoRefreshInterval <= 0 || !isTabActive) return;

    const intervalId = setInterval(() => {
      fetchAllData(false);
    }, autoRefreshInterval * 1000);

    return () => clearInterval(intervalId);
  }, [autoRefreshInterval, isTabActive, fetchAllData]);

  // Keyboard Shortcuts (Alt+1 to Alt+4)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.altKey) {
        if (e.key === '1') {
          setSelectedServiceId(null);
          setActiveTab('overview');
        } else if (e.key === '2') {
          setSelectedServiceId(null);
          setActiveTab('services');
        } else if (e.key === '3') {
          setSelectedServiceId(null);
          setActiveTab('alerts');
        } else if (e.key === '4') {
          setSelectedServiceId(null);
          setActiveTab('incidents');
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  function handleAuthError(err: unknown, requiredAction?: string): boolean {
    if (err instanceof ApiError && err.code === 'Quota Exceeded') {
      return false;
    }

    const isAuthFailure =
      (err instanceof ApiError && (err.status === 401 || err.status === 403)) ||
      (err instanceof Error &&
        (err.message.includes('Authorization') ||
          err.message.includes('Authentication') ||
          err.message.includes('API key') ||
          err.message.includes('not authorized') ||
          err.message.includes('token')));

    if (isAuthFailure) {
      const reason =
        requiredAction ||
        (err instanceof Error ? err.message : 'Sign in or enter an access key to continue.');

      if (isNeonAuthConfigured && !authSession?.authenticated) {
        setAuthPromptReason(reason);
        setIsAuthScreenOpen(true);
      } else {
        setKeyPromptReason(reason);
        setIsKeyModalOpen(true);
      }
      return true;
    }
    return false;
  }

  // Service Mutations with Feedback
  async function handleCreateService(input: CreateServiceInput) {
    try {
      const created = await api.createService(input);
      showToast('success', `Service "${created.name}" registered successfully`);
      await fetchAllData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to register service';
      const prompted = handleAuthError(err, 'Admin API key required to register new services.');
      showToast('error', prompted ? 'Admin API key required to register services.' : msg);
      throw err;
    }
  }

  async function handleUpdateService(id: string, input: UpdateServiceInput) {
    try {
      const updated = await api.updateService(id, input);
      showToast('success', `Service "${updated.name}" updated successfully`);
      await fetchAllData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update service';
      const prompted = handleAuthError(err, 'Admin API key required to update service configuration.');
      showToast('error', prompted ? 'Admin API key required to update services.' : msg);
      throw err;
    }
  }

  async function handleDeleteService(id: string) {
    try {
      await api.deleteService(id);
      showToast('info', 'Service removed from monitoring registry');
      if (selectedServiceId === id) {
        setSelectedServiceId(null);
      }
      await fetchAllData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete service';
      const prompted = handleAuthError(err, 'Admin API key required to delete monitored services.');
      showToast('error', prompted ? 'Admin API key required to delete services.' : msg);
      throw err;
    }
  }

  // Rule Mutations with Feedback
  async function handleCreateRule(input: CreateAlertRuleInput) {
    try {
      const rule = await api.createAlertRule(input);
      showToast('success', `Alert rule "${rule.name}" configured`);
      await fetchAllData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to create alert rule';
      const prompted = handleAuthError(err, 'Admin API key required to create alert rules.');
      showToast('error', prompted ? 'Admin API key required to create alert rules.' : msg);
      throw err;
    }
  }

  async function handleDeleteRule(id: string) {
    try {
      await api.deleteAlertRule(id);
      showToast('info', 'Alert evaluation rule deleted');
      await fetchAllData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete alert rule';
      const prompted = handleAuthError(err, 'Admin API key required to delete alert rules.');
      showToast('error', prompted ? 'Admin API key required to delete alert rules.' : msg);
      throw err;
    }
  }

  // Incident Mutations with Feedback
  async function handleAcknowledgeIncident(id: string) {
    try {
      const inc = await api.acknowledgeIncident(id);
      showToast('info', `Incident acknowledged: "${inc.title}"`);
      await fetchAllData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to acknowledge incident';
      const prompted = handleAuthError(err, 'Operator or Admin API key required to acknowledge incidents.');
      showToast('error', prompted ? 'Operator or Admin key required to acknowledge incidents.' : msg);
      throw err;
    }
  }

  async function handleResolveIncident(id: string) {
    try {
      const inc = await api.resolveIncident(id);
      showToast('success', `Incident resolved: "${inc.title}"`);
      await fetchAllData(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to resolve incident';
      const prompted = handleAuthError(err, 'Operator or Admin API key required to resolve incidents.');
      showToast('error', prompted ? 'Operator or Admin key required to resolve incidents.' : msg);
      throw err;
    }
  }

  const activeIncidentsCount = incidents.filter(
    (i) => i.status === 'OPEN' || i.status === 'ACKNOWLEDGED'
  ).length;
  const firingAlertsCount = alerts.filter((a) => a.status === 'firing').length;

  const enabledServices = services.filter((s) => s.isEnabled);
  const failingCount = summary?.failingServices ?? 0;
  const degradedCount = summary?.degradedServices ?? 0;
  const probeFailingCount = enabledServices.filter((s) => latestChecks[s.id]?.isSuccess === false).length;
  const hasDegradation = failingCount > 0 || degradedCount > 0 || probeFailingCount > 0;

  return (
    <div className={appStyles.container}>
      <Sidebar
        activeTab={activeTab}
        onTabChange={(tab) => {
          setSelectedServiceId(null);
          setActiveTab(tab);
        }}
        activeIncidentsCount={activeIncidentsCount}
        activeAlertsCount={firingAlertsCount}
        healthyServicesCount={
          summary?.healthyServices ??
          services.filter((s) => s.isEnabled && latestChecks[s.id]?.isSuccess !== false).length
        }
        failingServicesCount={Math.max(failingCount + degradedCount, probeFailingCount)}
        totalServicesCount={summary?.totalServices ?? services.length}
        hasDegradation={hasDegradation}
        isMobileOpen={isMobileNavOpen}
        onCloseMobile={() => setIsMobileNavOpen(false)}
      />

      <div className={appStyles.mainWrapper}>
        <Header
          autoRefreshInterval={autoRefreshInterval}
          onIntervalChange={setAutoRefreshInterval}
          onManualRefresh={() => fetchAllData(true)}
          isRefreshing={isRefreshing}
          hasApiKey={hasApiKey}
          authSession={authSession}
          timezone={timezone}
          onTimezoneChange={handleTimezoneChange}
          onOpenAuthScreen={() => {
            setAuthPromptReason(null);
            setIsAuthScreenOpen(true);
          }}
          onOpenKeyModal={() => {
            setKeyPromptReason(null);
            setIsKeyModalOpen(true);
          }}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenMobileNav={() => setIsMobileNavOpen(true)}
        />

        <main className={appStyles.mainContent}>
          {selectedServiceId ? (
            <ServiceDetailView
              serviceId={selectedServiceId}
              services={services}
              timezone={timezone}
              onBack={() => setSelectedServiceId(null)}
            />
          ) : activeTab === 'overview' ? (
            <OverviewView
              summary={summary}
              services={services}
              incidents={incidents}
              alerts={alerts}
              latestChecks={latestChecks}
              onAcknowledgeIncident={handleAcknowledgeIncident}
              onResolveIncident={handleResolveIncident}
              onSelectService={(svcId) => setSelectedServiceId(svcId)}
              isLoading={isLoading}
              lastRefreshedAt={lastRefreshedAt}
              isRefreshing={isRefreshing}
              timezone={timezone}
              workspaceName={authSession?.workspaceName}
              isPublicDemo={authSession?.isPublicDemo ?? true}
            />
          ) : activeTab === 'services' ? (
            <ServicesView
              services={services}
              latestChecks={latestChecks}
              onCreateService={handleCreateService}
              onUpdateService={handleUpdateService}
              onDeleteService={handleDeleteService}
              onInspectTelemetry={(svcId) => setSelectedServiceId(svcId)}
              isLoading={isLoading}
            />
          ) : activeTab === 'alerts' ? (
            <AlertsView
              alerts={alerts}
              rules={rules}
              services={services}
              timezone={timezone}
              onCreateRule={handleCreateRule}
              onDeleteRule={handleDeleteRule}
              isLoading={isLoading}
            />
          ) : (
            <IncidentsView
              incidents={incidents}
              services={services}
              timezone={timezone}
              onAcknowledge={handleAcknowledgeIncident}
              onResolve={handleResolveIncident}
              isLoading={isLoading}
            />
          )}
        </main>
      </div>

      {/* Accessible Toast Notification System */}
      <Toast toasts={toasts} onDismiss={dismissToast} />

      {/* Full-Screen Split Sign In / Sign Up Experience */}
      <AuthScreen
        isOpen={isAuthScreenOpen}
        authSession={authSession}
        promptReason={authPromptReason}
        onClose={() => {
          setIsAuthScreenOpen(false);
          setAuthPromptReason(null);
        }}
        onSwitchToAccessKeys={() => {
          setKeyPromptReason(null);
          setIsKeyModalOpen(true);
        }}
        onAuthChanged={(nextSession) => {
          setHasApiKey(Boolean(api.getApiKey()));
          if (nextSession !== undefined) {
            setAuthSession(nextSession);
          }
          if (nextSession?.authenticated) {
            showToast('success', `Signed in to ${nextSession.workspaceName || 'your workspace'}`);
          } else {
            showToast('info', 'Signed out — viewing public demo workspace');
          }
          fetchAllData(true);
        }}
      />

      {/* Focused API & Workspace Keys Modal */}
      <ApiKeyModal
        isOpen={isKeyModalOpen}
        authSession={authSession}
        promptReason={keyPromptReason}
        onClose={() => {
          setIsKeyModalOpen(false);
          setKeyPromptReason(null);
        }}
        onOpenAuthScreen={() => {
          setAuthPromptReason(null);
          setIsAuthScreenOpen(true);
        }}
        onKeySaved={(key, nextSession) => {
          setHasApiKey(Boolean(key));
          if (nextSession !== undefined) {
            setAuthSession(nextSession);
          }
          if (key && nextSession?.role) {
            const roleName =
              nextSession.role.charAt(0).toUpperCase() + nextSession.role.slice(1);
            showToast('success', `${roleName} access unlocked. Refreshing telemetry...`);
          } else {
            showToast(
              key ? 'success' : 'info',
              key ? 'API key active. Refreshing telemetry...' : 'API key cleared'
            );
          }
          fetchAllData(true);
        }}
      />
    </div>
  );
}

export default App;
