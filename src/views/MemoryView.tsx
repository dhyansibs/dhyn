import {
  BrainCircuit,
  Clock,
  GitFork,
  History,
  Star,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ItemRow } from '../components/items/ItemRow';
import { useOrbit } from '../context/OrbitContext';
import type { OrbitItem } from '../types/orbit';
import { formatFullDate, formatRelativeTime } from '../utils/format';

interface RelatedPair {
  source: OrbitItem;
  related: OrbitItem;
  reasons: string[];
}

export function MemoryView() {
  const { items, projects, openItemDetail, setQuickCaptureMode } = useOrbit();
  const [activeTab, setActiveTab] = useState<
    'overview' | 'favorites' | 'opened' | 'connections' | 'history'
  >('overview');

  const activeItems = useMemo(
    () => items.filter((it) => !it.isArchived),
    [items]
  );

  const recentlySaved = useMemo(
    () =>
      [...activeItems]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 8),
    [activeItems]
  );

  const favorites = useMemo(
    () => activeItems.filter((it) => it.isFavorite),
    [activeItems]
  );

  const recentlyOpened = useMemo(
    () =>
      activeItems
        .filter((it) => Boolean(it.lastOpenedAt))
        .sort((a, b) =>
          (b.lastOpenedAt || '').localeCompare(a.lastOpenedAt || '')
        )
        .slice(0, 10),
    [activeItems]
  );

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects]
  );

  // Compute genuine related-content connections from shared tags or projects
  const relatedConnections = useMemo<RelatedPair[]>(() => {
    const pairs: RelatedPair[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < activeItems.length; i += 1) {
      const a = activeItems[i];
      for (let j = i + 1; j < activeItems.length; j += 1) {
        const b = activeItems[j];
        const sharedTags = a.tags.filter((t) => b.tags.includes(t));
        const sharedProjects = a.projectIds.filter((pid) =>
          b.projectIds.includes(pid)
        );
        if (sharedTags.length === 0 && sharedProjects.length === 0) continue;

        const key = [a.id, b.id].sort().join(':');
        if (seen.has(key)) continue;
        seen.add(key);

        const reasons: string[] = [];
        for (const t of sharedTags.slice(0, 3)) {
          reasons.push(`Shared tag #${t}`);
        }
        for (const pid of sharedProjects.slice(0, 2)) {
          reasons.push(`Project: ${projectMap.get(pid) || 'Linked project'}`);
        }
        pairs.push({ source: a, related: b, reasons });
      }
    }

    return pairs.slice(0, 12);
  }, [activeItems, projectMap]);

  // Chronological grouped history by calendar date
  const historyGroups = useMemo(() => {
    const groups = new Map<string, OrbitItem[]>();
    const sorted = [...items].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    for (const it of sorted) {
      const dateLabel = new Date(it.createdAt).toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      const existing = groups.get(dateLabel) ?? [];
      existing.push(it);
      groups.set(dateLabel, existing);
    }
    return Array.from(groups.entries());
  }, [items]);

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-5xl px-5 sm:px-8 py-8 space-y-6">
        <div>
          <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Digital Memory
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Revisit what you saved, why you saved it, and how your collected materials connect.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-16 text-center">
          <BrainCircuit className="mx-auto h-8 w-8 text-[var(--text-muted)] mb-3" />
          <p className="text-sm font-medium text-[var(--text-primary)]">
            No stored memory yet
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            ORBIT only remembers items you explicitly save. Capture notes, links, or files with optional context and they will appear here chronologically with real tag and project connections.
          </p>
          <button
            type="button"
            onClick={() => setQuickCaptureMode('note')}
            className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
          >
            Save First Item
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-5 sm:px-8 py-8 space-y-6">
      <div>
        <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Digital Memory
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Understand what you saved, why you kept it, and how items connect through shared tags and projects.
        </p>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--bg-subtle)] p-1 w-fit">
        {(
          [
            { id: 'overview', label: 'Summary' },
            { id: 'opened', label: 'Recently Opened' },
            { id: 'favorites', label: `Favourites (${favorites.length})` },
            { id: 'connections', label: `Connections (${relatedConnections.length})` },
            { id: 'history', label: 'Full History' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Clock className="h-4 w-4 text-[var(--accent-text)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Recently Saved &amp; Why
                </h2>
              </div>
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
                {recentlySaved.map((it) => (
                  <ItemRow
                    key={it.id}
                    item={it}
                    extraMeta={it.captureReason ? `Reason: ${it.captureReason}` : undefined}
                  />
                ))}
              </div>
            </section>

            <section>
              <div className="flex items-center gap-2 mb-3">
                <GitFork className="h-4 w-4 text-[var(--accent-text)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Related Content Suggestions
                </h2>
              </div>
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                {relatedConnections.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)] py-3 text-center">
                    Add shared tags or link items to projects to surface connections between your saved materials.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)]">
                    {relatedConnections.slice(0, 6).map((pair) => (
                      <div
                        key={`${pair.source.id}-${pair.related.id}`}
                        className="py-3 first:pt-0 last:pb-0 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => openItemDetail(pair.source.id)}
                            className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] underline-offset-2 hover:underline text-left"
                          >
                            {pair.source.title}
                          </button>
                          <span className="text-[var(--text-muted)]">↔</span>
                          <button
                            type="button"
                            onClick={() => openItemDetail(pair.related.id)}
                            className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] underline-offset-2 hover:underline text-left"
                          >
                            {pair.related.title}
                          </button>
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {pair.reasons.join(' · ')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Star className="h-4 w-4 text-amber-500" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Favourites
                </h2>
              </div>
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
                {favorites.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                    Star important items to keep them close at hand here.
                  </p>
                ) : (
                  favorites.slice(0, 6).map((it) => <ItemRow key={it.id} item={it} />)
                )}
              </div>
            </section>

            <section>
              <div className="flex items-center gap-2 mb-3">
                <History className="h-4 w-4 text-[var(--text-muted)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Recently Opened
                </h2>
              </div>
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
                {recentlyOpened.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-[var(--text-muted)]">
                    Items you open and inspect will appear here.
                  </p>
                ) : (
                  recentlyOpened.slice(0, 6).map((it) => (
                    <ItemRow
                      key={it.id}
                      item={it}
                      extraMeta={
                        it.lastOpenedAt
                          ? `Opened ${formatRelativeTime(it.lastOpenedAt)}`
                          : undefined
                      }
                    />
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {activeTab === 'opened' && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          {recentlyOpened.length === 0 ? (
            <p className="px-6 py-12 text-center text-xs text-[var(--text-secondary)]">
              No items have been opened yet.
            </p>
          ) : (
            recentlyOpened.map((it) => (
              <ItemRow
                key={it.id}
                item={it}
                extraMeta={
                  it.lastOpenedAt
                    ? `Opened ${formatFullDate(it.lastOpenedAt)}`
                    : undefined
                }
              />
            ))
          )}
        </div>
      )}

      {activeTab === 'favorites' && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
          {favorites.length === 0 ? (
            <p className="px-6 py-12 text-center text-xs text-[var(--text-secondary)]">
              No favourite items yet. Click the star icon on any item to favourite it.
            </p>
          ) : (
            favorites.map((it) => <ItemRow key={it.id} item={it} />)
          )}
        </div>
      )}

      {activeTab === 'connections' && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          {relatedConnections.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-secondary)]">
              No tag or project connections found yet. Tag items or link them to shared projects to see related content here.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {relatedConnections.map((pair) => (
                <div
                  key={`${pair.source.id}-${pair.related.id}`}
                  className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <button
                      type="button"
                      onClick={() => openItemDetail(pair.source.id)}
                      className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)]"
                    >
                      {pair.source.title}
                    </button>
                    <span className="text-[var(--text-muted)]">↔</span>
                    <button
                      type="button"
                      onClick={() => openItemDetail(pair.related.id)}
                      className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)]"
                    >
                      {pair.related.title}
                    </button>
                  </div>
                  <span className="text-xs text-[var(--text-muted)]">
                    {pair.reasons.join(' · ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="space-y-6">
          {historyGroups.map(([dateLabel, dayItems]) => (
            <section key={dateLabel}>
              <h2 className="font-mono text-xs font-medium text-[var(--text-muted)] mb-2">
                {dateLabel}
              </h2>
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
                {dayItems.map((it) => (
                  <ItemRow
                    key={it.id}
                    item={it}
                    extraMeta={
                      it.isArchived
                        ? 'Archived'
                        : it.captureReason
                          ? it.captureReason
                          : undefined
                    }
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
