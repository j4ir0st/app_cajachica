import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Search,
  Calendar,
  DollarSign,
  AlertCircle,
  CheckCircle2,
  Clock,
  ChevronRight,
  Eye,
  Plus,
  RefreshCw,
  Receipt,
  User,
  Building,
  X,
  FileText,
  Trash2,
  MapPin,
  Send
} from 'lucide-react';
import { useUserStore } from '../store/userStore';
import { useCatalogoStore } from '../store/catalogoStore';
import { fetchAuth } from '../utils/fetchAuth';
import { obtenerTipoCaja } from '../utils/tipoCaja';
import { esArchivoPdf, subgastoExigeAdjunto, resolverUrlAdjunto } from '../utils/archivoUtil';
import { resolverRutaOEntidad } from '../utils/entidades';
import ModalVisorComprobante from '../components/ModalVisorComprobante';
import Toast from '../components/Toast';

const API_URL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

// ============================================================================
// CONFIGURACIÓN VISUAL DE ESTADOS
// ============================================================================

const ESTADOS_MAPA = {
  PD: {
    clave: 'PD',
    etiqueta: 'Pendiente',
    claseBadge: 'bg-amber-50 text-amber-600 border-amber-200',
    claseFondo: 'border-l-amber-500',
    icono: Clock,
  },
  LQ: {
    clave: 'LQ',
    etiqueta: 'Liquidado',
    claseBadge: 'bg-blue-50 text-blue-600 border-blue-200',
    claseFondo: 'border-l-blue-500',
    icono: CheckCircle2,
  },
  CD: {
    clave: 'CD',
    etiqueta: 'Cerrado',
    claseBadge: 'bg-emerald-50 text-emerald-600 border-emerald-200',
    claseFondo: 'border-l-emerald-500',
    icono: CheckCircle2,
  },
  RC: {
    clave: 'RC',
    etiqueta: 'Rechazado',
    claseBadge: 'bg-red-50 text-red-600 border-red-200',
    claseFondo: 'border-l-red-500',
    icono: AlertCircle,
  },
};

const FILTROS_ESTADO = [
  { clave: 'TODOS', etiqueta: 'Todos' },
  { clave: 'PD', etiqueta: 'Pendientes' },
  { clave: 'LQ', etiqueta: 'Liquidados' },
];

// ============================================================================
// FUNCIONES AUXILIARES DE FORMATEO
// ============================================================================

/**
 * Obtiene la clave corta del estado ('PD', 'LQ', 'CD', 'RC').
 */
const obtenerClaveEstado = (estado) => {
  if (!estado) return 'PD';
  if (typeof estado === 'string') return estado.toUpperCase();
  if (typeof estado === 'object') {
    const claves = Object.keys(estado);
    if (claves.length > 0) return claves[0].toUpperCase();
  }
  return 'PD';
};

/**
 * Obtiene la etiqueta textual del estado.
 */
const obtenerEtiquetaEstado = (estado) => {
  if (!estado) return 'Pendiente';
  if (typeof estado === 'string') {
    return ESTADOS_MAPA[estado.toUpperCase()]?.etiqueta || estado;
  }
  if (typeof estado === 'object') {
    const valores = Object.values(estado);
    if (valores.length > 0) return valores[0];
  }
  return 'Pendiente';
};

/**
 * Obtiene el nombre completo del solicitante a partir del objeto serializado por el backend.
 */
