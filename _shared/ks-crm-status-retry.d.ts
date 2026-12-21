export function checkCrmStatus(options: {
  customerId: string;
  getToken: () => Promise<string | null | undefined>;
  signal: AbortSignal;
  onWait?: (seconds: number | null) => void;
  fetchImpl?: typeof fetch;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
}): Promise<{ response: Response; payload: { error?: string; mode?: string; databaseWrites?: boolean; line?: { customerId: string; lineId: string; username: string; checkedAt: string; expiresAt: string; connectionsAllowed: number; trial: boolean; enabled: boolean; adminEnabled: boolean; access: 'expired' | 'disabled' | 'within_service_period'; identityCheck?: 'paid-line-binding'; savedUsername?: string; credentialsOutOfSync?: boolean } } | null }>;
