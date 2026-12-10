import { ReactNode, useState } from 'react'
import {
  Area,
  Scatter,
  XAxis,
  YAxis,
  ComposedChart,
  Line,
  ReferenceLine,
  ZIndexLayer,
  DefaultZIndexes,
} from 'recharts'
import { alpha, darken } from '@mui/material/styles'
import {
  type DataEntry,
  type ParetoPlot,
} from '@boostv/process-optimizer-frontend-core'
import useStyles from './pareto-front-plot.style'
import {
  defaultObjectives,
  isParetoOptimal,
  objectiveLegendName,
  toDisplayFront,
  type ObjectiveDisplay,
} from './objectives'
import { makePointLabel } from './point-label'
import { QualityUncertaintyBand } from './overlays/uncertainty-band'
import { HoverOverlay } from './hover-overlay'
import { axisTicks, dataAxisDomain } from '../axis-domain'
import { useElementSize } from '../use-element-size'
import { usePlotColors } from '../colors'

type Props = {
  indexOfSelected: number
  plot: ParetoPlot
  // Override the default chart box (600x840). Useful for embedding the plot at
  // a smaller size, e.g. in the help dialog.
  width?: number | string
  maxWidth?: number | string
  height?: number | string
  altText?: string
  dataPoints: DataEntry[]
  onSelectIndex?: (index: number) => void
  onResetToDefault?: () => void
  renderControls?: (api: {
    onToggleFitToFront: () => void
    onResetToDefault: () => void
  }) => ReactNode
  // Show a 95% confidence ellipse for the hovered front point. Defaults to
  // false so consumers opt in explicitly.
  showHoverEllipse?: boolean
  // Hide the side legend / selected-point panel (e.g. for compact thumbnails
  // where the legend would be redundant). Defaults to false.
  hideLegend?: boolean
  styles?: {
    legendBorderColor?: string
  }
  // Name and direction of the two objectives: [x axis, y axis]. Defaults to
  // Quality (maximized) against Cost (minimized).
  objectives?: [ObjectiveDisplay, ObjectiveDisplay]
}

