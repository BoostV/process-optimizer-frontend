// Axis range for a plot that follows its data: the data's min-max, widened by
// AXIS_PADDING of the range on each side, then rounded outward to a clean step
// so the axis ends read as round numbers. Not anchored at 0 — scores can be
// maximized or minimized and use any scale, so negative values are shown too.

// Share of the data range added on each side of the axis.
export const AXIS_PADDING = 0.05

const NICE = [1, 2, 2.5, 5, 10]

// A step of 1, 2, 2.5 or 5 times a power of ten: the largest one not above
// `rough` ('down'), or the smallest one not below it ('up').
const niceStep = (rough: number, direction: 'down' | 'up'): number => {
  const base = 10 ** Math.floor(Math.log10(rough))
  const f = rough / base
  const nice =
    direction === 'down'
      ? [...NICE].reverse().find(n => n <= f + 1e-9)
      : NICE.find(n => n >= f - 1e-9)
  return (nice ?? 1) * base
}

// Strip floating-point noise from step multiples (e.g. 0.30000000000000004).
const clean = (value: number): number => Number(value.toPrecision(12))

// Returns undefined when there is no finite value to fit.
export const dataAxisDomain = (
  values: number[]
): [number, number] | undefined => {
  const finite = values.filter(Number.isFinite)
  if (finite.length === 0) {
    return undefined
  }
  let min = Math.min(...finite)
  let max = Math.max(...finite)
  if (min === max) {
    // Flat data has no range to pad: open a small window around the value.
    const half = Math.abs(min) * 0.1 || 0.5
    min -= half
    max += half
  }
  const padding = (max - min) * AXIS_PADDING
  const lo = min - padding
  const hi = max + padding
  // Round to at most a tenth of the padded range, so the extra room the
  // rounding adds stays small.
  const step = niceStep((hi - lo) / 10, 'down')
  return [
    clean(Math.floor(lo / step) * step),
    clean(Math.ceil(hi / step) * step),
  ]
}

const ticksWithStep = (lo: number, hi: number, step: number): number[] => {
  const ticks: number[] = []
  for (
    let t = Math.ceil(lo / step - 1e-9) * step;
    t <= hi + step * 1e-9;
    t += step
  ) {
    ticks.push(clean(t))
  }
  return ticks
}

// Clean tick values inside a domain: multiples of a round step, as close to
// `count` of them as the round steps allow (the coarser step on a tie). The
// domain ends need not be ticks themselves.
export const axisTicks = ([lo, hi]: [number, number], count = 5): number[] => {
  if (!(hi > lo) || count < 1) {
    return [lo]
  }
  const rough = (hi - lo) / count
  const candidates = [niceStep(rough, 'down'), niceStep(rough, 'up')]
  const [best] = candidates
    .map(step => ticksWithStep(lo, hi, step))
    .sort(
      (a, b) =>
        Math.abs(a.length - count) - Math.abs(b.length - count) ||
        a.length - b.length
    )
  return best ?? [lo]
}

// Width of a y-axis that fits the widest of the labels it will show, at the
// 10px tick font: about 7px per character plus room for the tick mark. Works
// on the formatted labels, so a minus sign counts.
export const axisLabelWidth = (labels: string[]): number => {
  const longest = Math.max(0, ...labels.map(label => label.length))
  return Math.max(30, longest * 7 + 5)
}
