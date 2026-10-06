/** Serialize operations for one identity across async gaps; unrelated users proceed. */
export async function serial<T>(pending: Map<string, Promise<unknown>>, key: string, run: () => Promise<T>): Promise<T> {
  const previous = pending.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(run);
  pending.set(key, next);
  try {
    return await next;
  } finally {
    if (pending.get(key) === next) pending.delete(key);
  }
}
