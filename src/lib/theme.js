import { argbFromHex, themeFromSourceColor, applyTheme } from '@material/material-color-utilities';

const mq = matchMedia('(prefers-color-scheme: dark)');

export function applyAppTheme({ seed = '#4355B9', mode = 'system' } = {}) {
  const dark = mode === 'dark' || (mode === 'system' && mq.matches);
  applyTheme(themeFromSourceColor(argbFromHex(seed)), { target: document.documentElement, dark });
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
export const onSystemTheme = (fn) => mq.addEventListener('change', fn);
