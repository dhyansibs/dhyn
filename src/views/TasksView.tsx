import {
  CheckCircle2,
  CheckSquare,
  Circle,
  Clock,
  Edit3,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { useOrbit } from '../context/OrbitContext';
import type { OrbitTask, TaskPriority, TaskStatus } from '../types/orbit';
import { isDueSoonOrOverdue } from '../utils/format';

export function TasksView() {
  const {
    tasks,
    projects,
    createTask,
    updateTask,
    setTaskStatus,
    deleteTask,
  } = useOrbit();

  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('normal');
  const [newDueDate, setNewDueDate] = useState('');
  const [newProjectId, setNewProjectId] = useState('');

  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | TaskStatus>('open');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');

  const [editingTask, setEditingTask] = useState<OrbitTask | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects]
  );

  const filteredTasks = useMemo(() => {
    const priorityRank: Record<TaskPriority, number> = {
      high: 0,
      normal: 1,
      low: 2,
    };

    return tasks
      .filter((t) => {
        if (statusFilter === 'open' && t.status === 'done') return false;
        if (
          statusFilter !== 'all' &&
          statusFilter !== 'open' &&
          t.status !== statusFilter
        ) {
          return false;
        }
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
        if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.status === 'done' && b.status !== 'done') return 1;
        if (a.status !== 'done' && b.status === 'done') return -1;
        if (priorityRank[a.priority] !== priorityRank[b.priority]) {
          return priorityRank[a.priority] - priorityRank[b.priority];
        }
        if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate) return -1;
        if (b.dueDate) return 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [priorityFilter, projectFilter, statusFilter, tasks]);

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await createTask({
      title: newTitle,
      priority: newPriority,
      dueDate: newDueDate || null,
      projectId: newProjectId || null,
    });
    setNewTitle('');
    setNewDueDate('');
  };

  return (
    <div className="mx-auto max-w-5xl px-5 sm:px-8 py-8 space-y-6">
      <div>
        <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Tasks
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Lightweight, calm task tracking linked directly to your projects.
        </p>
      </div>

      {/* Add Task Bar */}
      <form
        onSubmit={handleAddTask}
        className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 flex flex-col md:flex-row gap-2.5"
      >
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Add a task..."
          className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
        />

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
            aria-label="New task priority"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          >
            <option value="low">Low priority</option>
            <option value="normal">Normal priority</option>
            <option value="high">High priority</option>
          </select>

          <input
            type="date"
            value={newDueDate}
            onChange={(e) => setNewDueDate(e.target.value)}
            aria-label="New task due date"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs font-mono text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />

          <select
            value={newProjectId}
            onChange={(e) => setNewProjectId(e.target.value)}
            aria-label="Assign task to project"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          >
            <option value="">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Task</span>
          </button>
        </div>
      </form>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
          {(
            [
              { id: 'open', label: 'Open' },
              { id: 'todo', label: 'To Do' },
              { id: 'in_progress', label: 'In Progress' },
              { id: 'done', label: 'Completed' },
              { id: 'all', label: 'All' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={priorityFilter}
            onChange={(e) =>
              setPriorityFilter(e.target.value as 'all' | TaskPriority)
            }
            aria-label="Filter by priority"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none"
          >
            <option value="all">All Priorities</option>
            <option value="high">High</option>
            <option value="normal">Normal</option>
            <option value="low">Low</option>
          </select>

          {projects.length > 0 && (
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              aria-label="Filter by project"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none"
            >
              <option value="all">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Task List */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden divide-y divide-[var(--border-hairline)]">
        {filteredTasks.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <CheckSquare className="mx-auto h-7 w-7 text-[var(--text-muted)] mb-2.5" />
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No tasks match this view
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Add a task above or switch status filters to see completed work.
            </p>
          </div>
        ) : (
          filteredTasks.map((task) => {
            const dueState = isDueSoonOrOverdue(task.dueDate);
            const projectName = task.projectId
              ? projectMap.get(task.projectId)
              : undefined;

            return (
              <div
                key={task.id}
                className="group flex items-center justify-between gap-4 px-4 py-3 hover:bg-[var(--bg-hover)] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() =>
                      setTaskStatus(
                        task.id,
                        task.status === 'done'
                          ? 'todo'
                          : task.status === 'todo'
                            ? 'in_progress'
                            : 'done'
                      )
                    }
                    title="Cycle status: To Do → In Progress → Done"
                    aria-label={`Cycle status for ${task.title}`}
                    className="mt-0.5 text-[var(--text-muted)] hover:text-[var(--accent-text)]"
                  >
                    {task.status === 'done' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : task.status === 'in_progress' ? (
                      <Clock className="h-4 w-4 text-[var(--accent-text)]" />
                    ) : (
                      <Circle className="h-4 w-4" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm ${
                        task.status === 'done'
                          ? 'line-through text-[var(--text-muted)]'
                          : 'font-medium text-[var(--text-primary)]'
                      }`}
                    >
                      {task.title}
                    </div>
                    {task.notes && (
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                        {task.notes}
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-muted)]">
                      <span>
                        {task.status === 'done'
                          ? 'Completed'
                          : task.status === 'in_progress'
                            ? 'In progress'
                            : 'To do'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          task.priority === 'high'
                            ? 'text-amber-500 font-medium'
                            : ''
                        }
                      >
                        {task.priority.charAt(0).toUpperCase() +
                          task.priority.slice(1)}{' '}
                        priority
                      </span>
                      {task.dueDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono tabular-nums ${
                              task.status !== 'done' && dueState === 'overdue'
                                ? 'text-red-500 font-medium'
                                : task.status !== 'done' && dueState === 'today'
                                  ? 'text-amber-500 font-medium'
                                  : ''
                            }`}
                          >
                            Due {task.dueDate}
                          </span>
                        </>
                      )}
                      {projectName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[var(--text-secondary)]">
                            {projectName}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setTaskStatus(
                        task.id,
                        task.status === 'done' ? 'todo' : 'done'
                      )
                    }
                    className="rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
                  >
                    {task.status === 'done' ? 'Reopen' : 'Complete'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingTask(task)}
                    aria-label="Edit task"
                    className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(task.id)}
                    aria-label="Delete task"
                    className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Edit Task Modal */}
      {editingTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Task"
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Edit Task
              </h2>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editingTask.title.trim()) return;
                await updateTask(editingTask.id, {
                  title: editingTask.title.trim(),
                  notes: editingTask.notes,
                  status: editingTask.status,
                  priority: editingTask.priority,
                  dueDate: editingTask.dueDate,
                  projectId: editingTask.projectId,
                });
                setEditingTask(null);
              }}
              className="space-y-3.5"
            >
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={editingTask.title}
                  onChange={(e) =>
                    setEditingTask({ ...editingTask, title: e.target.value })
                  }
                  required
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Notes
                </label>
                <textarea
                  rows={3}
                  value={editingTask.notes}
                  onChange={(e) =>
                    setEditingTask({ ...editingTask, notes: e.target.value })
                  }
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)] resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Status
                  </label>
                  <select
                    value={editingTask.status}
                    onChange={(e) =>
                      setEditingTask({
                        ...editingTask,
                        status: e.target.value as TaskStatus,
                      })
                    }
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none"
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="done">Completed</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Priority
                  </label>
                  <select
                    value={editingTask.priority}
                    onChange={(e) =>
                      setEditingTask({
                        ...editingTask,
                        priority: e.target.value as TaskPriority,
                      })
                    }
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none"
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={editingTask.dueDate || ''}
                    onChange={(e) =>
                      setEditingTask({
                        ...editingTask,
                        dueDate: e.target.value || null,
                      })
                    }
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs font-mono text-[var(--text-primary)] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Project
                  </label>
                  <select
                    value={editingTask.projectId || ''}
                    onChange={(e) =>
                      setEditingTask({
                        ...editingTask,
                        projectId: e.target.value || null,
                      })
                    }
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none"
                  >
                    <option value="">None</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                >
                  Save Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        title="Delete task?"
        description="This task will be permanently removed."
        confirmLabel="Delete Task"
        destructive
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={async () => {
          if (confirmDeleteId) {
            await deleteTask(confirmDeleteId);
            setConfirmDeleteId(null);
          }
        }}
      />
    </div>
  );
}
