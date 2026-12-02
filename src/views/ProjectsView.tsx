import {
  ArrowLeft,
  CheckSquare,
  Edit3,
  FolderKanban,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import {
  PROJECT_ICON_OPTIONS,
  ProjectIcon,
} from '../components/common/ItemIcon';
import { ItemRow } from '../components/items/ItemRow';
import { useOrbit } from '../context/OrbitContext';
import { summarizeProjectWithAi } from '../services/aiClient';
import { formatFullDate, parseTagInput } from '../utils/format';

const PROJECT_COLORS = [
  '#8E98A8',
  '#6B8DB5',
  '#B89768',
  '#64748B',
  '#9CA7B8',
  '#525B6B',
];

export function ProjectsView() {
  const {
    projects,
    items,
    tasks,
    settings,
    aiAvailable,
    selectedProjectId,
    setSelectedProjectId,
    openProject,
    createProject,
    updateProject,
    deleteProject,
    linkItemToProject,
    unlinkItemFromProject,
    createTask,
    setTaskStatus,
    notify,
  } = useOrbit();

  const [createOpen, setCreateOpen] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [iconDraft, setIconDraft] = useState<string>('FolderKanban');
  const [colorDraft, setColorDraft] = useState<string>(PROJECT_COLORS[0]);
  const [tagsDraft, setTagsDraft] = useState('');

  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [summarizingAi, setSummarizingAi] = useState(false);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId]
  );

  const openCreateModal = () => {
    setEditingProjectId(null);
    setNameDraft('');
    setDescDraft('');
    setIconDraft('FolderKanban');
    setColorDraft(PROJECT_COLORS[projects.length % PROJECT_COLORS.length]);
    setTagsDraft('');
    setCreateOpen(true);
  };

  const openEditModal = () => {
    if (!activeProject) return;
    setEditingProjectId(activeProject.id);
    setNameDraft(activeProject.name);
    setDescDraft(activeProject.description);
    setIconDraft(activeProject.icon);
    setColorDraft(activeProject.color);
    setTagsDraft(activeProject.tags.join(', '));
    setCreateOpen(true);
  };

  const handleSaveProjectForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) return;
    const tags = parseTagInput(tagsDraft);

    if (editingProjectId) {
      await updateProject(editingProjectId, {
        name: nameDraft.trim(),
        description: descDraft.trim(),
        icon: iconDraft,
        color: colorDraft,
        tags,
      });
      notify('Project updated', 'success');
    } else {
      const created = await createProject({
        name: nameDraft,
        description: descDraft,
        icon: iconDraft,
        color: colorDraft,
        tags,
      });
      setSelectedProjectId(created.id);
    }
    setCreateOpen(false);
  };

  const handleGenerateProjectBrief = async () => {
    if (!activeProject || summarizingAi) return;
    const projectItems = items.filter((it) =>
      it.projectIds.includes(activeProject.id)
    );
    const projectTasks = tasks.filter((t) => t.projectId === activeProject.id);

    setSummarizingAi(true);
    try {
      const summary = await summarizeProjectWithAi({
        projectName: activeProject.name,
        projectDescription: activeProject.description,
        items: projectItems.map((it) => ({
          title: it.title,
          type: it.type,
          description: it.description || it.contentText?.slice(0, 200) || '',
          tags: it.tags,
        })),
        tasks: projectTasks.map((t) => ({
          title: t.title,
          status: t.status,
          priority: t.priority,
          dueDate: t.dueDate,
        })),
      });
      await updateProject(activeProject.id, {
        aiBrief: summary,
        aiBriefGeneratedAt: new Date().toISOString(),
      });
      notify('Project summary generated', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Project summary failed.', 'error');
    } finally {
      setSummarizingAi(false);
    }
  };

  const projectModal = createOpen && (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editingProjectId ? 'Edit Project' : 'New Project'}
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {editingProjectId ? 'Edit Project' : 'Create Project'}
          </h2>
          <button
            type="button"
            onClick={() => setCreateOpen(false)}
            className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSaveProjectForm} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Project Name
            </label>
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="e.g. Home Studio Redesign"
              required
              autoFocus
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Description
            </label>
            <textarea
              value={descDraft}
              onChange={(e) => setDescDraft(e.target.value)}
              rows={3}
              placeholder="What is this project organizing?"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)] resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Icon & Accent
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {PROJECT_ICON_OPTIONS.map((iconName) => (
                <button
                  key={iconName}
                  type="button"
                  onClick={() => setIconDraft(iconName)}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                    iconDraft === iconName
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <ProjectIcon name={iconName} className="h-4 w-4" />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColorDraft(c)}
                  aria-label={`Select color ${c}`}
                  className={`h-5 w-5 rounded-md border transition-transform ${
                    colorDraft === c
                      ? 'scale-110 ring-2 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--bg-surface)] border-transparent'
                      : 'border-transparent opacity-80 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsDraft}
              onChange={(e) => setTagsDraft(e.target.value)}
              placeholder="research, planning, 2026"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              {editingProjectId ? 'Save Project' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  // Project Detail View
  if (activeProject) {
    const linkedItems = items.filter(
      (it) => !it.isArchived && it.projectIds.includes(activeProject.id)
    );
    const availableToLink = items.filter(
      (it) =>
        !it.isArchived &&
        !it.projectIds.includes(activeProject.id) &&
        (!linkSearch.trim() ||
          it.title.toLowerCase().includes(linkSearch.toLowerCase()))
    );
    const projectTasks = tasks.filter((t) => t.projectId === activeProject.id);

    return (
      <div className="mx-auto max-w-5xl px-5 sm:px-8 py-8 space-y-8">
        <div>
          <button
            type="button"
            onClick={() => setSelectedProjectId(null)}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] mb-4"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All Projects</span>
          </button>

          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-6 border-b border-[var(--border-hairline)]">
            <div className="flex items-start gap-3.5">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                style={{ color: activeProject.color }}
              >
                <ProjectIcon name={activeProject.icon} className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                  {activeProject.name}
                </h1>
                {activeProject.description && (
                  <p className="mt-1 text-sm text-[var(--text-secondary)] max-w-2xl">
                    {activeProject.description}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-x-2.5 text-xs text-[var(--text-muted)]">
                  <span className="font-mono tabular-nums">
                    Created {formatFullDate(activeProject.createdAt)}
                  </span>
                  {activeProject.tags.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{activeProject.tags.map((t) => `#${t}`).join(' ')}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {settings.aiAssistantEnabled && aiAvailable && (
                <button
                  type="button"
                  onClick={handleGenerateProjectBrief}
                  disabled={summarizingAi}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] whitespace-nowrap disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  <span>{summarizingAi ? 'Summarizing...' : 'AI Brief'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={openEditModal}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(activeProject.id)}
                aria-label="Delete project"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 text-[var(--text-muted)] hover:border-red-500/40 hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Optional AI Brief */}
        {activeProject.aiBrief && (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[var(--accent-text)] font-medium">
              <span>AI-generated project brief</span>
              {activeProject.aiBriefGeneratedAt && (
                <span className="font-mono text-[var(--text-muted)]">
                  {formatFullDate(activeProject.aiBriefGeneratedAt)}
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
              {activeProject.aiBrief}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Linked Materials (Files, Notes, Links) */}
          <section className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Materials ({linkedItems.length})
              </h2>
              <button
                type="button"
                onClick={() => setLinkPickerOpen((prev) => !prev)}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <Link2 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                <span>Link Library Item</span>
              </button>
            </div>

            {linkPickerOpen && (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={linkSearch}
                    onChange={(e) => setLinkSearch(e.target.value)}
                    placeholder="Search existing Library items to link..."
                    autoFocus
                    className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => setLinkPickerOpen(false)}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Done
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-hairline)]">
                  {availableToLink.length === 0 ? (
                    <p className="py-3 text-center text-xs text-[var(--text-muted)]">
                      No unlinked Library items match.
                    </p>
                  ) : (
                    availableToLink.slice(0, 15).map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between gap-2 py-2 text-xs"
                      >
                        <span className="truncate text-[var(--text-primary)]">
                          {it.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => linkItemToProject(it.id, activeProject.id)}
                          className="shrink-0 text-[var(--accent-text)] font-medium hover:underline"
                        >
                          Link
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
              {linkedItems.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    No items linked yet
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Link notes, URLs, documents, or files from your Library without duplicating them.
                  </p>
                </div>
              ) : (
                linkedItems.map((it) => (
                  <div key={it.id} className="relative">
                    <ItemRow item={it} />
                    <button
                      type="button"
                      onClick={() => unlinkItemFromProject(it.id, activeProject.id)}
                      title="Unlink from project"
                      aria-label={`Unlink ${it.title} from project`}
                      className="absolute right-2 top-2 rounded p-1 text-[var(--text-muted)] opacity-0 hover:opacity-100 focus:opacity-100 hover:text-[var(--text-primary)]"
                    >
                      <Unlink className="h-3 w-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Project Tasks */}
          <section className="lg:col-span-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Project Tasks ({projectTasks.filter((t) => t.status !== 'done').length} open)
            </h2>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!quickTaskTitle.trim()) return;
                await createTask({
                  title: quickTaskTitle,
                  projectId: activeProject.id,
                });
                setQuickTaskTitle('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={quickTaskTitle}
                onChange={(e) => setQuickTaskTitle(e.target.value)}
                placeholder="Add task to this project..."
                className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
              >
                Add
              </button>
            </form>

            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden divide-y divide-[var(--border-hairline)]">
              {projectTasks.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <CheckSquare className="mx-auto h-5 w-5 text-[var(--text-muted)] mb-2" />
                  <p className="text-xs text-[var(--text-secondary)]">
                    No tasks linked to this project yet.
                  </p>
                </div>
              ) : (
                projectTasks.map((task) => (
                  <div
                    key={task.id}
                    className="flex items-start gap-3 px-4 py-3 text-xs"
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
                      className="mt-0.5 h-4 w-4 rounded accent-[var(--accent)] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block ${
                          task.status === 'done'
                            ? 'line-through text-[var(--text-muted)]'
                            : 'text-[var(--text-primary)] font-medium'
                        }`}
                      >
                        {task.title}
                      </span>
                      {task.dueDate && (
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          Due {task.dueDate}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {projectModal}
        <ConfirmDialog
          open={Boolean(confirmDeleteId)}
          title="Delete project?"
          description="Deleting this project removes the project container only. All linked files, notes, and links stay safely in your Library."
          confirmLabel="Delete Project"
          destructive
          onCancel={() => setConfirmDeleteId(null)}
          onConfirm={async () => {
            if (confirmDeleteId) {
              await deleteProject(confirmDeleteId);
              setConfirmDeleteId(null);
            }
          }}
        />
      </div>
    );
  }

  // Projects Index Grid
  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Projects
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Dedicated spaces that bring together Library materials, notes, links, and tasks without duplicating files.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Project</span>
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-16 text-center">
          <FolderKanban className="mx-auto h-8 w-8 text-[var(--text-muted)] mb-3" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No projects yet
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            Create a project to organize related files, research links, notes, and action items in one place.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create First Project</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => {
            const linkedCount = items.filter(
              (it) => !it.isArchived && it.projectIds.includes(project.id)
            ).length;
            const openTasksCount = tasks.filter(
              (t) => t.projectId === project.id && t.status !== 'done'
            ).length;

            return (
              <button
                key={project.id}
                type="button"
                onClick={() => openProject(project.id)}
                className="flex flex-col justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-left hover:border-[var(--border-strong)] transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                      style={{ color: project.color }}
                    >
                      <ProjectIcon name={project.icon} className="h-4 w-4" />
                    </div>
                  </div>
                  <h2 className="mt-3.5 text-sm font-semibold text-[var(--text-primary)] truncate">
                    {project.name}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2 min-h-[2rem]">
                    {project.description || 'No description'}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                  <span>
                    {linkedCount} item{linkedCount === 1 ? '' : 's'} · {openTasksCount} open task
                    {openTasksCount === 1 ? '' : 's'}
                  </span>
                  {project.tags.length > 0 && (
                    <span className="truncate max-w-[110px]">
                      #{project.tags[0]}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {projectModal}
    </div>
  );
}
