// ponytail: per-instance memory, so the limit holds per warm instance, not globally. Move it to a shared store if abuse shows up.
const WINDOW_MS = 10 * 60_000, PER_KEY = 10;
const seen = new Map<string, number[]>();

/** Records a call from `key` and says whether it is over PER_KEY calls in the last WINDOW_MS. */
export function overLimit(key: string, now = Date.now()) {
  const recent = (seen.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= PER_KEY) return true;
  seen.set(key, [...recent, now]);
  if (seen.size > 10_000) seen.clear();
  return false;
}
