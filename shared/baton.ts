import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const BATON_PLUGIN_ID = "baton";

export const BATON_STATUS = z.enum(["pending", "writing", "done", "skipped", "disabled"]);
export type BatonStatus = z.infer<typeof BATON_STATUS>;

/** The timeline kind of every row Baton writes; the chat renders them with BatonRow. */
export const BATON_ROW_KIND = "baton-ready";

/** The fields recorded once a handoff's Continue opens a new agent. Shared by entries and rows. */
const continuedShape = {
  continuedAgentId: z.string().optional(),
  continuedTitle: z.string().optional(),
  /** When the handoff was continued, in epoch milliseconds. */
  continuedAt: z.number().optional(),
};

export const batonEntrySchema = z.object({
  agentId: z.string(),
  workspaceId: z.string(),
  projectId: z.string().optional(),
  cwd: z.string().optional(),
  idleSince: z.number(),
  fireAt: z.number(),
  deadline: z.number(),
  updatedAt: z.number(),
  status: BATON_STATUS,
  path: z.string().optional(),
  ...continuedShape,
  savedAt: z.number().optional(),
});
export type BatonEntry = z.infer<typeof batonEntrySchema>;

export const batonStateSchema = z.record(z.string(), batonEntrySchema);
export type BatonState = z.infer<typeof batonStateSchema>;

export const HANDOFF_REL_DIR = ".paseo/handoffs";

export const HANDOFF_TEMPLATE_SECTIONS = [
  "Task",
  "Context",
  "Relevant files",
  "Current state",
  "What was tried",
  "Decisions",
  "Acceptance criteria",
  "Constraints",
] as const;

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_IDLE_DELAY_MINUTES = 15;
export const HANDOFF_DEADLINE_SLACK_MS = 60 * 60 * 1000;
/** How long finished records stay in the state file. Deleting the files sooner is the cleanup setting's job. */
export const DEFAULT_RETENTION_MS = 7 * DAY_MS;
export const HANDOFF_FALLBACK_TIMEOUT_MS = 3 * 60 * 1000;
export const MIN_FIRE_DELAY_MS = 1000;
export const MAX_IDLE_DELAY_MINUTES = 240;
export const DEFAULT_CLEANUP_DAYS = 3;
export const MAX_CLEANUP_DAYS = 365;
export const DEFAULT_CONTEXT_THRESHOLD_PERCENT = 60;
export const MIN_CONTEXT_THRESHOLD_PERCENT = 10;
export const MAX_CONTEXT_THRESHOLD_PERCENT = 95;
/** A whole percentage of the context window at which Baton offers a handoff. Used by settings and per-agent overrides. */
export const contextThresholdPercentSchema = z
  .number()
  .int()
  .min(MIN_CONTEXT_THRESHOLD_PERCENT)
  .max(MAX_CONTEXT_THRESHOLD_PERCENT);
export const DEFAULT_CONTEXT_FALLBACK_TOKENS = 120_000;
export const MIN_CONTEXT_FALLBACK_TOKENS = 1_000;
export const MAX_CONTEXT_FALLBACK_TOKENS = 10_000_000;
/** A subagent mid-turn longer than this no longer holds back a handoff (it probably never reported back). */
export const SUBAGENT_WAIT_LIMIT_MS = 4 * 60 * 60 * 1000;

export const DETAIL_LEVELS = ["compact", "standard", "full"] as const;
export type DetailLevel = (typeof DETAIL_LEVELS)[number];

/** What a handoff draft carries, in characters unless noted. */
export interface DraftLimits {
  /** The whole transcript; the oldest messages are dropped first. */
  maxChars: number;
  /** One user message; what the user wrote is the spec, so it is cut least. */
  maxUserChars: number;
  maxAssistantChars: number;
  /** The Task and Current state text. */
  maxTextChars: number;
  /** Timeline entries read back from Paseo. */
  historyEntries: number;
}

