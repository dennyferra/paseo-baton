import { useEffect, useSyncExternalStore } from "react";
import type { BatonRowData } from "../shared/baton";

/** The newest revision seen of each logical row. */
const newest = new Map<string, number>();
const listeners = new Set<() => void>();
/**
 * Agents whose "Create and continue" was clicked here. The click lands on one revision of the threshold row and the
 * new agent is reported by a later one (which may live outside the loaded window), so this lives at module scope.
 */
const awaitingContinue = new Set<string>();

/** Marks whether this client is waiting to open the continued agent for `agentId`. */
export function markAwaitingContinue(agentId: string, waiting: boolean): void {
  if (waiting) awaitingContinue.add(agentId);
  else awaitingContinue.delete(agentId);
}

/** Returns and clears the continued agent id if this client was waiting for it. */
export function takeAwaitingContinue(data: BatonRowData): string | undefined {
  if (!data.continuedAgentId || !awaitingContinue.delete(data.agentId)) return undefined;
  return data.continuedAgentId;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The logical row and revision of an item. Threshold rows from older releases have no fields for them. */
export function rowRevision(data: BatonRowData): { rowId: string | undefined; revision: number } {
  const legacy = data.usedPercent !== undefined ? `baton-threshold:${data.agentId}` : undefined;
  return { rowId: data.rowId ?? legacy, revision: data.revision ?? 0 };
}

/** Records that a revision of a row exists, and tells the rows showing older ones. */
export function noteRowRevision(data: BatonRowData): void {
  const { rowId, revision } = rowRevision(data);
  if (rowId === undefined || (newest.get(rowId) ?? -1) >= revision) return;
  newest.set(rowId, revision);
  for (const listener of listeners) listener();
}

export function isSuperseded(data: BatonRowData): boolean {
  const { rowId, revision } = rowRevision(data);
  return rowId !== undefined && (newest.get(rowId) ?? 0) > revision;
}

/** True when a newer revision of this row exists, so this one should not be shown. */
export function useSupersededRow(data: BatonRowData): boolean {
  useEffect(() => noteRowRevision(data), [data]);
  return useSyncExternalStore(subscribe, () => isSuperseded(data));
}
