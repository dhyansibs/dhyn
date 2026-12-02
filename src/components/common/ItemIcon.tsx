import {
  Bookmark,
  Briefcase,
  Code2,
  Compass,
  File,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe,
  Layers,
  Lightbulb,
  Link2,
  NotebookPen,
  Sparkles,
  StickyNote,
} from 'lucide-react';
import type { OrbitItemType } from '../../types/orbit';

export function ItemTypeIcon({
  type,
  className = 'w-4 h-4',
}: {
  type: OrbitItemType;
  className?: string;
}) {
  switch (type) {
    case 'note':
      return <StickyNote className={className} />;
    case 'url':
      return <Link2 className={className} />;
    case 'image':
      return <FileImage className={className} />;
    case 'pdf':
      return <FileText className={className} />;
    case 'document':
      return <FileCode2 className={className} />;
    default:
      return <File className={className} />;
  }
}

export function itemTypeLabel(type: OrbitItemType): string {
  switch (type) {
    case 'note':
      return 'Note';
    case 'url':
      return 'Link';
    case 'image':
      return 'Image';
    case 'pdf':
      return 'PDF';
    case 'document':
      return 'Document';
    default:
      return 'File';
  }
}

export const PROJECT_ICON_OPTIONS = [
  'FolderKanban',
  'Briefcase',
  'Compass',
  'Code2',
  'Lightbulb',
  'Layers',
  'NotebookPen',
  'Globe',
  'Bookmark',
  'FileSpreadsheet',
] as const;

export function ProjectIcon({
  name,
  className = 'w-4 h-4',
}: {
  name: string;
  className?: string;
}) {
  switch (name) {
    case 'Briefcase':
      return <Briefcase className={className} />;
    case 'Compass':
      return <Compass className={className} />;
    case 'Code2':
      return <Code2 className={className} />;
    case 'Lightbulb':
      return <Lightbulb className={className} />;
    case 'Layers':
      return <Layers className={className} />;
    case 'NotebookPen':
      return <NotebookPen className={className} />;
    case 'Globe':
      return <Globe className={className} />;
    case 'Bookmark':
      return <Bookmark className={className} />;
    case 'FileSpreadsheet':
      return <FileSpreadsheet className={className} />;
    case 'Sparkles':
      return <Sparkles className={className} />;
    default:
      return <FolderKanban className={className} />;
  }
}
