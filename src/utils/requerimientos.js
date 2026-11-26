/**
 * requerimientos.js
 * Funciones auxiliares compartidas para mostrar, buscar y preparar requerimientos de Caja Chica
 * (vistas de Aprobaciones y Gastos Motorizados).
 */

import { fetchAuth } from './fetchAuth';

const API_URL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

// ============================================================================
// FORMATEO DE NOMBRES, FECHAS Y TOOLTIPS
// ============================================================================

/**
 * Obtiene el nombre completo del solicitante a partir del objeto o cadena del backend.
 */
export const obtenerNombreSolicitante = (usuario) => {
  if (!usuario) return '—';
  if (typeof usuario === 'object') {
    return usuario.full_name || `${usuario.first_name || ''} ${usuario.last_name || ''}`.trim() || usuario.username || '—';
  }
  if (typeof usuario === 'string') {
    return usuario.startsWith('http') ? 'Usuario' : usuario;
  }
  return '—';
};

/**
 * Obtiene el nombre del jefe que aprobó la rendición.
 */
export const obtenerNombreAprobador = (req, usuarios = []) => {
  if (!req) return 'Jefatura';
  if (req.aprobado_por_nombre) return req.aprobado_por_nombre;
  const ap = req.aprobado_por;
  if (!ap) return 'Jefatura';
  if (typeof ap === 'object') {
    return ap.full_name || `${ap.first_name || ''} ${ap.last_name || ''}`.trim() || ap.username || 'Jefatura';
  }
  if (Array.isArray(usuarios) && usuarios.length > 0) {
    const idBuscado = typeof ap === 'number' ? ap : parseInt(String(ap).replace(/\D/g, ''), 10);
    const encontrado = usuarios.find((u) => u.id === idBuscado);
    if (encontrado) {
      return (
        encontrado.full_name ||
        `${encontrado.first_name || ''} ${encontrado.last_name || ''}`.trim() ||
        encontrado.username
      );
    }
  }
  return typeof ap === 'string' && !ap.startsWith('http') ? ap : 'Jefatura';
};

/**
 * Formatea la fecha y hora de aprobación de forma concisa (DD/MM/YYYY HH:mm).
 */
export const formatearFechaAprobacion = (fecha) => {
  if (!fecha) return '';
  try {
    const d = new Date(fecha);
    if (isNaN(d.getTime())) return String(fecha);
    const pad = (n) => String(n).padStart(2, '0');
    const dia = pad(d.getDate());
    const mes = pad(d.getMonth() + 1);
    const anio = d.getFullYear();
    const horas = pad(d.getHours());
    const minutos = pad(d.getMinutes());
    return `${dia}/${mes}/${anio} ${horas}:${minutos}`;
  } catch {
    return String(fecha);
  }
};

/**
 * Obtiene el nombre del revisor que revisó la rendición.
 */
export const obtenerNombreRevisor = (req, usuarios = []) => {
  if (!req) return 'Gerencia';
  if (req.revisado_por_nombre) return req.revisado_por_nombre;
  const rev = req.revisado_por;
  if (!rev) return 'Gerencia';
  if (typeof rev === 'object') {
    return rev.full_name || `${rev.first_name || ''} ${rev.last_name || ''}`.trim() || rev.username || 'Gerencia';
  }
  if (Array.isArray(usuarios) && usuarios.length > 0) {
    const idBuscado = typeof rev === 'number' ? rev : parseInt(String(rev).replace(/\D/g, ''), 10);
    const encontrado = usuarios.find((u) => u.id === idBuscado);
    if (encontrado) {
      return (
        encontrado.full_name ||
        `${encontrado.first_name || ''} ${encontrado.last_name || ''}`.trim() ||
        encontrado.username
      );
    }
  }
  return typeof rev === 'string' && !rev.startsWith('http') ? rev : 'Gerencia';
};

