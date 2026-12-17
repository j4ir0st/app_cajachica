/**
 * Prefijo de la app según cómo se abrió:
 * - dev.appsurgicorperu.com/app_cajachica/... (worker / IIS) → '/app_cajachica'
 * - dominio .vercel.app directo → '' (raíz)
 */
export const BASENAME =
  typeof window !== 'undefined' && window.location.pathname.startsWith('/app_cajachica')
    ? '/app_cajachica'
    : '';
