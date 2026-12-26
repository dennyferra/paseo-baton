/**
 * Timeline ids for Baton's rows. Every id is built and parsed here, so the writer and the reader of a row cannot drift
 * apart.
 */

/**
 * The threshold prompt's logical row. One per agent: the chat shows only its newest revision, so an old prompt never
 * sits beside a newer one.
 */
export function thresholdRowId(agentId: string): string {
  return `baton-threshold:${agentId}`;
}

/** The prefix every handoff row id for an agent starts with. */
export function handoffRowPrefix(agentId: string): string {
  return `baton:${agentId}:`;
}

/**
 * The timeline id of one write of a logical row. No id is ever written twice: Paseo stretches a replaced item over
 * every row since its first write, and opening the chat then loads all of them (getpaseo/paseo#12909).
 */
export function revisionItemId(rowId: string, revision: number): string {
  return `${rowId}:${revision}`;
}

/** One handoff's logical row, keyed by when its entry began, so each handoff has its own row. */
export function handoffRowId(agentId: string, rowKey: number): string {
  return `${handoffRowPrefix(agentId)}${rowKey}`;
}

/** The row key of a handoff row id for this agent, or undefined when the id is not one of its handoff rows. */
export function handoffRowKey(agentId: string, rowId: string): number | undefined {
  const prefix = handoffRowPrefix(agentId);
  if (!rowId.startsWith(prefix)) return undefined;
  // Older releases wrote the logical id itself, with no revision.
  const match = /^(\d+)(?::\d+)?$/.exec(rowId.slice(prefix.length));
  return match ? Number(match[1]) : undefined;
}
