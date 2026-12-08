export const BLUE_THEME = {
  bg: '#050B1A',
  primary: '#2F80FF',
  highlight: '#4FC3FF',
  text: '#EAF4FF',
  textMuted: 'rgba(234, 244, 255, 0.65)',
  glass: 'rgba(13, 27, 58, 0.58)',
  glassBorder: 'rgba(79, 195, 255, 0.24)',
} as const;

export const QUICK_EASE = [0.16, 1, 0.3, 1] as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
