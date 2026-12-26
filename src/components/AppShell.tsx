import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Clock,
  Building2,
  Shield,
  Award,
  CalendarDays,
  BarChart3,
  Activity,
  Megaphone,
  DatabaseBackup,
  Settings,
  LogOut,
  UserCircle,
  Bell,
  Search,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  MessageCircle,
} from 'lucide-react';
import type { CompanyInfo, NotificationItem, SessionUser } from '../types';
import { formatRelativeTime } from '../types';
import { Avatar } from './ui/Controls';
import { apiFetch } from '../lib/api';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const ADMIN_NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'employees', label: 'Employees', icon: Users },
  { id: 'attendance', label: 'Attendance', icon: Clock },
  { id: 'departments', label: 'Departments', icon: Building2 },
  { id: 'roles', label: 'Roles & Access', icon: Shield },
  { id: 'achievements', label: 'Achievements', icon: Award },
  { id: 'leave', label: 'Leave Requests', icon: CalendarDays },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'activity', label: 'Activity Logs', icon: Activity },
  { id: 'announcements', label: 'Announcements', icon: Megaphone },
  { id: 'backups', label: 'Backup & Restore', icon: DatabaseBackup },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'chat', label: 'Chat', icon: MessageCircle },
];

export const EMPLOYEE_NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'profile', label: 'My Profile', icon: UserCircle },
  { id: 'attendance', label: 'Attendance', icon: Clock },
  { id: 'achievements', label: 'Achievements', icon: Award },
  { id: 'leave', label: 'Leave Requests', icon: CalendarDays },
  { id: 'activity', label: 'Activity History', icon: Activity },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'chat', label: 'Chat', icon: MessageCircle },
];

interface AppShellProps {
  user: SessionUser;
  company: CompanyInfo;
  isAdmin: boolean;
  activeSection: string;
  onSelectSection: (section: string) => void;
  globalSearch: string;
  onGlobalSearchChange: (value: string) => void;
  onLogout: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  user,
  company,
  isAdmin,
  activeSection,
  onSelectSection,
  globalSearch,
  onGlobalSearchChange,
  onLogout,
  isDark,
  onToggleTheme,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);

  const navItems = isAdmin ? ADMIN_NAV_ITEMS : EMPLOYEE_NAV_ITEMS;
  const displayName = user.profile?.full_name || user.email;

  const loadNotifications = async () => {
    try {
      const data = await apiFetch<{ items: NotificationItem[]; unreadCount: number }>('/api/notifications');
      setNotifications(data.items.slice(0, 8));
      setUnreadCount(data.unreadCount);
    } catch {
      // silent refresh failure
    }
  };

  const loadChatUnread = async () => {
    try {
      const data = await apiFetch<{ unreadCount: number }>('/api/chat/unread');
      setChatUnreadCount(data.unreadCount);
    } catch {
      // silent — chat may not be initialized yet
    }
  };

  useEffect(() => {
    void loadNotifications();
    void loadChatUnread();
    const timer = setInterval(() => {
      void loadNotifications();
      void loadChatUnread();
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const markRead = async (id: string) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'POST' });
      await loadNotifications();
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
      await loadNotifications();
    } catch {
      // ignore
    }
  };

  const renderNav = (onPick?: () => void) => (
    <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Primary navigation">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onSelectSection(item.id);
              onPick?.();
            }}
            title={collapsed ? item.label : undefined}
            aria-current={active ? 'page' : undefined}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap overflow-hidden ${
              active
                ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-inset)]'
            }`}
          >
            <Icon className="w-[18px] h-[18px] shrink-0" />
            {!collapsed && <span className="truncate">{item.label}</span>}
            {!collapsed && item.id === 'notifications' && unreadCount > 0 && (
              <span className="ml-auto text-xs font-mono-data text-[var(--accent-primary)]">
                {unreadCount}
              </span>
            )}
            {!collapsed && item.id === 'chat' && chatUnreadCount > 0 && (
              <span className="ml-auto text-xs font-mono-data text-[var(--accent-primary)]">
                {chatUnreadCount}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg-main)] text-[var(--text-main)]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col shrink-0 bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] sticky top-0 h-screen transition-[width] duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[248px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
          {!collapsed && (
            <span className="text-[15px] font-semibold tracking-tight text-[var(--text-main)] truncate">
              {company.name}
            </span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-inset)] transition-colors mx-auto md:mx-0"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {renderNav()}

        <div className="p-3 border-t border-[var(--border-subtle)] shrink-0">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-[18px] h-[18px] shrink-0" />
            {!collapsed && <span>Log Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex bg-black/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <aside className="w-64 max-w-[82vw] h-full bg-[var(--bg-secondary)] border-r border-[var(--border-subtle)] flex flex-col">
            <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--border-subtle)]">
              <span className="text-base font-semibold text-[var(--text-main)] truncate">{company.name}</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 rounded-lg text-[var(--text-secondary)]"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNav(() => setMobileOpen(false))}
            <div className="p-3 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-[var(--status-danger)]"
              >
                <LogOut className="w-[18px] h-[18px]" />
                <span>Log Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] surface-glass sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="md:hidden p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-inset)]"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search workspace"
                value={globalSearch}
                onChange={(e) => {
                  onGlobalSearchChange(e.target.value);
                  if (isAdmin && e.target.value.trim().length > 0 && activeSection === 'overview') {
                    onSelectSection('employees');
                  }
                }}
                placeholder={isAdmin ? 'Search employees or records...' : 'Search records...'}
                className="input-field w-full pl-9 pr-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-inset)] transition-colors"
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {isDark ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  void loadNotifications();
                }}
                className="p-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-inset)] transition-colors relative"
                aria-label={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--accent-primary)]" />
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] surface-card border border-[var(--border-strong)] shadow-2xl overflow-hidden z-40">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)]">
                    <span className="text-sm font-semibold text-[var(--text-main)]">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-xs text-[var(--accent-primary)] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-xs text-[var(--text-secondary)] text-center">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (!n.is_read) void markRead(n.id);
                            if (n.link_section) onSelectSection(n.link_section);
                            setNotifOpen(false);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-[var(--bg-inset)] transition-colors ${
                            !n.is_read ? 'bg-[var(--accent-soft)]/50' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--text-main)] truncate">{n.title}</span>
                            <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                              {formatRelativeTime(n.created_at)}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-2">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onSelectSection(isAdmin ? 'settings' : 'profile')}
              className="flex items-center gap-2.5 pl-2 pr-1 py-1 rounded-xl hover:bg-[var(--bg-inset)] transition-colors"
              aria-label="Open account details"
            >
              <Avatar name={displayName} filename={user.profile?.avatar_filename} size="sm" />
              <div className="hidden sm:block text-left leading-tight">
                <span className="text-xs font-semibold text-[var(--text-main)] block max-w-[130px] truncate">
                  {displayName}
                </span>
                <span className="text-[11px] text-[var(--text-secondary)] block">{user.role_name}</span>
              </div>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
