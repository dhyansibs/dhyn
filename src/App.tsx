import { Upload } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { ToastStack } from './components/common/ToastStack';
import { ItemDetailPanel } from './components/items/ItemDetailPanel';
import { Sidebar } from './components/layout/Sidebar';
import { CommandPalette } from './components/modals/CommandPalette';
import { QuickCaptureModal } from './components/modals/QuickCaptureModal';
import { OrbitProvider, useOrbit } from './context/OrbitContext';
import { InboxView } from './views/InboxView';
import { LibraryView } from './views/LibraryView';
import { MemoryView } from './views/MemoryView';
import { OverviewView } from './views/OverviewView';
import { ProjectsView } from './views/ProjectsView';
import { SettingsView } from './views/SettingsView';
import { TasksView } from './views/TasksView';

function OrbitShell() {
  const {
    loading,
    error,
    activeSection,
    importFiles,
    setActiveSection,
    notify,
  } = useOrbit();

  const [globalDragActive, setGlobalDragActive] = useState(false);

  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e: globalThis.DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter += 1;
        setGlobalDragActive(true);
      }
    };
    const onDragLeave = () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setGlobalDragActive(false);
    };
    const onDragOver = (e: globalThis.DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = () => {
      dragCounter = 0;
      setGlobalDragActive(false);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const handleGlobalFileDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setGlobalDragActive(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0) return;
    try {
      await importFiles(files, { inInbox: true });
      setActiveSection('inbox');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed importing files.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
        <div className="space-y-3 text-center">
          <div className="mx-auto h-7 w-7 rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent)] animate-spin" />
          <p className="text-xs">Loading ORBIT workspace...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="max-w-md rounded-xl border border-red-500/30 bg-[var(--bg-surface)] p-6 text-center space-y-2">
          <h1 className="text-base font-semibold text-[var(--text-primary)]">
            Unable to open local workspace
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex min-h-screen flex-col lg:flex-row bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      onDrop={handleGlobalFileDrop}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
      }}
    >
      <Sidebar />

      <main className="flex-1 min-w-0 overflow-y-auto">
        {activeSection === 'overview' && <OverviewView />}
        {activeSection === 'inbox' && <InboxView />}
        {activeSection === 'library' && <LibraryView />}
        {activeSection === 'projects' && <ProjectsView />}
        {activeSection === 'tasks' && <TasksView />}
        {activeSection === 'memory' && <MemoryView />}
        {activeSection === 'settings' && <SettingsView />}
      </main>

      {/* Global File Drag Overlay */}
      {globalDragActive && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-6">
          <div className="rounded-2xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)] px-10 py-8 text-center shadow-2xl">
            <Upload className="mx-auto h-8 w-8 text-[var(--accent-text)] mb-2" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Drop files to import into Universal Inbox
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Stored locally in your browser&apos;s IndexedDB
            </p>
          </div>
        </div>
      )}

      <CommandPalette />
      <QuickCaptureModal />
      <ItemDetailPanel />
      <ToastStack />
    </div>
  );
}

export default function App() {
  return (
    <OrbitProvider>
      <OrbitShell />
    </OrbitProvider>
  );
}