/** What each conversation detail level lets the handoff writer see. */
export const DETAIL_LIMITS: Record<DetailLevel, DraftLimits> = {
  compact: { maxChars: 30_000, maxUserChars: 4_000, maxAssistantChars: 1_000, maxTextChars: 4_000, historyEntries: 1_000 },
  standard: { maxChars: 60_000, maxUserChars: 8_000, maxAssistantChars: 3_000, maxTextChars: 8_000, historyEntries: 2_000 },
  full: { maxChars: 150_000, maxUserChars: 20_000, maxAssistantChars: 6_000, maxTextChars: 20_000, historyEntries: 5_000 },
};

export const batonSettingsSchema = z.object({
  idleDelayMinutes: z.number().int().min(1).max(MAX_IDLE_DELAY_MINUTES).default(DEFAULT_IDLE_DELAY_MINUTES),
  handoffProfileId: z.string().trim().max(200).default(""),
  conversationDetail: z.enum(DETAIL_LEVELS).default("standard"),
  includeRepoState: z.boolean().default(true),
  handoffDirectory: z.string().trim().max(500).default(""),
  agentReadTools: z.boolean().default(false),
  deleteStaleHandoffs: z.boolean().default(true),
  waitForSubagents: z.boolean().default(true),
  cleanupOldHandoffs: z.boolean().default(true),
  cleanupAfterDays: z.number().int().min(1).max(MAX_CLEANUP_DAYS).default(DEFAULT_CLEANUP_DAYS),
  contextThresholdPercent: contextThresholdPercentSchema.default(DEFAULT_CONTEXT_THRESHOLD_PERCENT),
  contextFallbackTokens: z
    .number()
    .int()
    .min(MIN_CONTEXT_FALLBACK_TOKENS)
    .max(MAX_CONTEXT_FALLBACK_TOKENS)
    .default(DEFAULT_CONTEXT_FALLBACK_TOKENS),
  ignoredWorkspaceIds: z.array(z.string()).default([]),
  ignoredProjectIds: z.array(z.string()).default([]),
  ignoreNewProjects: z.boolean().default(false),
  knownProjectIds: z.array(z.string()).default([]),
});
export type BatonSettings = z.infer<typeof batonSettingsSchema>;

export const DEFAULT_SETTINGS: BatonSettings = batonSettingsSchema.parse({});

/** A project is ignored when listed, or when it is new (not in knownProjectIds) and new projects are ignored by default. */
export function isProjectIgnored(
  settings: Pick<BatonSettings, "ignoredProjectIds" | "ignoreNewProjects" | "knownProjectIds">,
  projectId: string,
): boolean {
  if (settings.ignoredProjectIds.includes(projectId)) return true;
  return settings.ignoreNewProjects && !settings.knownProjectIds.includes(projectId);
}

export const batonSettings = defineSettings({
  id: "baton",
  scope: "host",
  version: 11,
  schema: batonSettingsSchema,
  migrate: (values) => {
    // Keeps every stored setting that still validates, so a setting added later (such as agentReadTools) is not
    // dropped by a migration; a stored value that no longer validates falls back to its default.
    const old = values && typeof values === "object" ? (values as Record<string, unknown>) : {};
    const kept: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(batonSettingsSchema.shape)) {
      if (!(key in old)) continue;
      const parsed = field.safeParse(old[key]);
      if (parsed.success) kept[key] = parsed.data;
    }
    return { ...DEFAULT_SETTINGS, ...kept };
  },
});

export const BATON_WRITER_LABEL = "baton-writer";
/** Paseo's label for a subagent's parent (PARENT_AGENT_ID_LABEL in @getpaseo/protocol), kept here so no runtime import is needed. */
export const PARENT_AGENT_ID_LABEL = "paseo.parent-agent-id";
export const BATON_WRITER_TITLE = "[Handoff writer]";

