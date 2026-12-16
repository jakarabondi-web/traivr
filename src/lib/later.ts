import { after } from "next/server";

/**
 * Runs work after the response has been sent, keeping the server alive until
 * it finishes. Plain un-awaited promises are cut off there.
 */
export function later(job: () => Promise<unknown>): void {
  const safe = () => job().then(() => undefined, (err) => console.error("[later]", err instanceof Error ? err.message : err));
  try {
    after(safe);
  } catch {
    // Outside a request, such as a script or a test.
    void safe();
  }
}
