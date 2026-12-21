import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Bike,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  Eye,
  Edit2,
  X,
  FileSpreadsheet,
  Lock,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  Download
} from 'lucide-react';
import { useUserStore } from '../store/userStore';
import { fetchAuth, extraerMensajeError } from '../utils/fetchAuth';
import { obtenerTipoCaja } from '../utils/tipoCaja';
import { esArchivoPdf, resolverUrlAdjunto } from '../utils/archivoUtil';
import { puedeAccederGastosMotorizados } from '../utils/permisos';
import ModalVisorComprobante from '../components/ModalVisorComprobante';
import Toast from '../components/Toast';
import { CLAVES_CATALOGO, leerDeCache, guardarEnCache } from '../utils/catalogoCache';

const API_URL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

// ============================================================================
// FUNCIONES AUXILIARES DE FORMATEO
// ============================================================================

const formatearSoles = (valor) => {
  const num = parseFloat(valor);
  return isNaN(num) ? 'S/ 0.00' : `S/ ${num.toFixed(2)}`;
};

const formatearFechaCorta = (fechaStr) => {
  if (!fechaStr) return '—';
  const partes = String(fechaStr).split('T')[0].split('-');
  if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
  return fechaStr;
};

const formatearFechaHora = (fecha) => {
  if (!fecha) return '';
  try {
    const d = new Date(fecha);
    if (isNaN(d.getTime())) return String(fecha);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return String(fecha);
  }
};

