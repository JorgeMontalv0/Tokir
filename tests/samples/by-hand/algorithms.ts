export function groupByLength(words: string[]) {
  const groups: Record<string, string[]> = {};
  for (const word of words) {
    (groups[word.length] ??= []).push(word);
  }
  return groups;
}

export function binarySearch(values: number[], target: number) {
  let low = 0;
  let high = values.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (values[mid] === target) return mid;
    if (values[mid] < target) low = mid + 1;
    else high = mid - 1;
  }
  return -1;
}
