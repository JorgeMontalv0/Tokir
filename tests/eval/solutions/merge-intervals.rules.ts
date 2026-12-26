interface Interval {
  start: number
  end: number
}

function mergeIntervals(intervals: Array<Interval>): Array<Interval> {
  const merged: Array<Interval> = []
  for (const item of [...intervals].sort((first, second) => first.start - second.start)) {
    const last = merged.at(-1)
    if (last != null && item.start <= last.end) {
      last.end = Math.max(last.end, item.end)
    } else {
      merged.push({ ...item })
    }
  }
  return merged
}

export { Interval, mergeIntervals }
