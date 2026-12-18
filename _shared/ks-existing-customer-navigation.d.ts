export const EXISTING_CUSTOMERS_PATH: string;
export const EXISTING_CUSTOMER_CONNECT_PATH: string;
export const EXISTING_CUSTOMER_LOGIN_PATH: string;
export const EXISTING_CUSTOMER_REGISTER_PATH: string;
export const EXISTING_CUSTOMER_VERIFY_PATH: string;
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function existingCustomerIntent(search?: string, from?: unknown): boolean;
export function rememberExistingCustomerReturn(storage: StorageLike, now?: number): void;
export function clearExistingCustomerReturn(storage: StorageLike): void;
export function pendingExistingCustomerReturn(storage: StorageLike, now?: number): boolean;
export function loginContinuation(from: unknown, search: string, existingPending: boolean, trialPending: boolean, automatic?: boolean): unknown;
export function suppressInstallPrompt(pathname: string, search?: string): boolean;

