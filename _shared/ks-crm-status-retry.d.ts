export function checkCrmStatus(options: {
  customerId: string;
  getToken: () => Promise<string | null | undefined>;
  signal: AbortSignal;
  onWait?: (seconds: number | null) => void;
  fetchImpl?: typeof fetch;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
}): Promise<{ response: Response; payload: any }>;
