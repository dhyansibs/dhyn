import {
  Download,
  FileText,
  Monitor,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { useOrbit } from '../context/OrbitContext';
import type { ThemeMode } from '../types/orbit';

const COLOR_SWATCHES = [
  '#8E98A8',
  '#6B8DB5',
  '#B89768',
  '#64748B',
  '#9CA7B8',
  '#525B6B',
];

export function SettingsView() {
  const {
    settings,
    categories,
    collections,
    items,
    projects,
    tasks,
    aiAvailable,
    updateSettings,
    setTheme,
    createCategory,
    updateCategory,
    deleteCategory,
    createCollection,
    deleteCollection,
    exportWorkspaceJson,
    exportWorkspaceMarkdown,
    clearAllLocalData,
    notify,
  } = useOrbit();

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState(COLOR_SWATCHES[0]);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [newCollectionDesc, setNewCollectionDesc] = useState('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    await createCategory(newCategoryName, newCategoryColor);
    setNewCategoryName('');
  };

  const handleAddCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCollectionName.trim()) return;
    await createCollection(newCollectionName, newCollectionDesc);
    setNewCollectionName('');
    setNewCollectionDesc('');
  };

  return (
    <div className="mx-auto max-w-4xl px-5 sm:px-8 py-8 space-y-8">
      <div className="border-b border-[var(--border-hairline)] pb-5">
        <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Customize appearance, profile preferences, categories, AI behavior, and local data exports.
        </p>
      </div>

      {/* Appearance & Theme */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 border-b border-[var(--border-hairline)] pb-8">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Appearance
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Choose dark mode (default), light mode, or follow your operating system preference.
          </p>
        </div>

        <div className="md:col-span-2 space-y-4">
          <div className="grid grid-cols-3 gap-2.5">
            {(
              [
                { id: 'dark', label: 'Dark', icon: Moon },
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'system', label: 'System', icon: Monitor },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = settings.theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTheme(opt.id as ThemeMode)}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <label className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 cursor-pointer">
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)]">
                Compact list density
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Fit more items per screen in Inbox and Library lists.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.compactDensity}
              onChange={(e) =>
                updateSettings({ compactDensity: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>
        </div>
      </section>

      {/* Profile Preferences */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 border-b border-[var(--border-hairline)] pb-8">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Profile Preferences
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Personalize the Overview greeting and workspace title stored locally on this device.
          </p>
        </div>

        <div className="md:col-span-2 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Your Name (for greeting)
              </label>
              <input
                type="text"
                value={settings.displayName}
                onChange={(e) =>
                  updateSettings({ displayName: e.target.value })
                }
                placeholder="Optional"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Workspace Title
              </label>
              <input
                type="text"
                value={settings.workspaceTitle}
                onChange={(e) =>
                  updateSettings({ workspaceTitle: e.target.value })
                }
                placeholder="ORBIT"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Default Category for New Captures
            </label>
            <select
              value={settings.defaultCategoryId || ''}
              onChange={(e) =>
                updateSettings({ defaultCategoryId: e.target.value || null })
              }
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            >
              <option value="">Uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Categories & Collections Customization */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 border-b border-[var(--border-hairline)] pb-8">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Categories &amp; Collections
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Manage default and custom categories. Deleting a category keeps all saved items intact.
          </p>
        </div>

        <div className="md:col-span-2 space-y-5">
          {/* Categories List */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden divide-y divide-[var(--border-hairline)]">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <input
                    type="color"
                    value={cat.color}
                    onChange={(e) =>
                      updateCategory(cat.id, { color: e.target.value })
                    }
                    aria-label={`Color for ${cat.name}`}
                    className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <input
                    type="text"
                    value={cat.name}
                    onChange={(e) =>
                      updateCategory(cat.id, { name: e.target.value })
                    }
                    aria-label={`Rename ${cat.name}`}
                    className="flex-1 min-w-0 bg-transparent text-[var(--text-primary)] outline-none focus:underline"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => deleteCategory(cat.id)}
                  aria-label={`Delete category ${cat.name}`}
                  className="rounded p-1 text-[var(--text-muted)] hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddCategory} className="flex items-center gap-2">
            <input
              type="color"
              value={newCategoryColor}
              onChange={(e) => setNewCategoryColor(e.target.value)}
              aria-label="New category color"
              className="h-8 w-8 shrink-0 cursor-pointer rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5"
            />
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="New category name..."
              className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              className="flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Category</span>
            </button>
          </form>

          {/* Collections */}
          <div className="pt-2 space-y-2.5">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Custom Collections ({collections.length})
            </h3>
            {collections.length > 0 && (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] divide-y divide-[var(--border-hairline)]">
                {collections.map((col) => (
                  <div
                    key={col.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text-primary)] truncate">
                        {col.name}
                      </div>
                      {col.description && (
                        <div className="text-[11px] text-[var(--text-muted)] truncate">
                          {col.description}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteCollection(col.id)}
                      aria-label={`Delete collection ${col.name}`}
                      className="rounded p-1 text-[var(--text-muted)] hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form
              onSubmit={handleAddCollection}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
                placeholder="New collection name..."
                className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
              <input
                type="text"
                value={newCollectionDesc}
                onChange={(e) => setNewCollectionDesc(e.target.value)}
                placeholder="Description (optional)"
                className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                className="flex items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Collection</span>
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Optional AI Assistant */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 border-b border-[var(--border-hairline)] pb-8">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            AI Assistant
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Optional Gemini-powered summaries, tag suggestions, and natural-language search. Never sends content unless you click an AI action.
          </p>
        </div>

        <div className="md:col-span-2 space-y-3">
          <label className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 cursor-pointer">
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)]">
                Enable optional AI actions
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Server Gemini status:{' '}
                <span className="font-medium text-[var(--text-primary)]">
                  {aiAvailable ? 'Configured and ready' : 'Not configured (GEMINI_API_KEY unset)'}
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.aiAssistantEnabled}
              onChange={(e) =>
                updateSettings({ aiAssistantEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>
        </div>
      </section>

      {/* Data Management & Export */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 border-b border-[var(--border-hairline)] pb-8">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Data Management
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Export your entire ORBIT workspace or permanently clear local IndexedDB storage.
          </p>
        </div>

        <div className="md:col-span-2 space-y-4">
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
              {items.length} items · {projects.length} projects · {tasks.length} tasks
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={exportWorkspaceJson}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={exportWorkspaceMarkdown}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Export Markdown</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)]">
                Clear all locally stored data
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Permanently removes all items, files, projects, tasks, and activity from this browser.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-700 whitespace-nowrap self-start sm:self-auto"
            >
              Clear Local Data
            </button>
          </div>
        </div>
      </section>

      {/* Privacy & Application Info */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6 pb-6">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Privacy &amp; Architecture
          </h2>
        </div>

        <div className="md:col-span-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
          <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <span>Local-First Storage (IndexedDB)</span>
          </div>
          <p>
            Your notes, links, imported files, projects, and tasks are stored locally in your browser&apos;s IndexedDB database. ORBIT does not silently upload your files, access your filesystem without explicit file selection/drop, or sync to a remote cloud without your setup.
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            ORBIT data models are structured with UUIDs, ISO timestamps, and storage adapter boundaries compatible with future Supabase synchronization.
          </p>
        </div>
      </section>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear all local ORBIT data?"
        description="This will permanently erase all saved notes, imported files, links, projects, tasks, and custom categories from your browser. Export a JSON backup first if you want to keep a copy."
        confirmLabel="Clear Everything"
        destructive
        requireConfirmWord="CLEAR"
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={async () => {
          setConfirmClearOpen(false);
          await clearAllLocalData();
          notify('Workspace reset to clean state', 'neutral');
        }}
      />
    </div>
  );
}
