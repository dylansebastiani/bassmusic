// Decides whether the artist-sales refs response is safe to build /go/ pages from.
// In CI only the full list (sent when the build key matches) is acceptable; the public list leaves out hands-off tags.
export function refsProblem(body, { ci, hasKey }) {
  if (!ci) return null;
  if (!hasKey) return "BUILD_REFS_KEY is not set; refusing to build without the full /go/ list";
  const refs = Array.isArray(body?.refs) ? body.refs : [];
  if (!refs.length) return "the artist link list came back empty; refusing to build zero /go/ pages";
  if (body.full !== true) return "the link list is not the full list (BUILD_REFS_KEY missing or wrong on the function); refusing to build without every /go/ page";
  return null;
}

// Asks for the refs list, and in CI asks again (waiting between tries) while the function is not ready yet:
// the fetch failed, or refsProblem() found a problem. Returns the last answer; the caller still fails closed on it.
export async function fetchRefsWithRetry({ getBody, ci, hasKey, tries, waitMs, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), warn = () => {} }) {
  let body = null, problem = null, lastErr = null;
  for (let i = 1; i <= tries; i++) {
    lastErr = null; body = null;
    try { body = await getBody(); } catch (e) { lastErr = e; }
    problem = lastErr ? null : refsProblem(body, { ci, hasKey });
    if (!lastErr && !problem) break;
    // A missing key never fixes itself, so only wait when there is a key (or the fetch itself failed).
    if (i < tries && (lastErr || hasKey)) { warn(`build: artist links not ready (${lastErr ? lastErr.message : problem}); retry ${i}/${tries - 1} in ${waitMs / 1000}s`); await sleep(waitMs); }
  }
  return { body, refs: body?.refs || [], problem, lastErr };
}
