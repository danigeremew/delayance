const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };

/**
 * Picks the `answer` string out of a JSON reply while it is still arriving, so it can be shown live.
 * The proposed document text is never passed on: it is previewed only when complete and validated.
 */
export function answerStream(emit: (delta: string) => void): (chunk: string) => void {
  let raw = '';
  let at = -1;
  let done = false;
  return (chunk) => {
    if (done) return;
    raw += chunk;
    if (at < 0) {
      const start = /"answer"\s*:\s*"/.exec(raw);
      if (!start) return;
      at = start.index + start[0].length;
    }
    let out = '';
    while (at < raw.length) {
      const char = raw[at]!;
      if (char === '"') {
        done = true;
        break;
      }
      if (char !== '\\') {
        out += char;
        at++;
        continue;
      }
      // An escape may be split between chunks.
      const next = raw[at + 1];
      if (next === undefined || (next === 'u' && at + 6 > raw.length)) break;
      if (next === 'u') {
        out += String.fromCharCode(parseInt(raw.slice(at + 2, at + 6), 16));
        at += 6;
      } else {
        out += ESCAPES[next] ?? next;
        at += 2;
      }
    }
    if (out) emit(out);
  };
}
