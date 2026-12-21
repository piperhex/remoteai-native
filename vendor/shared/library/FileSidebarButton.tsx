import { ArrowLeft, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

export interface FileSidebarState {
  expanded: boolean;
  label: string;
}

type NavigationProps = {
  sidebar?: FileSidebarState & { id?: string; toggle(): void };
  backLabel: string;
  onBack(): void;
};

/** The same toolbar control runs in the host and in the sandboxed workbook editor. */
export function FileSidebarButton({ sidebar, backLabel, onBack }: NavigationProps) {
  if (!sidebar) return <button type="button" title={backLabel} aria-label={backLabel} onClick={onBack}>
    <ArrowLeft size={20} aria-hidden="true" />
  </button>;
  const Icon = sidebar.expanded ? PanelLeftClose : PanelLeftOpen;
  return <button type="button" title={sidebar.label} aria-label={sidebar.label} aria-expanded={sidebar.expanded}
    aria-controls={sidebar.id} onMouseDown={event => event.preventDefault()} onClick={sidebar.toggle}>
    <Icon size={19} aria-hidden="true" />
  </button>;
}