export default function GastosMotorizados() {
  const { user } = useUserStore();
  const navigate = useNavigate();

  // Protección estricta: Solo Gerente de Operaciones y Superusuario
  useEffect(() => {
    if (user && !puedeAccederGastosMotorizados(user)) {
      navigate('/mis-solicitudes', { replace: true });
    }
  }, [user, navigate]);

  const [solicitudes, setSolicitudes] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [notificacion, setNotificacion] = useState(null);

  // Filtros
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('PENDIENTES'); // 'PENDIENTES' | 'REVISADOS'

  // Estados de acciones
  const [procesandoRevisionId, setProcesandoRevisionId] = useState(null);
  const [procesandoMasivo, setProcesandoMasivo] = useState(false);
  const [procesandoCierre, setProcesandoCierre] = useState(false);
  const [mostrarModalCierre, setMostrarModalCierre] = useState(false);
  const [observacionesCierre, setObservacionesCierre] = useState('Cierre Gastos Motorizados (Pago desde otra sede)');

  // Balance recién generado para descarga inmediata de Excel
  const [ultimoBalanceGenerado, setUltimoBalanceGenerado] = useState(null);
  const [descargandoExcel, setDescargandoExcel] = useState(false);

  // Modales de detalle y rechazo
  const [solicitudDetalle, setSolicitudDetalle] = useState(null);
  const [detallesCargadosManual, setDetallesCargadosManual] = useState(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [imagenModal, setImagenModal] = useState(null);
  const [modalRechazo, setModalRechazo] = useState(null);
  const [motivoRechazo, setMotivoRechazo] = useState('');
  const [procesandoRechazo, setProcesandoRechazo] = useState(false);

  const obtenerNombreSolicitante = useCallback((usuarioRef) => {
    if (!usuarioRef) return 'Sin Solicitante';
    if (typeof usuarioRef === 'object') {
      return (
        usuarioRef.full_name ||
        `${usuarioRef.first_name || ''} ${usuarioRef.last_name || ''}`.trim() ||
        usuarioRef.username ||
        `Usuario #${usuarioRef.id || ''}`
      );
    }
    const idBuscado = typeof usuarioRef === 'number'
      ? usuarioRef
      : parseInt(String(usuarioRef).replace(/\D/g, ''), 10);
    if (!isNaN(idBuscado) && Array.isArray(usuarios) && usuarios.length > 0) {
      const encontrado = usuarios.find((u) => Number(u.id) === idBuscado);
      if (encontrado) {
        return (
          encontrado.full_name ||
          `${encontrado.first_name || ''} ${encontrado.last_name || ''}`.trim() ||
          encontrado.username
        );
      }
    }
    return typeof usuarioRef === 'string' && !usuarioRef.startsWith('http')
      ? usuarioRef
      : `Usuario #${idBuscado || usuarioRef}`;
  }, [usuarios]);

  // ============================================================================
  // CARGA DE DATOS (PUESTO MOTORIZADOS, SIN FACTURA, EN ESTADO LQ)
  // ============================================================================

  const cargarSolicitudes = useCallback(async () => {
    setCargando(true);
    try {
      const parametros = new URLSearchParams({
        format: 'json',
        estado_requerimiento: 'LQ',
        // Solo gastos SIN FACTURA del puesto Motorizado; los facturados van a Aprobaciones.
        // puesto__in se mantiene por seguridad: si el backend aún no tiene el filtro nuevo, no trae todo.
        puesto__in: 'Motorizado,Motorizados',
        gastos_motorizados: 'true',
        top: '100',
      });

      const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/?${parametros.toString()}`);
      if (!res.ok) {
        const errorDetallado = await extraerMensajeError(res);
        throw new Error(errorDetallado);
      }

      const data = await res.json();
      const lista = data.results ?? data;
      const ordenadas = Array.isArray(lista)
        ? [...lista].sort((a, b) => Number(b.id || 0) - Number(a.id || 0))
        : [];
      setSolicitudes(ordenadas);
    } catch (err) {
      console.error('[GastosMotorizados] ❌ Error al cargar solicitudes:', err.message || err);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Cargar Gastos Motorizados',
        mensaje: err.message || 'No se pudieron obtener las rendiciones de motorizados.',
      });
    } finally {
      setCargando(false);
    }
  }, []);

  const cargarUsuarios = useCallback(async () => {
    const cache = leerDeCache(CLAVES_CATALOGO.usuarios);
    if (cache && cache.length > 0) {
      setUsuarios(cache);
      return;
    }
    try {
      const res = await fetchAuth(`${API_URL}/users/?is_active=true&top=1000&format=json`);
      if (res.ok) {
        const data = await res.json();
        const lista = data.results || data || [];
        guardarEnCache(CLAVES_CATALOGO.usuarios, lista);
        setUsuarios(lista);
      }
    } catch (e) {
      console.warn('[GastosMotorizados] No se pudo cargar catálogo de usuarios:', e);
    }
  }, []);

  useEffect(() => {
    cargarSolicitudes();
    cargarUsuarios();
  }, [cargarSolicitudes, cargarUsuarios]);

  // Cargar detalle bajo demanda al abrir modal
  useEffect(() => {
    if (!solicitudDetalle) {
      setDetallesCargadosManual(null);
      return;
    }
    const items = solicitudDetalle.detalle || solicitudDetalle.detalles;
    if (Array.isArray(items) && items.length > 0) {
      setDetallesCargadosManual(items);
      return;
    }
    const cargarDet = async () => {
      setCargandoDetalle(true);
      try {
        const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${solicitudDetalle.id}/?format=json`);
        if (res.ok) {
          const data = await res.json();
          const dets = data.detalle || data.detalles || [];
          if (dets.length > 0) {
            setDetallesCargadosManual(dets);
            return;
          }
        }
        const resDet = await fetchAuth(`${API_URL}/RC_Detalle/?requerimiento_id=${solicitudDetalle.id}&format=json`);
        if (resDet.ok) {
          const dataDet = await resDet.json();
          setDetallesCargadosManual(dataDet.results ?? (Array.isArray(dataDet) ? dataDet : []));
        } else {
          setDetallesCargadosManual([]);
        }
      } catch {
        setDetallesCargadosManual([]);
      } finally {
        setCargandoDetalle(false);
      }
    };
    cargarDet();
  }, [solicitudDetalle]);

  // ============================================================================
  // FILTRADO Y MÉTRICAS
  // ============================================================================

  const solicitudesRevisadas = useMemo(() => {
    return solicitudes.filter((r) => Boolean(r.revisado || r.revision));
  }, [solicitudes]);

  const solicitudesPendientes = useMemo(() => {
    return solicitudes.filter((r) => !(r.revisado || r.revision));
  }, [solicitudes]);

  const solicitudesFiltradas = useMemo(() => {
    return solicitudes.filter((req) => {
      const estaRevisado = Boolean(req.revisado || req.revision);
      if (filtroEstado === 'PENDIENTES' && estaRevisado) return false;
      if (filtroEstado === 'REVISADOS' && !estaRevisado) return false;

      if (busqueda.trim()) {
        const q = busqueda.toLowerCase().trim();
        const qSinHash = q.replace(/^#/, '');
        const idStr = String(req.id || '').toLowerCase();
        const solNombre = obtenerNombreSolicitante(req.usuario_id).toLowerCase();
        const obs = (req.obs || '').toLowerCase();
        return idStr.includes(qSinHash) || solNombre.includes(q) || obs.includes(q);
      }
      return true;
    });
  }, [solicitudes, filtroEstado, busqueda, obtenerNombreSolicitante]);

  const totalRevisado = useMemo(() => {
    return solicitudesRevisadas.reduce((acc, r) => acc + (parseFloat(r.total_gastado || r.monto_solicitado || 0) || 0), 0);
  }, [solicitudesRevisadas]);

  const totalPendiente = useMemo(() => {
    return solicitudesPendientes.reduce((acc, r) => acc + (parseFloat(r.total_gastado || r.monto_solicitado || 0) || 0), 0);
  }, [solicitudesPendientes]);

  // ============================================================================
  // REVISIÓN GERENCIAL, EDICIÓN Y ANULACIÓN
  // ============================================================================

  const alternarRevision = async (req) => {
    if (procesandoRevisionId) return;
    const nuevoEstado = !(req.revisado || req.revision);
    setProcesandoRevisionId(req.id);
    try {
      const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${req.id}/revisar/?format=json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revisado: nuevoEstado }),
      });

      if (!res.ok) {
        const errMsg = await extraerMensajeError(res);
        throw new Error(errMsg);
      }

      const data = await res.json();
      setSolicitudes((prev) =>
        prev.map((item) =>
          item.id === req.id
            ? {
                ...item,
                ...data,
                revisado: nuevoEstado,
                revision: nuevoEstado,
                revisado_por: nuevoEstado ? user?.id : null,
                fecha_revision: nuevoEstado ? new Date().toISOString() : null,
              }
            : item
        )
      );
    } catch (err) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Revisar',
        mensaje: err.message || 'No se pudo actualizar el estado de revisión.',
      });
    } finally {
      setProcesandoRevisionId(null);
    }
  };

  const manejarRevisionMasiva = async (nuevoEstado) => {
    const objetivo = nuevoEstado ? solicitudesPendientes : solicitudesRevisadas;
    if (objetivo.length === 0 || procesandoMasivo) return;
    setProcesandoMasivo(true);
    try {
      const ids = objetivo.map((r) => r.id);
      const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/revisar-masivo/?format=json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, revisado: nuevoEstado }),
      });

      if (!res.ok) {
        throw new Error(await extraerMensajeError(res));
      }

      const ahora = new Date().toISOString();
      const setIds = new Set(ids);
      setSolicitudes((prev) =>
        prev.map((item) =>
          setIds.has(item.id)
            ? {
                ...item,
                revisado: nuevoEstado,
                revision: nuevoEstado,
                revisado_por: nuevoEstado ? user?.id : null,
                fecha_revision: nuevoEstado ? ahora : null,
              }
            : item
        )
      );
      setNotificacion({
        tipo: 'exito',
        titulo: nuevoEstado ? 'Revisión Masiva Completada' : 'Revisión Limpiada',
        mensaje: `Se actualizaron ${ids.length} rendición(es) de motorizados.`,
      });
    } catch (err) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Error en Acción Masiva',
        mensaje: err.message || 'No se pudo completar la acción masiva.',
      });
    } finally {
      setProcesandoMasivo(false);
    }
  };

  const manejarEditarRequerimiento = async (req) => {
    const items = req.detalle || req.detalles;
    if (Array.isArray(items) && items.length > 0 && typeof items[0] === 'object') {
      navigate('/nueva-solicitud', { state: { requerimientoAEditar: req, desdeRuta: '/gastos-motorizados' } });
      return;
    }
    try {
      const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${req.id}/?format=json`);
      if (res.ok) {
        const data = await res.json();
        navigate('/nueva-solicitud', { state: { requerimientoAEditar: data, desdeRuta: '/gastos-motorizados' } });
        return;
      }
    } catch {
      // Fallback
    }
    navigate('/nueva-solicitud', { state: { requerimientoAEditar: req, desdeRuta: '/gastos-motorizados' } });
  };

  const ejecutarRechazo = async () => {
    if (!modalRechazo || procesandoRechazo) return;
    setProcesandoRechazo(true);
    try {
      const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${modalRechazo.id}/?format=json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          estado_requerimiento: 'RC',
          obs: motivoRechazo.trim() || modalRechazo.obs || 'Rechazado en auditoría de motorizados',
        }),
      });
      if (!res.ok) {
        throw new Error(await extraerMensajeError(res));
      }
      setNotificacion({
        tipo: 'advertencia',
        titulo: 'Solicitud Rechazada',
        mensaje: `El requerimiento #${modalRechazo.id} fue marcado como Rechazado (RC).`,
      });
      setModalRechazo(null);
      setMotivoRechazo('');
      await cargarSolicitudes();
    } catch (err) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Rechazar',
        mensaje: err.message || 'No se pudo rechazar el requerimiento.',
      });
    } finally {
      setProcesandoRechazo(false);
    }
  };

  // ============================================================================
  // CIERRE DE GASTOS MOTORIZADOS (MARCADO COMO REEMBOLSADO) Y EXCEL
  // ============================================================================

  const ejecutarCierreMotorizados = async () => {
    if (solicitudesRevisadas.length === 0 || procesandoCierre) return;
    setProcesandoCierre(true);
    try {
      const idsRequerimientos = solicitudesRevisadas.map((r) => r.id);
      const fechas = solicitudesRevisadas
        .map((r) => (r.fecha_solicitud ? String(r.fecha_solicitud).slice(0, 10) : null))
        .filter(Boolean)
        .sort();

      const hoy = new Date().toISOString().slice(0, 10);
      const fechaInicio = fechas[0] || hoy;
      const fechaFin = fechas[fechas.length - 1] || hoy;

      const payloadCierre = {
        fecha_inicio: fechaInicio,
        fecha_fin: fechaFin,
        saldo_inicial: totalRevisado.toFixed(2),
        total_gasto: totalRevisado.toFixed(2),
        saldo_final: '0.00',
        nuevo_ingreso: totalRevisado.toFixed(2),
        reembolsado: true,
        observaciones: observacionesCierre.trim() || 'Cierre Gastos Motorizados (Pago desde otra sede)',
        requerimientos: idsRequerimientos,
      };

      let res = await fetchAuth(`${API_URL}/RC_SaldoSemanal/?format=json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadCierre),
      });

      if (!res.ok) {
        const payloadString = { ...payloadCierre, requerimientos: idsRequerimientos.join(',') };
        const resAlt = await fetchAuth(`${API_URL}/RC_SaldoSemanal/?format=json`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payloadString),
        });
        if (resAlt.ok) {
          res = resAlt;
        }
      }

      if (!res.ok) {
        throw new Error(await extraerMensajeError(res));
      }

      let dataCierre = await res.json();

      // Asegurar que quede marcado como reembolsado=true si el POST no lo persistió directamente
      if (dataCierre?.id && !dataCierre.reembolsado) {
        try {
          const resPatch = await fetchAuth(`${API_URL}/RC_SaldoSemanal/${dataCierre.id}/?format=json`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reembolsado: true }),
          });
          if (resPatch.ok) {
            dataCierre = await resPatch.json();
          }
        } catch (e) {
          console.warn('[GastosMotorizados] No se pudo confirmar PATCH reembolsado=true:', e);
        }
      }

      setUltimoBalanceGenerado(dataCierre);
      setMostrarModalCierre(false);
      setNotificacion({
        tipo: 'exito',
        titulo: 'Cierre de Motorizados Generado',
        mensaje: `Se generó el balance ${dataCierre.codigo_cierre || `#${dataCierre.id}`} marcado como Reembolsado (${idsRequerimientos.length} gastos cerrados). Ya puede descargar el Excel.`,
      });

      await cargarSolicitudes();
    } catch (err) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Cerrar Gastos',
        mensaje: err.message || 'No se pudo generar el cierre de gastos motorizados.',
      });
    } finally {
      setProcesandoCierre(false);
    }
  };

  const manejarDescargarExcelBalance = async (balance = ultimoBalanceGenerado) => {
    if (!balance || descargandoExcel) return;
    setDescargandoExcel(true);
    try {
      const urlsCandidatas = [];
      if (balance.url) {
        urlsCandidatas.push(`${balance.url.replace(/\/$/, '')}/exportar_excel_motorizado/`);
      }
      if (balance.id) {
        urlsCandidatas.push(`${API_URL}/RC_SaldoSemanal/${balance.id}/exportar_excel_motorizado/`);
        urlsCandidatas.push(`${API_URL}/api/cajachica/RC_SaldoSemanal/${balance.id}/exportar_excel_motorizado/`);
      }

      let respuesta = null;
      for (const ruta of urlsCandidatas) {
        try {
          const res = await fetchAuth(ruta, {
            headers: {
              Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/octet-stream, */*',
            },
          });
          if (res.ok) {
            respuesta = res;
            break;
          }
        } catch {
          // Intentar siguiente ruta
        }
      }

      if (!respuesta) {
        throw new Error('No se pudo descargar el Excel del balance generado.');
      }

      const blob = await respuesta.blob();
      let nombreArchivo = `Gastos_Motorizados_${balance.codigo_cierre || balance.id}.xlsx`;
      const disposicion = respuesta.headers.get('content-disposition');
      if (disposicion) {
        const match = disposicion.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
        if (match && match[1]) {
          nombreArchivo = match[1].replace(/['"]/g, '').trim();
        }
      }

      const urlBlob = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = urlBlob;
      enlace.download = nombreArchivo;
      document.body.appendChild(enlace);
      enlace.click();
      document.body.removeChild(enlace);
      URL.revokeObjectURL(urlBlob);

      setNotificacion({
        tipo: 'exito',
        titulo: 'Excel Descargado',
        mensaje: `Se descargó el archivo "${nombreArchivo}".`,
      });
    } catch (err) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Exportar Excel',
        mensaje: err.message || 'No se pudo generar el archivo Excel.',
      });
    } finally {
      setDescargandoExcel(false);
    }
  };

  // ============================================================================
  // RENDERIZADO
  // ============================================================================

  return (
    <div className="h-[calc(100vh-5.5rem)] md:h-[calc(100vh-6rem)] flex flex-col pt-3 pb-3 px-4 md:px-8 space-y-2.5 animate-fade-in font-outfit w-full overflow-hidden relative">
      {notificacion && (
        <Toast
          tipo={notificacion.tipo}
          titulo={notificacion.titulo}
          mensaje={notificacion.mensaje}
          alCerrar={() => setNotificacion(null)}
        />
      )}

      {/* Encabezado Principal */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
        <div>
          <h1 className="text-xl font-black text-brand-dark tracking-tight p-0 m-0 flex items-center gap-2">
            <Bike size={22} className="text-brand-primary" />
            <span>Gastos Motorizados</span>
          </h1>
          <p className="text-xs text-gray-400 mt-0.5 p-0 m-0">
            Revisión exclusiva de rendiciones sin factura del personal Motorizado, cierre directo como reembolsado y exportación a Excel.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => manejarRevisionMasiva(true)}
            disabled={solicitudesPendientes.length === 0 || procesandoMasivo}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md shadow-emerald-600/20 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            title="Marcar todos los gastos pendientes de motorizados como revisados"
          >
            <CheckCircle2 size={15} className={procesandoMasivo ? 'animate-spin' : ''} />
            <span>{procesandoMasivo ? 'Procesando...' : `Revisar Todos (${solicitudesPendientes.length})`}</span>
          </button>

          <button
            type="button"
            onClick={() => manejarDescargarExcelBalance(ultimoBalanceGenerado)}
            disabled={!ultimoBalanceGenerado || descargandoExcel}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md shadow-emerald-600/20 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            title={
              ultimoBalanceGenerado
                ? `Descargar Excel del balance ${ultimoBalanceGenerado.codigo_cierre || `#${ultimoBalanceGenerado.id}`}`
                : 'Cierre los gastos revisados para habilitar la descarga en Excel'
            }
          >
            <FileSpreadsheet size={15} className={descargandoExcel ? 'animate-spin' : ''} />
            <span>
              {descargandoExcel
                ? 'Descargando...'
                : ultimoBalanceGenerado
                  ? `Excel (${ultimoBalanceGenerado.codigo_cierre || `#${ultimoBalanceGenerado.id}`})`
                  : 'Descargar Excel'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMostrarModalCierre(true)}
            disabled={solicitudesRevisadas.length === 0 || procesandoCierre}
            className="flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-brand-primary hover:bg-brand-secondary text-white text-xs font-black shadow-md shadow-brand-primary/25 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            title="Cerrar gastos revisados de motorizados y marcar balance como reembolsado"
          >
            <Lock size={14} />
            <span>Cerrar Gastos ({solicitudesRevisadas.length})</span>
          </button>

          <button
            type="button"
            onClick={cargarSolicitudes}
            disabled={cargando}
            className="p-2 rounded-2xl border border-gray-200 hover:border-brand-primary text-gray-500 hover:text-brand-primary bg-white transition-all disabled:opacity-50 shadow-sm"
            title="Recargar listado"
          >
            <RefreshCw size={15} className={cargando ? 'animate-spin text-brand-primary' : ''} />
          </button>
        </div>
      </div>

      {/* Banner de Balance Recién Generado */}
      {ultimoBalanceGenerado && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-xs text-emerald-900">
            <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
            <span>
              Último cierre generado: <strong>{ultimoBalanceGenerado.codigo_cierre || `#${ultimoBalanceGenerado.id}`}</strong> •{' '}
              <span className="font-bold text-emerald-700">Marcado como Reembolsado</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => manejarDescargarExcelBalance(ultimoBalanceGenerado)}
            disabled={descargandoExcel}
            className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black transition-all"
          >
            <Download size={13} />
            <span>Descargar Excel</span>
          </button>
        </div>
      )}

      {/* KPIs y Filtros */}
      <div className="bg-white p-3 rounded-2xl border border-gray-100 shadow-sm shrink-0 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center bg-gray-100/80 p-0.5 rounded-xl text-xs font-bold">
          <button
            type="button"
            onClick={() => setFiltroEstado('PENDIENTES')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              filtroEstado === 'PENDIENTES' ? 'bg-amber-500 text-white shadow-xs' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Falta Revisar ({solicitudesPendientes.length} • {formatearSoles(totalPendiente)})
          </button>
          <button
            type="button"
            onClick={() => setFiltroEstado('REVISADOS')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              filtroEstado === 'REVISADOS' ? 'bg-emerald-600 text-white shadow-xs' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            Revisados Listos ({solicitudesRevisadas.length} • {formatearSoles(totalRevisado)})
          </button>
        </div>

        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Buscar por ID, motorizado u observación..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="w-full bg-brand-light/40 border border-gray-100 focus:border-brand-primary rounded-xl pl-9 pr-8 py-1.5 text-xs font-bold text-brand-dark outline-none transition-colors"
          />
          {busqueda && (
            <button
              type="button"
              onClick={() => setBusqueda('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Listado de Rendiciones de Motorizados */}
      <div className="flex-1 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col min-h-0">
        {cargando ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-3">
            <RefreshCw size={28} className="animate-spin text-brand-primary" />
            <p className="text-xs text-gray-400 font-bold uppercase tracking-wider">
              Cargando gastos de motorizados...
            </p>
          </div>
        ) : solicitudesFiltradas.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-gray-50 text-gray-300 flex items-center justify-center">
              <Bike size={24} />
            </div>
            <h3 className="text-sm font-black text-brand-dark">No hay gastos de motorizados</h3>
            <p className="text-xs text-gray-400 max-w-sm">
              No se encontraron rendiciones liquidadas (LQ) sin factura para el puesto Motorizados con los filtros actuales.
            </p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {solicitudesFiltradas.map((req) => {
              const estaRevisado = Boolean(req.revisado || req.revision);
              const nombreSol = obtenerNombreSolicitante(req.usuario_id);
              const totalGast = parseFloat(req.total_gastado || req.monto_solicitado || 0);
              const tipoCajaInfo = obtenerTipoCaja(req);

              return (
                <div
                  key={req.id}
                  className={`p-3 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    estaRevisado
                      ? 'bg-emerald-50/30 border-emerald-200/70'
                      : 'bg-white hover:bg-gray-50 border-gray-100'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span className="text-xs font-black text-brand-dark bg-white border border-gray-200 px-2 py-1 rounded-lg shrink-0">
                      #{req.id}
                    </span>
                    <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border shrink-0 mt-0.5 ${tipoCajaInfo.claseBadge}`}>
                      {tipoCajaInfo.etiqueta}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-black text-brand-dark truncate">{nombreSol}</h4>
                      <div className="flex items-center gap-2 text-[11px] text-gray-400 mt-0.5 flex-wrap">
                        <span>{formatearFechaCorta(req.fecha_solicitud)}</span>
                        {req.obs && <span className="italic truncate max-w-md">"{req.obs}"</span>}
                        {estaRevisado && req.fecha_revision && (
                          <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded font-medium">
                            ✓ Revisado {formatearFechaHora(req.fecha_revision)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    <span className="text-xs sm:text-sm font-black text-brand-dark">
                      {formatearSoles(totalGast)}
                    </span>

                    <button
                      type="button"
                      onClick={() => alternarRevision(req)}
                      disabled={procesandoRevisionId === req.id}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        estaRevisado
                          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                          : 'bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200'
                      }`}
                    >
                      {procesandoRevisionId === req.id ? (
                        <RefreshCw size={13} className="animate-spin" />
                      ) : estaRevisado ? (
                        <CheckCircle2 size={13} className="text-emerald-600" />
                      ) : (
                        <Clock size={13} className="text-amber-600" />
                      )}
                      <span>{estaRevisado ? 'Revisado' : 'Falta Revisar'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSolicitudDetalle(req)}
                      className="p-1.5 bg-white border border-gray-200 hover:border-brand-primary text-gray-600 hover:text-brand-primary rounded-lg transition-colors cursor-pointer"
                      title="Ver comprobantes"
                    >
                      <Eye size={14} />
                    </button>

                    <button
                      type="button"
                      onClick={() => manejarEditarRequerimiento(req)}
                      className="p-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 rounded-lg transition-colors cursor-pointer"
                      title="Editar requerimiento"
                    >
                      <Edit2 size={14} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setModalRechazo(req)}
                      className="p-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 rounded-lg transition-colors cursor-pointer"
                      title="Rechazar requerimiento"
                    >
                      <XCircle size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal Confirmar Cierre de Motorizados */}
      {mostrarModalCierre && createPortal(
        <div
          className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-4"
          onClick={() => !procesandoCierre && setMostrarModalCierre(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-gray-100 overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-brand-dark text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock size={18} className="text-brand-accent" />
                <h3 className="text-sm font-black">Cerrar Gastos Motorizados</h3>
              </div>
              <button
                type="button"
                disabled={procesandoCierre}
                onClick={() => setMostrarModalCierre(false)}
                className="p-1 rounded-lg text-white/60 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-900 space-y-1">
                <p className="font-black">Se cerrarán {solicitudesRevisadas.length} rendición(es) revisada(s)</p>
                <p className="text-[11px] text-emerald-800">
                  Total a cerrar: <strong>{formatearSoles(totalRevisado)}</strong>. El balance se marcará automáticamente como <strong>Reembolsado</strong> (pago desde otra sede).
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-gray-500 mb-1">
                  Observaciones del cierre
                </label>
                <input
                  type="text"
                  value={observacionesCierre}
                  onChange={(e) => setObservacionesCierre(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:border-brand-primary outline-none text-xs font-medium"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  disabled={procesandoCierre}
                  onClick={() => setMostrarModalCierre(false)}
                  className="px-4 py-2 rounded-xl border border-gray-200 text-gray-600 font-bold hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={procesandoCierre}
                  onClick={ejecutarCierreMotorizados}
                  className="px-4 py-2 rounded-xl bg-brand-primary hover:bg-brand-secondary text-white font-black flex items-center gap-1.5 disabled:opacity-50"
                >
                  {procesandoCierre ? <RefreshCw size={13} className="animate-spin" /> : <Lock size={13} />}
                  <span>{procesandoCierre ? 'Cerrando...' : 'Confirmar Cierre'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Rechazar Requerimiento */}
      {modalRechazo && createPortal(
        <div
          className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-4"
          onClick={() => !procesandoRechazo && setModalRechazo(null)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-gray-100 overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-rose-50 border-b border-rose-100 flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-700">
                <AlertTriangle size={18} />
                <h3 className="text-sm font-black">Rechazar Solicitud #{modalRechazo.id}</h3>
              </div>
              <button
                type="button"
                disabled={procesandoRechazo}
                onClick={() => setModalRechazo(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-gray-600">
                Indique el motivo del rechazo para <strong>{obtenerNombreSolicitante(modalRechazo.usuario_id)}</strong>:
              </p>
              <textarea
                rows={3}
                value={motivoRechazo}
                onChange={(e) => setMotivoRechazo(e.target.value)}
                placeholder="Motivo del rechazo..."
                className="w-full px-3 py-2 rounded-xl border border-gray-200 focus:border-rose-400 outline-none resize-none"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={procesandoRechazo}
                  onClick={() => setModalRechazo(null)}
                  className="px-4 py-2 rounded-xl border border-gray-200 text-gray-600 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={procesandoRechazo}
                  onClick={ejecutarRechazo}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black"
                >
                  {procesandoRechazo ? 'Rechazando...' : 'Confirmar Rechazo'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Detalle de Comprobantes */}
      {solicitudDetalle && createPortal(
        <div
          className="fixed inset-0 !m-0 z-[60] flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-4"
          onClick={() => setSolicitudDetalle(null)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-gray-100 flex flex-col max-h-[90vh] overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-brand-primary">
                  Requerimiento #{solicitudDetalle.id}
                </span>
                <h3 className="text-sm font-black text-brand-dark">
                  {obtenerNombreSolicitante(solicitudDetalle.usuario_id)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSolicitudDetalle(null)}
                className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5">
              {cargandoDetalle ? (
                <div className="flex items-center justify-center py-8">
                  <RefreshCw size={22} className="animate-spin text-brand-primary" />
                </div>
              ) : (detallesCargadosManual || []).length === 0 ? (
                <p className="text-center py-8 text-xs text-gray-400">No hay comprobantes registrados.</p>
              ) : (
                (detallesCargadosManual || []).map((det, idx) => {
                  const subgasto = det.subgasto_id?.nombre || (typeof det.subgasto_id === 'string' ? det.subgasto_id : 'Gasto');
                  const costo = parseFloat(det.costo || 0);
                  const urlAdj = resolverUrlAdjunto(det.adjunto || det.foto);
                  return (
                    <div key={det.id || idx} className="p-3 bg-gray-50 rounded-xl border border-gray-100 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-black text-brand-dark truncate">{subgasto}</p>
                        <p className="text-[11px] text-gray-500 truncate">
                          {det.nro_factura ? `Doc: ${det.nro_factura}` : 'Sin factura'} {det.obs ? `• ${det.obs}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-black text-brand-primary">{formatearSoles(costo)}</span>
                        {urlAdj && (
                          <button
                            type="button"
                            onClick={() => setImagenModal(urlAdj)}
                            className="p-1.5 bg-white border border-gray-200 hover:border-brand-primary text-brand-primary rounded-lg"
                            title={esArchivoPdf(urlAdj) ? 'Ver PDF' : 'Ver imagen'}
                          >
                            <Eye size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {imagenModal && (
        <ModalVisorComprobante url={imagenModal} alCerrar={() => setImagenModal(null)} />
      )}
    </div>
  );
}
