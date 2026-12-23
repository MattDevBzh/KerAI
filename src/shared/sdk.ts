/** A provider-reported source reference; it does not validate the underlying claim. */
export interface NativeCitation {
  sourceId: string;
  title?: string;
  url?: string;
  path?: string;
  citedText?: string;
  startIndex: number;
  endIndex: number;
}

/** Latest context occupancy, separate from cumulative billed tokens. */
export interface RuntimeContextUsage {
  currentTokens: number;
  tokenLimit: number;
  messagesLength: number;
  systemTokens?: number;
  conversationTokens?: number;
  toolDefinitionsTokens?: number;
  updatedAt: string;
}
