import {
  ArrowRight,
  CheckSquare,
  FileUp,
  FolderKanban,
  Inbox,
  Link2,
  Plus,
  StickyNote,
} from 'lucide-react';
import { useMemo } from 'react';
import { ItemRow } from '../components/items/ItemRow';
import { ProjectIcon } from '../components/common/ItemIcon';
import { useOrbit } from '../context/OrbitContext';
import {
  formatRelativeTime,
  formatTodayHeading,
  getGreeting,
  isDueSoonOrOverdue,
} from '../utils/format';

export function OverviewView() {
  const {
    items,
    projects,
    tasks,
    activity,
    settings,
    setActiveSection,
    setQuickCaptureMode,
    openProject,
    setTaskStatus,
  } = useOrbit();

  const activeItems = useMemo(
    () => items.filter((it) => !it.isArchived),
    [items]
  );
  const inboxCount = useMemo(
    () => activeItems.filter((it) => it.inInbox).length,
    [activeItems]
  );
  const recentItems = useMemo(() => activeItems.slice(0, 6), [activeItems]);

  const attentionTasks = useMemo(() => {
    const open = tasks.filter((t) => t.status !== 'done');
    const priorityRank = { high: 0, normal: 1, low: 2 };
    return [...open]
      .sort((a, b) => {
        const dueA = isDueSoonOrOverdue(a.dueDate);
        const dueB = isDueSoonOrOverdue(b.dueDate);
        if (dueA === 'overdue' && dueB !== 'overdue') return -1;
        if (dueB === 'overdue' && dueA !== 'overdue') return 1;
        if (dueA === 'today' && dueB !== 'today') return -1;
        if (dueB === 'today' && dueA !== 'today') return 1;
        return priorityRank[a.priority] - priorityRank[b.priority];
      })
      .slice(0, 6);
  }, [tasks]);

  const recentProjects = useMemo(() => projects.slice(0, 4), [projects]);
  const recentActivity = useMemo(() => activity.slice(0, 8), [activity]);

  const greetingName = settings.displayName.trim()
    ? `, ${settings.displayName.trim()}`
    : '';

  const openTaskCount = tasks.filter((t) => t.status !== 'done').length;

  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8 py-8 space-y-8">
      {/* Greeting & Quick Controls */}
      <section className="flex flex-col md:flex-row md:items-end md:justify-between gap-5 pb-6 border-b border-[var(--border-hairline)]">
        <div>
          <p className="font-mono text-xs text-[var(--text-muted)]">
            {formatTodayHeading()}
          </p>
          <h1 className="mt-1.5 font-[var(--font-display)] text-2xl sm:text-3xl font-semibold tracking-tight text-[var(--text-primary)]">
            {getGreeting()}
            {greetingName}.
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {activeItems.length === 0 && projects.length === 0 && tasks.length === 0
              ? 'Your command centre is clear. Capture a note, save a link, or import files to begin.'
              : `${inboxCount} item${inboxCount === 1 ? '' : 's'} in Inbox · ${openTaskCount} open task${openTaskCount === 1 ? '' : 's'} · ${projects.length} project${projects.length === 1 ? '' : 's'}`}
          </p>
        </div>

        {/* Quick-Add Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickCaptureMode('note')}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap"
          >
            <StickyNote className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            <span>New Note</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickCaptureMode('url')}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap"
          >
            <Link2 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            <span>Save URL</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickCaptureMode('upload')}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Import Files</span>
          </button>
        </div>
      </section>

      {/* Main Two-Column Command Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Primary Column: Recently Added & Projects */}
        <div className="lg:col-span-7 space-y-8">
          {/* Recently Added Items */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Recently Added
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('inbox')}
                className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>Open Inbox</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
              {recentItems.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <Inbox className="mx-auto h-6 w-6 text-[var(--text-muted)] mb-2.5" />
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    Nothing collected yet
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
                    Drop files anywhere in ORBIT or use Quick Capture to save notes, articles, PDFs, and screenshots.
                  </p>
                  <button
                    type="button"
                    onClick={() => setQuickCaptureMode('note')}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Capture first item</span>
                  </button>
                </div>
              ) : (
                recentItems.map((item) => <ItemRow key={item.id} item={item} />)
              )}
            </div>
          </section>

          {/* Recently Accessed Projects */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Projects
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('projects')}
                className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>All Projects</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {recentProjects.length === 0 ? (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-8 text-center">
                <FolderKanban className="mx-auto h-6 w-6 text-[var(--text-muted)] mb-2" />
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  No active projects
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Group related files, links, notes, and tasks into dedicated spaces.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveSection('projects')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create a project</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {recentProjects.map((project) => {
                  const itemCount = items.filter((it) =>
                    it.projectIds.includes(project.id)
                  ).length;
                  const taskCount = tasks.filter(
                    (t) => t.projectId === project.id && t.status !== 'done'
                  ).length;

                  return (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => openProject(project.id)}
                      className="flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 text-left hover:border-[var(--border-strong)] transition-colors"
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)]"
                          style={{ color: project.color }}
                        >
                          <ProjectIcon name={project.icon} className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                            {project.name}
                          </div>
                          {project.description && (
                            <p className="mt-0.5 text-xs text-[var(--text-secondary)] line-clamp-1">
                              {project.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex items-center gap-2 text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                        <span>{itemCount} items</span>
                        <span aria-hidden="true">·</span>
                        <span>{taskCount} open tasks</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Secondary Column: Tasks Requiring Attention & Activity */}
        <div className="lg:col-span-5 space-y-8">
          {/* Tasks Requiring Attention */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Tasks Requiring Attention
              </h2>
              <button
                type="button"
                onClick={() => setActiveSection('tasks')}
                className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>Manage Tasks</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
              {attentionTasks.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <CheckSquare className="mx-auto h-5 w-5 text-[var(--text-muted)] mb-2" />
                  <p className="text-xs text-[var(--text-secondary)]">
                    No open tasks right now.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('tasks')}
                    className="mt-3 text-xs font-medium text-[var(--accent-text)] hover:underline"
                  >
                    Add a task
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {attentionTasks.map((task) => {
                    const dueState = isDueSoonOrOverdue(task.dueDate);
                    const proj = task.projectId
                      ? projects.find((p) => p.id === task.projectId)
                      : undefined;

                    return (
                      <div
                        key={task.id}
                        className="flex items-start gap-3 px-4 py-3 hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <input
                          type="checkbox"
                          checked={task.status === 'done'}
                          onChange={() =>
                            setTaskStatus(
                              task.id,
                              task.status === 'done' ? 'todo' : 'done'
                            )
                          }
                          aria-label={`Mark "${task.title}" complete`}
                          className="mt-0.5 h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)] cursor-pointer"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {task.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-muted)]">
                            <span
                              className={
                                task.priority === 'high'
                                  ? 'text-amber-500 font-medium'
                                  : ''
                              }
                            >
                              {task.priority === 'high'
                                ? 'High priority'
                                : task.priority === 'low'
                                  ? 'Low priority'
                                  : 'Normal'}
                            </span>
                            {task.dueDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    dueState === 'overdue'
                                      ? 'text-red-500 font-medium'
                                      : dueState === 'today'
                                        ? 'text-amber-500 font-medium'
                                        : ''
                                  }`}
                                >
                                  {dueState === 'overdue'
                                    ? `Overdue (${task.dueDate})`
                                    : dueState === 'today'
                                      ? 'Due today'
                                      : `Due ${task.dueDate}`}
                                </span>
                              </>
                            )}
                            {proj && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{proj.name}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Simple Activity Timeline */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Activity Timeline
              </h2>
            </div>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
              {recentActivity.length === 0 ? (
                <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                  Your real workspace activity will appear here as you save and organize items.
                </p>
              ) : (
                <ol className="divide-y divide-[var(--border-hairline)]">
                  {recentActivity.map((ev) => (
                    <li
                      key={ev.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="text-[var(--text-primary)] font-medium truncate block">
                          {ev.entityTitle}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {ev.detail || ev.type.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {formatRelativeTime(ev.timestamp)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