export default function ParetoFrontPlot({
  indexOfSelected,
  plot,
  width,
  maxWidth,
  height,
  dataPoints,
  onSelectIndex,
  onResetToDefault,
  renderControls,
  showHoverEllipse = false,
  hideLegend = false,
  styles,
  objectives = defaultObjectives,
}: Props) {
  const { classes } = useStyles()
  const plotColors = usePlotColors()
  const [fitToFront, setFitToFront] = useState(false)

  // Size the chart explicitly from the measured chart area instead of using
  // Recharts' ResponsiveContainer (which logs "width(-1) and height(-1)" while
  // the surrounding app's layout settles). See useElementSize.
  const [chartAreaRef, chartSize] = useElementSize<HTMLDivElement>()

  // Transform DataEntry[] to {x, y, id}[] format
  const dataPointsMapped: { x: number; y: number; id: number }[] =
    dataPoints.map(entry => {
      const qualityPoint = entry.data.find(
        d => d.type === 'score' && d.name === 'quality'
      )
      const costPoint = entry.data.find(
        d => d.type === 'score' && d.name === 'cost'
      )
      return {
        x: Number(qualityPoint?.value ?? 0),
        y: Number(costPoint?.value ?? 0),
        id: entry.meta.id,
      }
    })

  // Split observed points by Pareto-optimality, following each objective's
  // direction. Optimal points render filled in brand color; dominated points
  // stay muted gray.
  const isObservedParetoOptimal = (p: { x: number; y: number }) =>
    isParetoOptimal(p, dataPointsMapped, objectives)
  const observedParetoOptimal = dataPointsMapped.filter(isObservedParetoOptimal)
  const observedDominated = dataPointsMapped.filter(
    p => !isObservedParetoOptimal(p)
  )

  // A maximized objective is sent to the backend negated (it minimizes) and is
  // echoed back in those units; a minimized one is sent as-is. Convert the
  // front to display units once — everything below works in display units.
  const displayFront = toDisplayFront(plot.front_y_data, objectives)
  const chartData = displayFront.map((yPair, i) => ({
    x: yPair[0],
    y: yPair[1],
    uncertaintyY: [
      yPair[1] - Number(plot.obj2_error[i] || 0),
      yPair[1] + Number(plot.obj2_error[i] || 0),
    ],
  }))

  const displaySelected = displayFront[indexOfSelected]
  const selected = [displaySelected?.[0], displaySelected?.[1]]

  const variablesAtSelected = plot.front_x_data[indexOfSelected]
  const isBest = indexOfSelected === plot.best_idx
  const selectedLabel = isBest
    ? 'Target — default point'
    : 'Target — selected point'

  // Get variable names from dataPoints (excluding scores)
  const variableNames =
    dataPoints[0]?.data.filter(d => d.type !== 'score').map(d => d.name) ?? []

  // Observed points with their input settings (aligned to variableNames), for
  // the hover pop-up shown when the pointer enters a numbered "#id" rectangle.
  // x is observed quality in display units (already positive — unlike the
  // model front, observed scores are stored as shown), y is observed cost.
  const observedPoints = dataPointsMapped.map((p, i) => ({
    id: p.id,
    x: p.x,
    y: p.y,
    settings:
      dataPoints[i]?.data.filter(d => d.type !== 'score').map(d => d.value) ??
      [],
  }))

  // Create separate datasets for X uncertainty bounds
  const xLowerBoundData = displayFront.map((yPair, i) => ({
    x: yPair[0] - (plot.obj1_error[i] ?? 0),
    y: yPair[1],
  }))

  const xUpperBoundData = displayFront.map((yPair, i) => ({
    x: yPair[0] + (plot.obj1_error[i] ?? 0),
    y: yPair[1],
  }))

  // Band overlays always render now, so their bounds always inform the domain.
  const bandX = [
    ...xLowerBoundData.map(d => d.x),
    ...xUpperBoundData.map(d => d.x),
  ]
  const bandY = [
    ...xLowerBoundData.map(d => d.y),
    ...xUpperBoundData.map(d => d.y),
  ]
  const allXValues = [
    ...bandX,
    ...chartData.map(d => d.x),
    ...dataPointsMapped.map(d => d.x),
  ].filter((v): v is number => typeof v === 'number')
  const allYValues = [
    ...bandY,
    ...chartData.map(d => d.y),
    ...chartData.flatMap(d => d.uncertaintyY), // Include uncertainty bounds
    ...dataPointsMapped.map(d => d.y),
  ].filter((v): v is number => typeof v === 'number')

  // fitToFront fits the chart tightly to the front line itself, excluding
  // the uncertainty bands. The bands still render but may extend past the
  // axes — that's the trade-off for a readable front.
  const frontXValues = chartData
    .map(d => d.x)
    .filter((v): v is number => typeof v === 'number')
  const frontYValues = chartData.map(d => d.y)

  const xValues = fitToFront ? frontXValues : allXValues
  const yValues = fitToFront ? frontYValues : allYValues

  // Both axes follow the data (front, data points and, unless fitToFront, the
  // uncertainty bands) with a little padding — no 0 floor: a score can be
  // maximized or minimized on any scale, and a band dipping below 0 is shown
  // as the model's uncertainty rather than clipped.
  const xDomain = dataAxisDomain(xValues) ?? [0, 1]
  const yDomain = dataAxisDomain(yValues) ?? [0, 1]
  const [xDomainMin, xDomainMax] = xDomain
  const [yDomainMin, yDomainMax] = yDomain
  // Recharts spaces ticks oddly inside a fixed domain (e.g. 0.25, 0.85, 1.45),
  // so pass round ones.
  const xTicks = axisTicks([xDomainMin, xDomainMax])
  const yTicks = axisTicks([yDomainMin, yDomainMax])

  // Format axis values to 2 decimal places
  const formatTick = (value: number) => value.toFixed(2)

  return (
    <div
      className={classes.container}
      data-testid="pareto-front-plot"
      style={{
        position: 'relative',
        ...(width !== undefined ? { width } : {}),
        ...(maxWidth !== undefined ? { maxWidth } : {}),
        ...(height !== undefined ? { height } : {}),
      }}
    >
      <div
        ref={chartAreaRef}
        style={{ flexGrow: 1, flexBasis: 0, minWidth: 0, height: '100%' }}
      >
        {chartSize.width > 0 && chartSize.height > 0 && (
          <ComposedChart
            width={chartSize.width}
            height={chartSize.height}
            data={chartData}
            margin={{ top: 32, right: 16, bottom: 10, left: 4 }}
          >
            <XAxis
              type="number"
              dataKey="x"
              tick={{ fontSize: 12 }}
              domain={xDomain}
              ticks={xTicks}
              interval={0}
              // Keep the computed domain; with fitToFront the bands may run
              // past it and are clipped.
              allowDataOverflow={true}
              tickFormatter={formatTick}
              label={{
                value: objectives[0].label,
                position: 'insideBottom',
                offset: -5,
              }}
            />
            <YAxis
              type="number"
              domain={yDomain}
              ticks={yTicks}
              interval={0}
              // See the x-axis.
              allowDataOverflow={true}
              tick={{ fontSize: 12 }}
              tickFormatter={formatTick}
              label={{
                value: objectives[1].label,
                angle: -90,
                position: 'insideLeft',
              }}
            />
            {/* Quality uncertainty band — always shown. Rendered directly (Recharts
                <Customized> is deprecated) on a layer just below Areas, so it
                stays under the cost band, the front line and the points. */}
            <ZIndexLayer zIndex={DefaultZIndexes.area - 1}>
              <QualityUncertaintyBand
                xLowerBoundData={xLowerBoundData}
                xUpperBoundData={xUpperBoundData}
              />
            </ZIndexLayer>
            {/* Cost band is painted on top of the quality band, so it must be
                translucent or it hides the quality band wherever cost is wider
                (which swaps along the front — z-order alone can't fix it). Its
                translucency now comes from the theme color's alpha channel
                (pareto.costBand) — keep an alpha there. A deeper-sand stroke
                forced to full alpha keeps the band's edge crisp despite the
                soft fill. */}
            <Area
              type="monotone"
              dataKey="uncertaintyY"
              fill={plotColors.pareto.costBand}
              stroke={alpha(darken(plotColors.pareto.costBand, 0.25), 1)}
              strokeWidth={1}
              name="UncertaintyY"
              isAnimationActive={false}
              // The custom HoverOverlay is the hover indicator; disable Recharts'
              // own active dots (the range Area leaves an orange dot at each
              // bound, which gets stranded on a fast pointer exit).
              activeDot={false}
            />
            <Scatter
              name="Dominated observations"
              dataKey={'y'}
              data={observedDominated}
              fill="white"
              stroke={plotColors.pareto.dominated}
              strokeWidth={1.5}
              isAnimationActive={false}
              label={{
                position: 'top',
                content: makePointLabel(
                  {
                    fill: 'white',
                    stroke: '#bbb',
                    textFill: '#888',
                  },
                  observedDominated
                ),
              }}
            />
            <Scatter
              name="Pareto-optimal observations"
              dataKey={'y'}
              data={observedParetoOptimal}
              fill={plotColors.pareto.optimal}
              stroke={plotColors.pareto.optimal}
              isAnimationActive={false}
              label={{
                position: 'top',
                content: makePointLabel(
                  {
                    fill: plotColors.pareto.optimal,
                    stroke: plotColors.pareto.optimal,
                    textFill: 'white',
                  },
                  observedParetoOptimal
                ),
              }}
            />
            <Line
              type="linear"
              dataKey="y"
              stroke={plotColors.pareto.front}
              strokeWidth={2}
              dot={{ r: 2, stroke: 'none', fill: plotColors.pareto.front }}
              name="Pareto front"
              isAnimationActive={false}
              activeDot={false}
            ></Line>
            {/* Reference lines from the selected point to the axes. They must
                sit ABOVE every data series (uncertainty Area z=100, front Line
                z=400, observation/front dots z=600) — at the default
                ReferenceLine z-index (400) the front's points and dots paint
                over the lower part of the vertical guide, so it visually
                "stops" at the front instead of reaching the axis. A high
                zIndex keeps both guides on top and fully visible down to the
                axes, while staying below the point labels (2000) and the hover
                overlay (2100). */}
            {/* Extend the far ends well past the domain and clip to the plot
                area (ifOverflow="hidden"): the uncertainty bands are Areas with
                allowDataOverflow=false, so Recharts expands the rendered axes
                below/left of yDomain[0]/xDomain[0]. Ending the segment exactly
                at those values left the vertical guide hanging at the bottom of
                the front instead of reaching the axis. Clipping pins each guide
                to the real axis regardless of how far the band expanded it. */}
            <ReferenceLine
              segment={[
                { x: selected[0], y: selected[1] },
                {
                  x: selected[0],
                  y: yDomainMin - (yDomainMax - yDomainMin) * 10,
                },
              ]}
              ifOverflow="hidden"
              stroke={plotColors.pareto.guide}
              strokeWidth={1}
              strokeDasharray="3 3"
              zIndex={1300}
            />
            <ReferenceLine
              segment={[
                { x: selected[0], y: selected[1] },
                {
                  x: xDomainMin - (xDomainMax - xDomainMin) * 10,
                  y: selected[1],
                },
              ]}
              ifOverflow="hidden"
              stroke={plotColors.pareto.guide}
              strokeWidth={1}
              strokeDasharray="3 3"
              zIndex={1300}
            />
            <Scatter
              name="Selected"
              dataKey={'y'}
              data={[{ x: selected[0], y: selected[1] }]}
              fill={plotColors.selectedPoint}
              isAnimationActive={false}
            />
            {/*
            Render the hover overlay on a high zIndex layer so its transparent
            interaction rect sits ON TOP of the data series. Content outside a
            layer renders at z≈0 — behind the uncertainty Area (z 100), Line (400) and
            its dots/Scatter (600) — so those painted series swallowed pointer
            events and hover only activated in the empty space above the front.
            The layer is also ABOVE the point-indicator labels (Recharts label
            layer, z 2000) so the hover tooltip box paints on top of the "#id"
            indicators instead of being hidden behind them. See Recharts
            DefaultZIndexes.
          */}
            <ZIndexLayer zIndex={2100}>
              <HoverOverlay
                onSelectIndex={onSelectIndex}
                frontYData={displayFront}
                objectiveLabels={[objectives[0].label, objectives[1].label]}
                frontXData={plot.front_x_data}
                variableNames={variableNames}
                showHoverEllipse={showHoverEllipse}
                obj1Error={plot.obj1_error}
                obj2Error={plot.obj2_error}
                observedPoints={observedPoints}
              />
            </ZIndexLayer>
          </ComposedChart>
        )}
      </div>
      {!hideLegend && (
        <div className={classes.tooltipContainer}>
          <div
            className={classes.tooltip}
            style={
              styles?.legendBorderColor
                ? { borderColor: styles.legendBorderColor }
                : undefined
            }
          >
            {selected[0] !== undefined && selected[1] !== undefined ? (
              <>
                <div>
                  <strong>{selectedLabel}</strong>
                </div>
                <div className={classes.selectedPointVariable}>
                  {`${objectives[0].label} ≈ ${selected[0]?.toFixed(2) ?? '?'}, ${objectives[1].label} ≈ ${
                    selected[1]?.toFixed(2) ?? '?'
                  }`}
                </div>
                {variablesAtSelected?.map((v, i) => (
                  <div key={i} className={classes.selectedPointVariable}>
                    {variableNames[i]
                      ? `${variableNames[i]}: ${typeof v === 'number' ? v.toFixed(4) : v}`
                      : `Variable ${i + 1}: ${typeof v === 'number' ? v.toFixed(4) : v}`}
                  </div>
                ))}
              </>
            ) : (
              <div>No selected point found</div>
            )}

            <div className={classes.divider} />

            <div className={classes.legendItem}>
              <div
                className={classes.legendColorCircle}
                style={{ background: plotColors.selectedPoint }}
              />
              <span>Selected point</span>
            </div>
            <div className={classes.legendItem}>
              <div
                className={classes.legendColorCircle}
                style={{ background: plotColors.pareto.optimal }}
              />
              <span>Pareto-optimal observation</span>
            </div>
            <div className={classes.legendItem}>
              <div
                className={classes.legendColorCircle}
                style={{
                  background: 'white',
                  border: `1.5px solid ${plotColors.pareto.dominated}`,
                  boxSizing: 'border-box',
                }}
              />
              <span>Dominated observation</span>
            </div>
            <div className={classes.legendItem}>
              <div
                className={classes.legendColorLine}
                style={{ background: plotColors.pareto.front }}
              />
              <span>Pareto front</span>
            </div>
            <div className={classes.legendItem}>
              <div
                className={classes.legendColor}
                style={{ background: plotColors.pareto.costBand }}
              />
              <span>Uncertainty ({objectiveLegendName(objectives[1], 1)})</span>
            </div>
            <div className={classes.legendItem}>
              <div
                className={classes.legendColor}
                style={{ background: plotColors.pareto.qualityBand }}
              />
              <span>Uncertainty ({objectiveLegendName(objectives[0], 0)})</span>
            </div>
            {showHoverEllipse && (
              <div className={classes.legendItem}>
                <div
                  className={classes.legendColorCircle}
                  style={{
                    background: 'rgba(7, 122, 206, 0.08)',
                    border: '1px solid rgba(7, 122, 206, 0.5)',
                    boxSizing: 'border-box',
                  }}
                />
                <span>95% credible region (hover a point)</span>
              </div>
            )}
          </div>
          {renderControls && (
            <div className={classes.buttonColumn}>
              {renderControls({
                onToggleFitToFront: () => setFitToFront(f => !f),
                onResetToDefault: () => onResetToDefault?.(),
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
