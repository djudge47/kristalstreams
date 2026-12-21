import type { ProgrammingDraft } from './ks-programming-draft.js';
export interface ProgrammingConfig { revision: number; updatedAt: string; draft: ProgrammingDraft }
export const PROGRAMMING_CONFIG_TABLE: 'ks_crm_programming_config';
export const PROGRAMMING_CONFIG_COLUMNS: 'id,revision,selected,additional,updated_at';
export function parseProgrammingConfig(row: unknown): ProgrammingConfig;
export function programmingUpdateBody(value: unknown): { selected: string[]; additional: string[] };
export function isRecoveryProgrammingPatch(request: Request, url: URL): Promise<boolean>;

