export function groupByKey(records, getKey) {
  const groups = new Map();

  for (const record of records) {
    const key = getKey(record);
    const existing = groups.get(key);
    if (existing) {
      existing.push(record);
    } else {
      groups.set(key, [record]);
    }
  }

  return groups;
}
