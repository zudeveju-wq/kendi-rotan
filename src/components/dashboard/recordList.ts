export function cloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function insertAt<T>(list: readonly T[], index: number, item: T): T[] {
  const next = list.slice();
  const safe = Math.max(0, Math.min(index, next.length));
  next.splice(safe, 0, item);
  return next;
}
