/**
 * The greeting word for a moment on the school's own clock.
 *
 * A teacher in another zone opening the dashboard at their own midnight should
 * not be told it is morning, so every portal derives this from the same helper
 * rather than inventing its own thresholds.
 */
export const greetingWord = (now = new Date()) => {
  const hour = (now instanceof Date ? now : new Date()).getHours()
  if (hour < 12) return 'morning'
  if (hour < 17) return 'afternoon'
  return 'evening'
}
