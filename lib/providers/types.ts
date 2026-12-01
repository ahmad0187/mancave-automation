export type SendSuccess = { ok: true; providerMessageId: string; simulated: boolean };
export type SendFailure = {
  ok: false;
  /** transient: retry later; permanent: give up on this recipient; fatal: configuration problem — pause the campaign */
  kind: "transient" | "permanent" | "fatal";
  code: string;
  message: string;
};
export type SendResult = SendSuccess | SendFailure;

export async function fetchWithTimeout(url: string, init: RequestInit, ms = 15_000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ms), cache: "no-store" });
}

export function networkFailure(err: unknown): SendFailure {
  const e = err as Error;
  const timeout = e?.name === "TimeoutError" || e?.name === "AbortError";
  return { ok: false, kind: "transient", code: timeout ? "timeout" : "network", message: timeout ? "Provider did not respond in time" : `Network error: ${e?.message ?? e}` };
}
