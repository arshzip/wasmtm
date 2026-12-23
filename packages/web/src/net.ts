/*
 * Downloads that survive a bad moment of the network: a request that fails,
 * is cut off or stalls is asked again a few times before the caller hears
 * of it. An answer the server means (404, 416) is not asked again.
 */

/* the waits before the second, third and fourth try */
const RETRY_WAITS_MS = [400, 1200, 3000];
/* no bytes for this long: the connection is taken for dead (the Worker may
   read a dozen parts of a pack before it sends its first byte) */
const STALL_MS = 30000;

/** The server's answer was an error. */
export class HttpError extends Error {
  readonly status: number;

  constructor(label: string, status: number) {
    super(`${label}: HTTP ${status}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Whether the server said the file is not there (asking again cannot help). */
export function isMissing(error: unknown): boolean {
  return error instanceof HttpError && (error.status === 404 || error.status === 410);
}

const worthRetrying = (error: unknown) =>
  !(error instanceof HttpError) || error.status >= 500 || error.status === 408 || error.status === 429;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function once(url: string, label: string, headers: Record<string, string>, stallMs: number): Promise<{ response: Response; body: Uint8Array }> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stalled = false;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      abort.abort();
    }, stallMs);
  };
  try {
    alive();
    const response = await fetch(url, { headers, signal: abort.signal });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      throw new HttpError(label, response.status);
    }
    if (!response.body) return { response, body: new Uint8Array(await response.arrayBuffer()) };
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    for (;;) {
      alive();
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    if (chunks.length === 1 && chunks[0].byteLength === chunks[0].buffer.byteLength) return { response, body: chunks[0] };
    const body = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      body.set(chunk, at);
      at += chunk.length;
    }
    return { response, body };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new Error(stalled ? `${label}: the download stalled` : `${label}: the download failed (${(error as Error).message})`);
  } finally {
    clearTimeout(timer);
  }
}

/** The whole answer to a GET, retried. `label` names it in the errors. */
export async function download(
  url: string,
  label = url,
  headers: Record<string, string> = {},
  options: { waits?: number[]; stallMs?: number } = {},
): Promise<{ response: Response; body: Uint8Array }> {
  const waits = options.waits ?? RETRY_WAITS_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(url, label, headers, options.stallMs ?? STALL_MS);
    } catch (error) {
      if (attempt >= waits.length || !worthRetrying(error)) throw error;
      console.warn(`${(error as Error).message}; trying again`);
      /* spread out, so that requests that failed together do not all come back together */
      await sleep(waits[attempt] * (0.75 + Math.random() * 0.5));
    }
  }
}
