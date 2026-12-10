# @process-optimizer-frontend/core

## 2.18.1

### Patch Changes

- 29d54e3: Score plots follow their data, and cleanups after the score names release.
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

## 2.18.0

### Minor Changes

- 3c92ae4: Score variables can be renamed and set to maximize or minimize.
  - core: experiment format v23 adds `maximize` to each score variable (migration
    keeps today's behaviour: quality maximized, cost minimized). New
    `updateScoreVariables` action, `selectActiveScoreVariables` selector and
    direction-aware helpers `displayScore`, `displayScoreCI`, `scoreDisplayName`.
    Scores are negated for the optimizer by direction instead of by name.
  - plots: `ParetoFrontPlot` takes an optional `objectives` prop with the name and
    direction of both axes.
  - ui: new `ScoreNames` component (read-only view with Edit, editing with
    Save and Cancel, and a bare variant for forms); results follow each score's direction and name.
  - core: CSV export heads score columns with the score labels
    (`dataPointsToCSV` takes the score variables; new `scoreCsvHeaders`); import
    accepts the label or the internal name.
  - ui: `ScoreNames` and `InputModel` take `reservedNames` so a score and a factor
    cannot share a name; the first score is entered as a plain number instead of
    a star rating when it is minimized.

## 2.17.0

### Minor Changes

- c48a3cf: Add per-point notes and robust CSV round-trips (quoting, configurable separator, import errors).
- 30e432e: Add score functions: compute an objective's score from a per-objective formula.

## 2.16.1

### Patch Changes

- f2b97e1: Format 95% credible intervals as [lower to upper] instead of [lower, upper], matching the 1D plots' hover format. Applies to the pareto front hover label and the credible-interval column under the plots (the plots package inlines these helpers and is republished to pick up the change).
- 363c0fc: Keep the pareto front selection when an unscored data point is added. Transferring a pareto point ("Add as data point") or a suggestion to the data table appends a valid:false row that is excluded from the optimizer request and cannot move the front — it no longer clears the selection or triggers a re-evaluation. Rows becoming active (score entered), removals, and variable/config changes still invalidate the selection.

## 2.16.0

### Minor Changes

- dd1b51a: Allow changing the suggested-experiment count for experiments with an active sum
  constraint. The optimizer handles constrained multi-point asks (constant-liar /
  `cl_min`) and the suggestions respect the constraint, so the previous cap to a
  single suggestion is no longer needed.
  - `selectCalculatedSuggestionCountFromExperiment` no longer forces the count to
    1 when a constraint is active (initialization still returns the deficit).
  - Removed `selectIsConstraintActive`'s only remaining consumers; the
    `selectIsSuggestionCountEditable` selector (its sole purpose was the constraint
    lock) is removed.
  - `NextExperiments` no longer disables the count field or shows the
    "cannot be edited while there is a sum constraint" tooltip.

### Patch Changes

- b459d2d: Make `selectIsConstraintActive` consistent with the constraint actually sent to
  the optimizer. It now derives from `calculateConstraints` (resolved, enabled,
  continuous dimensions) instead of counting the raw stored dimension names, so a
  degenerate (zero-dimension) or unresolvable sum constraint is correctly treated
  as inactive and can no longer desync the suggestion-count logic from the request.

## 2.15.0

### Minor Changes

- f57a6e6: Introduce new deficit driven experimentation guide

### Patch Changes

- 5835636: Reset suggestion count to 1 after the model is first fit

## 2.14.1

### Patch Changes

- 5dd1bb0: Add createdAt

## 2.14.0

### Minor Changes

- fb5f32d: Multi-objective plot theming and result improvements.

  **Plots — `palette.plots` restructured into nested sections (breaking).**
  Plot colors are now grouped by the surface they style: `row` (result-row
  tints), `oneD` (per-objective 1D plot fills — `qualityBand`/`qualityScore`,
  `costBand`/`costScore` — plus `band`/`score` as the single-objective
  fallback), `pareto` (uncertainty bands, `optimal`/`dominated` markers, the
  `front` line and the selected-point crosshair `guide`), plus a top-level
  cross-cutting `selectedPoint` accent. `usePlotColors()` deep-merges each
  section over the defaults, so a partial override (e.g. only
  `pareto.costBand`) keeps the other defaults.

  > **Breaking:** `palette.plots` overrides must migrate from the old flat keys
  > (`quality`, `band`, `qualityBand`, `paretoOptimal`, …) to the nested shape.

  **Plots — other changes:**
  - Pareto uncertainty bands are themed independently from the 1D plot colors,
    and their opacity now comes from the color's alpha channel (`#RRGGBBAA`)
    rather than a fixed `fillOpacity`; band edges stay crisp.
  - The selected-point guides on the Pareto and 1D plots now run all the way to
    the axes and render on top of the data series, instead of stopping at the
    front / sitting beneath it. The two surfaces' guide colors are separate
    (`pareto.guide` and `oneD.referenceLine`).
  - `ParetoFrontPlot` gains a `hideLegend` prop and honours `width` / `height` /
    `maxWidth` so it can be embedded at a custom size.
  - The Pareto legend now shows the selected point's quality/cost coordinate
    (e.g. `Quality ≈ 1.51, Cost ≈ 0.67`) alongside its factor settings.
  - `OneDData` gains an optional `objective` field used to pick the per-objective
    fill.

  **Core:** new `displayCostCI(value, stdDev)` helper — the cost objective's 95%
  credible interval (`value ± 1.96·σ`, no negation; mirrors `displayQualityCI`).

  **UI:** multi-objective results now show each objective's predicted settings and
  95% credible-interval limits beneath each 1D plot (parity with the
  single-objective view); displayed settings are rounded.

## 2.13.1

### Patch Changes

- ec64129: Reset the suggestion count to its default when the model is first fit. While
  initializing, the count is forced to `initialPoints`; once enough data points
  are entered to fit the model it now drops back to 1 instead of "sticking" at the
  initial value. The `Suggestions` input also follows the calculated count, so it
  reflects the change rather than showing a stale value.

## 2.13.0

### Minor Changes

- 62b6153: Add multi-objective functionality

### Patch Changes

- 75fa90f: Update all dependencies and restore compatibility across the toolchain.
  Notable consumer-facing changes:
  - **ui** now requires MUI v6: the `@mui/material` / `@mui/icons-material`
    peer range is pinned to `^6.4.3` (MUI v9 removed system props, `Hidden`
    and `inputProps`, which this codebase still relies on).
  - **plots** no longer bundles its styling runtime: `@mui/material` and
    `tss-react` are now declared peer dependencies (the consumer provides
    them), matching the vite 8 / rolldown build.
  - The library builds now externalize `react/jsx-runtime` and
    `react/jsx-dev-runtime`; without this the vite 8 / rolldown output emitted
    a `require("react")` shim that crashed the ESM bundles in the browser.
  - Internal bumps include React 19.2, recharts 3.8, zod 4.4 (unions now
    emit `oneOf` in generated JSON Schema) and TypeScript 6.0.

- c46297d: Refactor the Pareto plot per code review: decompose `pareto-front-plot.tsx` into focused overlay/projector/hover/label modules, rewrite the hover system on Recharts `usePlotArea` (removing the brittle internal-class `querySelector`), and replace the `cloneElement` button injection with a `renderControls` render prop. Centralize quality negation (`displayQuality`/`displayQualityCI`) and the typed Pareto-plot parser (`parseParetoPlot`/`costDomain`) in core, drive multi-objective score display off canonical score names, and replace the 11 per-reducer `clearParetoSelection` calls with a single selection-invalidation policy. Drop the `as unknown as ExperimentExtrasSelectedPointInner[]` cast via a proper `SelectedPoint` type, and replace the fabricated demo data with a real backend-captured sample.
- Updated dependencies [75fa90f]
  - @boostv/process-optimizer-frontend-api@1.5.1

## 2.12.0

### Minor Changes

- f4fba35: Add multiobjective experiment type to UI

### Patch Changes

- 9df0c2b: Export fetchExperimentResult
- bb86856: Fix a 'race condition' in reducer where changes were not detected when a datapoint changes from invalid to valid

## 2.11.1

### Patch Changes

- 272dc90: Only register results matching the version of the experiment that they are calculated on

## 2.11.0

### Minor Changes

- 898c7ce: Update external dependencies

### Patch Changes

- Updated dependencies [898c7ce]
  - @boostv/process-optimizer-frontend-api@1.5.0

## 2.10.4

### Patch Changes

- bd25586: Loosen peer dependency version ranges

## 2.10.3

### Patch Changes

- 0b0100d: Update external dependencies
- Updated dependencies [0b0100d]
  - @boostv/process-optimizer-frontend-api@1.4.3

## 2.10.2

### Patch Changes

- 5397e62: Export types properly in manifests
- Updated dependencies [5397e62]
  - @boostv/process-optimizer-frontend-api@1.4.2

## 2.10.1

### Patch Changes

- d5dabb9: Update dependencies
- Updated dependencies [d5dabb9]
  - @boostv/process-optimizer-frontend-api@1.4.1

## 2.10.0

### Minor Changes

- 4d47233: Rename score to quality
- 9a4cded: Cap suggestion count

## 2.9.2

### Patch Changes

- a4d75c6: Fix wrong variables being copied to data points

## 2.9.1

### Patch Changes

- 44a5474: Improve calculation of the number of experiments to suggest

## 2.9.0

### Minor Changes

- 3e2da20: Fix experimentation guide state and xi calculation

## 2.8.1

### Patch Changes

- 70fd96c: Update Immer to v10

## 2.8.0

### Minor Changes

- 4ae01df: Add version and extras data to info

## 2.7.0

### Minor Changes

- f6db4b9: Invert scores to and from backend

### Patch Changes

- Updated dependencies [d9b45b8]
  - @boostv/process-optimizer-frontend-api@1.4.0

## 2.6.1

### Patch Changes

- f907365: Don't include disabled variables in calculation of space

## 2.6.0

### Minor Changes

- 6bb276e: Include standard deviation in expected minimum

### Patch Changes

- Updated dependencies [d925eae]
- Updated dependencies [6bb276e]
  - @boostv/process-optimizer-frontend-api@1.3.0

## 2.5.0

### Minor Changes

- d78a230: Update and toggle suggested count based on data points and constraints
- 4779ca3: Validate data point inputs

### Patch Changes

- d8188ce: Handle legacy data where numbers in optimizer config is represented as strings
- a8bfdf4: Add star rating to data points

## 2.4.0

### Minor Changes

- 15a6c5e: Add optional external state to message provider, adjust loading skeletons, add missing export

## 2.3.0

### Minor Changes

- 6a09b4a: Add provider for info and error messages

## 2.2.0

### Minor Changes

- a1079a4: Support constraints

### Patch Changes

- Updated dependencies [a1079a4]
- Updated dependencies [4ae497f]
  - @boostv/process-optimizer-frontend-api@1.2.0

## 2.1.0

### Minor Changes

- ebfff31: Add / remove / edit input model variables

### Patch Changes

- aafdfa2: Change calculation of initial points

## 2.0.0

### Major Changes

- d7d66b4: Include type of each value of a data row.

### Patch Changes

- c512d7c: Fix issue where editing breaks after toggling multi objective
- 82b8489: Add selector for multi objective state

## 1.5.0

### Minor Changes

- 92517b0: Enable input model editing when data points are present

### Patch Changes

- b83ec77: Enable/disable datapoints
- 9015ba2: Fix how changedSinceLastEvaluation is calculated
- 47e76d5: Use Faker.js and JSON schema in migration testing

## 1.4.2

### Patch Changes

- 2cdb142: Fix immer externalization

## 1.4.1

### Patch Changes

- 12b13b4: Fix packaging
- Updated dependencies [c49168d]
  - @boostv/process-optimizer-frontend-api@1.1.4

## 1.4.0

### Minor Changes

- f915c8a: Introduce Zod for input validation

## 1.3.4

### Patch Changes

- f432859: Fix build issues
- Updated dependencies [f432859]
  - @boostv/process-optimizer-frontend-api@1.1.3

## 1.3.3

### Patch Changes

- 739e6b8: Revert conversion to tsc and use vite for all packages
- Updated dependencies [739e6b8]
  - @boostv/process-optimizer-frontend-api@1.1.2

## 1.3.2

### Patch Changes

- 58fbac8: Use plain tsc for building packages
- Updated dependencies [58fbac8]
  - @boostv/process-optimizer-frontend-api@1.1.1

## 1.3.1

### Patch Changes

- a0c3d31: Remove bad dispatch call

## 1.3.0

### Minor Changes

- 1acbe02: Add managed experiment provider

## 1.2.0

### Minor Changes

- 842cb41: Support pluggable experiment storage

### Patch Changes

- 123d09d: Fix various minor issues related to API provider
- 53172b5: Minor fix to API provider

## 1.1.0

### Minor Changes

- 054c3d3: Add support for authentication
- 5512e8d: Add validation of data table
- 213462d: Add feature for copying suggested experiments to data points

### Patch Changes

- 1ac0ab2: Request the correct number of suggestions
- Updated dependencies [666eccb]
- Updated dependencies [054c3d3]
- Updated dependencies [1ac0ab2]
  - @boostv/process-optimizer-frontend-api@1.1.0

## 1.0.0

### Patch Changes

- First monorepo release
- Updated dependencies
  - @process-optimizer-frontend/api@1.0.0
