/**
 * saldoSemanalApi.js
 * Operaciones sobre los cierres de caja (/RC_SaldoSemanal/): crear cierre, marcar reembolso
 * y descargar el reporte Excel generado por el backend.
 */

import { fetchAuth, extraerMensajeError } from './fetchAuth';

const API_URL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const ESTADOS_RUTA_NO_DISPONIBLE = [404, 405];

const enviarJson = (url, metodo, cuerpo) =>
  fetchAuth(url, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });

// ============================================================================
// CIERRE Y REEMBOLSO
// ============================================================================

/**
 * Crea el cierre atómico en /RC_SaldoSemanal/ y devuelve el saldo generado.
 * Reintenta con los requerimientos como texto separado por comas y, si la ruta principal
 * no existe, con /RC_SaldoSemanal/cerrar-caja/ (mismo comportamiento que Cierre de Caja).
 */
export const crearCierreSaldoSemanal = async (payload) => {
  const urlPrincipal = `${API_URL}/RC_SaldoSemanal/?format=json`;
  let res = await enviarJson(urlPrincipal, 'POST', payload);

  if (!res.ok) {
    const resAlternativa = await enviarJson(urlPrincipal, 'POST', {
      ...payload,
      requerimientos: payload.requerimientos.join(','),
    });

    if (resAlternativa.ok) {
      res = resAlternativa;
    } else if (
      ESTADOS_RUTA_NO_DISPONIBLE.includes(res.status) ||
      ESTADOS_RUTA_NO_DISPONIBLE.includes(resAlternativa.status)
    ) {
      const resRespaldo = await enviarJson(`${API_URL}/RC_SaldoSemanal/cerrar-caja/?format=json`, 'POST', payload);
      if (resRespaldo.ok) res = resRespaldo;
    }
  }

  if (!res.ok) {
    throw new Error(await extraerMensajeError(res));
  }
  return res.json();
};

/**
 * Marca (o desmarca) un cierre como reembolsado.
 */
export const marcarSaldoReembolsado = async (idSaldo, reembolsado = true) => {
  const res = await enviarJson(`${API_URL}/RC_SaldoSemanal/${idSaldo}/?format=json`, 'PATCH', { reembolsado });
  if (!res.ok) {
    throw new Error(await extraerMensajeError(res));
  }
  return res.json();
};

// ============================================================================
// REPORTE EXCEL
// ============================================================================

const construirUrlsExcel = (saldo) => {
  const urls = [];
  const codigo = saldo.codigo_cierre ? encodeURIComponent(String(saldo.codigo_cierre).trim()) : '';

  if (saldo.url) urls.push(`${saldo.url.replace(/\/$/, '')}/exportar_excel/`);
  if (saldo.id) urls.push(`${API_URL}/api/cajachica/RC_SaldoSemanal/${saldo.id}/exportar_excel/`);
  if (codigo) urls.push(`${API_URL}/api/cajachica/RC_SaldoSemanal/exportar_excel/?codigo_cierre=${codigo}`);
  if (saldo.id) urls.push(`${API_URL}/RC_SaldoSemanal/${saldo.id}/exportar_excel/`);
  if (codigo) urls.push(`${API_URL}/RC_SaldoSemanal/exportar_excel/?codigo_cierre=${codigo}`);

  return urls;
};

const extraerNombreArchivo = (respuesta, nombrePorDefecto) => {
  const disposicion = respuesta.headers.get('content-disposition');
  const coincidencia = disposicion?.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
  return coincidencia?.[1] ? coincidencia[1].replace(/['"]/g, '').trim() : nombrePorDefecto;
};

const guardarBlobComoArchivo = (blob, nombreArchivo) => {
  const urlBlob = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = urlBlob;
  enlace.download = nombreArchivo;
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  URL.revokeObjectURL(urlBlob);
};

/**
 * Descarga el Excel oficial (.xlsx) del cierre desde el backend y devuelve el nombre del archivo.
 */
export const descargarExcelSaldoSemanal = async (saldo) => {
  let ultimaRespuesta = null;

  for (const ruta of construirUrlsExcel(saldo)) {
    try {
      const res = await fetchAuth(ruta, {
        headers: {
          Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/octet-stream, */*',
        },
      });
      if (res.ok) {
        const nombreArchivo = extraerNombreArchivo(
          res,
          `Reporte de Gastos de Caja Chica - ${saldo.codigo_cierre || saldo.id}.xlsx`
        );
        guardarBlobComoArchivo(await res.blob(), nombreArchivo);
        return nombreArchivo;
      }
      ultimaRespuesta = res;
    } catch (err) {
      console.warn(`[SaldoSemanal] Intento fallido de exportación en ${ruta}:`, err);
    }
  }

  throw new Error(
    ultimaRespuesta
      ? await extraerMensajeError(ultimaRespuesta)
      : 'No se pudo conectar con el servidor para exportar el archivo Excel.'
  );
};
