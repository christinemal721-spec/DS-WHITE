export const MIN_TEMPERATURE = 0
export const MAX_TEMPERATURE = 2

export const normalizeTemperature = (value: unknown): number | undefined =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= MIN_TEMPERATURE &&
  value <= MAX_TEMPERATURE
    ? Math.round(value * 10) / 10
    : undefined

/** An unset value leaves the provider default alone, even when the slider previews 1.0. */
export const temperatureFields = (value: unknown, thinking: boolean): { temperature?: number } => {
  const temperature = thinking ? undefined : normalizeTemperature(value)
  return temperature === undefined ? {} : { temperature }
}
