/**
 * Runs in <head> before the first paint, so a day-lit page never flashes the
 * night hall while React loads. Kept tiny and dependency-free on purpose: it is
 * inlined as a string. ThemeSwitch (components/dashboard/theme-switch.tsx)
 * writes the same key and applies the same rule after hydration.
 *
 *   fleet-theme = "day" | "night" | (absent: follow the device)
 */
export const THEME_KEY = 'fleet-theme'

export const THEME_SCRIPT = `(function(){try{
var p=localStorage.getItem('${THEME_KEY}');
if(p!=='day'&&p!=='night')p='auto';
var d=p==='day'||(p==='auto'&&matchMedia('(prefers-color-scheme: light)').matches);
var e=document.documentElement;
e.dataset.theme=d?'day':'night';e.dataset.themePref=p;e.classList.toggle('dark',!d);
}catch(_){}})()`
