import { memo } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const plugins = [remarkGfm];

/** A new host snapshot or a streaming neighbour must not parse completed messages again. */
export const ConversationMarkdown = memo(function ConversationMarkdown({
  children,
}: {
  children: string;
}) {
  return <Markdown remarkPlugins={plugins}>{children}</Markdown>;
});
