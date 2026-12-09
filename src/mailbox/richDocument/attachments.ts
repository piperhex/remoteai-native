export interface ReaderFiles {
  title: string; queued: string; failed: string;
  items: { id: string; name: string; size: string; action: string; limit: string }[];
}

const downloadIcon = 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4';
function fileIcon(d: string) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  icon.append(path); return icon;
}

export function renderFiles(input: ReaderFiles, request: (id: string) => void) {
  const section = document.createElement('section');
  section.className = 'attachments';
  const heading = document.createElement('h3');
  heading.append(fileIcon('M8 13l6-6a2 2 0 0 1 3 3l-8 8a4 4 0 0 1-6-6l10-10a5 5 0 1 1 7 7L9 20'), input.title);
  section.append(heading);
  const controls = new Map<string, { button: HTMLButtonElement; status: HTMLElement }>();
  for (const file of input.items) {
    const row = document.createElement('div'); row.className = 'fileRow';
    const text = document.createElement('div'); text.className = 'fileName';
    const name = document.createElement('strong'); name.textContent = file.name;
    const size = document.createElement('small'); size.textContent = file.size;
    const status = document.createElement('small'); status.setAttribute('aria-live', 'polite');
    status.textContent = file.limit;
    text.append(name, size);
    const button = document.createElement('button');
    button.setAttribute('aria-label', file.action);
    button.title = file.action;
    button.disabled = !!file.limit;
    const label = document.createElement('span'); label.className = 'srOnly'; label.textContent = file.action;
    button.append(fileIcon(downloadIcon), label);
    button.onclick = () => { button.disabled = true; request(file.id); };
    controls.set(file.id, { button, status });
    row.append(fileIcon('M13 2H5v20h14V8z M13 2v6h6 M8 12h8 M8 16h6'), text, button, status);
    section.append(row);
  }
  return { section, finish: (id: string, queued: boolean) => {
    const control = controls.get(id);
    if (!control) return;
    control.button.disabled = false;
    control.button.querySelector('path')?.setAttribute('d', queued ? 'm5 12 4 4 10-10' : downloadIcon);
    control.status.textContent = queued ? input.queued : input.failed;
  } };
}
