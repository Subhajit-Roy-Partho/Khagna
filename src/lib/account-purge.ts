// The ONE place that lists every table holding a user's data. Used by the self-service
// "delete my account" route and by the admin "delete user" action, so a new feature's
// tables cannot be forgotten in one of them (docs/20). Server-only.
import type { InStatement } from "@libsql/client";
import { reporterHash } from "./reporter";

/**
 * Statements that remove everything about `email` EXCEPT the `users` row itself, in the
 * order they must run. Each is guarded by "the user row is already gone" so a refused
 * delete (the last admin) removes nothing: put the guarded `DELETE FROM users` first.
 */
export function purgeStatements(email: string, userId: number | null): InStatement[] {
  const e = email.trim().toLowerCase();
  const h = reporterHash(e);
  const gone = "NOT EXISTS (SELECT 1 FROM users WHERE lower(email)=?)";
  const own = "SELECT id FROM user_cards WHERE user_email=?";
  const s: InStatement[] = [
    { sql: `DELETE FROM txn_label_links WHERE txn_id IN (SELECT id FROM card_transactions WHERE user_email=?) AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM txn_label_links WHERE label_id IN (SELECT id FROM txn_labels WHERE user_email=?) AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM card_transactions WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM user_choice_history WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM user_cycle_activations WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM user_card_offers WHERE user_card_id IN (${own}) AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM user_card_benefits WHERE user_card_id IN (${own}) AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM user_cards WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM card_statements WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM account_transactions WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM account_statements WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM bank_accounts WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM llm_usage WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM txn_labels WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM txn_rules WHERE user_email=? AND ${gone}`, args: [e, e] },
    // shared-content footprints keyed by the anonymous reporter hash
    { sql: `DELETE FROM suggestions WHERE reporter_hash=? AND ${gone}`, args: [h, e] },
    { sql: `DELETE FROM community_offer_reports WHERE reporter_hash=? AND ${gone}`, args: [h, e] },
    { sql: `DELETE FROM community_offer_actions WHERE reporter_hash=? AND ${gone}`, args: [h, e] },
    // extras the user shared stay (other people may rely on them) but lose the link to the author
    { sql: `UPDATE card_extras SET created_by='' WHERE created_by=? AND ${gone}`, args: [h, e] },
    // agent access
    { sql: `DELETE FROM agent_hits WHERE token_id IN (SELECT id FROM agent_tokens WHERE user_email=?) AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM agent_proposals WHERE user_email=? AND ${gone}`, args: [e, e] },
    { sql: `DELETE FROM agent_tokens WHERE user_email=? AND ${gone}`, args: [e, e] },
    // the audit trail keeps its rows (admin accountability) but loses the identity
    { sql: `UPDATE audit_log SET actor_email='deleted-user' WHERE lower(actor_email)=? AND ${gone}`, args: [e, e] },
  ];
  if (userId !== null) s.splice(s.findIndex((x) => typeof x !== "string" && x.sql.startsWith("DELETE FROM user_cards ")) + 1, 0, { sql: `DELETE FROM user_extra_state WHERE user_id=? AND ${gone}`, args: [userId, e] });
  return s;
}
