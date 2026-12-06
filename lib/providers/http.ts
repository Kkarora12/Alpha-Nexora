// Shared outbound-request helper for every provider: a hard timeout so one
// hung upstream can't stall the whole quotes route, and a single retry for
// rate limits (429) and upstream 5xx. Network errors and timeouts are NOT
// retried: if the upstream is unreachable, retrying just multiplies the wait.

const DEFAULT_TIMEOUT_MS = 6000;
const RETRY_DELAY_MS = 400;

export async function fetchJson<T>(url: string, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return (await res.json()) as T;
      const transient = res.status === 429 || res.status >= 500;
      if (!transient) return null;
    } catch {
      return null; // network error / timeout
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
  }
  return null;
}
