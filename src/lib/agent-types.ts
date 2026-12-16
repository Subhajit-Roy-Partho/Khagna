// Shared (client + server) constants and types for agent access. No server-only imports. Contract: docs/21.

export const AGENT_SCOPES = ["wallet:read", "wallet:write", "suggest"] as const;
export type AgentScope = (typeof AGENT_SCOPES)[number];

export const AGENT_SCOPE_INFO: Record<AgentScope, { label: string; desc: string }> = {
  "wallet:read": { label: "Read my wallet", desc: "See my cards, benefits, offers, transactions, insights and export." },
  "wallet:write": { label: "Change my wallet", desc: "Add or edit my cards, benefits, offers, transactions and sign-up bonus details. Deleting always needs my approval." },
  suggest: { label: "Send suggestions", desc: "Suggest changes, new benefits or offers to the Khagna team, and report community offers. Nothing goes live without review." },
};

export const AGENT_MODES = ["propose", "direct"] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

export const AGENT_LIMITS = {
  tokenPrefix: "khg_",
  maxActiveTokens: 5,
  defaultDays: 30,
  maxDays: 90,
  nameMax: 60,
  ratePerMinute: 60,
  proposalBodyMax: 50_000,
  noteMax: 300,
  proposalExpiryDays: 14,
  maxPendingPerUser: 100,
  suggestionsPerDay: 30,
} as const;

export type AgentTokenStatus = "active" | "revoked" | "expired";

/** One row of GET /api/account/agents. Never carries the secret or its hash. */
export type AgentTokenInfo = {
  id: number;
  name: string;
  prefix: string;
  scopes: AgentScope[];
  mode: AgentMode;
  expires_at: string;
  created_at: string;
  last_used_at: string;
  use_count: number;
  status: AgentTokenStatus;
};

export type AgentProposalStatus = "pending" | "approved" | "rejected" | "failed" | "expired";

export type AgentProposal = {
  id: number;
  token_id: number | null;
  token_name: string;
  method: string;
  path: string;
  /** the stored request body as JSON text ('' for DELETE) */
  body: string;
  summary: string;
  note: string;
  status: AgentProposalStatus;
  result: string;
  created_at: string;
  decided_at: string;
};

export type AgentActivity = { id: number; action: string; target: string; detail: string; created_at: string };
