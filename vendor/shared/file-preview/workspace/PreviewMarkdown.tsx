import { useMemo } from "react";
import { uiText } from "../../localization/uiText";
import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { mathOptions, normalizeMathDelimiters } from "../../chat/mathMarkdown";
import { FileMenu } from "../../conversation/FileMenu";
import { CodeBlock } from "../../conversation/CodeBlock";
import { MarkdownTable } from "../../conversation/MarkdownTable";
import { MessageLink } from "../../conversation/MessageLink";
import { remarkWebLinks } from "../../conversation/remarkWebLinks";
import { previewImageUrl, previewReference } from "./references";
import chatStyles from "../../conversation/styles.module.less";
import styles from "./preview.module.less";
import "katex/dist/katex.min.css";
import { HostedImage } from '../../platform/useHostedImage';

export function PreviewMarkdown({ text, path, url }: { text: string; path: string; url: string }) {
  // Replacing a renderer removes its DOM nodes and any selection inside them on a browser refresh.
  const components = useMemo<Components>(() => ({
    a: ({ href, children }) => {
      const reference = href ? previewReference(href, path) : undefined;
      if (reference) return <FileMenu {...reference} preview>{children}</FileMenu>;
      return <MessageLink href={href}>{children}</MessageLink>;
    },
    img: ({ src, alt }) => <HostedImage src={previewImageUrl(src, url, path)} alt={alt ?? uiText("client.chat.image")}
      loading="lazy" referrerPolicy="no-referrer" />,
    pre: CodeBlock,
    table: MarkdownTable,
  }), [path, url]);
  return <article className={`${styles.document} ${chatStyles.markdown}`}>
    <Markdown remarkPlugins={[remarkGfm, remarkWebLinks, remarkMath, remarkBreaks]}
      rehypePlugins={[[rehypeKatex, mathOptions]]}
      skipHtml components={components} urlTransform={(value, key) => {
        if (key === "href" && previewReference(value, path)) return value;
        if (key === "src" && previewImageUrl(value, url, path)) return value;
        return defaultUrlTransform(value);
      }}>{normalizeMathDelimiters(text)}</Markdown>
  </article>;
}
