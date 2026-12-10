import {
  CategoricalVariableType,
  DataEntry,
  ExperimentResultType,
  ExperimentType,
  OptimizerConfig,
  ScoreFunctionType,
  ScoreName,
  ScoreVariableType,
  ValueVariableType,
  experimentSchema,
  isValidScoreName,
  scoreDefaults,
  scoreNames as scoreNamesState,
} from '@core/common/types'
import { produce } from 'immer'
import md5 from 'md5'
import { settings, versionInfo } from '@core/common'
import { assertUnreachable } from '@core/common/util'
import { computeScore } from '@core/common/util/score'
import {
  selectActiveDataPoints,
  selectActiveDataPointsFromExperiment,
  selectActiveVariablesFromExperiment,
  selectInitialPointsFromExperiment,
  selectNextValues,
} from './experiment-selectors'
import { createFetchExperimentResultRequest } from '@core/context/experiment/api'

const calculateInitialPoints = (state: ExperimentType) =>
  Math.max(
    5,
    state.categoricalVariables.filter(v => v.enabled).length +
      state.valueVariables.filter(v => v.enabled).length +
      1
  )

const defaultSorted = (
  values: ValueVariableType[],
  categorical: CategoricalVariableType[],
  scores: ScoreVariableType[],
  dataRows: DataEntry[]
) => {
  const orderedNames = values
    .map(v => v.name)
    .concat(categorical.map(v => v.name))
    .concat(scores.map(v => v.name))
  return dataRows.map(dr => ({
    ...dr,
    data: [...dr.data].sort(
      (a, b) =>
        orderedNames.findIndex(n => n === a.name) -
        orderedNames.findIndex(n => n === b.name)
    ),
  }))
}

// Note: This calculation assumes the correct order of scores ("score" as the first entry) as sorted by the defaultSorted function
const calculateXi = (state: ExperimentType) => {
  // The formula below assumes the first score is maximized on the 0..maxRating
  // scale. A minimized first score has no such ceiling, so use the floor.
  if (state.scoreVariables[0]?.maximize === false) {
    return 0.1
  }
  const dataPoints = selectActiveDataPoints({ experiment: state })
  const bestScore =
    dataPoints.length === 0
      ? 0
      : Math.max(
          ...dataPoints
            .map(d => d.data.filter(fd => fd.type === 'score')[0])
            .map(s => (s ? Number(s.value) : 0))
        )
  return (
    // *1000 to avoid floating point errors, e.g. 5 - 4.8 = 0.20..18
    Math.max(0.1, (settings.maxRating * 1000 - bestScore * 1000) / 1000)
  )
}

