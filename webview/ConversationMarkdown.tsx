import { memo, type ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const plugins = [remarkGfm];

function DataBlock({
  children,
  label = 'Voir les données',
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <details className="conversation-data">
      <summary>{label}</summary>
      <pre>{children}</pre>
    </details>
  );
}

function isData(text: string, streaming = false) {
  if (!/^\s*(?:\{|\[)/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return streaming && /^\s*(?:\{|\[\s*\{)/.test(text);
  }
}

const foldData: Components = {
  p({ node, children }) {
    const body = node?.children[0];
    if (node?.children.length === 1 && body?.type === 'text' && isData(body.value))
      return <DataBlock>{body.value}</DataBlock>;
    return <p>{children}</p>;
  },
  pre({ node, children }) {
    const code = node?.children[0];
    if (code?.type === 'element' && code.tagName === 'code') {
      const language = String(code.properties.className ?? '');
      const body = code.children[0];
      if (
        /^language-json[cl]?$/i.test(language) ||
        (!language && body?.type === 'text' && isData(body.value))
      )
        return <DataBlock>{children}</DataBlock>;
      if (body?.type === 'text') {
        const lines = body.value.trimEnd().split('\n').length;
        if (lines > 12 || body.value.length > 1200)
          return (
            <DataBlock label={`Voir l’extrait · ${lines} ligne${lines > 1 ? 's' : ''}`}>
              {children}
            </DataBlock>
          );
      }
    }
    return <pre>{children}</pre>;
  },
};

/** A new host snapshot or a streaming neighbour must not parse completed messages again. */
export const ConversationMarkdown = memo(function ConversationMarkdown({
  children,
  user,
  streaming,
}: {
  children: string;
  user?: boolean;
  streaming?: boolean;
}) {
  if (!user && isData(children, streaming)) return <DataBlock>{children}</DataBlock>;
  return (
    <Markdown remarkPlugins={plugins} components={user ? undefined : foldData}>
      {children}
    </Markdown>
  );
});
