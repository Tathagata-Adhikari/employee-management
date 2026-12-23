import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, setCsrfToken } from './lib/api';
import type { CompanyInfo, SessionUser, ToastMessage } from './types';
import { FirstRunSetupView, LoginView } from './components/AuthViews';
import { AppShell } from './components/AppShell';
import { Modal, ToastHost } from './components/ui/Controls';
import { AdminOverview } from './components/admin/AdminOverview';
import { AdminEmployees } from './components/admin/AdminEmployees';
import { AdminAttendance } from './components/admin/AdminAttendance';
import {
  AdminAchievements,
  AdminDepartments,
  AdminLeave,
  AdminReports,
  AdminRoles,
} from './components/admin/AdminModules';
import {
  AdminActivityLogs,
  AdminAnnouncements,
  AdminBackups,
  AdminSettings,
} from './components/admin/AdminOperations';
import {
  EmployeeAchievementsView,
  EmployeeActivityView,
  EmployeeAttendanceView,
  EmployeeLeaveView,
  EmployeeNotificationsView,
  EmployeeOverview,
  EmployeeProfileView,
  EmployeeSettingsView,
} from './components/employee/EmployeeViews';

type BootState = 'loading' | 'setup' | 'login' | 'authenticated';

export default function App() {
  const [boot, setBoot] = useState<BootState>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [company, setCompany] = useState<CompanyInfo>({
    name: 'Meridian EMS',
    tagline: 'Local Employee Management System',
    timezone: 'UTC',
  });
  const [activeSection, setActiveSection] = useState('overview');
  const [globalSearch, setGlobalSearch] = useState('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [sampleInfo, setSampleInfo] = useState<{
    note: string;
    accounts: Array<{ email: string; name: string; designation: string; employeeCode: string }>;
  } | null>(null);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('meridian-theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('meridian-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage quota errors
    }
  }, [isDark]);

  const notify = useCallback((kind: ToastMessage['kind'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-1), { id, kind, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      try {
        const status = await apiFetch<{ setupRequired: boolean; companyName: string }>('/api/setup/status');
        if (!active) return;
        setCompany((c) => ({ ...c, name: status.companyName || c.name }));
        if (status.setupRequired) {
          setBoot('setup');
          return;
        }
        try {
          const me = await apiFetch<{ csrfToken: string; user: SessionUser; company: CompanyInfo }>('/api/auth/me');
          if (!active) return;
          setCsrfToken(me.csrfToken);
          setUser(me.user);
          if (me.company) setCompany(me.company);
          setBoot('authenticated');
        } catch {
          if (active) setBoot('login');
        }
      } catch {
        if (active) setBoot('login');
      }
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // proceed clearing client memory regardless
    }
    setCsrfToken(null);
    setUser(null);
    setActiveSection('overview');
    setGlobalSearch('');
    setBoot('login');
    notify('info', 'Signed out cleanly.');
  };

  if (boot === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] text-[var(--text-secondary)] text-sm">
        Initializing local workspace...
      </div>
    );
  }

  if (boot === 'setup') {
    return (
      <>
        <FirstRunSetupView
          onComplete={(newUser, newCompany, info) => {
            setUser(newUser);
            setCompany(newCompany);
            setActiveSection('overview');
            setBoot('authenticated');
            if (info) setSampleInfo(info);
            notify('success', 'Workspace initialized and secured.');
          }}
        />
        <ToastHost toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  if (boot === 'login' || !user) {
    return (
      <>
        <LoginView
          companyName={company.name}
          onLogin={(loggedInUser) => {
            setUser(loggedInUser);
            setActiveSection('overview');
            setBoot('authenticated');
            notify('success', `Welcome back, ${loggedInUser.profile?.full_name || loggedInUser.email}.`);
          }}
        />
        <ToastHost toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  const isAdmin =
    user.user_type === 'admin' ||
    user.is_super_admin ||
    user.permissions.includes('dashboard.admin.view');

  const renderContent = () => {
    if (isAdmin) {
      switch (activeSection) {
        case 'overview':
          return <AdminOverview isDark={isDark} onNavigate={setActiveSection} />;
        case 'employees':
          return <AdminEmployees globalSearch={globalSearch} notify={notify} />;
        case 'attendance':
          return <AdminAttendance notify={notify} />;
        case 'departments':
          return <AdminDepartments notify={notify} />;
        case 'roles':
          return <AdminRoles notify={notify} />;
        case 'achievements':
          return <AdminAchievements notify={notify} />;
        case 'leave':
          return <AdminLeave notify={notify} />;
        case 'reports':
          return <AdminReports notify={notify} />;
        case 'activity':
          return <AdminActivityLogs notify={notify} />;
        case 'announcements':
          return <AdminAnnouncements notify={notify} />;
        case 'backups':
          return <AdminBackups notify={notify} />;
        case 'settings':
          return (
            <AdminSettings
              notify={notify}
              onCompanyUpdated={(name) => setCompany((c) => ({ ...c, name }))}
            />
          );
        default:
          return <AdminOverview isDark={isDark} onNavigate={setActiveSection} />;
      }
    }

    switch (activeSection) {
      case 'overview':
        return (
          <EmployeeOverview
            fullName={user.profile?.full_name || user.email}
            employeeCode={user.profile?.employee_code || '—'}
            designation={user.profile?.designation || 'Employee'}
            avatarFilename={user.profile?.avatar_filename || null}
            isDark={isDark}
            notify={notify}
            onNavigate={setActiveSection}
          />
        );
      case 'profile':
        return (
          <EmployeeProfileView
            notify={notify}
            onAvatarUpdated={(filename) =>
              setUser((prev) =>
                prev && prev.profile
                  ? { ...prev, profile: { ...prev.profile, avatar_filename: filename } }
                  : prev
              )
            }
          />
        );
      case 'attendance':
        return <EmployeeAttendanceView notify={notify} />;
      case 'achievements':
        return <EmployeeAchievementsView notify={notify} />;
      case 'leave':
        return <EmployeeLeaveView notify={notify} />;
      case 'activity':
        return <EmployeeActivityView notify={notify} />;
      case 'notifications':
        return <EmployeeNotificationsView notify={notify} />;
      case 'settings':
        return <EmployeeSettingsView notify={notify} />;
      default:
        return (
          <EmployeeOverview
            fullName={user.profile?.full_name || user.email}
            employeeCode={user.profile?.employee_code || '—'}
            designation={user.profile?.designation || 'Employee'}
            avatarFilename={user.profile?.avatar_filename || null}
            isDark={isDark}
            notify={notify}
            onNavigate={setActiveSection}
          />
        );
    }
  };

  return (
    <>
      <AppShell
        user={user}
        company={company}
        isAdmin={isAdmin}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        globalSearch={globalSearch}
        onGlobalSearchChange={setGlobalSearch}
        onLogout={() => void handleLogout()}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      >
        {renderContent()}
      </AppShell>

      <Modal
        open={Boolean(sampleInfo)}
        title="Sample Employee Accounts Created"
        subtitle={sampleInfo?.note}
        onClose={() => setSampleInfo(null)}
        widthClass="max-w-md"
      >
        <div className="space-y-3">
          <p className="text-xs text-[var(--text-secondary)]">
            Sign out anytime to test the Employee Dashboard with any of these sample accounts using the sample password you configured:
          </p>
          <ul className="divide-y divide-[var(--border-subtle)] surface-inset px-4">
            {sampleInfo?.accounts.map((acc) => (
              <li key={acc.email} className="py-2.5 text-xs">
                <p className="font-medium text-[var(--text-main)]">{acc.name} · {acc.employeeCode}</p>
                <p className="font-mono-data text-[var(--accent-primary)]">{acc.email}</p>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setSampleInfo(null)} className="btn-primary w-full py-2 text-sm mt-2">
            Continue to Admin Dashboard
          </button>
        </div>
      </Modal>

      <ToastHost toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </>
  );
}
