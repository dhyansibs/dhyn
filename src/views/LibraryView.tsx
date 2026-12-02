import {
  Archive,
  FolderPlus,
  Plus,
  Search,
  Sparkles,
  Star,
  Tag,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ItemRow } from '../components/items/ItemRow';
import { useOrbit } from '../context/OrbitContext';
import {
  runSemanticSearchWithAi,
  type SemanticSearchMatch,
} from '../services/aiClient';
import type { OrbitItemType } from '../types/orbit';

const CATEGORY_COLORS = [
  '#8E98A8',
  '#6B8DB5',
  '#B89768',
  '#64748B',
  '#9CA7B8',
  '#525B6B',
];

export function LibraryView() {
  const {
    items,
    categories,
    collections,
    projects,
    settings,
    aiAvailable,
    createCategory,
    createCollection,
    openItemDetail,
    setQuickCaptureMode,
    notify,
  } = useOrbit();

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<OrbitItemType | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [showNewCollection, setShowNewCollection] = useState(false);

  const [aiMatches, setAiMatches] = useState<SemanticSearchMatch[] | null>(null);
  const [aiSearching, setAiSearching] = useState(false);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );
  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects]
  );

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) {
      if (it.isArchived !== showArchived) continue;
      for (const t of it.tags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14);
  }, [items, showArchived]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const now = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);

    return items.filter((it) => {
      if (it.isArchived !== showArchived) return false;
      if (favoritesOnly && !it.isFavorite) return false;
      if (typeFilter !== 'all' && it.type !== typeFilter) return false;
      if (categoryFilter === 'uncategorized' && it.categoryId !== null) return false;
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'uncategorized' &&
        it.categoryId !== categoryFilter
      ) {
        return false;
      }
      if (
        collectionFilter !== 'all' &&
        !it.collectionIds.includes(collectionFilter)
      ) {
        return false;
      }
      if (projectFilter !== 'all' && !it.projectIds.includes(projectFilter)) {
        return false;
      }

      if (dateFilter !== 'all') {
        if (dateFilter === 'today' && !it.createdAt.startsWith(todayStr)) {
          return false;
        }
        const ageDays = (now - new Date(it.createdAt).getTime()) / (1000 * 60 * 60 * 24);
        if (dateFilter === '7d' && ageDays > 7) return false;
        if (dateFilter === '30d' && ageDays > 30) return false;
      }

      if (!q) return true;
      const catName = it.categoryId ? categoryMap.get(it.categoryId) || '' : '';
      const projNames = it.projectIds.map((pid) => projectMap.get(pid) || '').join(' ');
      const haystack = [
        it.title,
        it.fileName || '',
        it.description,
        it.captureReason || '',
        it.contentText || '',
        it.url || '',
        catName,
        projNames,
        ...it.tags,
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [
    categoryFilter,
    categoryMap,
    collectionFilter,
    dateFilter,
    favoritesOnly,
    items,
    projectFilter,
    projectMap,
    query,
    showArchived,
    typeFilter,
  ]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    const color = CATEGORY_COLORS[categories.length % CATEGORY_COLORS.length];
    const created = await createCategory(newCategoryName, color);
    setNewCategoryName('');
    setShowNewCategory(false);
    setCategoryFilter(created.id);
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCollectionName.trim()) return;
    const created = await createCollection(newCollectionName, '');
    setNewCollectionName('');
    setShowNewCollection(false);
    setCollectionFilter(created.id);
  };

  const handleSemanticSearch = async () => {
    if (!query.trim() || aiSearching) return;
    setAiSearching(true);
    try {
      const matches = await runSemanticSearchWithAi({
        query: query.trim(),
        items: items.map((it) => ({
          id: it.id,
          title: it.title,
          type: it.type,
          description: it.description,
          categoryName: it.categoryId ? categoryMap.get(it.categoryId) || '' : '',
          tags: it.tags,
          snippet: it.contentText?.slice(0, 200) || it.captureReason || '',
        })),
        projects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          tags: p.tags,
        })),
      });
      setAiMatches(matches.filter((m) => m.entityType === 'item'));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI search failed.', 'error');
    } finally {
      setAiSearching(false);
    }
  };

  const resetFilters = () => {
    setQuery('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setCollectionFilter('all');
    setProjectFilter('all');
    setDateFilter('all');
    setFavoritesOnly(false);
    setAiMatches(null);
  };

  const hasActiveFilters =
    Boolean(query) ||
    typeFilter !== 'all' ||
    categoryFilter !== 'all' ||
    collectionFilter !== 'all' ||
    projectFilter !== 'all' ||
    dateFilter !== 'all' ||
    favoritesOnly;

  return (
    <div className="mx-auto max-w-6xl px-5 sm:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Library
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Search and browse everything you have saved across categories, tags, collections, and projects.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setQuickCaptureMode('note')}
          className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add to Library</span>
        </button>
      </div>

      {/* Universal Search Bar & Faceted Filters */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setAiMatches(null);
              }}
              placeholder="Search file names, notes, URLs, descriptions, tags, categories, or projects..."
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pl-9 pr-8 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setAiMatches(null);
                }}
                aria-label="Clear search query"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {query.trim().length > 2 && aiAvailable && settings.aiAssistantEnabled && (
            <button
              type="button"
              onClick={handleSemanticSearch}
              disabled={aiSearching}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--accent-text)] hover:border-[var(--accent)] transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{aiSearching ? 'Searching...' : 'AI Natural-Language Search'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as OrbitItemType | 'all')}
            aria-label="Filter by content type"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          >
            <option value="all">All Types</option>
            <option value="note">Notes</option>
            <option value="url">Links</option>
            <option value="document">Documents</option>
            <option value="pdf">PDFs</option>
            <option value="image">Images</option>
            <option value="file">Other Files</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          >
            <option value="all">All Categories</option>
            <option value="uncategorized">Uncategorized</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by project"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {collections.length > 0 && (
            <select
              value={collectionFilter}
              onChange={(e) => setCollectionFilter(e.target.value)}
              aria-label="Filter by collection"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            >
              <option value="all">All Collections</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={dateFilter}
            onChange={(e) =>
              setDateFilter(e.target.value as 'all' | 'today' | '7d' | '30d')
            }
            aria-label="Filter by date"
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          >
            <option value="all">Any Time</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>

          <button
            type="button"
            onClick={() => setFavoritesOnly((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors whitespace-nowrap ${
              favoritesOnly
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-500 font-medium'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
            <span>Favourites</span>
          </button>

          <button
            type="button"
            onClick={() => setShowArchived((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors whitespace-nowrap ${
              showArchived
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            <span>{showArchived ? 'Viewing Archived' : 'Archived'}</span>
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] ml-auto"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Categories/Collections Rail + Items List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Organisation Rail */}
        <aside className="lg:col-span-3 space-y-5">
          {/* Categories */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Categories
              </span>
              <button
                type="button"
                onClick={() => setShowNewCategory((prev) => !prev)}
                aria-label="Create category"
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {showNewCategory && (
              <form onSubmit={handleCreateCategory} className="mb-2 flex gap-1.5">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Category name..."
                  autoFocus
                  className="flex-1 min-w-0 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-[var(--accent-fg)]"
                >
                  Add
                </button>
              </form>
            )}

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                  categoryFilter === 'all'
                    ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] border border-[var(--border-hairline)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span>All Categories</span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {items.filter((i) => i.isArchived === showArchived).length}
                </span>
              </button>

              {categories.map((cat) => {
                const count = items.filter(
                  (i) => i.isArchived === showArchived && i.categoryId === cat.id
                ).length;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                      categoryFilter === cat.id
                        ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] border border-[var(--border-hairline)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="h-2 w-2 rounded-sm shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Collections */}
          <div className="border-t border-[var(--border-hairline)] pt-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Collections
              </span>
              <button
                type="button"
                onClick={() => setShowNewCollection((prev) => !prev)}
                aria-label="Create collection"
                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </div>

            {showNewCollection && (
              <form onSubmit={handleCreateCollection} className="mb-2 flex gap-1.5">
                <input
                  type="text"
                  value={newCollectionName}
                  onChange={(e) => setNewCollectionName(e.target.value)}
                  placeholder="Collection name..."
                  autoFocus
                  className="flex-1 min-w-0 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-[var(--accent-fg)]"
                >
                  Add
                </button>
              </form>
            )}

            {collections.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] px-1">
                Create custom collections to group items across categories.
              </p>
            ) : (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setCollectionFilter('all')}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                    collectionFilter === 'all'
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] border border-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span>All Collections</span>
                </button>
                {collections.map((col) => {
                  const count = items.filter(
                    (i) =>
                      i.isArchived === showArchived &&
                      i.collectionIds.includes(col.id)
                  ).length;
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setCollectionFilter(col.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                        collectionFilter === col.id
                          ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] border border-[var(--border-hairline)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="truncate">{col.name}</span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Popular Tags */}
          {allTags.length > 0 && (
            <div className="border-t border-[var(--border-hairline)] pt-4">
              <div className="flex items-center gap-1.5 mb-2">
                <Tag className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Tags
                </span>
              </div>
              <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                {allTags.map(([tag, count]) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setQuery(tag)}
                    className="text-xs text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors"
                  >
                    #{tag}{' '}
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {count}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Right Results List */}
        <div className="lg:col-span-9 space-y-4">
          {aiMatches !== null && (
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--accent-text)]">
                  AI Natural-Language Search Results
                </span>
                <button
                  type="button"
                  onClick={() => setAiMatches(null)}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Dismiss
                </button>
              </div>
              {aiMatches.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  No conceptual matches found for &ldquo;{query}&rdquo;.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {aiMatches.map((m) => {
                    const matched = items.find((i) => i.id === m.id);
                    if (!matched) return null;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => openItemDetail(matched.id)}
                        className="flex w-full items-start justify-between gap-3 py-2 text-left hover:bg-[var(--bg-hover)] rounded px-2"
                      >
                        <div>
                          <div className="text-xs font-medium text-[var(--text-primary)]">
                            {matched.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {m.reason}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
            {filteredItems.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <Search className="mx-auto h-6 w-6 text-[var(--text-muted)] mb-2.5" />
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  {hasActiveFilters
                    ? 'No items match your current search or filters'
                    : showArchived
                      ? 'Archive is empty'
                      : 'Your Library is empty'}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                  {hasActiveFilters
                    ? 'Try widening your filters or searching by tag, project, or file name.'
                    : 'Items you save in Inbox or add directly will appear here.'}
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="mt-4 rounded-lg border border-[var(--border-hairline)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              filteredItems.map((item) => <ItemRow key={item.id} item={item} />)
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
