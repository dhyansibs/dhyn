import { FileUp, Link2, StickyNote, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useOrbit } from '../../context/OrbitContext';
import { formatBytes, parseTagInput } from '../../utils/format';

export function QuickCaptureModal() {
  const {
    quickCaptureMode,
    setQuickCaptureMode,
    categories,
    projects,
    settings,
    createNoteItem,
    saveUrlItem,
    importFiles,
    notify,
  } = useOrbit();

  const [tab, setTab] = useState<'note' | 'url' | 'upload'>('note');
  const [title, setTitle] = useState('');
  const [contentText, setContentText] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [description, setDescription] = useState('');
  const [captureReason, setCaptureReason] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [categoryId, setCategoryId] = useState<string>(
    settings.defaultCategoryId || ''
  );
  const [projectId, setProjectId] = useState<string>('');
  const [fetchMeta, setFetchMeta] = useState(true);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (quickCaptureMode) {
      setTab(quickCaptureMode);
      setCategoryId(settings.defaultCategoryId || '');
      setErrorMsg(null);
    } else {
      setTitle('');
      setContentText('');
      setUrlInput('');
      setDescription('');
      setCaptureReason('');
      setTagsInput('');
      setProjectId('');
      setPendingFiles([]);
      setDragActive(false);
      setErrorMsg(null);
    }
  }, [quickCaptureMode, settings.defaultCategoryId]);

  useEffect(() => {
    if (!quickCaptureMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickCaptureMode(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickCaptureMode, setQuickCaptureMode]);

  if (!quickCaptureMode) return null;

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      setPendingFiles((prev) => [...prev, ...dropped]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const tags = parseTagInput(tagsInput);
    const projectIds = projectId ? [projectId] : [];
    const resolvedCategoryId = categoryId || null;

    setSubmitting(true);
    try {
      if (tab === 'note') {
        if (!title.trim() && !contentText.trim()) {
          setErrorMsg('Enter a title or note content.');
          setSubmitting(false);
          return;
        }
        await createNoteItem({
          title: title.trim() || 'Untitled Note',
          contentText,
          description,
          captureReason,
          categoryId: resolvedCategoryId,
          tags,
          projectIds,
          inInbox: true,
        });
        setQuickCaptureMode(null);
      } else if (tab === 'url') {
        if (!urlInput.trim()) {
          setErrorMsg('Enter a website URL to save.');
          setSubmitting(false);
          return;
        }
        await saveUrlItem({
          url: urlInput,
          title,
          description,
          captureReason,
          categoryId: resolvedCategoryId,
          tags,
          projectIds,
          fetchMetadata: fetchMeta,
          inInbox: true,
        });
        setQuickCaptureMode(null);
      } else {
        if (pendingFiles.length === 0) {
          setErrorMsg('Select or drop at least one file to import.');
          setSubmitting(false);
          return;
        }
        await importFiles(pendingFiles, {
          categoryId: resolvedCategoryId,
          tags,
          projectIds,
          captureReason,
          inInbox: true,
        });
        setQuickCaptureMode(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save item.';
      setErrorMsg(msg);
      notify(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Capture"
    >
      <div className="w-full max-w-xl rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden">
        {/* Header & Mode Switcher */}
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
            <button
              type="button"
              onClick={() => setTab('note')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'note'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <StickyNote className="h-3.5 w-3.5" />
              <span>Note</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('url')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'url'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Save URL</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'upload'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Import Files</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setQuickCaptureMode(null)}
            aria-label="Close capture modal"
            className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {errorMsg && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">
              {errorMsg}
            </div>
          )}

          {tab === 'note' && (
            <>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Note title..."
                  autoFocus
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Content
                </label>
                <textarea
                  value={contentText}
                  onChange={(e) => setContentText(e.target.value)}
                  rows={5}
                  placeholder="Write your note, snippet, or reference..."
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)] resize-y"
                />
              </div>
            </>
          )}

          {tab === 'url' && (
            <>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Website URL
                </label>
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com/article"
                  autoFocus
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                    Custom Title (optional)
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Auto-detected if blank"
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={fetchMeta}
                      onChange={(e) => setFetchMeta(e.target.checked)}
                      className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
                    />
                    <span>Fetch page title & excerpt</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Description (optional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short summary of this link"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </>
          )}

          {tab === 'upload' && (
            <div>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center cursor-pointer transition-colors ${
                  dragActive
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]'
                }`}
              >
                <Upload className="h-6 w-6 text-[var(--text-muted)] mb-2" />
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  Drop files here or click to browse
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Documents, PDFs, images, screenshots, notes, or archives (stored locally in IndexedDB)
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const selected = Array.from(e.target.files || []);
                    if (selected.length > 0) {
                      setPendingFiles((prev) => [...prev, ...selected]);
                    }
                    e.target.value = '';
                  }}
                />
              </div>

              {pendingFiles.length > 0 && (
                <ul className="mt-3 divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                  {pendingFiles.map((file, idx) => (
                    <li
                      key={`${file.name}-${idx}`}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <span className="truncate text-[var(--text-primary)]">
                        {file.name}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono tabular-nums text-[var(--text-muted)]">
                          {formatBytes(file.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-[var(--text-muted)] hover:text-red-500"
                          aria-label={`Remove ${file.name}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Shared Organisation Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-[var(--border-hairline)]">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              >
                <option value="">Uncategorized</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Project (optional)
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Tags (comma-separated)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="design, reference, q4"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Why am I saving this? (optional)
              </label>
              <input
                type="text"
                value={captureReason}
                onChange={(e) => setCaptureReason(e.target.value)}
                placeholder="Context for Digital Memory..."
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setQuickCaptureMode(null)}
              className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {submitting
                ? 'Saving...'
                : tab === 'upload'
                  ? `Import ${pendingFiles.length || ''} File${pendingFiles.length === 1 ? '' : 's'}`
                  : 'Save to Inbox'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