export const batonRowSchema = z.object({
  agentId: z.string(),
  /** Absent on the threshold prompt row: no handoff file exists until the user acts on it. */
  path: z.string().optional(),
  ...continuedShape,
  notice: z.string().optional(),
  savedAt: z.number().optional(),
  /** Set on the threshold prompt row: the percent the context was at. */
  usedPercent: z.number().optional(),
  /** Set on the threshold row once the user has acted on its prompt. Its buttons stay hidden until the write fails. */
  requested: z.boolean().optional(),
  /** Set on the threshold row once a handoff was saved for its context. The row then offers no buttons. */
  saved: z.boolean().optional(),
  /** The logical row this item is a revision of. Absent on rows written by older releases. */
  rowId: z.string().optional(),
  /** Orders the revisions of one logical row. Only the newest is shown. */
  revision: z.number().optional(),
});
export type BatonRowData = z.infer<typeof batonRowSchema>;

export const continueHandoffRpc = defineRpc({
  name: "baton.continue",
  input: z.object({
    agentId: z.string(),
    path: z.string(),
  }),
  output: z.object({
    agentId: z.string(),
    title: z.string(),
  }),
});

export const archiveAgentRpc = defineRpc({
  name: "baton.archive",
  input: z.object({ agentId: z.string() }),
  output: z.object({ archived: z.boolean() }),
});

export const openHandoffRpc = defineRpc({
  name: "baton.open",
  input: z.object({
    path: z.string(),
  }),
  output: z.object({
    opened: z.boolean(),
  }),
});

export const readHandoffRpc = defineRpc({
  name: "baton.read",
  input: z.object({
    path: z.string(),
  }),
  output: z.object({
    content: z.string(),
  }),
});

export const handoffInfoSchema = z.object({
  agentId: z.string(),
  workspaceId: z.string(),
  path: z.string(),
  continuedAgentId: z.string().optional(),
});
export type HandoffInfo = z.infer<typeof handoffInfoSchema>;

/** An agent's last context reading: its whole percentage, and the maximum Paseo reported with it, when it reported one. */
export const contextUsageSchema = z.object({
  percent: z.number(),
  maxTokens: z.number().optional(),
});
export type ContextUsageReading = z.infer<typeof contextUsageSchema>;

export const wakeRpc = defineRpc({
  name: "baton.wake",
  input: z.object({ workspaceIds: z.array(z.string()).default([]) }),
  output: z.object({
    recovered: z.boolean(),
    handoffs: z.array(handoffInfoSchema),
    disabledAgentIds: z.array(z.string()).default([]),
    writingAgentIds: z.array(z.string()).default([]),
    ignoredWorkspaces: z.record(z.string(), z.enum(["workspace", "project"])).default({}),
    contextUsage: z.record(z.string(), contextUsageSchema).default({}),
  }),
});

export const createNowRpc = defineRpc({
  name: "baton.create-now",
  input: z.object({
    agentId: z.string(),
  }),
  output: z.object({
    started: z.boolean(),
  }),
});

export const setEnabledRpc = defineRpc({
  name: "baton.set-enabled",
  input: z.object({
    agentId: z.string(),
    enabled: z.boolean(),
  }),
  output: z.object({
    enabled: z.boolean(),
  }),
});
export const setContextThresholdRpc = defineRpc({
  name: "baton.set-context-threshold",
  input: z.object({
    agentId: z.string(),
    percent: contextThresholdPercentSchema.nullable(),
  }),
  output: z.object({ percent: contextThresholdPercentSchema.nullable() }),
});

export const getContextThresholdRpc = defineRpc({
  name: "baton.get-context-threshold",
  input: z.object({ agentId: z.string() }),
  output: z.object({ percent: contextThresholdPercentSchema.nullable() }),
});

export const createThresholdHandoffRpc = defineRpc({
  name: "baton.create-threshold-handoff",
  input: z.object({ agentId: z.string(), continue: z.boolean() }),
  output: z.object({ started: z.boolean() }),
});