export type ExperimentAction =
  | {
      type: 'setSwVersion'
      payload: string
    }
  | {
      type: 'registerResult'
      payload: {
        experimentVersion: number
        result: ExperimentResultType
      }
    }
  | {
      type: 'setSelectedParetoPoint'
      payload: Array<number | string> | null
    }
  | {
      type: 'addCategorialVariable'
      payload: CategoricalVariableType
    }
  | {
      type: 'editCategoricalVariable'
      payload: {
        index: number
        newVariable: CategoricalVariableType
      }
    }
  | {
      type: 'setCategoricalVariableEnabled'
      payload: {
        index: number
        enabled: boolean
      }
    }
  | {
      type: 'deleteCategorialVariable'
      payload: number
    }
  | {
      type: 'addValueVariable'
      payload: ValueVariableType
    }
  | {
      type: 'editValueVariable'
      payload: {
        index: number
        newVariable: ValueVariableType
      }
    }
  | {
      type: 'setValueVariableEnabled'
      payload: {
        index: number
        enabled: boolean
      }
    }
  | {
      type: 'deleteValueVariable'
      payload: number
    }
  | {
      type: 'updateExperiment'
      payload: ExperimentType
    }
  | {
      type: 'updateExperimentName'
      payload: string
    }
  | {
      type: 'updateExperimentDescription'
      payload: string
    }
  | {
      type: 'updateConfiguration'
      payload: OptimizerConfig
    }
  | {
      type: 'updateDataPoints'
      payload: DataEntry[]
    }
  | {
      type: 'updateSuggestionCount'
      payload: {
        suggestionCount: string
        maxSuggestionCount?: number
      }
    }
  | {
      type: 'copySuggestedToDataPoints'
      payload: { indices: number[]; removeFromSuggestions: boolean }
    }
  | {
      type: 'experiment/toggleMultiObjective'
    }
  | {
      type: 'updateScoreVariables'
      payload: { name: ScoreName; label: string; maximize: boolean }[]
    }
  | {
      type: 'experiment/setConstraintSum'
      payload: number
    }
  | {
      type: 'experiment/addVariableToConstraintSum'
      payload: string
    }
  | {
      type: 'experiment/removeVariableFromConstraintSum'
      payload: string
    }
  | {
      type: 'updateScoreFunction'
      payload: {
        scoreName: ScoreName
        scoreFunction: ScoreFunctionType | undefined
      }
    }
  | {
      type: 'updateDataPointResponses'
      payload: {
        metaId: number
        scoreName: ScoreName
        useFunction: boolean
        values: { symbol: string; value: number }[]
      }
    }
  | {
      type: 'setDataPointsUseFunction'
      payload: {
        scoreName: ScoreName
        useFunction: boolean
      }
    }

// Recompute and persist the {type:'score', name} value for one objective of one
// data entry, when that objective is in function mode. Manual rows are untouched.
// Canonical order of a data point's `data` entries (values, then categoricals,
// then scores) — the same order defaultSorted enforces. Score-entry order is
// positionally significant downstream (multi-objective yi columns, calculateXi,
// request hash), so a newly created score entry must be placed accordingly.
const dataEntryOrder = (state: ExperimentType): string[] =>
  state.valueVariables
    .map(v => v.name)
    .concat(state.categoricalVariables.map(v => v.name))
    .concat(state.scoreVariables.map(v => v.name))

const recomputeScore = (
  dataEntry: DataEntry,
  scoreName: ScoreName,
  scoreFunction: ScoreFunctionType | undefined,
  orderedNames: string[]
): void => {
  const responses = dataEntry.responses?.find(r => r.scoreName === scoreName)
  if (
    scoreFunction === undefined ||
    responses === undefined ||
    !responses.useFunction
  )
    return
  const value = computeScore(scoreFunction, responses.values, dataEntry.data)
  if (value === undefined) return
  const scoreEntry = dataEntry.data.find(
    d => d.type === 'score' && d.name === scoreName
  )
  if (scoreEntry !== undefined) {
    scoreEntry.value = value
  } else {
    // A new data point in function mode may have no score entry yet (the blank
    // score column is dropped when converting the row). Create it so the
    // computed value is persisted and the point validates.
    dataEntry.data.push({ type: 'score', name: scoreName, value })
    // Restore canonical ordering so a score entered out of order (e.g. cost
    // before quality) doesn't misalign the optimizer's score columns.
    dataEntry.data.sort(
      (a, b) =>
        orderedNames.findIndex(n => n === a.name) -
        orderedNames.findIndex(n => n === b.name)
    )
  }
}

