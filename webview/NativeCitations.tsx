import { memo } from 'react';
import type { NativeCitation } from '../src/shared/sdk';

const webUrl = (value?: string) => {
  try {
    const url = new URL(value ?? '');
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
};

export const NativeCitations = memo(function NativeCitations({
  citations,
}: {
  citations?: NativeCitation[];
}) {
  if (!citations?.length) return null;
  return (
    <details className="native-citations">
      <summary>Sources citées par Copilot · {citations.length}</summary>
      <p className="field-help">
        Références fournies avec la réponse. Leur présence ne valide pas les affirmations ni les
        tests.
      </p>
      <ol>
        {citations.map((citation, index) => {
          const url = webUrl(citation.url);
          const label = citation.title || citation.path || citation.url || citation.sourceId;
          return (
            <li key={`${citation.sourceId}:${citation.startIndex}:${index}`}>
              {url ? (
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {label}
                </a>
              ) : (
                <span>{label}</span>
              )}
              {citation.path && citation.path !== label && <code>{citation.path}</code>}
              {citation.citedText && <blockquote>{citation.citedText}</blockquote>}
            </li>
          );
        })}
      </ol>
    </details>
  );
});
