import { uiText } from "../../localization/uiText";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { FileMenu } from "../../conversation/FileMenu";
import { CopyButton } from "../../conversation/CopyButton";
import type { FilePreviewData } from "./api";
import { PreviewContent } from "./PreviewContent";
import { PreviewNavigation, type PreviewNavigationState } from "./PreviewNavigation";
import styles from "./preview.module.less";
import { BrowserImagePreview } from '../BrowserImagePreview';
import type { fileApi } from '../../conversation/fileApi';
import type { PreviewLoader } from '../kinds';

const PresentationFilePreview = lazy(() => import('../PresentationFilePreview'));

export function FilePreviewPanel({
  data, active, navigation, embedded = false, fileActions, remoteActions, documentPreview, presentationLoad,
}: {
  data: FilePreviewData; active: boolean; navigation?: PreviewNavigationState; embedded?: boolean;
  fileActions?: ReactNode; remoteActions?: typeof fileApi; documentPreview?: ReactNode;
  presentationLoad?: PreviewLoader;
}) {
  const [source, setSource] = useState(Boolean(data.line));
  const host = useRef<HTMLElement>(null);
  const actions = fileActions ?? <FileMenu path={data.path} line={data.line} column={data.column}
    className={styles.menu} toolbar remoteActions={remoteActions}>
    <MoreHorizontal size={18} aria-hidden="true" />
  </FileMenu>;
  const inlineActions = embedded && data.kind === 'presentation' && !navigation;
  useEffect(() => {
    if (!active) host.current?.querySelectorAll("video, audio").forEach(element => {
      (element as HTMLMediaElement).pause();
    });
  }, [active]);
  return <section ref={host} className={styles.window} aria-label={uiText("client.projectBrowser.filePreview")}>
    <header className={`${styles.toolbar} ${embedded ? styles.resourceToolbar : ''}`}>
      {navigation && <PreviewNavigation navigation={navigation} />}
      {!embedded && <div className={styles.heading}><strong>{data.name}</strong><span>{data.path}</span></div>}
      {(data.kind === "html" || data.kind === "markdown") && <div role="group" aria-label={uiText("client.chat.displayMode")}
        className={styles.modes}>
        <button type="button" aria-pressed={!source} onClick={() => setSource(false)}>{uiText("client.chat.preview")}</button>
        <button type="button" aria-pressed={source} onClick={() => setSource(true)}>{uiText("client.downloads.source")}</button>
      </div>}
      {data.text !== null && <CopyButton text={data.text} label={uiText("client.chat.copyFileContents")} />}
      {!inlineActions && actions}
    </header>
    {data.kind === 'presentation' ? <Suspense fallback={<p role="status">{uiText('client.chat.loadingFile')}</p>}>
      <PresentationFilePreview key={data.path} name={data.name} path={data.path} url={data.url}
        size={data.size} active={active} load={presentationLoad} fileActions={inlineActions && actions} />
    </Suspense>
      : embedded && data.kind === 'image' ? <BrowserImagePreview src={data.url} name={data.name} />
      : !source && documentPreview ? documentPreview : <PreviewContent data={data} source={source} />}
  </section>;
}