const experimentReducerInner = produce(
  (state: ExperimentType, action: ExperimentAction): void | ExperimentType => {
    switch (action.type) {
      case 'setSwVersion':
        state.info.swVersion = action.payload
        break
      case 'updateExperiment':
        return experimentSchema.parse({
          ...action.payload,
          info: { ...action.payload.info, swVersion: versionInfo.version },
        })
      case 'updateExperimentName':
        state.info.name = experimentSchema.shape.info.shape.name.parse(
          action.payload
        )
        break
      case 'updateExperimentDescription':
        state.info.description =
          experimentSchema.shape.info.shape.description.parse(action.payload)
        break
      case 'updateSuggestionCount': {
        const payloadVal = Number(action.payload.suggestionCount)
        // TODO: Move max out of reducer if used in application settings
        const maxSuggestionCount =
          action.payload.maxSuggestionCount ?? Number.MAX_VALUE
        state.extras.experimentSuggestionCount = Math.max(
          1,
          Math.min(maxSuggestionCount, payloadVal)
        )
        break
      }
      case 'copySuggestedToDataPoints': {
        const { indices, removeFromSuggestions } = action.payload
        const nextValues = selectNextValues(state)
        const variables = selectActiveVariablesFromExperiment(state)
        const newEntries: DataEntry[] = nextValues
          .filter((_, i) => indices.includes(i))
          .map((n, k) => ({
            meta: {
              enabled: true,
              valid: false,
              id:
                state.dataPoints.length === 0
                  ? k + 1
                  : Math.max(...state.dataPoints.map(d => d.meta.id)) + k + 1,
            },
            data: n.map((v, i) => {
              const variable = variables[i]
              if (variable !== undefined) {
                switch (variable.type) {
                  case 'numeric':
                    return {
                      name: variable.name,
                      value: Number(v),
                      type: 'numeric',
                    }
                  case 'options':
                    return {
                      name: variable.name,
                      value: String(v),
                      type: 'categorical',
                    }
                }
              }
              throw new Error(
                `Could not find match for index ${i} of ${JSON.stringify(n)}`
              )
            }),
          }))
        // Default each copied point to using the score function, same as a
        // table-added row (mirrors setDataPointsUseFunction).
        const orderedNames = dataEntryOrder(state)
        newEntries.forEach(entry => {
          state.scoreVariables.forEach(sv => {
            // Only enabled objectives, matching the table-add default path.
            if (sv.enabled && sv.scoreFunction !== undefined) {
              if (entry.responses === undefined) entry.responses = []
              entry.responses.push({
                scoreName: sv.name,
                useFunction: true,
                values: [],
              })
              recomputeScore(entry, sv.name, sv.scoreFunction, orderedNames)
            }
          })
        })
        state.dataPoints.push(
          ...defaultSorted(
            state.valueVariables,
            state.categoricalVariables,
            state.scoreVariables,
            newEntries
          )
        )
        // Draw-down: transferred suggestions leave the list. Always while
        // initializing (the transferred rows now occupy those initial slots);
        // when fitted it is governed by the dispatcher's flag. The pushed rows
        // are unscored (valid: false) so this does not change `isInitializing`.
        const isInitializing =
          selectActiveDataPointsFromExperiment(state).length <
          selectInitialPointsFromExperiment(state)
        if (isInitializing || removeFromSuggestions) {
          // Filter the normalized `nextValues` (same array the transferred rows
          // were selected from) so the kept/removed indices always align,
          // regardless of how `results.next` was shaped on the wire.
          state.results.next = nextValues.filter((_, i) => !indices.includes(i))
        }
        if (isInitializing) {
          // Consuming initial suggestions removes them from the list, so the last
          // evaluation's plan is no longer fully present. Mark the experiment as
          // needing re-evaluation (the standard "never-calculated" sentinel →
          // changedSinceLastEvaluation becomes true) so the guide regenerates the
          // deficit even when the optimizer request later round-trips to a
          // previously-evaluated state — e.g. disabling a transferred, unscored
          // point leaves the request identical to before the transfer.
          state.lastEvaluationHash = 'never-calculated'
        }
        break
      }
      case 'addValueVariable':
        state.valueVariables.splice(
          state.valueVariables.length,
          0,
          experimentSchema.shape.valueVariables.element.parse({
            ...action.payload,
            name: action.payload.name.trim(),
          })
        )
        state.optimizerConfig.initialPoints = calculateInitialPoints(state)
        state.extras.experimentSuggestionCount =
          state.optimizerConfig.initialPoints
        break
      case 'editValueVariable': {
        const oldVariable = state.valueVariables[action.payload.index]
        const newVariable = {
          ...action.payload.newVariable,
          name: action.payload.newVariable.name.trim(),
        }
        state.valueVariables[action.payload.index] =
          experimentSchema.shape.valueVariables.element.parse({
            ...newVariable,
            min:
              newVariable.type === 'discrete'
                ? Math.round(newVariable.min)
                : newVariable.min,
            max:
              newVariable.type === 'discrete'
                ? Math.round(newVariable.max)
                : newVariable.max,
          })
        if (oldVariable !== undefined) {
          state.dataPoints = updateDataPointNamesAndValues(
            state,
            oldVariable,
            newVariable
          )
          state.constraints = updateNamesInConstraints(
            state,
            oldVariable.name,
            newVariable.name
          )
          state.scoreVariables.forEach(sv =>
            sv.scoreFunction?.variables.forEach(v => {
              if (v.source === 'factor' && v.factorName === oldVariable.name) {
                v.factorName = newVariable.name
                v.name = newVariable.name
              }
            })
          )
        }
        break
      }
      case 'deleteValueVariable': {
        const oldValueVariables = [...state.valueVariables]
        state.valueVariables.splice(action.payload, 1)
        state.optimizerConfig.initialPoints = calculateInitialPoints(state)
        state.extras.experimentSuggestionCount =
          state.optimizerConfig.initialPoints
        state.dataPoints = removeDataPoints(
          state,
          action.payload,
          oldValueVariables
        )
        state.constraints = state.constraints.map(c => ({
          ...c,
          dimensions: c.dimensions.filter(
            d => d !== oldValueVariables[action.payload]?.name
          ),
        }))
        const deletedName = oldValueVariables[action.payload]?.name
        if (deletedName !== undefined) {
          state.scoreVariables.forEach(sv => {
            if (sv.scoreFunction !== undefined) {
              sv.scoreFunction.variables = sv.scoreFunction.variables.filter(
                v => !(v.source === 'factor' && v.factorName === deletedName)
              )
            }
          })
        }
        break
      }
      case 'setValueVariableEnabled': {
        const valueVariable = state.valueVariables[action.payload.index]
        if (valueVariable !== undefined) {
          state.valueVariables[action.payload.index] = {
            ...valueVariable,
            enabled: action.payload.enabled,
          }
        }
        break
      }
      case 'addCategorialVariable':
        state.categoricalVariables.splice(
          state.categoricalVariables.length,
          0,
          experimentSchema.shape.categoricalVariables.element.parse({
            ...action.payload,
            name: action.payload.name.trim(),
          })
        )
        state.optimizerConfig.initialPoints = calculateInitialPoints(state)
        state.extras.experimentSuggestionCount =
          state.optimizerConfig.initialPoints
        break
      case 'editCategoricalVariable': {
        const oldVariableName =
          state.categoricalVariables[action.payload.index]?.name
        const newVariable = {
          ...action.payload.newVariable,
          name: action.payload.newVariable.name.trim(),
        }
        state.categoricalVariables[action.payload.index] =
          experimentSchema.shape.categoricalVariables.element.parse(newVariable)
        if (oldVariableName !== undefined) {
          state.dataPoints = updateDataPointNames(
            state,
            oldVariableName,
            newVariable.name
          )
        }
        break
      }
      case 'deleteCategorialVariable': {
        const oldCategoricalVariables = [...state.categoricalVariables]
        state.categoricalVariables.splice(action.payload, 1)
        state.optimizerConfig.initialPoints = calculateInitialPoints(state)
        state.extras.experimentSuggestionCount =
          state.optimizerConfig.initialPoints
        state.dataPoints = removeDataPoints(
          state,
          action.payload,
          oldCategoricalVariables
        )
        break
      }
      case 'setCategoricalVariableEnabled': {
        const catVariable = state.categoricalVariables[action.payload.index]
        if (catVariable !== undefined) {
          state.categoricalVariables[action.payload.index] = {
            ...catVariable,
            enabled: action.payload.enabled,
          }
        }
        break
      }
      case 'updateConfiguration':
        state.optimizerConfig = experimentSchema.shape.optimizerConfig.parse(
          action.payload
        )
        break
      case 'registerResult':
        if (state.info.version !== action.payload.experimentVersion) {
          return state
        }
        state.results = experimentSchema.shape.results.parse(
          action.payload.result
        )
        state.lastEvaluationHash = md5(
          JSON.stringify(createFetchExperimentResultRequest(state))
        )
        break
      case 'setSelectedParetoPoint':
        if (action.payload === null) {
          delete state.extras.selectedPoint
        } else {
          state.extras.selectedPoint = action.payload
        }
        break
      case 'updateDataPoints':
        experimentSchema.shape.dataPoints.parse(action.payload)
        state.dataPoints = defaultSorted(
          state.valueVariables,
          state.categoricalVariables,
          state.scoreVariables,
          action.payload
        )
        state.optimizerConfig.xi = calculateXi(state)
        break
      case 'experiment/toggleMultiObjective':
        state.scoreVariables = state.scoreVariables.map((it, idx) => ({
          ...it,
          enabled: idx < 1 || !it.enabled,
        }))

        if (state.scoreVariables.length < 2) {
          state.scoreVariables.push({
            name: scoreNamesState[1],
            label: scoreDefaults[scoreNamesState[1]].label,
            maximize: scoreDefaults[scoreNamesState[1]].maximize,
            description: '',
            enabled: true,
          })
          const scoreNames = state.scoreVariables.map(it => it.name)
          state.dataPoints.forEach(dataEntry => {
            const dp = dataEntry.data
            const containedScores = dp
              .filter(it => it.type === 'score' && isValidScoreName(it.name))
              .map(it => it.name)
            scoreNames.forEach(scoreName => {
              if (!containedScores.includes(scoreName))
                dp.push({ type: 'score', name: scoreName, value: 0 })
            })
          })
        }
        break
      case 'updateScoreVariables': {
        let directionChanged = false
        action.payload.forEach(update => {
          const sv = state.scoreVariables.find(it => it.name === update.name)
          if (sv !== undefined) {
            sv.label = update.label.trim()
            directionChanged ||= sv.maximize !== update.maximize
            sv.maximize = update.maximize
          }
        })
        // If a direction changed: recalculate xi and clear the stored results,
        // since they were computed with the old sign. A rename alone changes
        // nothing here.
        if (directionChanged) {
          state.optimizerConfig.xi = calculateXi(state)
          state.results = {
            ...state.results,
            next: [],
            plots: [],
            pickled: '',
            expectedMinimum: [],
          }
          // Force a re-evaluation. The request hash alone does not always
          // change: with no scored data and no stored model (pickled: ''),
          // flipping a non-first score leaves data, xi and extras untouched,
          // and the cleared suggestions would never be regenerated.
          state.lastEvaluationHash = 'never-calculated'
        }
        break
      }
      case 'experiment/setConstraintSum': {
        const constraint = state.constraints.find(c => c.type === 'sum')
        if (constraint !== undefined) {
          constraint.value = action.payload
        } else {
          state.constraints.push({
            type: 'sum',
            value: action.payload,
            dimensions: [],
          })
        }
        break
      }
      case 'experiment/addVariableToConstraintSum': {
        const constraint = state.constraints.find(c => c.type === 'sum')
        if (constraint !== undefined) {
          constraint.dimensions.push(action.payload)
        } else {
          state.constraints.push({
            type: 'sum',
            value: 0,
            dimensions: [action.payload],
          })
        }
        break
      }
      case 'experiment/removeVariableFromConstraintSum': {
        const constraint = state.constraints.find(c => c.type === 'sum')
        if (constraint !== undefined) {
          constraint.dimensions = constraint.dimensions.filter(
            d => d !== action.payload
          )
        }

        break
      }
      case 'updateScoreFunction': {
        const sv = state.scoreVariables.find(
          it => it.name === action.payload.scoreName
        )
        if (sv !== undefined) {
          sv.scoreFunction = action.payload.scoreFunction
          const orderedNames = dataEntryOrder(state)
          state.dataPoints.forEach(dp =>
            recomputeScore(
              dp,
              action.payload.scoreName,
              action.payload.scoreFunction,
              orderedNames
            )
          )
        }
        break
      }
      case 'updateDataPointResponses': {
        const dp = state.dataPoints.find(
          d => d.meta.id === action.payload.metaId
        )
        if (dp !== undefined) {
          if (dp.responses === undefined) dp.responses = []
          const existing = dp.responses.find(
            r => r.scoreName === action.payload.scoreName
          )
          const next = {
            scoreName: action.payload.scoreName,
            useFunction: action.payload.useFunction,
            values: action.payload.values,
          }
          if (existing !== undefined) {
            existing.useFunction = next.useFunction
            existing.values = next.values
          } else {
            dp.responses.push(next)
          }
          const sv = state.scoreVariables.find(
            it => it.name === action.payload.scoreName
          )
          recomputeScore(
            dp,
            action.payload.scoreName,
            sv?.scoreFunction,
            dataEntryOrder(state)
          )
        }
        break
      }
      case 'setDataPointsUseFunction': {
        const sv = state.scoreVariables.find(
          it => it.name === action.payload.scoreName
        )
        if (sv?.scoreFunction !== undefined) {
          const orderedNames = dataEntryOrder(state)
          state.dataPoints.forEach(dp => {
            const existing = dp.responses?.find(
              r => r.scoreName === action.payload.scoreName
            )
            if (existing !== undefined) {
              existing.useFunction = action.payload.useFunction
            } else if (action.payload.useFunction) {
              // Only create an entry when turning the function ON; a row with no
              // responses entry is already manual, so disabling is a no-op for it.
              if (dp.responses === undefined) dp.responses = []
              dp.responses.push({
                scoreName: action.payload.scoreName,
                useFunction: true,
                values: [],
              })
            }
            recomputeScore(
              dp,
              action.payload.scoreName,
              sv.scoreFunction,
              orderedNames
            )
          })
        }
        break
      }
      default:
        assertUnreachable(action)
    }
    state.info.version = state.info.version + 1
    // Stamp the modification time. Reached only by genuine-edit actions; the
    // load/replace action ('updateExperiment') returns earlier and so preserves
    // the stored value.
    state.info.lastModified = new Date().toISOString()
  }
)

