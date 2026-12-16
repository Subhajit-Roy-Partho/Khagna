// Re-exports of the shared extras contract (src/lib/extras-types.ts) plus the one list the forms need.
import { EXTRA_KIND_LABELS, EXTRA_KINDS as KIND_IDS, type ExtraKind } from "@/lib/extras-types";

export type {
  Extra,
  ExtraExpiryState as ExtraStateName,
  ExtraKind,
  ExtraRewardType as RewardType,
  ExtraState,
  SuggestionKind as SuggestKind,
  SuggestionTarget as SuggestTarget,
} from "@/lib/extras-types";

export const EXTRA_KINDS: { id: ExtraKind; label: string }[] = KIND_IDS.map((id) => ({ id, label: EXTRA_KIND_LABELS[id] }));

/** SQLite flags arrive as 0/1 numbers. */
export const on = (v: unknown): boolean => v === true || v === 1 || v === "1";
