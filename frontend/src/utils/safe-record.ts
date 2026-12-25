export function createRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

export function getOwn<T>(
  record: Record<string, T>,
  key: string,
): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export function setOwn<T>(
  record: Record<string, T>,
  key: string,
  value: T,
): Record<string, T> {
  const next = Object.assign(createRecord<T>(), record);
  next[key] = value;
  return next;
}

export function deleteOwn<T>(
  record: Record<string, T>,
  key: string,
): Record<string, T> {
  if (!Object.hasOwn(record, key)) return record;
  const next = Object.assign(createRecord<T>(), record);
  delete next[key];
  return next;
}
