import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { ChatView } from './components/chat/ChatView';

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

  const notify = useCallback(
    (kind: ToastMessage['kind'], message: string, color?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-1), { id, kind, message, color }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3200);
    },
    []
  );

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

  // ---------- Global WebSocket for chat (always connected when authenticated) ----------
  const wsRef = useRef<WebSocket | null>(null);

  const wsSend = useCallback((payload: object) => {
    const socket = wsRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(payload));
    }
  }, []);

  function getUserColor(id: string): string {
    const colors = [
      '#3B82F6', // blue
      '#EF4444', // red
      '#10B981', // emerald
      '#F59E0B', // amber
      '#8B5CF6', // violet
      '#EC4899', // pink
      '#06B6D4', // cyan
      '#84CC16', // lime
    ];
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
      hash = id.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  }

  const handleGlobalWSMessage = useCallback(
    (data: { type: string; [key: string]: unknown }) => {
      if (!user) return;
      if (data.type !== 'message') return;
      const msg = data.message as {
        id: string;
        sender_id: string;
        sender_name: string;
        body: string;
        mentions: string[];
        created_at: string;
      };
      if (!msg.mentions || msg.mentions.length === 0) return;

      const myId = user.id;
      const mentionedMe = msg.mentions.includes(myId) || msg.mentions.includes('@all');
      if (!mentionedMe) return;

      // Only show toast if user is NOT in the chat section
      if (activeSection === 'chat') return;

      const taggerColor = getUserColor(msg.sender_id);
      notify(
        'info',
        `${msg.sender_name} mentioned you${msg.mentions.includes('@all') ? ' (@all)' : ''}`,
        taggerColor
      );
    },
    [user, activeSection, notify]
  );

  useEffect(() => {
    if (!user) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/api/chat/ws`);
    wsRef.current = socket;

    socket.onopen = () => {
      console.log('[Chat] Global WS connected');
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        handleGlobalWSMessage(data);
      } catch {
        // ignore malformed WS messages
      }
    };

    socket.onerror = () => socket.close();
    socket.onclose = () => {
      wsRef.current = null;
    };

    return () => {
      wsRef.current?.close();
    };
  }, [user, handleGlobalWSMessage]);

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
        case 'chat':
          return <ChatView user={user} onNotify={notify} />;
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
      case 'chat':
        return <ChatView user={user} onNotify={notify} />;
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
