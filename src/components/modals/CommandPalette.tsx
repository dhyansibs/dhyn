import {
  Archive,
  ArrowRight,
  BrainCircuit,
  CheckSquare,
  FileUp,
  FolderKanban,
  Inbox,
  LayoutDashboard,
  Link2,
  Moon,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOrbit } from '../../context/OrbitContext';
import {
  runSemanticSearchWithAi,
  type SemanticSearchMatch,
} from '../../services/aiClient';
import { ItemTypeIcon, ProjectIcon } from '../common/ItemIcon';

interface PaletteEntry {
  id: string;
  group: 'Results' | 'Actions' | 'Navigate';
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    items,
    projects,
    tasks,
    categories,
    settings,
    aiAvailable,
    setActiveSection,
    openItemDetail,
    openProject,
    setQuickCaptureMode,
    setTheme,
    notify,
  } = useOrbit();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [aiMatches, setAiMatches] = useState<SemanticSearchMatch[] | null>(null);
  const [aiSearching, setAiSearching] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIndex(0);
      setAiMatches(null);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    if (q) {
      // Keyword matches across items
      for (const item of items) {
        const catName = item.categoryId ? categoryMap.get(item.categoryId) || '' : '';
        const haystack = [
          item.title,
          item.fileName || '',
          item.description,
          item.contentText || '',
          item.url || '',
          catName,
          ...item.tags,
        ]
          .join(' ')
          .toLowerCase();

        if (haystack.includes(q)) {
          list.push({
            id: `item-${item.id}`,
            group: 'Results',
            title: item.title,
            subtitle: [
              catName || 'Uncategorized',
              item.tags.slice(0, 2).join(', '),
              item.isArchived ? 'Archived' : item.inInbox ? 'Inbox' : 'Library',
            ]
              .filter(Boolean)
              .join(' · '),
            icon: <ItemTypeIcon type={item.type} className="h-4 w-4 text-[var(--text-muted)]" />,
            onSelect: () => {
              setCommandPaletteOpen(false);
              openItemDetail(item.id);
            },
          });
        }
      }

      // Keyword matches across projects
      for (const project of projects) {
        const haystack = [project.name, project.description, ...project.tags]
          .join(' ')
          .toLowerCase();
        if (haystack.includes(q)) {
          list.push({
            id: `project-${project.id}`,
            group: 'Results',
            title: project.name,
            subtitle: `Project · ${project.description || 'Open project'}`,
            icon: <ProjectIcon name={project.icon} className="h-4 w-4 text-[var(--accent-text)]" />,
            onSelect: () => {
              setCommandPaletteOpen(false);
              openProject(project.id);
            },
          });
        }
      }

      // Keyword matches across tasks
      for (const task of tasks) {
        const haystack = [task.title, task.notes].join(' ').toLowerCase();
        if (haystack.includes(q)) {
          list.push({
            id: `task-${task.id}`,
            group: 'Results',
            title: task.title,
            subtitle: `Task · ${task.status === 'done' ? 'Completed' : task.priority} priority`,
            icon: <CheckSquare className="h-4 w-4 text-[var(--text-muted)]" />,
            onSelect: () => {
              setCommandPaletteOpen(false);
              setActiveSection('tasks');
            },
          });
        }
      }
    }

    const actions: PaletteEntry[] = [
      {
        id: 'act-note',
        group: 'Actions',
        title: 'New Quick Note',
        subtitle: 'Create a note in Inbox',
        icon: <StickyNote className="h-4 w-4 text-[var(--accent-text)]" />,
        onSelect: () => {
          setCommandPaletteOpen(false);
          setQuickCaptureMode('note');
        },
      },
      {
        id: 'act-url',
        group: 'Actions',
        title: 'Save Website URL',
        subtitle: 'Save link with metadata',
        icon: <Link2 className="h-4 w-4 text-[var(--accent-text)]" />,
        onSelect: () => {
          setCommandPaletteOpen(false);
          setQuickCaptureMode('url');
        },
      },
      {
        id: 'act-upload',
        group: 'Actions',
        title: 'Import Files',
        subtitle: 'Upload documents, PDFs, or images',
        icon: <FileUp className="h-4 w-4 text-[var(--accent-text)]" />,
        onSelect: () => {
          setCommandPaletteOpen(false);
          setQuickCaptureMode('upload');
        },
      },
      {
        id: 'act-theme',
        group: 'Actions',
        title: settings.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Toggle application appearance',
        icon:
          settings.theme === 'dark' ? (
            <Sun className="h-4 w-4 text-[var(--text-muted)]" />
          ) : (
            <Moon className="h-4 w-4 text-[var(--text-muted)]" />
          ),
        onSelect: () => {
          setTheme(settings.theme === 'dark' ? 'light' : 'dark');
          setCommandPaletteOpen(false);
        },
      },
    ];

    const navEntries: PaletteEntry[] = [
      {
        id: 'nav-overview',
        group: 'Navigate',
        title: 'Go to Overview',
        icon: <LayoutDashboard className="h-4 w-4 text-[var(--text-muted)]" />,
        onSelect: () => {
          setActiveSection('overview');
          setCommandPaletteOpen(false);
        },
      },
      {
        id: 'nav-inbox',
        group: 'Navigate',
        title: 'Go to Universal Inbox',
        icon: <Inbox className="h-4 w-4 text-[var(--text-muted)]" />,
        onSelect: () => {
          setActiveSection('inbox');
          setCommandPaletteOpen(false);
        },
      },
      {
        id: 'nav-library',
        group: 'Navigate',
        title: 'Go to Library',
        icon: <Archive className="h-4 w-4 text-[var(--text-muted)]" />,
        onSelect: () => {
          setActiveSection('library');
          setCommandPaletteOpen(false);
        },
      },
      {
        id: 'nav-projects',
        group: 'Navigate',
        title: 'Go to Projects',
        icon: <FolderKanban className="h-4 w-4 text-[var(--text-muted)]" />,
        onSelect: () => {
          setActiveSection('projects');
          setCommandPaletteOpen(false);
        },
      },
      {
        id: 'nav-tasks',
        group: 'Navigate',
        title: 'Go to Tasks',
        icon: <CheckSquare className="h-4 w-4 text-[var(--text-muted)]" />,
        onSelect: () => {
          setActiveSection('tasks');
          setCommandPaletteOpen(false);
        },
      },
      {
        id: 'nav-memory',
        group: 'Navigate',
        title: 'Go to Digital Memory',
        icon: <BrainCircuit className="h-4 w-4 text-[var(--text-muted)]" />,
        onSelect: () => {
          setActiveSection('memory');
          setCommandPaletteOpen(false);
        },
      },
      {
        id: 'nav-settings',
        group: 'Navigate',
        title: 'Go to Settings',
        icon: <Settings className="h-4 w-4 text-[var(--text-muted)]" />,
        onSelect: () => {
          setActiveSection('settings');
          setCommandPaletteOpen(false);
        },
      },
    ];

    const filteredActions = q
      ? actions.filter((a) =>
          `${a.title} ${a.subtitle || ''}`.toLowerCase().includes(q)
        )
      : actions;
    const filteredNav = q
      ? navEntries.filter((n) => n.title.toLowerCase().includes(q))
      : navEntries;

    return [...list.slice(0, 12), ...filteredActions, ...filteredNav];
  }, [
    categoryMap,
    items,
    openItemDetail,
    openProject,
    projects,
    query,
    setActiveSection,
    setCommandPaletteOpen,
    setQuickCaptureMode,
    setTheme,
    settings.theme,
    tasks,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!commandPaletteOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setCommandPaletteOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (entries.length ? (prev + 1) % entries.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        entries.length ? (prev - 1 + entries.length) % entries.length : 0
      );
    } else if (e.key === 'Enter' && entries[selectedIndex]) {
      e.preventDefault();
      entries[selectedIndex].onSelect();
    }
  };

  const handleAiSearch = async () => {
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
      setAiMatches(matches);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI search failed.', 'error');
    } finally {
      setAiSearching(false);
    }
  };

  const groups: Array<'Results' | 'Actions' | 'Navigate'> = [
    'Results',
    'Actions',
    'Navigate',
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 backdrop-blur-[2px] pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Global Command Palette"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAiMatches(null);
            }}
            placeholder="Search files, notes, URLs, tags, projects, or run a command..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setAiMatches(null);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden sm:inline-block rounded border border-[var(--border-hairline)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        {/* Optional AI Natural-Language Search Trigger */}
        {query.trim().length > 2 && aiAvailable && settings.aiAssistantEnabled && (
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2">
            <span className="text-xs text-[var(--text-secondary)]">
              Want conceptual matching beyond exact keywords?
            </span>
            <button
              type="button"
              onClick={handleAiSearch}
              disabled={aiSearching}
              className="flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--accent-text)] hover:border-[var(--accent)] transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3" />
              <span>{aiSearching ? 'Searching...' : 'AI Natural-Language Search'}</span>
            </button>
          </div>
        )}

        <div className="max-h-[58vh] overflow-y-auto p-2 space-y-3">
          {/* AI Matches Block */}
          {aiMatches !== null && (
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
              <div className="flex items-center justify-between px-1 pb-1.5">
                <span className="text-[11px] font-medium text-[var(--accent-text)]">
                  AI-suggested matches
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {aiMatches.length} found
                </span>
              </div>
              {aiMatches.length === 0 ? (
                <p className="px-1 py-2 text-xs text-[var(--text-secondary)]">
                  No conceptual matches found for that query.
                </p>
              ) : (
                <div className="space-y-1">
                  {aiMatches.map((m) => {
                    const matchedItem =
                      m.entityType === 'item'
                        ? items.find((i) => i.id === m.id)
                        : null;
                    const matchedProject =
                      m.entityType === 'project'
                        ? projects.find((p) => p.id === m.id)
                        : null;
                    if (!matchedItem && !matchedProject) return null;

                    return (
                      <button
                        key={`${m.entityType}-${m.id}`}
                        type="button"
                        onClick={() => {
                          setCommandPaletteOpen(false);
                          if (matchedItem) openItemDetail(matchedItem.id);
                          if (matchedProject) openProject(matchedProject.id);
                        }}
                        className="flex w-full items-start justify-between gap-3 rounded-md px-2.5 py-2 text-left hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {matchedItem ? matchedItem.title : matchedProject?.name}
                          </div>
                          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                            {m.reason}
                          </div>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] mt-0.5" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Standard Keyword & Command Entries */}
          {entries.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-[var(--text-secondary)]">
                No matching items, projects, or commands for &ldquo;{query}&rdquo;
              </p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Try another keyword or capture a new note or link.
              </p>
            </div>
          ) : (
            groups.map((group) => {
              const groupItems = entries.filter((e) => e.group === group);
              if (groupItems.length === 0) return null;

              return (
                <div key={group}>
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                    {group}
                  </div>
                  <div className="space-y-0.5">
                    {groupItems.map((entry) => {
                      const flatIdx = entries.indexOf(entry);
                      const isSelected = flatIdx === selectedIndex;

                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onMouseEnter={() => setSelectedIndex(flatIdx)}
                          onClick={entry.onSelect}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                            isSelected
                              ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="shrink-0">{entry.icon}</span>
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                                {entry.title}
                              </div>
                              {entry.subtitle && (
                                <div className="text-[11px] text-[var(--text-muted)] truncate">
                                  {entry.subtitle}
                                </div>
                              )}
                            </div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
