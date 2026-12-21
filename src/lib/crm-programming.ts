import { supabase } from './supabase';
import {
  PROGRAMMING_CONFIG_TABLE, PROGRAMMING_CONFIG_COLUMNS, parseProgrammingConfig, programmingUpdateBody,
  type ProgrammingConfig,
} from '../../_shared/ks-programming-config.js';
import type { ProgrammingDraft } from '../../_shared/ks-programming-draft.js';

export async function loadCrmProgramming(signal: AbortSignal): Promise<ProgrammingConfig> {
  const { data, error } = await supabase.from(PROGRAMMING_CONFIG_TABLE)
    .select(PROGRAMMING_CONFIG_COLUMNS).eq('id', 1).abortSignal(signal).single();
  if (error || !data) throw new Error('The saved CRM programming configuration is unavailable. Verify your administrator sign-in and retry.');
  return parseProgrammingConfig(data);
}
export async function saveCrmProgramming(draft: ProgrammingDraft, revision: number, signal: AbortSignal): Promise<ProgrammingConfig> {
  if (!Number.isSafeInteger(revision) || revision < 1 || revision >= 2147483647) throw new Error('Reload the configuration before saving.');
  const body = programmingUpdateBody(draft);
  const { data, error } = await supabase.from(PROGRAMMING_CONFIG_TABLE)
    .update(body).eq('id', 1).eq('revision', revision)
    .select(PROGRAMMING_CONFIG_COLUMNS).abortSignal(signal).maybeSingle();
  if (error) throw new Error('Save could not be confirmed. Reload the CRM configuration before trying again.');
  if (!data) throw new Error('The configuration changed or administrator access expired. Reload before saving again.');
  const config = parseProgrammingConfig(data);
  if (config.revision !== revision + 1) throw new Error('Unexpected saved revision. Reload before saving again.');
  return config;
}

