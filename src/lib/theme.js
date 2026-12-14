/**
 * The theme is a preference of the reader, not a property of the page.
 *
 * Three choices — light, dark, and "ask the system" — remembered in
 * localStorage, with the system answer re-read whenever the operating system
 * changes its mind. The stylesheet does the rest: every colour in the app is a
 * token declared once per theme, so nothing here touches a component, a rule or
 * a page. `data-theme` on the root element is the entire interface between this
 * file and the design.
 *
 * The default, when nothing is stored and the system cannot answer, is dark:
 * it is the identity the app was drawn in, and a first visit should look like
 * the product rather than like a browser default.
 */

export const THEME_KEY = 'chronocampus.theme'
export const THEMES = ['light', 'dark', 'system']

const media = () =>
  typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null

export function storedTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return THEMES.includes(v) ? v : 'system'
  } catch {
    return 'system'
  }
}

export function resolveTheme(pref = storedTheme()) {
  if (pref === 'light' || pref === 'dark') return pref
  return media()?.matches ? 'light' : 'dark'
}

/** Write the resolved theme onto the root element; returns what it resolved to. */
export function applyTheme(pref = storedTheme()) {
  const resolved = resolveTheme(pref)
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = resolved
  return resolved
}
