import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  Loader2,
  ShieldAlert,
  MailCheck,
  Key,
  LogOut,
  Check,
} from 'lucide-react';
import { api } from '../../api/client';
import {
  cacheNeonJwtToken,
  getNeonJwtToken,
  isNeonAuthConfigured,
  neonAuthClient,
} from '../../lib/neon-auth';
import type { AuthSession } from '../../types';
import styles from './AuthScreen.module.css';

interface AuthScreenProps {
  isOpen: boolean;
  initialMode?: 'signin' | 'signup';
  authSession?: AuthSession | null;
  promptReason?: string | null;
  onClose: () => void;
  onAuthChanged: (session?: AuthSession | null) => void;
  onSwitchToAccessKeys: () => void;
}

interface NeonEmailOtpClient {
  emailOtp?: {
    verifyEmail: (opts: { email: string; otp: string }) => Promise<{ error?: { message?: string } | null }>;
    sendVerificationOtp: (opts: {
      email: string;
      type: 'email-verification';
    }) => Promise<{ error?: { message?: string } | null }>;
  };
}

const SLIDES = [
  {
    headline: 'Real-Time Health.\nZero Blind Spots.',
    subcopy: 'Continuous HTTP probes, P95 latency rollups, and instant incident detection across your services.',
    badge: 'PROBE STREAM · 18ms P95 · 99.98% UP',
  },
  {
    headline: 'Isolated Workspaces.\nBuilt for Teams.',
    subcopy: 'Every account gets a private monitoring workspace with shareable role-based access keys.',
    badge: 'WORKSPACE ISOLATION · RLS + RBAC',
  },
  {
    headline: 'Every Millisecond.\nMeasured.',
    subcopy: 'SSRF-hardened probes, cooldown-protected alerts, and clear incident triage from one console.',
    badge: 'ALERT ENGINE · DEDUPLICATED · ACTIVE',
  },
];

function CloudLoopLogo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6.5 19C4.01 19 2 16.99 2 14.5C2 12.29 3.61 10.45 5.74 10.07C5.72 9.88 5.71 9.69 5.71 9.5C5.71 6.46 8.17 4 11.21 4C13.58 4 15.62 5.47 16.5 7.55C16.73 7.52 16.96 7.5 17.2 7.5C19.85 7.5 22 9.65 22 12.3C22 14.61 20.38 16.56 18.2 17.07"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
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

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

/**
 * Real-time animated telemetry canvas: sweeping pulse waves, latency ticks,
 * and service probe nodes sending health packets across the monitoring mesh.
 */
const TelemetryCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animId = 0;
    let width = 0;
    let height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const nodes = [
      { rx: 0.2, ry: 0.25, label: 'edge-api · 18ms' },
      { rx: 0.54, ry: 0.19, label: 'auth-svc · 24ms' },
      { rx: 0.8, ry: 0.28, label: 'neon-db · 11ms' },
      { rx: 0.36, ry: 0.39, label: 'alert-engine' },
      { rx: 0.68, ry: 0.41, label: 'probe-worker' },
    ];

    const links: [number, number][] = [
      [0, 1],
      [1, 2],
      [0, 3],
      [3, 4],
      [1, 4],
      [4, 2],
    ];

    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener('resize', resize);

    function drawFrame(nowMs: number) {
      if (!ctx || width === 0 || height === 0) return;
      ctx.clearRect(0, 0, width, height);

      const t = prefersReduced ? 0 : nowMs * 0.001;

      // 0. Subtle radar arcs around central hub
      const hubX = width * 0.54;
      const hubY = height * 0.29;
      for (let r = 1; r <= 3; r++) {
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.09 - r * 0.02})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(hubX, hubY, r * 48 + Math.sin(t * 1.4 + r) * 3, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 1. Subtle calibrated baseline coordinate ticks in mid-band (above bottom copy)
      const waveCenterY = height * 0.54;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 1;
      for (let x = 24; x < width - 24; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, waveCenterY - 4);
        ctx.lineTo(x, waveCenterY + 4);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(20, waveCenterY);
      ctx.lineTo(width - 20, waveCenterY);
      ctx.stroke();

      // 2. Service mesh links & animated telemetry packets
      for (let i = 0; i < links.length; i++) {
        const [aIdx, bIdx] = links[i];
        const a = nodes[aIdx];
        const b = nodes[bIdx];
        const ax = a.rx * width;
        const ay = a.ry * height;
        const bx = b.rx * width;
        const by = b.ry * height;

        ctx.strokeStyle = 'rgba(52, 211, 153, 0.16)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();

        // Animated pulse packet traveling along edge
        const progress = (t * 0.42 + i * 0.27) % 1;
        const px = ax + (bx - ax) * progress;
        const py = ay + (by - ay) * progress;

        ctx.fillStyle = 'rgba(16, 185, 129, 0.9)';
        ctx.beginPath();
        ctx.arc(px, py, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Service nodes with subtle breathing rings
      ctx.font = '11px "IBM Plex Mono", ui-monospace, monospace';
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const nx = n.rx * width;
        const ny = n.ry * height;
        const ringPulse = 7 + Math.sin(t * 2.2 + i * 1.3) * 2.5;

        ctx.strokeStyle = 'rgba(16, 185, 129, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(nx, ny, ringPulse, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#10B981';
        ctx.beginPath();
        ctx.arc(nx, ny, 3.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(229, 231, 235, 0.58)';
        ctx.fillText(n.label, nx + 10, ny + 4);
      }

      // 4. Live CloudPulse heartbeat waveform sweep
      const sweepSpan = width - 40;
      const headProgress = prefersReduced ? 0.72 : (t * 0.28) % 1;
      const headX = 20 + headProgress * sweepSpan;

      function samplePulseY(x: number): number {
        const norm = (x - 20) / Math.max(1, sweepSpan);
        const beatPhase = (norm * 2.6 - t * 0.12) % 1;
        const wrapped = beatPhase < 0 ? beatPhase + 1 : beatPhase;
        let spike = 0;
        if (wrapped > 0.42 && wrapped < 0.46) {
          spike = -14 * Math.sin(((wrapped - 0.42) / 0.04) * Math.PI);
        } else if (wrapped >= 0.46 && wrapped < 0.52) {
          spike = 36 * Math.sin(((wrapped - 0.46) / 0.06) * Math.PI) * -1;
        } else if (wrapped >= 0.52 && wrapped < 0.57) {
          spike = 18 * Math.sin(((wrapped - 0.52) / 0.05) * Math.PI);
        }
        const ambient = Math.sin(x * 0.025 + t * 1.8) * 3.5;
        return waveCenterY + spike + ambient;
      }

      // Secondary cyan latency harmonic
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let x = 20; x <= width - 20; x += 4) {
        const y = waveCenterY + Math.sin(x * 0.032 - t * 2.1) * 10 + Math.cos(x * 0.015 + t) * 5;
        if (x === 20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Primary emerald ECG heartbeat line
      const grad = ctx.createLinearGradient(20, 0, width - 20, 0);
      grad.addColorStop(0, 'rgba(16, 185, 129, 0.12)');
      grad.addColorStop(Math.max(0.05, headProgress), 'rgba(52, 211, 153, 0.95)');
      grad.addColorStop(Math.min(1, headProgress + 0.08), 'rgba(16, 185, 129, 0.08)');

      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 20; x <= width - 20; x += 3) {
        const y = samplePulseY(x);
        if (x === 20) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Glowing pulse head
      const headY = samplePulseY(headX);
      const glow = ctx.createRadialGradient(headX, headY, 0, headX, headY, 16);
      glow.addColorStop(0, 'rgba(52, 211, 153, 0.85)');
      glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(headX, headY, 16, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ECFDF5';
      ctx.beginPath();
      ctx.arc(headX, headY, 3, 0, Math.PI * 2);
      ctx.fill();

      if (!prefersReduced) {
        animId = requestAnimationFrame(drawFrame);
      }
    }

    animId = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className={styles.telemetryCanvas} aria-hidden="true" />;
};

const AuthScreenContent: React.FC<Omit<AuthScreenProps, 'isOpen'>> = ({
  initialMode = 'signin',
  authSession,
  promptReason,
  onClose,
  onAuthChanged,
  onSwitchToAccessKeys,
}) => {
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'verify'>(initialMode);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);

  // Close on Escape
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Cycle editorial taglines cleanly
  useEffect(() => {
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % SLIDES.length);
    }, 5500);
    return () => clearInterval(timer);
  }, []);

  const isSignedInAccount = Boolean(
    authSession?.authenticated && authSession.authMethod === 'neon-auth'
  );

  function extractNeonAuthError(err: unknown, fallback: string): string {
    if (err && typeof err === 'object') {
      const obj = err as {
        message?: string;
        code?: string;
        error?: { error?: string; message?: string; code?: string };
      };
      const rawMsg = obj.error?.error || obj.error?.message || obj.message;
      const rawCode = obj.error?.code || obj.code;
      if (rawCode === 'INVALID_CALLBACKURL' || rawMsg?.toLowerCase().includes('callbackurl')) {
        const origin = typeof window !== 'undefined' ? window.location.origin : 'this domain';
        return `Origin "${origin}" is not listed in Neon Auth Trusted Domains yet. Add it in Neon Console -> Auth -> Domains.`;
      }
      if (rawMsg) return rawMsg;
    }
    return fallback;
  }

  async function finalizeNeonLogin() {
    api.setApiKey('', false);
    const nextSession = await api.getAuthSession().catch(() => null);
    onAuthChanged(nextSession);
    onClose();
  }

  async function sendVerificationCode(targetEmail: string) {
    const client = neonAuthClient as unknown as NeonEmailOtpClient | null;
    if (!client?.emailOtp?.sendVerificationOtp) return;
    await client.emailOtp.sendVerificationOtp({
      email: targetEmail.trim(),
      type: 'email-verification',
    });
  }

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault();
    if (!neonAuthClient) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setIsBusy(true);
    cacheNeonJwtToken(null);

    const cleanEmail = email.trim();
    const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ');

    try {
      if (authMode === 'signup') {
        const result = await neonAuthClient.signUp.email({
          email: cleanEmail,
          password,
          name: fullName || cleanEmail.split('@')[0],
        });

        if (result?.error) {
          setErrorMsg(extractNeonAuthError(result.error, 'Sign-up failed'));
          return;
        }

        const token = await getNeonJwtToken();
        if (!token) {
          setOtpCode('');
          setAuthMode('verify');
          setInfoMsg(`We sent a 6-digit verification code to ${cleanEmail}.`);
          return;
        }

        await finalizeNeonLogin();
        return;
      }

      const result = await neonAuthClient.signIn.email({
        email: cleanEmail,
        password,
      });

      if (result?.error) {
        const msg = extractNeonAuthError(result.error, 'Sign-in failed');
        if (msg.toLowerCase().includes('verif')) {
          await sendVerificationCode(cleanEmail).catch(() => {});
          setOtpCode('');
          setAuthMode('verify');
          setInfoMsg(`Your email isn't verified yet. We sent a 6-digit code to ${cleanEmail}.`);
          return;
        }
        setErrorMsg(msg);
        return;
      }

      await finalizeNeonLogin();
    } catch (err: unknown) {
      setErrorMsg(extractNeonAuthError(err, 'Authentication failed'));
    } finally {
      setIsBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    const client = neonAuthClient as unknown as NeonEmailOtpClient | null;
    if (!neonAuthClient || !client?.emailOtp?.verifyEmail) {
      setErrorMsg('Email verification is not available on this auth client.');
      return;
    }

    const cleanOtp = otpCode.replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length !== 6) {
      setErrorMsg('Please enter the 6-digit verification code.');
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);
    setIsBusy(true);
    try {
      const verifyRes = await client.emailOtp.verifyEmail({
        email: email.trim(),
        otp: cleanOtp,
      });
      if (verifyRes?.error) {
        setErrorMsg(verifyRes.error.message || 'Invalid or expired verification code.');
        return;
      }

      const existingToken = await getNeonJwtToken();
      if (!existingToken && password) {
        await neonAuthClient.signIn.email({
          email: email.trim(),
          password,
        });
      }

      await finalizeNeonLogin();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleResendOtp() {
    if (!email.trim()) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setIsBusy(true);
    try {
      await sendVerificationCode(email.trim());
      setInfoMsg(`A fresh 6-digit code was sent to ${email.trim()}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to resend code');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleGoogleAuth() {
    if (!neonAuthClient) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setIsBusy(true);
    try {
      cacheNeonJwtToken(null);
      api.setApiKey('', false);
      const res = await neonAuthClient.signIn.social({
        provider: 'google',
        callbackURL: window.location.origin,
      });
      if (res?.error) {
        setErrorMsg(extractNeonAuthError(res.error, 'Failed to sign in with Google'));
        return;
      }
      const socialData = res?.data as { url?: string } | null | undefined;
      if (socialData?.url) {
        window.location.assign(socialData.url);
      }
    } catch (err: unknown) {
      setErrorMsg(extractNeonAuthError(err, 'Failed to sign in with Google'));
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSignOut() {
    setIsBusy(true);
    setErrorMsg(null);
    try {
      cacheNeonJwtToken(null);
      api.setApiKey('', false);
      if (neonAuthClient) {
        await neonAuthClient.signOut().catch(() => {});
      }
      const nextSession = await api.getAuthSession().catch(() => null);
      onAuthChanged(nextSession);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(extractNeonAuthError(err, 'Failed to sign out'));
    } finally {
      setIsBusy(false);
    }
  }

  const activeSlide = SLIDES[slideIdx];

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="Account authentication">
      {/* Upper-left cut / close button */}
      <button
        type="button"
        className={styles.closeCornerBtn}
        onClick={onClose}
        aria-label="Close sign in screen"
        title="Return to dashboard (Esc)"
      >
        <X size={18} />
      </button>

      <div className={styles.shell}>
        {/* Left Animated CloudPulse Telemetry Showcase */}
        <div className={styles.visualPane}>
          <TelemetryCanvas />

          <div className={styles.visualTop}>
            <div className={styles.visualBrand}>
              <CloudLoopLogo size={24} />
              <span>CloudPulse</span>
            </div>
            <button type="button" className={styles.backLinkBtn} onClick={onClose}>
              <span>Back to dashboard</span>
              <ArrowRight size={13} />
            </button>
          </div>

          <div className={styles.visualBottom}>
            <div className={styles.statusReadout}>
              <span className={styles.liveSquare} />
              <span>{activeSlide.badge}</span>
            </div>

            <h2 className={styles.visualHeadline}>{activeSlide.headline}</h2>
            <p className={styles.visualSubcopy}>{activeSlide.subcopy}</p>

            <div className={styles.slideIndicators} aria-label="Feature highlights">
              {SLIDES.map((s, idx) => (
                <button
                  key={s.badge}
                  type="button"
                  aria-label={`Highlight ${idx + 1}`}
                  className={`${styles.slideBar} ${idx === slideIdx ? styles.slideBarActive : ''}`}
                  onClick={() => setSlideIdx(idx)}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Right Authentication Form */}
        <div className={styles.formPane}>
          <div className={styles.formInner}>
            {isSignedInAccount ? (
              <>
                <div className={styles.headingBlock}>
                  <h1 className={styles.heading}>Your Workspace</h1>
                  <p className={styles.subheading}>
                    Signed in to your private CloudPulse monitoring environment.
                  </p>
                </div>

                {errorMsg && (
                  <div className={styles.errorBanner} role="alert">
                    <ShieldAlert size={16} />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className={styles.signedInCard}>
                  <div className={styles.signedInRow}>
                    <div>
                      <div className={styles.signedInName}>
                        {authSession?.user?.name || authSession?.name}
                      </div>
                      {authSession?.user?.email && (
                        <div className={styles.signedInEmail}>{authSession.user.email}</div>
                      )}
                    </div>
                  </div>
                  <div className={styles.signedInEmail}>
                    Workspace: {authSession?.workspaceName || 'Personal Workspace'}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => {
                      onClose();
                      onSwitchToAccessKeys();
                    }}
                  >
                    <Key size={15} />
                    <span>Manage Workspace API Keys</span>
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={handleSignOut}
                    disabled={isBusy}
                  >
                    {isBusy ? <Loader2 size={14} className={styles.spinning} /> : <LogOut size={14} />}
                    <span>Sign Out</span>
                  </button>
                </div>
              </>
            ) : !isNeonAuthConfigured ? (
              <>
                <div className={styles.headingBlock}>
                  <h1 className={styles.heading}>Account Sign In</h1>
                  <p className={styles.subheading}>
                    Neon Auth URL (`VITE_NEON_AUTH_URL`) is not configured in this build yet.
                  </p>
                </div>
                <div className={styles.infoBanner}>
                  <Key size={15} />
                  <span>
                    Set <code>VITE_NEON_AUTH_URL</code> in your frontend environment to enable personal
                    workspaces, or use a workspace/admin access key below.
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => {
                    onClose();
                    onSwitchToAccessKeys();
                  }}
                >
                  <Key size={15} />
                  <span>Open Access Key Manager</span>
                </button>
              </>
            ) : authMode === 'verify' ? (
              <>
                <div className={styles.headingBlock}>
                  <h1 className={styles.heading}>Verify your email</h1>
                  <p className={styles.subheading}>
                    Enter the 6-digit code sent to <strong>{email.trim()}</strong>.
                  </p>
                </div>

                {infoMsg && (
                  <div className={styles.infoBanner}>
                    <MailCheck size={16} />
                    <span>{infoMsg}</span>
                  </div>
                )}

                {errorMsg && (
                  <div className={styles.errorBanner} role="alert">
                    <ShieldAlert size={16} />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <form className={styles.form} onSubmit={handleVerifyOtp}>
                  <div className={styles.fieldGroup}>
                    <label className={styles.label} htmlFor="auth-otp-input">
                      6-Digit Verification Code
                    </label>
                    <input
                      id="auth-otp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      className={styles.otpInput}
                      placeholder="000000"
                      value={otpCode}
                      onChange={(e) => {
                        setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        if (errorMsg) setErrorMsg(null);
                      }}
                      autoFocus
                    />
                  </div>

                  <button type="submit" className={styles.primaryBtn} disabled={isBusy}>
                    {isBusy ? <Loader2 size={15} className={styles.spinning} /> : <Check size={15} />}
                    <span>Verify &amp; Open Workspace</span>
                  </button>
                </form>

                <div className={styles.footerNote}>
                  <button
                    type="button"
                    className={styles.keySwitchBtn}
                    onClick={() => {
                      setAuthMode('signup');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    disabled={isBusy}
                  >
                    <ArrowLeft size={13} />
                    <span>Change email</span>
                  </button>
                  <button
                    type="button"
                    className={styles.keySwitchBtn}
                    onClick={handleResendOtp}
                    disabled={isBusy}
                  >
                    Resend 6-digit code
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.headingBlock}>
                  <h1 className={styles.heading}>
                    {authMode === 'signup' ? 'Create an account' : 'Welcome back'}
                  </h1>
                  <p className={styles.subheading}>
                    {authMode === 'signup' ? 'Already have an account? ' : 'New to CloudPulse? '}
                    <button
                      type="button"
                      className={styles.switchLink}
                      onClick={() => {
                        setAuthMode(authMode === 'signup' ? 'signin' : 'signup');
                        setErrorMsg(null);
                        setInfoMsg(null);
                      }}
                    >
                      {authMode === 'signup' ? 'Sign in' : 'Create an account'}
                    </button>
                  </p>
                </div>

                {promptReason && (
                  <div className={styles.infoBanner}>
                    <ShieldAlert size={15} />
                    <span>{promptReason}</span>
                  </div>
                )}

                {errorMsg && (
                  <div className={styles.errorBanner} role="alert">
                    <ShieldAlert size={16} />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <form className={styles.form} onSubmit={handleEmailAuth}>
                  {authMode === 'signup' && (
                    <div className={styles.nameRow}>
                      <div className={styles.fieldGroup}>
                        <label className={styles.label} htmlFor="auth-first-name">
                          First name
                        </label>
                        <input
                          id="auth-first-name"
                          type="text"
                          className={styles.input}
                          placeholder="First name"
                          value={firstName}
                          onChange={(e) => setFirstName(e.target.value)}
                          autoFocus
                        />
                      </div>
                      <div className={styles.fieldGroup}>
                        <label className={styles.label} htmlFor="auth-last-name">
                          Last name
                        </label>
                        <input
                          id="auth-last-name"
                          type="text"
                          className={styles.input}
                          placeholder="Last name"
                          value={lastName}
                          onChange={(e) => setLastName(e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  <div className={styles.fieldGroup}>
                    <label className={styles.label} htmlFor="auth-email-input">
                      Email
                    </label>
                    <input
                      id="auth-email-input"
                      type="email"
                      required
                      className={styles.input}
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      autoFocus={authMode === 'signin'}
                    />
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.label} htmlFor="auth-password-input">
                      Password
                    </label>
                    <div className={styles.inputWrap}>
                      <input
                        id="auth-password-input"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        className={`${styles.input} ${styles.inputWithToggle}`}
                        placeholder="Enter your password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                      />
                      <button
                        type="button"
                        className={styles.eyeBtn}
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  <button type="submit" className={styles.primaryBtn} disabled={isBusy}>
                    {isBusy ? <Loader2 size={15} className={styles.spinning} /> : null}
                    <span>
                      {authMode === 'signup' ? 'Create personal workspace' : 'Sign in to workspace'}
                    </span>
                  </button>
                </form>

                <div className={styles.divider}>
                  <span>{authMode === 'signup' ? 'Or register with' : 'Or sign in with'}</span>
                </div>

                <button
                  type="button"
                  className={styles.googleBtn}
                  onClick={handleGoogleAuth}
                  disabled={isBusy}
                >
                  <GoogleMark />
                  <span>Continue with Google</span>
                </button>

                <div className={styles.footerNote}>
                  <span>Have a shared or admin key?</span>
                  <button
                    type="button"
                    className={styles.keySwitchBtn}
                    onClick={() => {
                      onClose();
                      onSwitchToAccessKeys();
                    }}
                  >
                    <Key size={12} />
                    <span>Enter access key</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const AuthScreen: React.FC<AuthScreenProps> = ({ isOpen, ...rest }) => {
  if (!isOpen) return null;
  return <AuthScreenContent {...rest} />;
};
