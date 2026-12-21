export interface ProgrammingDraft { version: 1; selected: string[]; additional: string[] }
export interface ProgrammingReview {
  schemaVersion: 1;
  status: 'review_draft';
  scope: 'future_new_subscriptions_only';
  automaticAssignmentEnabled: false;
  providerWritesEnabled: false;
  existingCustomers: 'preserve';
  renewals: 'preserve';
  bouquets: { name: string; providerId: null; verification: 'pending' }[];
}
export const APPROVED_BOUQUETS: readonly string[];
export const PROGRAMMING_DRAFT_KEY: string;
export function approvedProgrammingDraft(): ProgrammingDraft;
export function validateProgrammingDraft(value: unknown): ProgrammingDraft;
export function loadProgrammingDraft(storage: Pick<Storage, 'getItem'>): { draft: ProgrammingDraft; saved: boolean; error: string | null };
export function saveProgrammingDraft(storage: Pick<Storage, 'setItem'>, value: unknown): ProgrammingDraft;
export function exportProgrammingDraft(value: unknown): ProgrammingReview;