/**
 * Genera el tooltip oficial de revisión gerencial:
 * "Revisado por [nombre del revisor] - [fecha de revision]"
 */
export const obtenerTooltipRevision = (req, usuarios = []) => {
  const estaRevisadoReq = Boolean(req?.revisado || req?.revision);
  if (!estaRevisadoReq) {
    return 'Pendiente de revisión gerencial';
  }
  const nombreRev = obtenerNombreRevisor(req, usuarios);
  const fechaStr = formatearFechaAprobacion(req.fecha_revision);
  return fechaStr
    ? `Revisado por ${nombreRev} - ${fechaStr}`
    : `Revisado por ${nombreRev}`;
};

/**
 * Genera el tooltip oficial de aprobación:
 * "Aprobado por [nombre del jefe que aprobo] - [fecha de aprobacion]"
 */
export const obtenerTooltipAprobacion = (req, usuarios = []) => {
  if (!req?.aprobado) {
    return 'Requerimiento pendiente de aprobación. Clic para aprobar';
  }
  const nombreJefe = obtenerNombreAprobador(req, usuarios);
  const fechaStr = formatearFechaAprobacion(req.fecha_aprobacion);
  return fechaStr
    ? `Aprobado por ${nombreJefe} - ${fechaStr}`
    : `Aprobado por ${nombreJefe}`;
};

/**
 * Extrae la información del subgasto principal (primer registro de detalle) de un requerimiento
 * para que el auditor pueda conocer preliminarmente de qué trata el gasto antes de entrar al detalle.
 */
export const obtenerPrimerSubgasto = (req) => {
  if (!req) return null;
  const detalles = req.detalle || req.detalles || [];
  if (!Array.isArray(detalles) || detalles.length === 0) return null;

  const primer = detalles[0];
  if (!primer) return null;

  let nombreSubgasto = '';
  if (typeof primer.subgasto_id === 'object' && primer.subgasto_id) {
    nombreSubgasto = primer.subgasto_id.nombre || primer.subgasto_id.subgasto_nombre || '';
  } else if (typeof primer.subgasto_nombre === 'string') {
    nombreSubgasto = primer.subgasto_nombre;
  } else if (typeof primer.subgasto === 'string') {
    nombreSubgasto = primer.subgasto;
  } else if (typeof primer.subgasto_id === 'string' && !primer.subgasto_id.startsWith('http')) {
    nombreSubgasto = primer.subgasto_id;
  }

  const cantidadOtros = detalles.length - 1;
  const descripcion = (primer.detalle || '').trim();

  return {
    nombreSubgasto: nombreSubgasto || 'Gasto registrado',
    tipoGasto: primer.subgasto_id?.tipogasto_id?.nombre || primer.tipogasto_id?.nombre || null,
    descripcion,
    cantidadOtros,
  };
};

// ============================================================================
// ESTADO, MONTOS Y BÚSQUEDA
// ============================================================================

/**
 * Indica si el requerimiento ya fue revisado por la Gerencia (campo revisado o su alias revision).
 */
export const estaRevisado = (req) => Boolean(req?.revisado || req?.revision);

/**
 * Indica si el requerimiento ya pertenece a un cierre semanal.
 */
export const tieneCierreAsignado = (req) => Boolean(req?.saldo_semanal_id || req?.saldo_semanal || req?.codigo_cierre);

/**
 * Devuelve la lista de comprobantes (detalle) del requerimiento.
 */
export const obtenerDetallesRequerimiento = (req) => {
  const detalles = req?.detalle || req?.detalles || [];
  return Array.isArray(detalles) ? detalles : [];
};

/**
 * Monto rendido del requerimiento: total gastado o, en su defecto, el monto solicitado.
 */
export const obtenerMontoRendido = (req) => {
  const monto = parseFloat(req?.total_gastado || req?.monto_solicitado || 0);
  return isNaN(monto) ? 0 : monto;
};

/**
 * Suma el monto rendido de una lista de requerimientos.
 */
