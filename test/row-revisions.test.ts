import { describe, expect, it } from "vitest";
import { isSuperseded, markAwaitingContinue, noteRowRevision, takeAwaitingContinue } from "../client/row-revisions";
import { handoffRowKey, revisionItemId } from "../server/row-ids";

describe("row revisions", () => {
  it("shows only the newest revision of a logical row, whatever order they are seen in", () => {
    const older = { agentId: "a", rowId: "baton:a:1", revision: 10 };
    const newer = { agentId: "a", rowId: "baton:a:1", revision: 11 };
    noteRowRevision(newer);
    noteRowRevision(older);
    expect(isSuperseded(older)).toBe(true);
    expect(isSuperseded(newer)).toBe(false);
    expect(isSuperseded({ agentId: "a", rowId: "baton:a:2", revision: 1 })).toBe(false);
  });

  it("supersedes a threshold prompt written by an older release", () => {
    const legacy = { agentId: "b", usedPercent: 40 };
    expect(isSuperseded(legacy)).toBe(false);
    noteRowRevision({ agentId: "b", usedPercent: 41, rowId: "baton-threshold:b", revision: 5 });
    expect(isSuperseded(legacy)).toBe(true);
  });

  it("reads the row key from revised and older handoff ids", () => {
    expect(handoffRowKey("a", revisionItemId("baton:a:500", 9))).toBe(500);
    expect(handoffRowKey("a", "baton:a:500")).toBe(500);
    expect(handoffRowKey("a", "baton:a:500:x")).toBeUndefined();
  });

  it("opens a continued agent at most once when awaited and ignores cleared or uncontinued rows", () => {
    markAwaitingContinue("c", true);
    expect(takeAwaitingContinue({ agentId: "c", usedPercent: 50 })).toBeUndefined();
    expect(takeAwaitingContinue({ agentId: "c", usedPercent: 50, continuedAgentId: "next-1" })).toBe("next-1");
    expect(takeAwaitingContinue({ agentId: "c", usedPercent: 50, continuedAgentId: "next-1" })).toBeUndefined();

    markAwaitingContinue("d", true);
    markAwaitingContinue("d", false);
    expect(takeAwaitingContinue({ agentId: "d", usedPercent: 50, continuedAgentId: "next-2" })).toBeUndefined();
  });
});
