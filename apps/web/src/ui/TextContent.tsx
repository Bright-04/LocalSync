import { type ReactNode, useEffect, useMemo, useState } from 'react';
import type { Highlighted } from '../lib/highlight.ts';
import { splitLinks } from '../lib/links.ts';
import { save } from '../lib/receiving.ts';
import { link, quietButton } from './styles.ts';

/** Colouring very long code would freeze a phone. It is still shown, uncoloured. */
const HIGHLIGHT_LIMIT = 100_000;

interface Props {
  content: string;
  language: string;
  name: string;
}

export function TextContent({ content, language, name }: Props) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
    setTimeout(() => setCopied(null), 2000);
  };

  const saveFile = () => {
    const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
    save(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <>
      <pre
        data-testid="text"
        data-scrolls
        // biome-ignore lint/a11y/noNoninteractiveTabindex: lets the keyboard scroll a long text
        tabIndex={0}
        className={`well overflow-x-auto p-4 select-text ${
          language ? 'font-mono text-sm' : 'whitespace-pre-wrap font-sans [overflow-wrap:anywhere]'
        }`}
      >
        {language ? <Code content={content} language={language} /> : <Linked content={content} />}
      </pre>
      <div className="panel-actions">
        <button type="button" className={quietButton} onClick={() => void copy()}>
          {copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Could not copy' : 'Copy'}
        </button>
        <button type="button" className={quietButton} onClick={saveFile}>
          Save as file
        </button>
      </div>
    </>
  );
}

function Linked({ content }: { content: string }) {
  const segments = useMemo(() => splitLinks(content), [content]);
  return segments.map(({ text, href }, index) =>
    href ? (
      <a
        // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes order
        key={index}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={link}
      >
        {text}
      </a>
    ) : (
      text
    ),
  );
}

function Code({ content, language }: { content: string; language: string }) {
  const [tree, setTree] = useState<Highlighted | null>(null);

  useEffect(() => {
    if (content.length > HIGHLIGHT_LIMIT) return;
    let current = true;
    import('../lib/highlight.ts').then(
      ({ highlight }) => {
        if (current) setTree(highlight(content, language));
      },
      () => undefined, // Offline or an old page: plain code is fine.
    );
    return () => {
      current = false;
    };
  }, [content, language]);

  return <code>{tree ? tree.children.map(renderNode) : content}</code>;
}

/** Builds elements from the syntax tree, so received code is never parsed as HTML. */
function renderNode(node: Highlighted['children'][number], key: number): ReactNode {
  if (node.type === 'text') return node.value;
  if (node.type !== 'element') return null;
  const classes = node.properties.className;
  return (
    <span key={key} className={Array.isArray(classes) ? classes.join(' ') : undefined}>
      {node.children.map(renderNode)}
    </span>
  );
}
