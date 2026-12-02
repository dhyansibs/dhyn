import {
  FileUp,
  Inbox,
  Link2,
  Search,
  StickyNote,
  Upload,
} from 'lucide-react';
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { ItemRow } from '../components/items/ItemRow';
import { useOrbit } from '../context/OrbitContext';

export function InboxView() {
  const {
    items,
    categories,
    importFiles,
    setQuickCaptureMode,
    triageInboxItem,
    notify,
  } = useOrbit();

  const [searchQuery, setSearchQuery] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const inboxItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (!it.inInbox || it.isArchived) return false;
      if (!q) return true;
      const catName = it.categoryId ? categoryMap.get(it.categoryId) || '' : '';
      return [
        it.title,
        it.fileName || '',
        it.description,
        it.url || '',
        it.contentText || '',
        catName,
        ...it.tags,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [categoryMap, items, searchQuery]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setImporting(true);
    try {
      await importFiles(files, { inInbox: true });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed importing files.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    await handleFilesSelected(e.dataTransfer.files);
  };

  return (
    <div className="mx-auto max-w-5xl px-5 sm:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Universal Inbox
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Collect notes, URLs, documents, screenshots, and files in one calm landing space before filing them into your Library.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setQuickCaptureMode('note')}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] whitespace-nowrap"
          >
            <StickyNote className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            <span>Quick Note</span>
          </button>
          <button
            type="button"
            onClick={() => setQuickCaptureMode('url')}
            className="flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] whitespace-nowrap"
          >
            <Link2 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            <span>Save URL</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Import Files</span>
          </button>
        </div>
      </div>

      {/* Drag and Drop Import Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border border-dashed px-5 py-5 cursor-pointer transition-colors ${
          dragActive
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent)]'
        }`}
      >
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
            <Upload className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-medium text-[var(--text-primary)]">
              {importing
                ? 'Importing files to local IndexedDB...'
                : 'Drop files here or click to import from your device'}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              PDFs, images, screenshots, markdown, documents, and archives are stored persistently in your browser.
            </p>
          </div>
        </div>

        <span className="shrink-0 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap">
          Choose Files
        </span>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {/* Inbox Search & List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter inbox items..."
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          {inboxItems.length > 1 && (
            <button
              type="button"
              onClick={async () => {
                for (const it of inboxItems) {
                  await triageInboxItem(it.id);
                }
              }}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
            >
              Move all to Library
            </button>
          )}
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          {inboxItems.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Inbox className="mx-auto h-7 w-7 text-[var(--text-muted)] mb-2.5" />
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {searchQuery ? 'No Inbox items match your filter' : 'Inbox is clear'}
              </p>
              <p className="mt-1 text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
                {searchQuery
                  ? 'Clear your search filter to see all untriaged items.'
                  : 'New notes, saved links, and imported files appear here for review before filing into your Library.'}
              </p>
            </div>
          ) : (
            inboxItems.map((item) => (
              <ItemRow key={item.id} item={item} showTriageAction />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
