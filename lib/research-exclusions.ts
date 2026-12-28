// Accounts left out of research data: exports, analyses, labels and counts.
//
// Nothing is deleted and nothing else changes: the account still works, and
// teachers still see its work. Add or remove one line here to change the list.
// Saved pipeline runs and frozen artifacts are not recalculated.

export interface ExcludedAccount {
  participant_code: string;
  profile_id: string;
  reason: string;
}

export const RESEARCH_EXCLUDED_ACCOUNTS: readonly ExcludedAccount[] = [
  {
    participant_code: "P20260630PYPAW5",
    profile_id: "654ed772-a216-4284-9a3a-743fe8dbadef",
    reason: "Research team's own testing account (excluded 2026-12-28)",
  },
];

const CODES = new Set(RESEARCH_EXCLUDED_ACCOUNTS.map((account) => account.participant_code));
const PROFILE_IDS = new Set(RESEARCH_EXCLUDED_ACCOUNTS.map((account) => account.profile_id));

/** Drops rows of excluded accounts. Rows must carry profile_id or participant_code. */
export function withoutExcludedAccounts<T extends object>(rows: readonly T[]): T[] {
  return rows.filter((row) => {
    const { profile_id, participant_code } = row as { profile_id?: unknown; participant_code?: unknown };
    return !PROFILE_IDS.has(profile_id as string) && !CODES.has(participant_code as string);
  });
}
