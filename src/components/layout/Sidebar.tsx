import {
  Archive,
  BrainCircuit,
  CheckSquare,
  Command,
  FolderKanban,
  Inbox,
  LayoutDashboard,
  Menu,
  Moon,
  Plus,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useOrbit } from '../../context/OrbitContext';
import type { NavigationSection } from '../../types/orbit';

interface NavItem {
  id: NavigationSection;
  label: string;
  icon: typeof LayoutDashboard;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'library', label: 'Library', icon: Archive },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'memory', label: 'Digital Memory', icon: BrainCircuit },
];

export function Sidebar() {
  const {
    activeSection,
    setActiveSection,
    setSelectedProjectId,
    items,
    tasks,
    settings,
    setTheme,
    setCommandPaletteOpen,
    setQuickCaptureMode,
  } = useOrbit();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const inboxCount = items.filter((it) => it.inInbox && !it.isArchived).length;
  const openTasksCount = tasks.filter((t) => t.status !== 'done').length;

  const isDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const handleNavigate = (section: NavigationSection) => {
    setActiveSection(section);
    if (section !== 'projects') {
      setSelectedProjectId(null);
    }
    setMobileMenuOpen(false);
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        {/* Brand Header */}
        <div className="flex items-center justify-between px-4 py-4">
          <button
            type="button"
            onClick={() => handleNavigate('overview')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-md"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)]">
              <div className="h-2.5 w-2.5 rounded-full border-2 border-[var(--accent)]" />
            </div>
            <span className="font-[var(--font-display)] text-sm font-semibold tracking-[0.06em] text-[var(--text-primary)] whitespace-nowrap">
              {settings.workspaceTitle || 'ORBIT'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search / Command Trigger */}
        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setCommandPaletteOpen(true);
            }}
            className="flex w-full items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
          >
            <span className="flex items-center gap-2 truncate">
              <Command className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="truncate">Search or jump...</span>
            </span>
            <kbd className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Quick Capture CTA */}
        <div className="px-3 pb-4">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setQuickCaptureMode('note');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Quick Capture</span>
          </button>
        </div>

        {/* Primary Navigation */}
        <nav aria-label="Primary navigation" className="space-y-0.5 px-2.5">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const count =
              item.id === 'inbox'
                ? inboxCount
                : item.id === 'tasks'
                  ? openTasksCount
                  : 0;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] transition-colors ${
                  active
                    ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)] border border-[var(--border-hairline)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'
                    }`}
                  />
                  <span className="truncate whitespace-nowrap">{item.label}</span>
                </span>
                {count > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Settings & Theme */}
      <div className="border-t border-[var(--border-hairline)] p-2.5 space-y-1">
        <button
          type="button"
          onClick={() => handleNavigate('settings')}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors ${
            activeSection === 'settings'
              ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] border border-[var(--border-hairline)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] border border-transparent'
          }`}
        >
          <Settings
            className={`h-4 w-4 shrink-0 ${
              activeSection === 'settings'
                ? 'text-[var(--accent-text)]'
                : 'text-[var(--text-muted)]'
            }`}
          />
          <span className="whitespace-nowrap">Settings</span>
        </button>

        <button
          type="button"
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
        >
          <span className="flex items-center gap-2.5">
            {isDark ? (
              <Moon className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            ) : (
              <Sun className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            )}
            <span className="whitespace-nowrap">
              {isDark ? 'Dark mode' : 'Light mode'}
            </span>
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">Switch</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] select-none">
        {navContent}
      </aside>

      {/* Mobile Top Bar */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/95 backdrop-blur-sm px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-[var(--font-display)] text-sm font-semibold tracking-[0.06em] text-[var(--text-primary)]">
            {settings.workspaceTitle || 'ORBIT'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Open command search"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Command className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setQuickCaptureMode('note')}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Capture</span>
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] bg-[var(--bg-sidebar)] border-r border-[var(--border-hairline)] h-full">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
