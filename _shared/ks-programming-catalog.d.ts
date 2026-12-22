export interface ProgrammingCatalogEntry { name:string; providerId:number; streams:number|null; movies:number|null; series:number|null; stations:number|null; }
export const PROGRAMMING_CATALOG: readonly ProgrammingCatalogEntry[];
export const VERIFIED_DEFAULT_IDS: Readonly<Record<string,number>>;
export function selectCatalogBouquet(draft: import('./ks-programming-draft.js').ProgrammingDraft, name:string, selected:boolean): import('./ks-programming-draft.js').ProgrammingDraft;
