declare global {
  interface Window {
    takeWordcraftWasm?: (url: string) => Promise<Response> | undefined;
  }
}

// Start only when an opened project has a document to show. The launcher can take ownership of
// the same in-flight response, so an early request never competes with a second WASM download.
export function warmWordcraft() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData || matchMedia('(prefers-reduced-data: reduce)').matches) return;
  if (!navigator.onLine || window.takeWordcraftWasm) return;

  const abort = new AbortController();
  let request: { url: string; response: Promise<Response> } | undefined;
  const stop = () => {
    window.clearTimeout(expiry);
    delete window.takeWordcraftWasm;
  };
  const take = (url: string) => {
    stop();
    if (request?.url === url) return request.response;
    abort.abort();
  };
  const expiry = window.setTimeout(() => {
    stop();
    abort.abort();
  }, 15000);
  window.takeWordcraftWasm = take;

  void (async () => {
    try {
      const manifest = await fetch('/wordcraft/build.json', { signal: abort.signal });
      if (!manifest.ok) throw new Error('Wordcraft manifest unavailable');
      const data: unknown = await manifest.json();
      if (window.takeWordcraftWasm !== take) return;
      if (
        !data ||
        typeof data !== 'object' ||
        !('release' in data) ||
        typeof data.release !== 'string' ||
        !/^[a-f0-9]{64}$/.test(data.release)
      ) {
        stop();
        return;
      }
      const url = new URL(`/wordcraft/assets/${data.release}/wordcraft_bg.wasm`, location.href)
        .href;
      const response = fetch(url, {
        credentials: 'same-origin',
        mode: 'cors',
        signal: abort.signal,
      });
      request = { url, response };
      await response;
    } catch {
      if (window.takeWordcraftWasm === take) stop();
    }
  })();
}
