/** Carries the saved version that the response's bytes, or the new lock, correspond to. */
export const FILE_VERSION_HEADER = 'X-Delayance-File-Version';

/**
 * Preflights are cached per browser and per request URL. The lifetime is short enough that a
 * changed origin or header policy takes effect within minutes. Responses themselves stay private.
 */
export const PREFLIGHT_MAX_AGE_SECONDS = 600;

export function corsOptions(origin: string) {
  return {
    origin,
    credentials: true,
    maxAge: PREFLIGHT_MAX_AGE_SECONDS,
    // Lets the editor read the version bound to the bytes it fetched or locked.
    exposedHeaders: [FILE_VERSION_HEADER],
  };
}
