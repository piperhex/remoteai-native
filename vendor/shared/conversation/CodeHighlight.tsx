import { memo, useMemo, type ReactNode } from "react";
import { common, createLowlight } from "lowlight";
import type { RootContent } from "hast";
import styles from "./CodeBlock.module.less";

const highlighter = createLowlight(common);
const MAX_HIGHLIGHT_CHARACTERS = 30_000;
export { fileLanguage } from "../file-preview/workspace/fileLanguages";

function render(node: RootContent, index: number, renderText?: (text: string) => ReactNode): ReactNode {
  if (node.type === "text") return renderText ? renderText(node.value) : node.value;
  if (node.type !== "element") return null;
  const classes = node.properties.className;
  return <span key={index} className={Array.isArray(classes) ? classes.join(" ") : undefined}>
    {node.children.map((child, i) => render(child, i, renderText))}</span>;
}

export function renderToken(node: RootContent, index: number): ReactNode {
  return render(node, index);
}

/** Mark ranges in the original text without breaking the syntax tree at word boundaries. */
function markText(ranges: readonly { from: number; to: number }[]) {
  let offset = 0;
  let index = 0;
  return (text: string) => {
    const start = offset;
    offset += text.length;
    const result: ReactNode[] = [];
    let cursor = 0;
    while (index < ranges.length && ranges[index].from < offset) {
      const { from, to } = ranges[index];
      if (to > start) {
        result.push(text.slice(cursor, Math.max(from - start, 0)));
        result.push(<mark key={index}>{text.slice(Math.max(from - start, 0), to - start)}</mark>);
        cursor = to - start;
      }
      if (to > offset) break;
      index++;
    }
    return result.length ? [...result, text.slice(cursor)] : text;
  };
}

export const HighlightedCode = memo(function HighlightedCode({ text, language, ranges }: {
  text: string; language: string; ranges?: readonly { from: number; to: number }[];
}) {
  const tokens = useMemo(() => {
    const highlight = ranges?.length ? markText(ranges) : undefined;
    if (!language || text.length > MAX_HIGHLIGHT_CHARACTERS || !highlighter.registered(language)) {
      return highlight ? highlight(text) : text;
    }
    return highlighter.highlight(language, text).children.map((node, index) => render(node, index, highlight));
  }, [text, language, ranges]);
  return <code className={styles.highlight}>{tokens}</code>;
});