export const sumarMontoRendido = (requerimientos) =>
  requerimientos.reduce((acumulado, req) => acumulado + obtenerMontoRendido(req), 0);

/**
 * Lista única de números de factura del requerimiento, separada por comas.
 */
export const obtenerFacturasTexto = (req) => {
  const valoresVacios = ['-', '—', 'null', 'undefined'];
  const facturas = obtenerDetallesRequerimiento(req)
    .map((d) => (d.nro_factura ? String(d.nro_factura).trim() : ''))
    .filter((f) => f && !valoresVacios.includes(f.toLowerCase()));
  return Array.from(new Set(facturas)).join(', ');
};

/**
 * Evalúa si el requerimiento coincide con el texto buscado
 * (ID, solicitante, observación, área, factura, RUC, placa o subgasto).
 */
export const coincideBusquedaRequerimiento = (req, busqueda) => {
  const query = (busqueda || '').toLowerCase().trim();
  if (!query) return true;

  const querySinHash = query.replace(/^#/, '');
  const idTexto = String(req.id || '').toLowerCase();
  const solicitanteTexto = obtenerNombreSolicitante(req.usuario_id).toLowerCase();
  const obsTexto = (req.obs || '').toLowerCase();
  const areaTexto = String(req.area_id || '').toLowerCase();
  const detallesTexto = obtenerDetallesRequerimiento(req)
    .map((d) => `${d.detalle || ''} ${d.nro_factura || ''} ${d.nro_ruc || ''} ${d.placa_nombre || d.placa || ''} ${d.subgasto_id?.nombre || ''}`)
    .join(' ')
    .toLowerCase();

  return (
    idTexto.includes(querySinHash) ||
    solicitanteTexto.includes(query) ||
    obsTexto.includes(query) ||
    areaTexto.includes(query) ||
    detallesTexto.includes(query)
  );
};

/**
 * Extrae un ID numérico desde un número, texto numérico, URL de DRF (/recurso/15/) u objeto con id/url.
 */
export const extraerIdNumerico = (valor) => {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'number') return Number.isInteger(valor) && valor > 0 ? valor : null;
  if (typeof valor === 'object') return extraerIdNumerico(valor.id ?? valor.url);

  const texto = String(valor).trim();
  if (/^\d+$/.test(texto)) return parseInt(texto, 10);
  const coincidencia = texto.match(/\/(\d+)\/?(?:\?.*)?$/);
  return coincidencia ? parseInt(coincidencia[1], 10) : null;
};

// ============================================================================
// PREPARACIÓN PARA EDICIÓN
// ============================================================================

const tieneDetallesCompletos = (req) => {
  const detalles = req?.detalle || req?.detalles;
  return Array.isArray(detalles) && detalles.length > 0 && typeof detalles[0] === 'object';
};

/**
 * Devuelve el requerimiento con sus comprobantes completos para abrirlo en el formulario de edición.
 * Si en memoria solo trae IDs o URLs, consulta el requerimiento y, como respaldo, RC_Detalle.
 */
export const obtenerRequerimientoConDetalles = async (req) => {
  if (!req || tieneDetallesCompletos(req)) return req;

  try {
    const resReq = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${req.id}/?format=json`);
    if (resReq.ok) {
      const dataReq = await resReq.json();
      if (tieneDetallesCompletos(dataReq)) return dataReq;
    }

    const resDet = await fetchAuth(`${API_URL}/RC_Detalle/?requerimiento_id=${req.id}&format=json`);
    if (resDet.ok) {
      const dataDet = await resDet.json();
      const listaDet = dataDet.results ?? (Array.isArray(dataDet) ? dataDet : []);
      return { ...req, detalle: listaDet, detalles: listaDet };
    }
  } catch (err) {
    console.error(`[Requerimientos] Error al obtener detalles del requerimiento #${req.id} para edición:`, err);
  }

  return req;
};