const STRUCTURAL_KEYS = [
  'valueVariables',
  'categoricalVariables',
  'scoreVariables',
  'dataPoints',
  'optimizerConfig',
] as const

export const experimentReducer = (
  state: ExperimentType,
  action: ExperimentAction
): ExperimentType => experimentReducerInner(state, action)

// Single invalidation policy: ANY action that changes a model-relevant
// structural field (variables, score variables, active data points, or
// optimizer config) invalidates a stored pareto selection, whose coordinates
// would otherwise go stale. This replaces the 11 per-case
// clearParetoSelection(state) calls and intentionally also covers actions they
// missed (e.g. updateExperiment replacing the whole experiment).
// setSelectedParetoPoint is exempt so setting a selection isn't self-invalidated.
//
// Data points are compared by their ACTIVE (valid + enabled) subset — the same
// filter `calculateData` applies to the optimizer request. An unscored row
// (meta.valid: false), e.g. a suggestion or pareto point transferred to the
// data table, is excluded from the request and cannot move the front, so
// appending one must not reset the selection (nor, since the selection is part
// of the hashed request, trigger a re-evaluation). meta.valid is only assigned
// by the validation reducer, so this must run AFTER validation (see
// rootReducer) — comparing pre-validation states would miss a row becoming
// valid when its score is entered.
const withoutLabels = (scores: ScoreVariableType[]) =>
  scores.map(sv => ({ ...sv, label: '' }))

