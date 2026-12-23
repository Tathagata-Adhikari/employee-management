import React, { useState } from 'react';
import { ShieldCheck, Lock, ArrowLeft, KeyRound, Eye, EyeOff } from 'lucide-react';
import { apiFetch, setCsrfToken } from '../lib/api';
import type { CompanyInfo, SessionUser } from '../types';

const BACKDROP_URL = '/src/assets/images/login_ambient_backdrop_1798063781895.jpg';

const COMMON_TIMEZONES = [
  'UTC',
  'America/Los_Angeles',
  'America/New_York',
  'America/Chicago',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

const AuthBackdropPane: React.FC<{ companyName: string }> = ({ companyName }) => (
  <div className="hidden lg:flex relative flex-col justify-between p-10 overflow-hidden bg-[#0B0D12] border-r border-[var(--border-subtle)]">
    <img
      src={BACKDROP_URL}
      alt="Abstract dark glass architectural backdrop"
      referrerPolicy="no-referrer"
      className="absolute inset-0 w-full h-full object-cover opacity-65"
    />
    <div className="absolute inset-0 bg-gradient-to-t from-[#0B0D12] via-[#0B0D12]/55 to-[#0B0D12]/30" />

    <div className="relative z-10">
      <span className="text-lg font-semibold tracking-tight text-[#F5F5F7]">{companyName}</span>
    </div>

    <div className="relative z-10 max-w-md">
      <h2 className="text-3xl font-semibold tracking-tight text-[#F5F5F7] leading-tight [text-wrap:balance]">
        Private people operations, hosted entirely on your local network.
      </h2>
      <p className="text-sm text-[#B8C0D0] mt-3 leading-relaxed">
        Employee records, attendance sessions, approvals, certificates, and checksum-verified backups remain on local server disk with atomic JSON persistence and role-based access control.
      </p>
      <div className="flex items-center gap-4 mt-6 text-xs text-[#9298A5]">
        <span>Atomic JSON Storage</span>
        <span aria-hidden="true">·</span>
        <span>Server-Side RBAC</span>
        <span aria-hidden="true">·</span>
        <span>Offline First</span>
      </div>
    </div>
  </div>
);

export const FirstRunSetupView: React.FC<{
  onComplete: (
    user: SessionUser,
    company: CompanyInfo,
    sampleInfo: { note: string; accounts: Array<{ email: string; name: string; designation: string; employeeCode: string }> } | null
  ) => void;
}> = ({ onComplete }) => {
  const [companyName, setCompanyName] = useState('Meridian Studio');
  const [companyTagline, setCompanyTagline] = useState('Internal Employee Workspace');
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loadSample, setLoadSample] = useState(true);
  const [samplePassword, setSamplePassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const tzOptions = COMMON_TIMEZONES.includes(timezone) ? COMMON_TIMEZONES : [timezone, ...COMMON_TIMEZONES];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        csrfToken: string;
        company: CompanyInfo;
        user: SessionUser;
        sampleCredentialsInfo: { note: string; accounts: Array<{ email: string; name: string; designation: string; employeeCode: string }> } | null;
      }>('/api/setup/initialize', {
        method: 'POST',
        body: JSON.stringify({
          company_name: companyName,
          company_tagline: companyTagline,
          timezone,
          admin_name: adminName,
          admin_email: adminEmail,
          admin_password: adminPassword,
          load_sample_data: loadSample,
          sample_employee_password: samplePassword,
        }),
      });
      setCsrfToken(res.csrfToken);
      onComplete(
        res.user,
        res.company || {
          name: companyName,
          tagline: companyTagline,
          timezone,
        },
        res.sampleCredentialsInfo
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize workspace.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[var(--bg-main)]">
      <AuthBackdropPane companyName={companyName || 'Meridian EMS'} />
      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-lg surface-card p-7 sm:p-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-[var(--text-main)]">First-Run Administrator Setup</h1>
              <p className="text-xs text-[var(--text-secondary)]">
                This setup locks permanently after the first administrator is created.
              </p>
            </div>
          </div>

          {error && (
            <div role="alert" className="mb-5 p-3.5 rounded-xl bg-[var(--status-danger)]/10 border border-[var(--status-danger)]/30 text-xs text-[var(--status-danger)]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="setup-company" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Organization Name
                </label>
                <input
                  id="setup-company"
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 text-sm"
                  placeholder="Acme Local Labs"
                />
              </div>
              <div>
                <label htmlFor="setup-tz" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Company Timezone
                </label>
                <select
                  id="setup-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="input-field w-full px-3 py-2.5 text-sm"
                >
                  {tzOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="setup-tagline" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Workspace Subtitle
              </label>
              <input
                id="setup-tagline"
                type="text"
                value={companyTagline}
                onChange={(e) => setCompanyTagline(e.target.value)}
                className="input-field w-full px-3.5 py-2.5 text-sm"
                placeholder="Internal Employee Workspace"
              />
            </div>

            <div className="pt-2 border-t border-[var(--border-subtle)] grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="setup-admin-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Administrator Name
                </label>
                <input
                  id="setup-admin-name"
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 text-sm"
                  placeholder="Jordan Rivera"
                />
              </div>
              <div>
                <label htmlFor="setup-admin-email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Administrator Email
                </label>
                <input
                  id="setup-admin-email"
                  type="email"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 text-sm"
                  placeholder="admin@company.local"
                />
              </div>
            </div>

            <div>
              <label htmlFor="setup-admin-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Administrator Password
              </label>
              <div className="relative">
                <input
                  id="setup-admin-password"
                  type={showPw ? 'text' : 'password'}
                  required
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 pr-10 text-sm"
                  placeholder="10+ chars, upper, lower, number & symbol"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                >
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="surface-inset p-4 space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={loadSample}
                  onChange={(e) => setLoadSample(e.target.checked)}
                  className="mt-0.5 accent-[#8B9CFB]"
                />
                <div>
                  <span className="text-sm font-medium text-[var(--text-main)] block">
                    Load sample organization records
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Populates 4 departments, 6 employee accounts, 21 days of attendance history, leave requests, and recognition badges locally.
                  </span>
                </div>
              </label>

              {loadSample && (
                <div>
                  <label htmlFor="setup-sample-pw" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Initial Password for Sample Employee Accounts
                  </label>
                  <input
                    id="setup-sample-pw"
                    type="password"
                    required={loadSample}
                    value={samplePassword}
                    onChange={(e) => setSamplePassword(e.target.value)}
                    className="input-field w-full px-3.5 py-2 text-sm"
                    placeholder="Choose a strong password for demo employee sign-in"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full py-3 text-sm mt-2"
            >
              {loading ? 'Initializing local storage...' : 'Create Administrator & Launch'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};

export const LoginView: React.FC<{
  companyName: string;
  onLogin: (user: SessionUser) => void;
}> = ({ companyName, onLogin }) => {
  const [mode, setMode] = useState<'login' | 'request-reset' | 'use-token'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ csrfToken: string; user: SessionUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setCsrfToken(res.csrfToken);
      onLogin(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/request-reset', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleTokenReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, new_password: newPassword }),
      });
      setNotice(res.message);
      setToken('');
      setNewPassword('');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[var(--bg-main)]">
      <AuthBackdropPane companyName={companyName} />
      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md surface-card p-8">
          <div className="mb-7">
            <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-primary)] flex items-center justify-center mb-4">
              {mode === 'login' ? <Lock className="w-5 h-5" /> : <KeyRound className="w-5 h-5" />}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-main)]">
              {mode === 'login'
                ? 'Sign in to workspace'
                : mode === 'request-reset'
                ? 'Offline password assistance'
                : 'Reset with admin token'}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {mode === 'login'
                ? `Access your ${companyName} employee or admin portal.`
                : mode === 'request-reset'
                ? 'No external email server is required. Local admins receive an in-app notification.'
                : 'Enter the one-time token issued by your administrator.'}
            </p>
          </div>

          {error && (
            <div role="alert" className="mb-4 p-3 rounded-xl bg-[var(--status-danger)]/10 border border-[var(--status-danger)]/30 text-xs text-[var(--status-danger)]">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="mb-4 p-3 rounded-xl bg-[var(--status-success)]/10 border border-[var(--status-success)]/30 text-xs text-[var(--status-success)]">
              {notice}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Email address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 text-sm"
                  placeholder="name@company.local"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPw ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input-field w-full px-3.5 py-2.5 pr-10 text-sm"
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full py-2.5 text-sm mt-2">
                {loading ? 'Signing in...' : 'Sign In'}
              </button>

              <div className="flex items-center justify-between pt-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('request-reset');
                  }}
                  className="text-[var(--accent-primary)] hover:underline"
                >
                  Forgot password?
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('use-token');
                  }}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-main)]"
                >
                  Have a reset token?
                </button>
              </div>
            </form>
          )}

          {mode === 'request-reset' && (
            <form onSubmit={handleRequestReset} className="space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Work email address
                </label>
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 text-sm"
                  placeholder="name@company.local"
                />
              </div>
              <button type="submit" disabled={loading} className="btn-primary w-full py-2.5 text-sm">
                {loading ? 'Sending request...' : 'Notify Local Administrator'}
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-main)] pt-2"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
              </button>
            </form>
          )}

          {mode === 'use-token' && (
            <form onSubmit={handleTokenReset} className="space-y-4">
              <div>
                <label htmlFor="reset-token" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  One-time reset token
                </label>
                <input
                  id="reset-token"
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 text-sm font-mono-data"
                  placeholder="Paste token from administrator"
                />
              </div>
              <div>
                <label htmlFor="reset-new-pw" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  New strong password
                </label>
                <input
                  id="reset-new-pw"
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="input-field w-full px-3.5 py-2.5 text-sm"
                  placeholder="10+ chars, upper, lower, number & symbol"
                />
              </div>
              <button type="submit" disabled={loading} className="btn-primary w-full py-2.5 text-sm">
                {loading ? 'Updating password...' : 'Update Password'}
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-main)] pt-2"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to sign in
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};
