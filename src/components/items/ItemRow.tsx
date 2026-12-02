import { Archive, Check, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useOrbit } from '../../context/OrbitContext';
import type { OrbitItem } from '../../types/orbit';
import { formatBytes, formatRelativeTime, getDomainLabel } from '../../utils/format';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ItemTypeIcon, itemTypeLabel } from '../common/ItemIcon';

interface ItemRowProps {
  item: OrbitItem;
  showTriageAction?: boolean;
  extraMeta?: string;
}

export function ItemRow({ item, showTriageAction = false, extraMeta }: ItemRowProps) {
  const {
    categories,
    projects,
    settings,
    openItemDetail,
    toggleFavoriteItem,
    toggleArchiveItem,
    triageInboxItem,
    deleteItem,
  } = useOrbit();

  const [confirmDelete, setConfirmDelete] = useState(false);

  const category = item.categoryId
    ? categories.find((c) => c.id === item.categoryId)
    : undefined;
  const linkedProjects = projects.filter((p) => item.projectIds.includes(p.id));

  return (
    <>
      <div
        onClick={() => openItemDetail(item.id)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openItemDetail(item.id);
          }
        }}
        className={`group flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] last:border-b-0 px-4 transition-colors cursor-pointer hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${
          settings.compactDensity ? 'py-2.5' : 'py-3.5'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
            <ItemTypeIcon type={item.type} className="h-3.5 w-3.5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                {item.title}
              </span>
              {item.isFavorite && (
                <Star className="h-3 w-3 shrink-0 fill-amber-500 text-amber-500" />
              )}
            </div>

            {(item.description || item.captureReason) && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                {item.description || item.captureReason}
              </p>
            )}

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
              <span>{itemTypeLabel(item.type)}</span>
              {item.type === 'url' && item.url && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[180px]">
                    {getDomainLabel(item.url)}
                  </span>
                </>
              )}
              {item.fileSize !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatBytes(item.fileSize)}
                  </span>
                </>
              )}
              {category && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--text-secondary)]">{category.name}</span>
                </>
              )}
              {linkedProjects.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[180px]">
                    {linkedProjects.map((p) => p.name).join(', ')}
                  </span>
                </>
              )}
              {item.tags.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[220px]">
                    {item.tags.map((t) => `#${t}`).join(' ')}
                  </span>
                </>
              )}
              {extraMeta && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--accent-text)]">{extraMeta}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Timestamp & Hover Actions */}
        <div
          className="flex items-center gap-2 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            {formatRelativeTime(item.createdAt)}
          </span>

          <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            {showTriageAction && item.inInbox && (
              <button
                type="button"
                onClick={() => triageInboxItem(item.id)}
                title="Move to Library"
                aria-label="Move to Library"
                className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-emerald-500"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => toggleFavoriteItem(item.id)}
              title={item.isFavorite ? 'Remove favourite' : 'Favourite'}
              aria-label={item.isFavorite ? 'Remove favourite' : 'Favourite'}
              className={`rounded-md p-1.5 hover:bg-[var(--bg-surface)] ${
                item.isFavorite
                  ? 'text-amber-500'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${item.isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => toggleArchiveItem(item.id)}
              title={item.isArchived ? 'Restore' : 'Archive'}
              aria-label={item.isArchived ? 'Restore item' : 'Archive item'}
              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
            >
              <Archive className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              title="Delete"
              aria-label="Delete item"
              className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete item permanently?"
        description={`"${item.title}" will be permanently removed from your local ORBIT storage.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          await deleteItem(item.id);
        }}
      />
    </>
  );
}