export const invalidateStaleParetoSelection = (
  previous: ExperimentType,
  next: ExperimentType,
  action: ExperimentAction
): ExperimentType => {
  if (action.type === 'setSelectedParetoPoint') {
    return next
  }
  const changed = STRUCTURAL_KEYS.some(key =>
    key === 'dataPoints'
      ? // Fast path: Immer preserves the array reference when dataPoints is
        // untouched (e.g. updateExperimentName), and the active subset is a pure
        // function of dataPoints — so equal references guarantee an identical
        // subset. Only fall back to the O(n) deep compare when the reference
        // actually changes, avoiding two JSON.stringify passes on every action.
        next.dataPoints !== previous.dataPoints &&
        JSON.stringify(selectActiveDataPointsFromExperiment(next)) !==
          JSON.stringify(selectActiveDataPointsFromExperiment(previous))
      : key === 'scoreVariables'
        ? // A score's label is display-only: renaming must not drop the
          // selection (which would also trigger a re-evaluation).
          next.scoreVariables !== previous.scoreVariables &&
          JSON.stringify(withoutLabels(next.scoreVariables)) !==
            JSON.stringify(withoutLabels(previous.scoreVariables))
        : next[key] !== previous[key]
  )
  if (!changed) {
    return next
  }
  return produce(next, draft => {
    if ('selectedPoint' in draft.extras) {
      delete draft.extras.selectedPoint
    }
  })
}

