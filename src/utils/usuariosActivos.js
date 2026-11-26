/**
 * usuariosActivos.js
 * Acceso centralizado al catálogo de usuarios activos (memoria → localStorage → API),
 * para no repetir la consulta pesada de /users/ en cada vista.
 */

import { fetchAuth, extraerMensajeError } from './fetchAuth';
import { CLAVES_CATALOGO, leerDeCache, guardarEnCache } from './catalogoCache';

const API_URL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const VIGENCIA_MEMORIA_MS = 10 * 60 * 1000;

let memoria = { lista: null, leidoEn: 0 };

const guardarEnMemoria = (lista) => {
  memoria = { lista, leidoEn: Date.now() };
};

/**
 * Lee el catálogo de usuarios activos sin consultar al servidor (memoria o caché local).
 * Devuelve un arreglo vacío si aún no se ha cargado.
 */
export const leerUsuariosActivos = () => {
  const memoriaVigente = memoria.lista && Date.now() - memoria.leidoEn < VIGENCIA_MEMORIA_MS;
  if (memoriaVigente) return memoria.lista;

  const enCache = leerDeCache(CLAVES_CATALOGO.usuarios);
  if (enCache && enCache.length > 0) {
    guardarEnMemoria(enCache);
    return enCache;
  }
  return [];
};

/**
 * Obtiene el catálogo de usuarios activos; solo consulta /users/ si no está en memoria ni en caché.
 */
export const obtenerUsuariosActivos = async () => {
  const locales = leerUsuariosActivos();
  if (locales.length > 0) return locales;

  const res = await fetchAuth(`${API_URL}/users/?format=json&is_active=true&top=1000`);
  if (!res.ok) {
    throw new Error(await extraerMensajeError(res));
  }

  const json = await res.json();
  const lista = json.results ?? (Array.isArray(json) ? json : []);
  guardarEnCache(CLAVES_CATALOGO.usuarios, lista);
  guardarEnMemoria(lista);
  return lista;
};
