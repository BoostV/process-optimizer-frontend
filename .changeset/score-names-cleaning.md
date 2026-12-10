---
'@boostv/process-optimizer-frontend-core': patch
'@boostv/process-optimizer-frontend-plots': minor
'@boostv/process-optimizer-frontend-ui': minor
---

Score plots follow their data, and cleanups after the score names release.

- plots: 1D score plots and the pareto front size their axes from the data
  (`dataAxisDomain`, with round ticks from `axisTicks`) instead of anchoring at
  0 or a fixed 0-5 scale, so minimized and negative scores read correctly. The
  y-axis is as wide as its widest label, so a minus sign is no longer clipped
  (`axisLabelWidth`). The deprecated Recharts `<Customized>` is no longer used.
- ui: result plots and the pareto front use the new data-following axes; the
  1D plots of a score group share one scale.
- core: flipping a score's direction always re-evaluates, also when no scored
  data or stored model would otherwise change the request. Min and max of a
  factor are labelled as such.