const obtenerNombreSolicitante = (usuario) => {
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
 * Extrae de forma limpia el mensaje de error del backend (JSON o texto).
 */
const extraerMensajeError = async (respuesta) => {
  try {
    const datosJson = await respuesta.json();
    if (datosJson.detail && datosJson.error_tecnico) {
      return `${datosJson.detail}\nDetalle técnico: ${datosJson.error_tecnico}`;
    }
    if (datosJson.detail) return datosJson.detail;
    if (datosJson.error) return datosJson.error;
    if (typeof datosJson === 'object') {
      const primerError = Object.entries(datosJson)
        .map(([campo, msg]) => `${campo}: ${Array.isArray(msg) ? msg.join(', ') : msg}`)
        .join(' | ');
      if (primerError) return primerError;
    }
    return JSON.stringify(datosJson);
  } catch {
    return `Error de servidor (${respuesta.status})`;
  }
};

// ============================================================================
// COMPONENTE PRINCIPAL: MIS SOLICITUDES
// ============================================================================

const MisSolicitudes = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useUserStore();
  const { entidades } = useCatalogoStore();

  const [solicitudes, setSolicitudes] = useState([]);
  const [cargando, setCargando] = useState(true);

  // Notificación flotante Toast
  const [notificacion, setNotificacion] = useState(
    location.state?.exito
      ? { tipo: 'exito', titulo: 'Operación Exitosa', mensaje: location.state.exito }
      : null
  );

  // Filtros
  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('TODOS');
  const [buscandoRemoto, setBuscandoRemoto] = useState(false);

  // Capturar término de búsqueda proveniente del Header vía URL query param
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const parametroBuscar = params.get('buscar');
    if (parametroBuscar !== null) {
      setBusqueda(parametroBuscar);
    }
  }, [location.search]);

  // Modal de Detalle y Visor de Imagen
  const [solicitudSeleccionada, setSolicitudSeleccionada] = useState(null);
  const [detallesModal, setDetallesModal] = useState([]);
  const [cargandoDetallesModal, setCargandoDetallesModal] = useState(false);
  const [imagenModal, setImagenModal] = useState(null);
  const [liquidando, setLiquidando] = useState(false);
  const [obsLiquidacion, setObsLiquidacion] = useState('');
  const [solicitudAEliminar, setSolicitudAEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);

  // Sincronización y fallback de comprobantes al abrir el modal
  useEffect(() => {
    if (!solicitudSeleccionada) {
      setDetallesModal([]);
      return;
    }

    const items = solicitudSeleccionada.detalle || solicitudSeleccionada.detalles;
    const tieneDetallesObjetos = Array.isArray(items) && items.length > 0 && typeof items[0] === 'object' && items[0] !== null;
    if (tieneDetallesObjetos) {
      setDetallesModal(items);
      console.log(`[MisSolicitudes] ✅ Mostrando ${items.length} comprobantes para Requerimiento #${solicitudSeleccionada.id}`);
    } else {
      // Si la lista vino sin detalle anidado o vino como hiperenlaces (strings), consultar el requerimiento individual o los comprobantes directos
      const cargarDetallesRemotos = async () => {
        setCargandoDetallesModal(true);
        try {
          // 1. Intentar obtener el requerimiento completo con su detalle serializado
          const resReq = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${solicitudSeleccionada.id}/?format=json`);
          if (resReq.ok) {
            const dataReq = await resReq.json();
            const itemsReq = dataReq.detalle || dataReq.detalles;
            const tieneDetallesObjetosReq = Array.isArray(itemsReq) && itemsReq.length > 0 && typeof itemsReq[0] === 'object' && itemsReq[0] !== null;
            if (tieneDetallesObjetosReq) {
              setDetallesModal(itemsReq);
              console.log(`[MisSolicitudes] ✅ Cargados ${itemsReq.length} comprobantes desde detalle para Requerimiento #${solicitudSeleccionada.id}`);
              return;
            }
          }

          // 2. Fallback complementario vía RC_Detalle
          const resDet = await fetchAuth(`${API_URL}/RC_Detalle/?requerimiento_id=${solicitudSeleccionada.id}&format=json`);
          if (resDet.ok) {
            const dataDet = await resDet.json();
            const listaDet = dataDet.results ?? (Array.isArray(dataDet) ? dataDet : []);
            setDetallesModal(listaDet);
            console.log(`[MisSolicitudes] ✅ Cargados ${listaDet.length} comprobantes desde RC_Detalle para Requerimiento #${solicitudSeleccionada.id}`);
          } else {
            console.warn(`[MisSolicitudes] ⚠️ No se encontraron comprobantes para Requerimiento #${solicitudSeleccionada.id}`);
            setDetallesModal([]);
          }
        } catch (errDet) {
          console.error(`[MisSolicitudes] ❌ Error al cargar comprobantes de Requerimiento #${solicitudSeleccionada.id}:`, errDet.message || errDet);
          setDetallesModal([]);
        } finally {
          setCargandoDetallesModal(false);
        }
      };
      cargarDetallesRemotos();
    }
  }, [solicitudSeleccionada]);

  // ============================================================================
  // CARGA DE DATOS DE LA API
  // ============================================================================

  const cargarSolicitudes = useCallback(async () => {
    setCargando(true);
    try {
      const parametros = new URLSearchParams({
        format: 'json',
        estado_requerimiento: 'LQ,PD',
      });

      if (user?.id) {
        parametros.append('usuario_id', user.id);
      }

      const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/?${parametros.toString()}`);
      if (!res.ok) {
        const errorDetallado = await extraerMensajeError(res);
        throw new Error(errorDetallado);
      }

      const data = await res.json();
      const lista = data.results ?? data;

      // Ordenar por ID numérico descendente
      const ordenadas = Array.isArray(lista)
        ? [...lista].sort((a, b) => Number(b.id || 0) - Number(a.id || 0))
        : [];

      setSolicitudes(ordenadas);
      console.log(`[MisSolicitudes] ✅ Cargados ${ordenadas.length} requerimientos.`);
    } catch (err) {
      console.error(`[MisSolicitudes] ❌ Error al cargar requerimientos:`, err.message || err);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Cargar Solicitudes',
        mensaje: err.message || 'No se pudieron obtener las solicitudes. Verifique su conexión.',
      });
    } finally {
      setCargando(false);
    }
  }, [user?.id]);

  useEffect(() => {
    cargarSolicitudes();
  }, [cargarSolicitudes]);

  useEffect(() => {
    const manejarRecargaGlobal = () => {
      cargarSolicitudes();
    };
    window.addEventListener('app:recargar-datos', manejarRecargaGlobal);
    return () => window.removeEventListener('app:recargar-datos', manejarRecargaGlobal);
  }, [cargarSolicitudes]);

  // ============================================================================
  // FILTRADO REACTIVO EN MEMORIA
  // ============================================================================

  const solicitudesFiltradas = useMemo(() => {
    return solicitudes.filter((req) => {
      const claveEstado = obtenerClaveEstado(req.estado_requerimiento);

      if (filtroEstado !== 'TODOS' && claveEstado !== filtroEstado) {
        return false;
      }

      if (busqueda.trim() !== '') {
        const query = busqueda.toLowerCase().trim();
        const querySinHash = query.replace(/^#/, '');
        const idTexto = String(req.id || '').toLowerCase();
        const obsTexto = (req.obs || '').toLowerCase();
        const solicitanteTexto = obtenerNombreSolicitante(req.usuario_id).toLowerCase();
        const areaTexto = String(req.area_id || '').toLowerCase();
        const fechaTexto = (req.fecha_solicitud || '').toLowerCase();
        const detallesTexto = (req.detalle || req.detalles || [])
          .map((d) => `${d.detalle || ''} ${d.nro_factura || ''} ${d.nro_ruc || ''} ${d.placa_nombre || d.placa || ''} ${d.subgasto_id?.nombre || ''}`)
          .join(' ')
          .toLowerCase();

        const coincide =
          idTexto === querySinHash ||
          idTexto.includes(querySinHash) ||
          idTexto.includes(query) ||
          obsTexto.includes(query) ||
          solicitanteTexto.includes(query) ||
          areaTexto.includes(query) ||
          fechaTexto.includes(query) ||
          detallesTexto.includes(query);

        if (!coincide) return false;
      }

      return true;
    });
  }, [solicitudes, filtroEstado, busqueda]);

  // Búsqueda Inteligente: En memoria primero; si no hay coincidencias o se busca por ID no cargado, consultar BD
  useEffect(() => {
    const termino = busqueda.trim();
    if (!termino) {
      setBuscandoRemoto(false);
      return;
    }

    const idLimpio = termino.replace(/^#/, '').trim();
    const esIdNumerico = /^\d+$/.test(idLimpio);
    const idEncontradoEnMemoria = esIdNumerico && solicitudes.some((s) => String(s.id) === idLimpio);

    // Si ya existe en memoria el ID o la búsqueda de texto ya tiene resultados locales, evitar consultar a la BD
    if (idEncontradoEnMemoria) return;
    if (!esIdNumerico && solicitudesFiltradas.length > 0) return;

    const temporizador = setTimeout(async () => {
      setBuscandoRemoto(true);
      try {
        if (esIdNumerico) {
          const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${idLimpio}/?format=json`);
          if (res.ok) {
            const req = await res.json();
            const idSolicitante = typeof req.usuario_id === 'object' ? req.usuario_id?.id : req.usuario_id;
            const esMio = !user?.id || String(idSolicitante) === String(user.id) || user.is_staff || user.is_superuser;
            if (esMio) {
              setSolicitudes((prev) => {
                const existe = prev.some((s) => s.id === req.id);
                return existe ? prev : [req, ...prev];
              });
            }
          }
        } else {
          const params = new URLSearchParams({
            format: 'json',
            search: termino,
          });
          if (user?.id) {
            params.append('usuario_id', user.id);
          }
          const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/?${params.toString()}`);
          if (res.ok) {
            const data = await res.json();
            const lista = data.results ?? (Array.isArray(data) ? data : []);
            if (lista.length > 0) {
              setSolicitudes((prev) => {
                const idsExistentes = new Set(prev.map((s) => s.id));
                const nuevos = lista.filter((s) => !idsExistentes.has(s.id));
                return nuevos.length > 0 ? [...prev, ...nuevos] : prev;
              });
            }
          }
        }
      } catch (err) {
        console.warn('[MisSolicitudes] Búsqueda remota sin resultados:', err.message);
      } finally {
        setBuscandoRemoto(false);
      }
    }, 400);

    return () => clearTimeout(temporizador);
    // Se vigila solicitudes.length (no la lista completa) para no reprogramar la búsqueda remota
    // cada vez que cambia un registro ya cargado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda, solicitudes.length, solicitudesFiltradas.length, user?.id, user?.is_staff, user?.is_superuser]);

  // ============================================================================
  // ACCIÓN DE LIQUIDAR REQUERIMIENTO PENDIENTE
  // ============================================================================

  const manejarLiquidarRequerimiento = async (req) => {
    const idRequerimiento = req.id;
    if (!idRequerimiento) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Error de Identificación',
        mensaje: 'No se pudo determinar el ID de la solicitud para liquidar.',
      });
      return;
    }

    const montoSol = parseFloat(req.monto_solicitado) || 0;
    const totalGast = parseFloat(req.total_gastado) || 0;

    // Regla: No se permite saldo sobrante para liquidar
    if (Math.abs(montoSol - totalGast) > 0.01) {
      setNotificacion({
        tipo: 'advertencia',
        titulo: 'Saldo Pendiente por Justificar',
        mensaje: `Para liquidar la rendición, debe haberse justificado la totalidad del monto solicitado (S/ ${montoSol.toFixed(2)}).\nActualmente ha registrado S/ ${totalGast.toFixed(2)}, quedando un saldo restante de S/ ${(montoSol - totalGast).toFixed(2)} por gastar.`,
      });
      return;
    }

    const listaDetalles = req.detalle || req.detalles || [];
    if (listaDetalles.length === 0) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Comprobantes Faltantes',
        mensaje: 'No puede liquidar una solicitud sin comprobantes registrados.',
      });
      return;
    }

    const comprobanteFaltante = listaDetalles.find(
      (d) => subgastoExigeAdjunto(d) && !d.adj_cajachica
    );
    if (comprobanteFaltante) {
      const nombreSub =
        typeof comprobanteFaltante.subgasto_id === 'object' && comprobanteFaltante.subgasto_id?.nombre
          ? comprobanteFaltante.subgasto_id.nombre
          : (comprobanteFaltante.detalle || 'Gasto registrado');
      setNotificacion({
        tipo: 'error',
        titulo: 'Foto Obligatoria Faltante',
        mensaje: `El gasto "${nombreSub}" requiere adjuntar su foto o comprobante para poder liquidar la solicitud.`,
      });
      return;
    }

    setLiquidando(true);
    try {
      // Usar ruta normalizada a través del proxy local
      const endpoint = `${API_URL}/Requerimiento_CajaChica/${idRequerimiento}/liquidar/?format=json`;

      const res = await fetchAuth(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          obs: obsLiquidacion || req.obs || 'Liquidación confirmada por el usuario',
        }),
      });

      if (!res.ok) {
        const errorDetallado = await extraerMensajeError(res);
        throw new Error(errorDetallado);
      }

      setNotificacion({
        tipo: 'exito',
        titulo: 'Liquidación Exitosa',
        mensaje: `¡Requerimiento #${idRequerimiento} liquidado correctamente!`,
      });

      setSolicitudSeleccionada(null);
      await cargarSolicitudes();
    } catch (err) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Liquidar',
        mensaje: err.message || 'Ocurrió un error al liquidar el requerimiento.',
      });
    } finally {
      setLiquidando(false);
    }
  };

  // ============================================================================
  // ACCIÓN DE ELIMINAR REQUERIMIENTO (SOLO PENDIENTES / BORRADORES)
  // ============================================================================

  const confirmarEliminarRequerimiento = async (req) => {
    if (!req?.id) return;

    const clave = obtenerClaveEstado(req.estado_requerimiento);
    if (clave !== 'PD') {
      setNotificacion({
        tipo: 'advertencia',
        titulo: 'Operación no permitida',
        mensaje: 'No se puede eliminar una solicitud que ya ha sido liquidada o cerrada.',
      });
      setSolicitudAEliminar(null);
      return;
    }

    setEliminando(true);
    try {
      const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${req.id}/?format=json`, {
        method: 'DELETE',
      });

      if (!res.ok && res.status !== 204) {
        const errorDetallado = await extraerMensajeError(res);
        throw new Error(errorDetallado);
      }

      setSolicitudes((prev) => prev.filter((s) => s.id !== req.id));

      if (solicitudSeleccionada?.id === req.id) {
        setSolicitudSeleccionada(null);
      }

      setNotificacion({
        tipo: 'exito',
        titulo: 'Solicitud Eliminada',
        mensaje: `La solicitud #${req.id} ha sido eliminada correctamente.`,
      });
    } catch (err) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Eliminar',
        mensaje: err.message || 'No se pudo eliminar la solicitud.',
      });
    } finally {
      setEliminando(false);
      setSolicitudAEliminar(null);
    }
  };

  // ============================================================================
  // RENDERIZADO
  // ============================================================================

  return (
    <div className="h-[calc(100vh-5.5rem)] md:h-[calc(100vh-6rem)] flex flex-col pt-3 pb-3 px-4 md:px-8 space-y-2.5 animate-fade-in font-outfit w-full overflow-hidden relative">
      {/* Notificación Flotante Toast */}
      {notificacion && (
        <Toast
          tipo={notificacion.tipo}
          titulo={notificacion.titulo}
          mensaje={notificacion.mensaje}
          alCerrar={() => setNotificacion(null)}
        />
      )}

      {/* Encabezado de la página (Fijo) */}
      <div className="flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-xl font-black text-brand-dark tracking-tight p-0 m-0">Mis Liquidaciones</h1>
          <p className="text-xs text-gray-400 mt-0.5 p-0 m-0">
            Historial de rendiciones, comprobantes registrados y estado de aprobación.
          </p>
        </div>

        {/* Acciones para escritorio (ocultas en móvil) */}
        <div className="hidden sm:flex items-center gap-2">
          <button
            onClick={cargarSolicitudes}
            disabled={cargando}
            className="p-2 rounded-2xl border border-gray-200 hover:border-brand-primary text-gray-500 hover:text-brand-primary bg-white transition-all disabled:opacity-50 shadow-sm"
            title="Recargar listado"
          >
            <RefreshCw size={15} className={cargando ? 'animate-spin text-brand-primary' : ''} />
          </button>

          <button
            onClick={() => navigate('/nueva-solicitud')}
            className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-2 rounded-2xl bg-gradient-to-r from-brand-primary to-brand-secondary text-white text-xs font-black shadow-md shadow-brand-primary/20 hover:scale-[1.02] active:scale-[0.98] transition-all"
          >
            <Plus size={20} strokeWidth={3.5} className="w-5 h-5 sm:w-4 sm:h-4 shrink-0" />
            <span>NUEVA RENDICIÓN</span>
          </button>
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda (Fija y compacta) */}
      <div className="bg-white px-3 py-2 sm:px-4 sm:py-2.5 rounded-2xl border border-gray-100 shadow-sm space-y-2 shrink-0">
        <div className="relative">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Buscar por ID, solicitante, factura, placa o motivo..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="w-full bg-brand-light/40 border border-gray-100 focus:border-brand-primary rounded-xl pl-9 pr-24 py-1.5 text-xs font-bold text-brand-dark outline-none transition-colors placeholder:text-gray-400 placeholder:font-normal"
          />
          {buscandoRemoto && (
            <div className="absolute right-8 top-1/2 -translate-y-1/2 flex items-center gap-1 text-[10px] font-bold text-brand-primary">
              <RefreshCw size={11} className="animate-spin" />
              <span className="hidden sm:inline">Consultando BD...</span>
            </div>
          )}
          {busqueda && (
            <button
              onClick={() => setBusqueda('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Píldoras de Filtro por Estado (Distribuidas al ancho total sin scroll) */}
        <div className="grid grid-cols-3 gap-1.5 w-full">
          {FILTROS_ESTADO.map((f) => {
            const activo = filtroEstado === f.clave;
            return (
              <button
                key={f.clave}
                onClick={() => setFiltroEstado(f.clave)}
                className={`py-1.5 text-center rounded-xl text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all truncate ${
                  activo
                    ? 'bg-brand-primary text-white shadow-sm shadow-brand-primary/20'
                    : 'bg-gray-50 text-gray-500 hover:bg-gray-100'
                }`}
              >
                {f.etiqueta}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sección con scroll independiente para las Tarjetas */}
      <div className="flex-1 overflow-y-auto min-h-0 pr-0.5 pb-2">
        {cargando ? (
          <div className="flex flex-col items-center justify-center py-16 space-y-3">
            <div className="w-9 h-9 border-4 border-brand-primary border-t-transparent rounded-full animate-spin" />
            <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">
              Cargando liquidaciones...
            </span>
          </div>
        ) : solicitudesFiltradas.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {solicitudesFiltradas.map((req) => {
              const claveEstado = obtenerClaveEstado(req.estado_requerimiento);
              const infoEstado = ESTADOS_MAPA[claveEstado] || ESTADOS_MAPA.PD;
              const IconoEstado = infoEstado.icono;
              const montoSol = parseFloat(req.monto_solicitado) || 0;
              const totalGast = parseFloat(req.total_gastado) || 0;
              const saldoDevolucion = montoSol - totalGast;
              const listaDet = req.detalle || req.detalles || [];
              const numComprobantes = listaDet.length;
              const nombreSolicitante = obtenerNombreSolicitante(req.usuario_id);
              const tipoCajaInfo = obtenerTipoCaja(req);

              return (
                <div
                  key={req.id}
                  onClick={() => {
                    setSolicitudSeleccionada(req);
                    setObsLiquidacion('');
                  }}
                  className={`group bg-white rounded-2xl p-3.5 sm:p-4 border border-gray-100 hover:border-brand-primary/40 shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between border-l-4 ${infoEstado.claseFondo} active:scale-[0.99]`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-black text-brand-dark bg-brand-light px-2 py-0.5 rounded-lg">
                          #{req.id}
                        </span>
                        <span
                          className={`text-[9px] sm:text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border ${tipoCajaInfo.claseBadge}`}
                        >
                          {tipoCajaInfo.etiqueta}
                        </span>
                      </div>
                      <span
                        className={`text-[9px] sm:text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border flex items-center gap-1 ${infoEstado.claseBadge}`}
                      >
                        <IconoEstado size={11} />
                        {obtenerEtiquetaEstado(req.estado_requerimiento)}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-xs sm:text-sm font-black text-brand-dark leading-tight truncate">
                        {nombreSolicitante}
                      </h3>
                      <div className="flex items-center gap-1 text-[11px] text-gray-400 font-medium mt-0.5">
                        <Calendar size={12} className="text-brand-primary" />
                        <span>{req.fecha_solicitud ? req.fecha_solicitud.replace('T', ' ').slice(0, 16) : '—'}</span>
                      </div>
                      {req.obs && (
                        <p className="text-[11px] text-gray-600 font-medium mt-0.5 line-clamp-1 italic">
                          "{req.obs}"
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-gray-50 flex items-center justify-between">
                    <div>
                      <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block">
                        Solicitado / Gastado
                      </span>
                      <span className="text-xs sm:text-sm font-black text-brand-dark">
                        S/ {montoSol.toFixed(2)}{' '}
                        <span className="text-[10px] sm:text-xs font-semibold text-gray-400">/ S/ {totalGast.toFixed(2)}</span>
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block">
                        {numComprobantes} {numComprobantes === 1 ? 'doc adjunto' : 'docs adjuntos'}
                      </span>
                      <span
                        className={`text-xs font-black ${
                          saldoDevolucion > 0 ? 'text-amber-600 font-bold' : 'text-emerald-600 font-bold'
                        }`}
                      >
                        {saldoDevolucion > 0 ? `Resta S/ ${saldoDevolucion.toFixed(2)}` : 'Saldado S/ 0.00'}
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 pt-1.5 border-t border-gray-50 flex items-center justify-between">
                    {claveEstado === 'PD' ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate('/nueva-solicitud', { state: { requerimientoAEditar: req } });
                          }}
                          className="text-[10px] font-black text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg border border-amber-200 flex items-center gap-1 transition-all shadow-sm"
                        >
                          <span>✏️ Continuar Llenado</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSolicitudAEliminar(req);
                          }}
                          title="Eliminar solicitud pendiente"
                          className="p-1 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-100 transition-all"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-brand-primary font-bold">Ver detalle completo</span>
                    )}
                    <ChevronRight size={13} className="text-gray-400 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-white rounded-2xl p-8 border-2 border-dashed border-gray-200 text-center flex flex-col items-center justify-center space-y-2.5">
            <div className="w-12 h-12 rounded-xl bg-brand-light flex items-center justify-center text-brand-primary">
              <FileText size={24} />
            </div>
            <h3 className="text-sm font-black text-brand-dark">No se encontraron liquidaciones</h3>
            <p className="text-xs text-gray-400 max-w-sm">
              {busqueda || filtroEstado !== 'TODOS'
                ? 'No hay registros que coincidan con los filtros seleccionados.'
                : 'Aún no tiene rendiciones registradas. Puede crear una nueva solicitud.'}
            </p>
            <button
              onClick={() => navigate('/nueva-solicitud')}
              className="mt-1 px-4 py-2 rounded-xl bg-brand-primary text-white text-xs font-black shadow-md shadow-brand-primary/20 hover:bg-brand-secondary transition-all"
            >
              Registrar Primer Gasto
            </button>
          </div>
        )}
      </div>

      {/* ========================================================================
          MODAL DETALLE DE LIQUIDACIÓN Y VISOR DE COMPROBANTES
         ======================================================================== */}
      {solicitudSeleccionada && createPortal(
        <div
          className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
          onClick={() => setSolicitudSeleccionada(null)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-gray-100 flex flex-col max-h-[92vh] overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera del Modal */}
            <div className="px-5 py-4 bg-white border-b border-gray-100 flex items-center justify-between shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-brand-primary">
                    Liquidación #{solicitudSeleccionada.id}
                  </span>
                  {(() => {
                    const tipoModal = obtenerTipoCaja(solicitudSeleccionada);
                    return (
                      <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border ${tipoModal.claseBadge}`}>
                        {tipoModal.etiqueta}
                      </span>
                    );
                  })()}
                </div>
                <h3 className="text-base font-black text-brand-dark">Detalle de la Rendición</h3>
              </div>
              <button
                type="button"
                onClick={() => setSolicitudSeleccionada(null)}
                className="p-2 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Contenido Scrollable */}
            <div className="p-5 overflow-y-auto space-y-4">
              {/* Resumen General */}
              <div className="bg-brand-light/50 border border-brand-primary/15 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-500">Estado:</span>
                  <span
                    className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-xl border ${
                      ESTADOS_MAPA[obtenerClaveEstado(solicitudSeleccionada.estado_requerimiento)]?.claseBadge ||
                      'bg-gray-50 text-gray-600'
                    }`}
                  >
                    {obtenerEtiquetaEstado(solicitudSeleccionada.estado_requerimiento)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-brand-primary/10 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Solicitante</span>
                    <span className="font-bold text-brand-dark">
                      {obtenerNombreSolicitante(solicitudSeleccionada.usuario_id)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Área</span>
                    <span className="font-bold text-brand-dark">
                      {solicitudSeleccionada.area_id || '—'}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Fecha Solicitud</span>
                    <span className="font-bold text-gray-600">
                      {solicitudSeleccionada.fecha_solicitud
                        ? solicitudSeleccionada.fecha_solicitud.replace('T', ' ').slice(0, 16)
                        : '—'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-brand-primary/10 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Monto Solicitado</span>
                    <span className="font-black text-brand-dark">
                      S/ {parseFloat(solicitudSeleccionada.monto_solicitado || 0).toFixed(2)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Total Gastado</span>
                    <span className="font-black text-brand-primary">
                      S/ {parseFloat(solicitudSeleccionada.total_gastado || 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">Saldo / Devolución</span>
                    <span
                      className={`font-black ${
                        parseFloat(solicitudSeleccionada.monto_solicitado || 0) -
                          parseFloat(solicitudSeleccionada.total_gastado || 0) >
                        0
                          ? 'text-amber-600'
                          : 'text-emerald-600'
                      }`}
                    >
                      S/{' '}
                      {(
                        parseFloat(solicitudSeleccionada.monto_solicitado || 0) -
                        parseFloat(solicitudSeleccionada.total_gastado || 0)
                      ).toFixed(2)}
                    </span>
                  </div>
                </div>

                {solicitudSeleccionada.obs && (
                  <div className="pt-2 border-t border-brand-primary/10 text-xs text-gray-600">
                    <span className="font-bold text-brand-dark block">Observaciones:</span>
                    <span>{solicitudSeleccionada.obs}</span>
                  </div>
                )}
              </div>

              {/* Lista de Comprobantes Anidados (`detalle`) */}
              <div className="space-y-2">
                <span className="text-xs font-black uppercase tracking-wider text-brand-dark block">
                  Comprobantes Adjuntos ({detallesModal.length})
                </span>

                {cargandoDetallesModal ? (
                  <div className="flex flex-col items-center justify-center py-6 space-y-2 bg-gray-50 rounded-xl">
                    <div className="w-5 h-5 border-2 border-brand-primary border-t-transparent rounded-full animate-spin" />
                    <span className="text-[11px] text-gray-400 font-bold">Cargando comprobantes...</span>
                  </div>
                ) : detallesModal.length > 0 ? (
                  <div className="space-y-2.5">
                    {detallesModal.map((det, idx) => {
                      const nombreSubgasto =
                        typeof det.subgasto_id === 'object' && det.subgasto_id
                          ? det.subgasto_id.nombre
                          : (typeof det.subgasto_id === 'string' ? det.subgasto_id : 'Comprobante de Gasto');
                      const tipoGasto = det.subgasto_id?.tipogasto_id?.nombre || null;
                      const { ruta } = resolverRutaOEntidad(det, entidades);
                      const rutaOrigenDestino = ruta || (det.origen_nombre && det.destino_nombre
                        ? `${det.origen_nombre} → ${det.destino_nombre}`
                        : (det.origen_nombre || det.destino_nombre || null));

                      return (
                        <div
                          key={det.id || det.url || idx}
                          className="bg-white rounded-2xl p-3.5 border border-gray-100 shadow-sm flex flex-col gap-2"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              {det.adj_cajachica ? (
                                <button
                                  type="button"
                                  onClick={() => setImagenModal(det.adj_cajachica)}
                                  className="group/img relative w-14 h-14 rounded-xl overflow-hidden border border-gray-200 shrink-0 hover:opacity-90 transition-opacity bg-white"
                                  title="Ver comprobante completo"
                                >
                                  {esArchivoPdf(det.adj_cajachica) ? (
                                    <div className="w-full h-full bg-red-50 text-red-600 flex flex-col items-center justify-center font-bold">
                                      <FileText size={20} />
                                      <span className="text-[8px] font-black uppercase tracking-wider mt-0.5">PDF</span>
                                    </div>
                                  ) : (
                                    <img
                                      src={resolverUrlAdjunto(det.adj_cajachica)}
                                      alt="Comprobante"
                                      className="w-full h-full object-cover"
                                    />
                                  )}
                                  <div className="absolute inset-0 bg-brand-dark/40 opacity-0 group-hover/img:opacity-100 flex items-center justify-center text-white transition-opacity">
                                    <Eye size={16} />
                                  </div>
                                </button>
                              ) : (
                                <div className="w-14 h-14 rounded-xl bg-brand-light flex items-center justify-center text-brand-primary shrink-0">
                                  <Receipt size={22} />
                                </div>
                              )}

                              <div>
                                {tipoGasto && (
                                  <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-brand-light text-brand-primary inline-block mb-0.5">
                                    {tipoGasto}
                                  </span>
                                )}
                                <h4 className="text-xs font-black text-brand-dark leading-snug">
                                  {nombreSubgasto}
                                </h4>
                                {rutaOrigenDestino && (
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-700 bg-blue-50/80 border border-blue-200/60 px-2 py-0.5 rounded-md mt-1 w-fit">
                                    <MapPin size={12} className="text-blue-600 shrink-0" />
                                    <span>{rutaOrigenDestino}</span>
                                  </div>
                                )}
                                <p className="text-[11px] text-gray-500 mt-0.5">
                                  {det.detalle || 'Sin descripción'}
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <span className="text-xs font-black text-brand-dark block">
                                S/ {parseFloat(det.costo || 0).toFixed(2)}
                              </span>
                              <span className="text-[10px] text-gray-400">
                                {det.fecha_gasto ? det.fecha_gasto.slice(0, 10) : ''}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-1 text-[10px] text-gray-500 font-semibold pt-1 border-t border-gray-50">
                            {(() => {
                              const tipoDet = obtenerTipoCaja(det);
                              return (
                                <span className={`px-2 py-0.5 rounded-md font-black text-[9px] uppercase border ${tipoDet.claseBadge}`}>
                                  {tipoDet.etiqueta} {tipoDet.nombreEmpresa !== 'Sin Factura' ? `• ${tipoDet.nombreEmpresa}` : ''}
                                </span>
                              );
                            })()}
                            {det.lima_provincia && (
                              <span className="px-2 py-0.5 bg-gray-50 rounded-md">
                                {det.lima_provincia === 'L' ? 'Lima' : 'Provincia'}
                              </span>
                            )}
                            {det.nro_factura && (
                              <span className="px-2 py-0.5 bg-gray-50 rounded-md">Doc: {det.nro_factura}</span>
                            )}
                            {det.nro_ruc && (
                              <span className="px-2 py-0.5 bg-gray-50 rounded-md">
                                RUC: {det.nro_ruc}{det.razon_social ? ` • ${det.razon_social}` : ''}
                              </span>
                            )}
                            {(det.placa_nombre || det.placa) && (
                              <span className="px-2 py-0.5 bg-amber-50 text-amber-700 rounded-md">
                                Placa: {det.placa_nombre || det.placa}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic text-center py-4 bg-gray-50 rounded-xl">
                    No hay comprobantes adjuntos en esta solicitud.
                  </p>
                )}
              </div>

              {/* Acción de Liquidar (Solo si está Pendiente 'PD') */}
              {obtenerClaveEstado(solicitudSeleccionada.estado_requerimiento) === 'PD' && (
                <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-amber-800 text-xs font-bold">
                    <Clock size={16} />
                    <span>Esta solicitud está en estado Pendiente de Liquidación</span>
                  </div>

                  <p className="text-[11px] text-amber-700 leading-relaxed">
                    Para finalizar y enviar la liquidación formal a administración, ingrese una observación (opcional) y confirme el envío:
                  </p>

                  <textarea
                    rows={2}
                    placeholder="Nota u observación final de la liquidación..."
                    value={obsLiquidacion}
                    onChange={(e) => setObsLiquidacion(e.target.value)}
                    className="w-full bg-white border border-amber-200 rounded-xl p-2.5 text-xs font-medium text-brand-dark outline-none focus:border-amber-400 resize-none"
                  />

                  <button
                    type="button"
                    onClick={() => manejarLiquidarRequerimiento(solicitudSeleccionada)}
                    disabled={liquidando}
                    className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-xs rounded-xl shadow-md shadow-blue-500/20 transition-all disabled:opacity-50"
                  >
                    <Send size={14} />
                    {liquidando ? 'Liquidando Solicitud...' : 'LIQUIDAR REQUERIMIENTO'}
                  </button>
                </div>
              )}
            </div>

            {/* Pie del Modal */}
            <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between shrink-0">
              {obtenerClaveEstado(solicitudSeleccionada.estado_requerimiento) === 'PD' ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const req = {
                        ...solicitudSeleccionada,
                        detalle: detallesModal.length > 0 ? detallesModal : (solicitudSeleccionada.detalle || solicitudSeleccionada.detalles),
                      };
                      setSolicitudSeleccionada(null);
                      navigate('/nueva-solicitud', { state: { requerimientoAEditar: req } });
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-amber-500/20 transition-all"
                  >
                    <span>✏️ Continuar Llenado</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSolicitudAEliminar(solicitudSeleccionada)}
                    className="px-3.5 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-black flex items-center gap-1.5 transition-all"
                  >
                    <Trash2 size={13} />
                    <span>Eliminar</span>
                  </button>
                </div>
              ) : <div />}

              <button
                type="button"
                onClick={() => setSolicitudSeleccionada(null)}
                className="px-5 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-white transition-all"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================
          MODAL DE CONFIRMACIÓN PARA ELIMINAR SOLICITUD PENDIENTE / BORRADOR
         ======================================================================== */}
      {solicitudAEliminar && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-gray-100 space-y-4 animate-scale-up text-center">
            <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>

            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-red-600 bg-red-50 px-2 py-0.5 rounded-md">
                Confirmación de Eliminación
              </span>
              <h3 className="text-base font-black text-brand-dark">
                ¿Eliminar solicitud #{solicitudAEliminar.id}?
              </h3>
              <p className="text-xs text-gray-500 leading-relaxed">
                Esta solicitud está en estado <span className="font-bold text-amber-700">Pendiente / Borrador</span>. Al eliminarla, se descartarán todos los comprobantes asociados. Esta acción no se puede deshacer.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                disabled={eliminando}
                onClick={() => setSolicitudAEliminar(null)}
                className="py-2.5 px-4 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-gray-50 transition-all disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={eliminando}
                onClick={() => confirmarEliminarRequerimiento(solicitudAEliminar)}
                className="py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black shadow-md shadow-red-600/20 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {eliminando ? <RefreshCw size={13} className="animate-spin" /> : <Trash2 size={13} />}
                <span>{eliminando ? 'Eliminando...' : 'Sí, eliminar'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================
          VISOR UNIVERSAL DE COMPROBANTE (IMÁGENES Y PDFS)
         ======================================================================== */}
      {imagenModal && (
        <ModalVisorComprobante
          archivo={imagenModal}
          onClose={() => setImagenModal(null)}
          titulo="Comprobante de Gasto"
        />
      )}
    </div>
  );
};

export default MisSolicitudes;
