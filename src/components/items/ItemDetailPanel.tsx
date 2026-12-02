import {
  Archive,
  ArchiveRestore,
  Check,
  Download,
  ExternalLink,
  Inbox,
  Plus,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useOrbit } from '../../context/OrbitContext';
import {
  analyzeItemWithAi,
  uploadPrivateAttachmentForAnalysis,
} from '../../services/aiClient';
import {
  blobToBase64,
  formatBytes,
  formatFullDate,
  getDomainLabel,
  parseTagInput,
} from '../../utils/format';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ItemTypeIcon, itemTypeLabel } from '../common/ItemIcon';

export function ItemDetailPanel() {
  const {
    selectedItemId,
    closeItemDetail,
    items,
    categories,
    collections,
    projects,
    settings,
    aiAvailable,
    aiCapabilities,
    updateItem,
    toggleFavoriteItem,
    toggleArchiveItem,
    triageInboxItem,
    deleteItem,
    getItemBlob,
    notify,
  } = useOrbit();

  const item = useMemo(
    () => items.find((it) => it.id === selectedItemId) ?? null,
    [items, selectedItemId]
  );

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [captureReason, setCaptureReason] = useState('');
  const [contentText, setContentText] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [blobMime, setBlobMime] = useState<string>('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setDescription(item.description);
    setCaptureReason(item.captureReason || '');
    setContentText(item.contentText || '');
    setDirty(false);
  }, [item?.id]);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    async function loadPreviewBlob() {
      setBlobUrl(null);
      setBlobMime('');
      if (!item || !item.hasBlob) return;
      const blob = await getItemBlob(item.id);
      if (!active || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setBlobUrl(objectUrl);
      setBlobMime(blob.type || item.mimeType || '');
    }

    loadPreviewBlob();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [getItemBlob, item?.id, item?.hasBlob, item?.mimeType]);

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmDeleteOpen) {
        closeItemDetail();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeItemDetail, confirmDeleteOpen, item]);

  if (!item) return null;

  const handleSaveEdits = async () => {
    await updateItem(item.id, {
      title: title.trim() || item.title,
      description: description.trim(),
      captureReason: captureReason.trim() || undefined,
      contentText:
        item.type === 'note' || item.type === 'document' ? contentText : item.contentText,
    });
    setDirty(false);
    notify('Changes saved', 'success');
  };

  const handleAddTags = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseTagInput(tagDraft);
    if (parsed.length === 0) return;
    const merged = Array.from(new Set([...item.tags, ...parsed]));
    await updateItem(item.id, { tags: merged });
    setTagDraft('');
  };

  const handleRemoveTag = async (tag: string) => {
    await updateItem(item.id, { tags: item.tags.filter((t) => t !== tag) });
  };

  const handleToggleProject = async (projectId: string) => {
    const exists = item.projectIds.includes(projectId);
    const next = exists
      ? item.projectIds.filter((id) => id !== projectId)
      : [...item.projectIds, projectId];
    await updateItem(item.id, { projectIds: next });
  };

  const handleToggleCollection = async (collectionId: string) => {
    const exists = item.collectionIds.includes(collectionId);
    const next = exists
      ? item.collectionIds.filter((id) => id !== collectionId)
      : [...item.collectionIds, collectionId];
    await updateItem(item.id, { collectionIds: next });
  };

  const handleDownloadBlob = async () => {
    const blob = await getItemBlob(item.id);
    if (!blob) {
      notify('File binary is unavailable.', 'error');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = item.fileName || item.title;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAnalyzeWithAi = async () => {
    if (analyzingAi) return;
    setAnalyzingAi(true);
    try {
      let inlineAttachment: { mimeType: string; dataBase64: string } | undefined;
      let attachmentRef: { pathname: string } | undefined;

      if (item.hasBlob && (item.type === 'image' || item.type === 'pdf')) {
        const blob = await getItemBlob(item.id);
        if (blob) {
          const mime = blob.type || item.mimeType || '';
          const supportedMime =
            mime === 'application/pdf' ||
            mime === 'image/png' ||
            mime === 'image/jpeg' ||
            mime === 'image/webp' ||
            mime === 'image/gif';

          if (supportedMime) {
            if (aiCapabilities.blobUploadAvailable) {
              if (blob.size <= aiCapabilities.maxDirectUploadBytes) {
                attachmentRef = await uploadPrivateAttachmentForAnalysis(
                  blob,
                  mime,
                  item.fileName || item.title
                );
              } else {
                notify(
                  'File exceeds the 10 MB AI attachment limit; analyzing metadata and notes instead.',
                  'neutral'
                );
              }
            } else if (blob.size <= aiCapabilities.maxInlineBytes) {
              const dataBase64 = await blobToBase64(blob);
              inlineAttachment = { mimeType: mime, dataBase64 };
            } else {
              notify(
                'File exceeds the 2 MB inline AI attachment limit; analyzing metadata and notes instead.',
                'neutral'
              );
            }
          }
        }
      }

      const suggestion = await analyzeItemWithAi({
        title: item.title,
        type: item.type,
        description: item.description,
        url: item.url,
        textContent: item.contentText,
        availableCategories: categories.map((c) => c.name),
        inlineAttachment,
        attachmentRef,
      });

      await updateItem(item.id, { aiSuggestion: suggestion });
      notify('AI analysis ready for review', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI analysis failed.', 'error');
    } finally {
      setAnalyzingAi(false);
    }
  };

  const applyAiSuggestions = async (mode: 'all' | 'description' | 'category' | 'tags') => {
    if (!item.aiSuggestion) return;
    const patch: Partial<typeof item> = {};

    if (mode === 'all' || mode === 'description') {
      if (item.aiSuggestion.suggestedDescription) {
        patch.description = item.aiSuggestion.suggestedDescription;
        setDescription(item.aiSuggestion.suggestedDescription);
      }
    }
    if (mode === 'all' || mode === 'category') {
      const match = categories.find(
        (c) =>
          c.name.toLowerCase() === item.aiSuggestion?.suggestedCategory.toLowerCase()
      );
      if (match) patch.categoryId = match.id;
    }
    if (mode === 'all' || mode === 'tags') {
      patch.tags = Array.from(
        new Set([...item.tags, ...item.aiSuggestion.suggestedTags])
      );
    }

    await updateItem(item.id, patch);
    notify('Applied AI suggestion', 'success');
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-[1px]"
        onClick={closeItemDetail}
        role="dialog"
        aria-modal="true"
        aria-label={`Item details: ${item.title}`}
      >
        <div
          className="relative flex h-full w-full max-w-2xl flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Top Action Bar */}
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] min-w-0">
              <ItemTypeIcon type={item.type} className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
              <span>{itemTypeLabel(item.type)}</span>
              {item.fileSize !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatBytes(item.fileSize)}
                  </span>
                </>
              )}
              {item.inInbox && !item.isArchived && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--accent-text)] font-medium">In Inbox</span>
                </>
              )}
              {item.isArchived && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Archived</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {item.inInbox && !item.isArchived && (
                <button
                  type="button"
                  onClick={() => triageInboxItem(item.id)}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
                >
                  <Inbox className="h-3.5 w-3.5" />
                  <span>Move to Library</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => toggleFavoriteItem(item.id)}
                aria-label={item.isFavorite ? 'Remove from favourites' : 'Add to favourites'}
                className={`rounded-lg p-2 transition-colors ${
                  item.isFavorite
                    ? 'text-amber-500 bg-amber-500/10'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Star className={`h-4 w-4 ${item.isFavorite ? 'fill-current' : ''}`} />
              </button>

              {item.hasBlob && (
                <button
                  type="button"
                  onClick={handleDownloadBlob}
                  aria-label="Download file"
                  className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <Download className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => toggleArchiveItem(item.id)}
                aria-label={item.isArchived ? 'Restore item' : 'Archive item'}
                className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {item.isArchived ? (
                  <ArchiveRestore className="h-4 w-4" />
                ) : (
                  <Archive className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                aria-label="Delete item"
                className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
              >
                <Trash2 className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={closeItemDetail}
                aria-label="Close detail panel"
                className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Title & Description */}
            <div className="space-y-3">
              <input
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setDirty(true);
                }}
                aria-label="Item title"
                className="w-full bg-transparent font-[var(--font-display)] text-xl font-semibold text-[var(--text-primary)] outline-none border-b border-transparent focus:border-[var(--border-strong)] pb-1"
              />

              <input
                type="text"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  setDirty(true);
                }}
                placeholder="Add a brief description..."
                aria-label="Item description"
                className="w-full bg-transparent text-sm text-[var(--text-secondary)] placeholder:text-[var(--text-muted)] outline-none border-b border-transparent focus:border-[var(--border-strong)] pb-1"
              />

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)] font-mono tabular-nums">
                <span>Saved {formatFullDate(item.createdAt)}</span>
                {item.lastOpenedAt && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Opened {formatFullDate(item.lastOpenedAt)}</span>
                  </>
                )}
              </div>
            </div>

            {/* URL Banner */}
            {item.type === 'url' && item.url && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                    {getDomainLabel(item.url)}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] truncate">
                    {item.url}
                  </div>
                </div>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] shrink-0 whitespace-nowrap"
                >
                  <span>Open Link</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            {/* Media / File Previews */}
            {item.type === 'image' && blobUrl && (
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 overflow-hidden">
                <img
                  src={blobUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[380px] w-full object-contain rounded"
                />
              </div>
            )}

            {item.type === 'pdf' && blobUrl && (
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden">
                <iframe
                  src={blobUrl}
                  title={item.title}
                  className="h-[420px] w-full border-0"
                />
              </div>
            )}

            {item.type === 'file' && blobUrl && blobMime.startsWith('audio/') && (
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4">
                <audio controls src={blobUrl} className="w-full" />
              </div>
            )}

            {item.type === 'file' && blobUrl && blobMime.startsWith('video/') && (
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden">
                <video controls src={blobUrl} className="max-h-[360px] w-full" />
              </div>
            )}

            {/* Note / Text Content */}
            {(item.type === 'note' || item.type === 'document' || item.contentText) && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
                  {item.type === 'note'
                    ? 'Note Content'
                    : item.type === 'url'
                      ? 'Captured Page Excerpt'
                      : 'Text Preview'}
                </label>
                {item.type === 'note' || item.type === 'document' ? (
                  <textarea
                    value={contentText}
                    onChange={(e) => {
                      setContentText(e.target.value);
                      setDirty(true);
                    }}
                    rows={8}
                    placeholder="Write content..."
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3 text-sm leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--accent)] resize-y font-[var(--font-body)]"
                  />
                ) : (
                  <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap">
                    {item.contentText}
                  </div>
                )}
              </div>
            )}

            {/* Capture Reason for Digital Memory */}
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Why this was saved (Digital Memory context)
              </label>
              <input
                type="text"
                value={captureReason}
                onChange={(e) => {
                  setCaptureReason(e.target.value);
                  setDirty(true);
                }}
                placeholder="Note why you saved this so future-you remembers..."
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            {dirty && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveEdits}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Save Changes</span>
                </button>
              </div>
            )}

            {/* Organisation Controls */}
            <div className="border-t border-[var(--border-hairline)] pt-5 space-y-4">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Organisation
              </h3>

              {/* Category */}
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1.5">
                  Category
                </label>
                <select
                  value={item.categoryId || ''}
                  onChange={(e) =>
                    updateItem(item.id, { categoryId: e.target.value || null })
                  }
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

              {/* Tags */}
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1.5">
                  Tags
                </label>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mb-2">
                  {item.tags.length === 0 ? (
                    <span className="text-xs text-[var(--text-muted)]">No tags yet</span>
                  ) : (
                    item.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]"
                      >
                        <span>#{tag}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          aria-label={`Remove tag ${tag}`}
                          className="text-[var(--text-muted)] hover:text-red-500"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))
                  )}
                </div>
                <form onSubmit={handleAddTags} className="flex gap-2">
                  <input
                    type="text"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    placeholder="Add tags (comma-separated)..."
                    className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    className="flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </form>
              </div>

              {/* Linked Projects */}
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1.5">
                  Projects
                </label>
                {projects.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    No projects created yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {projects.map((p) => {
                      const linked = item.projectIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleToggleProject(p.id)}
                          className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                            linked
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium'
                              : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Custom Collections */}
              {collections.length > 0 && (
                <div>
                  <label className="block text-xs text-[var(--text-secondary)] mb-1.5">
                    Collections
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {collections.map((c) => {
                      const linked = item.collectionIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleToggleCollection(c.id)}
                          className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                            linked
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-medium'
                              : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Optional AI Assistant Section */}
            {settings.aiAssistantEnabled && (
              <div className="border-t border-[var(--border-hairline)] pt-5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                      AI Assistant
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Only runs when explicitly requested. Suggestions require your approval.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!aiAvailable || analyzingAi}
                    onClick={handleAnalyzeWithAi}
                    className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)] transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                    <span>{analyzingAi ? 'Analyzing...' : 'Analyze Item'}</span>
                  </button>
                </div>

                {!aiAvailable && (
                  <p className="text-xs text-[var(--text-muted)]">
                    AI suggestions are unavailable because <span className="font-mono">GEMINI_API_KEY</span> is not configured on the server.
                  </p>
                )}

                {item.aiSuggestion && (
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[var(--accent-text)]">
                        AI-generated suggestion
                      </span>
                      <button
                        type="button"
                        onClick={() => applyAiSuggestions('all')}
                        className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                      >
                        Apply all suggestions
                      </button>
                    </div>

                    {item.aiSuggestion.summary && (
                      <div>
                        <div className="text-[11px] text-[var(--text-muted)] mb-0.5">
                          Summary
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                          {item.aiSuggestion.summary}
                        </p>
                      </div>
                    )}

                    {item.aiSuggestion.suggestedDescription && (
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-[11px] text-[var(--text-muted)] mb-0.5">
                            Suggested description
                          </div>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {item.aiSuggestion.suggestedDescription}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => applyAiSuggestions('description')}
                          className="shrink-0 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
                        >
                          Use
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                      {item.aiSuggestion.suggestedCategory && (
                        <button
                          type="button"
                          onClick={() => applyAiSuggestions('category')}
                          className="text-left text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          Category: <span className="font-medium text-[var(--text-primary)]">{item.aiSuggestion.suggestedCategory}</span>{' '}
                          <span className="text-[var(--accent-text)]">(Apply)</span>
                        </button>
                      )}
                      {item.aiSuggestion.suggestedTags.length > 0 && (
                        <button
                          type="button"
                          onClick={() => applyAiSuggestions('tags')}
                          className="text-left text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          Tags: <span className="font-medium text-[var(--text-primary)]">{item.aiSuggestion.suggestedTags.join(', ')}</span>{' '}
                          <span className="text-[var(--accent-text)]">(Apply)</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete this item permanently?"
        description={`"${item.title}" and any attached file data will be permanently removed from your local ORBIT storage.`}
        confirmLabel="Delete Item"
        destructive
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={async () => {
          setConfirmDeleteOpen(false);
          await deleteItem(item.id);
        }}
      />
    </>
  );
}
