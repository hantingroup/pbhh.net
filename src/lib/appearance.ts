export const THEME_STORAGE_KEY = 'theme'
export const LOCALE_STORAGE_KEY = 'locale'

export const LOCALES = ['zh-CN', 'en-US'] as const

export type ThemeMode = 'light' | 'dark' | 'system'
export type LocaleCode = typeof LOCALES[number]

export function isLocaleCode(value: string | null): value is LocaleCode {
  return !!value && LOCALES.includes(value as LocaleCode)
}

export function getInitialTheme(): ThemeMode {
  const stored = localStorage.getItem(THEME_STORAGE_KEY)
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
}

const FAVICON_LIGHT = '/favicon.svg'
const FAVICON_DARK = '/favicon-dark.svg'

const systemDark = window.matchMedia('(prefers-color-scheme: dark)')

let currentMode: ThemeMode = 'system'

// The two favicons are fixed-colour files rather than one file with a
// prefers-color-scheme rule, so the swap has to happen here. Following the
// rendered theme rather than the system one is what makes it agree with the
// page when 'light' or 'dark' is pinned against the system.
function applyFavicon(dark: boolean) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]')
  if (link)
    link.href = dark ? FAVICON_DARK : FAVICON_LIGHT
}

export function applyTheme(mode: ThemeMode) {
  currentMode = mode
  const dark = mode === 'dark' || (mode === 'system' && systemDark.matches)
  document.documentElement.classList.toggle('dark', dark)
  applyFavicon(dark)
}

// 'system' used to be sampled once and never revisited, so changing the OS theme
// with the page open did nothing until a reload.
systemDark.addEventListener('change', () => applyTheme(currentMode))

export function getInitialLocale(): LocaleCode {
  const stored = localStorage.getItem(LOCALE_STORAGE_KEY)
  if (isLocaleCode(stored))
    return stored

  const browserLocale = navigator.language
  if (isLocaleCode(browserLocale))
    return browserLocale

  return browserLocale.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US'
}