// Reset the suggestion count to its default of 1 once the model is first fit
// (active data points reach initialPoints). MUST run after the validation reducer
// (see rootReducer): the init→fit transition is normally driven by a row becoming
// valid when its score is entered, and meta.valid is only set by validation — so
// checking before validation (e.g. inside experimentReducer) misses the transition.
export const resetSuggestionCountOnModelFit = (
  previous: ExperimentType,
  next: ExperimentType
): ExperimentType =>
  produce(next, draft => {
    const initialPoints = selectInitialPointsFromExperiment(next)
    const wasInitializing =
      selectActiveDataPointsFromExperiment(previous).length < initialPoints
    const nowFitted =
      selectActiveDataPointsFromExperiment(next).length >= initialPoints
    if (
      wasInitializing &&
      nowFitted &&
      'experimentSuggestionCount' in draft.extras
    ) {
      delete draft.extras.experimentSuggestionCount
    }
  })

const updateNamesInConstraints = (
  state: ExperimentType,
  oldVariableName: string,
  newVariableName: string
) => {
  return state.constraints.map(c => ({
    ...c,
    dimensions: c.dimensions.map(d =>
      d === oldVariableName ? newVariableName : d
    ),
  }))
}
const updateDataPointNames = (
  state: ExperimentType,
  oldVariableName: string,
  newVariableName: string
) => {
  return state.dataPoints.map(d => {
    const data = d.data.map(point =>
      point.name === oldVariableName
        ? { ...point, name: newVariableName }
        : point
    )
    return {
      ...d,
      data,
    }
  })
}

const updateDataPointNamesAndValues = (
  state: ExperimentType,
  oldVariable: ValueVariableType,
  newVariable: ValueVariableType
) => {
  return state.dataPoints.map(d => {
    const data = d.data.map(point => {
      if (point.type === 'numeric') {
        return oldVariable.name === point.name
          ? {
              ...point,
              name: newVariable.name,
              value:
                newVariable.type === 'discrete'
                  ? Math.round(Number(point.value))
                  : point.value,
            }
          : point
      }
      return point
    })
    return {
      ...d,
      data,
    }
  })
}

const removeDataPoints = (
  state: ExperimentType,
  index: number,
  oldVariables: (CategoricalVariableType | ValueVariableType)[]
) => {
  if (
    state.categoricalVariables.length === 0 &&
    state.valueVariables.length === 0
  ) {
    return []
  } else {
    return state.dataPoints.map(dp => ({
      ...dp,
      data: dp.data.filter(d => d.name !== oldVariables[index]?.name),
    }))
  }
}
