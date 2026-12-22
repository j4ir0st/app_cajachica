import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import logoSurgi from '../assets/LogoSurgiC_SinFondo.png';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  PieChart,
  Calendar,
  DollarSign,
  Search,
  RefreshCw,
  Printer,
  FileText,
  FileSpreadsheet,
  CheckCircle2,
  ChevronRight,
  TrendingDown,
  TrendingUp,
  Wallet,
  Building,
  User,
  Eye,
  Receipt,
  Download,
  X,
  Filter,
  ArrowUpRight,
  ChevronDown,
  MapPin,
  ShieldCheck,
  Mail,
  Send,
  Edit2,
  RotateCcw,
  AlertTriangle,
  CheckSquare,
  Square,
  Loader2,
  Upload
} from 'lucide-react';
import { useUserStore } from '../store/userStore';
import { useCatalogoStore } from '../store/catalogoStore';
import { fetchAuth, extraerMensajeError } from '../utils/fetchAuth';
import { obtenerTipoCaja, resolverClaveTipoIndividual } from '../utils/tipoCaja';
import { esArchivoPdf, resolverUrlAdjunto } from '../utils/archivoUtil';
import { resolverRutaOEntidad, esGastoTipoTaxi } from '../utils/entidades';
import { puedeAccederBalanceSemanal, esGerenteOperaciones, esSuperusuario } from '../utils/permisos';
import ModalVisorComprobante from '../components/ModalVisorComprobante';
import Toast from '../components/Toast';

const API_URL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const LOGO_URL = logoSurgi;

// ============================================================================
// FUNCIONES AUXILIARES DE FORMATEO
// ============================================================================

/**
 * Obtiene el nombre completo del solicitante.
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
 * Formatea fechas a formato legible DD/MM/YYYY.
 */
const formatearFechaCorta = (fechaStr) => {
  if (!fechaStr) return '—';
  const soloFecha = fechaStr.slice(0, 10);
  const partes = soloFecha.split('-');
  if (partes.length === 3) {
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }
  return fechaStr;
};

/**
 * Genera dinámicamente los últimos 12 meses finalizando en el mes actual.
 */
const generarMesesDinamicos = () => {
  const nombresMeses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
  const resultado = [{ clave: 'TODOS', etiqueta: 'Todos' }];
  const fechaActual = new Date();
  const anioActual = fechaActual.getFullYear();
  const mesActualIndex = fechaActual.getMonth(); // 0 a 11

  for (let i = 0; i < 12; i++) {
    const d = new Date(anioActual, mesActualIndex - i, 1);
    const numMes = String(d.getMonth() + 1).padStart(2, '0');
    const anio = d.getFullYear();
    const etiqueta = `${nombresMeses[d.getMonth()]} ${anio !== anioActual ? `'${String(anio).slice(-2)}` : ''}`.trim();
    resultado.push({
      clave: numMes,
      anio: anio,
      etiqueta,
    });
  }
  return resultado;
};

// ============================================================================
// COMPONENTE PRINCIPAL: BALANCE SEMANAL
// ============================================================================

const BalanceSemanal = () => {
  const navigate = useNavigate();
  const { user } = useUserStore();
  const { entidades } = useCatalogoStore();

  // Permiso para editar requerimientos en balance semanal (solo Gerente de Operaciones y Superusuarios)
  const puedeEditarRequerimientos = useMemo(() => {
    return esGerenteOperaciones(user) || esSuperusuario(user);
  }, [user]);

  // Lista de meses rotativos dinámicos
  const listaMeses = useMemo(() => generarMesesDinamicos(), []);

  // Protección estricta: Solo Gerencias (Operaciones o Finanzas) y Superusuario
  useEffect(() => {
    if (user && !puedeAccederBalanceSemanal(user)) {
      navigate('/mis-solicitudes', { replace: true });
    }
  }, [user, navigate]);

  const [saldosSemanales, setSaldosSemanales] = useState([]);
  const [semanaSeleccionada, setSemanaSeleccionada] = useState(null);
  const [requerimientosSemana, setRequerimientosSemana] = useState([]);
  const [cargandoSemanas, setCargandoSemanas] = useState(true);
  const [cargandoRequerimientos, setCargandoRequerimientos] = useState(false);
  const [notificacion, setNotificacion] = useState(null);

  // Paginación y Scroll Infinito (top=10 según GUIA_FRONTEND.md)
  const [pagina, setPagina] = useState(1);
  const [haySiguiente, setHaySiguiente] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [totalRegistrosBD, setTotalRegistrosBD] = useState(0);
  const centinelaRef = useRef(null);
  const semanaSeleccionadaRef = useRef(semanaSeleccionada);

  useEffect(() => {
    semanaSeleccionadaRef.current = semanaSeleccionada;
  }, [semanaSeleccionada]);

  // Filtros y Búsqueda (Filtro por reembolso: 'PENDIENTES', 'REEMBOLSADOS', 'TODOS')
  const [busqueda, setBusqueda] = useState('');
  const [mesFiltro, setMesFiltro] = useState('TODOS');
  const [filtroReembolso, setFiltroReembolso] = useState('PENDIENTES'); // 'PENDIENTES' | 'REEMBOLSADOS' | 'TODOS'
  const [buscandoRemoto, setBuscandoRemoto] = useState(false);
  const [categoriaFiltro, setCategoriaFiltro] = useState(null);

  // Modales y Auditoría de Comprobantes
  const [solicitudDetalle, setSolicitudDetalle] = useState(null);
  const [cargandoDetalleSolicitud, setCargandoDetalleSolicitud] = useState(false);
  const [detallesCargadosManual, setDetallesCargadosManual] = useState(null);
  const [imagenModal, setImagenModal] = useState(null);
  const [mostrarModalReporte, setMostrarModalReporte] = useState(false);
  const [mostrarPopupRequerimientos, setMostrarPopupRequerimientos] = useState(false);
  const [descargandoExcel, setDescargandoExcel] = useState(false);
  const [descargandoPdf, setDescargandoPdf] = useState(false);
  const [mostrarModalCorreo, setMostrarModalCorreo] = useState(false);
  const [enviandoCorreo, setEnviandoCorreo] = useState(false);
  const [mostrarModalRevertir, setMostrarModalRevertir] = useState(false);
  const [revirtiendoCierre, setRevirtiendoCierre] = useState(false);
  const [actualizandoReembolso, setActualizandoReembolso] = useState(false);
  const [modalImportarAbierto, setModalImportarAbierto] = useState(false);
  const [archivoExcelImportar, setArchivoExcelImportar] = useState(null);
  const [importandoExcel, setImportandoExcel] = useState(false);
  // Resultado de la última importación: se mantiene visible hasta cerrar el modal.
  const [resultadoImportacion, setResultadoImportacion] = useState(null);
  const [simularImportacion, setSimularImportacion] = useState(true);
  const [correoDestinatarios, setCorreoDestinatarios] = useState('jdcastillo@surgicorperu.com');
  const [correoMensaje, setCorreoMensaje] = useState(
    'Estimada Jessica,\n\nAdjunto el reporte de cierre semanal de Caja Chica con el desglose en Excel y PDF correspondiente para su respectiva revisión y trámite de reembolso.\n\nSaludos cordiales.'
  );

  // ============================================================================
  // CARGA DE SALDOS SEMANALES CON FILTROS EN SERVIDOR (INFINITE SCROLL CON TOP=10)
  // ============================================================================

  const construirParametrosQuery = useCallback((pag = 1) => {
    const params = new URLSearchParams();
    params.append('format', 'json');
    params.append('page', String(pag));
    params.append('top', '10');
    params.append('ordering', '-fecha_fin');

    // Filtro por Reembolso en BD
    if (filtroReembolso === 'PENDIENTES') {
      params.append('reembolsado', 'false');
    } else if (filtroReembolso === 'REEMBOLSADOS') {
      params.append('reembolsado', 'true');
    }

    // Filtro por Mes en BD (si es distinto a 'TODOS')
    if (mesFiltro !== 'TODOS') {
      params.append('mes', mesFiltro);
      const mesItem = listaMeses.find((m) => m.clave === mesFiltro);
      if (mesItem?.anio) {
        params.append('anio', String(mesItem.anio));
      }
    }

    return params;
  }, [filtroReembolso, mesFiltro, listaMeses]);

  const cargarSaldosSemanales = useCallback(async (mantenerSeleccion = false) => {
    setCargandoSemanas(true);
    setPagina(1);
    try {
      const params = construirParametrosQuery(1);
      const res = await fetchAuth(`${API_URL}/RC_SaldoSemanal/?${params.toString()}`);
      if (!res.ok) {
        const errorDetallado = await extraerMensajeError(res);
        throw new Error(errorDetallado);
      }

      const data = await res.json();
      const lista = data.results ?? (Array.isArray(data) ? data : []);
      setSaldosSemanales(lista);
      setTotalRegistrosBD(data.count ?? lista.length);
      setHaySiguiente(Boolean(data.next));
      if (lista.length > 0 && (!semanaSeleccionadaRef.current || !mantenerSeleccion)) {
        setSemanaSeleccionada(lista[0]);
      } else if (lista.length === 0) {
        setSemanaSeleccionada(null);
        setRequerimientosSemana([]);
      }
      console.log(`[BalanceSemanal] ✅ Cargadas ${lista.length} semanas de balance.`);
    } catch (err) {
      console.error('[BalanceSemanal] ❌ Error al cargar saldos semanales:', err.message || err);
      setSaldosSemanales([]);
      setSemanaSeleccionada(null);
      setRequerimientosSemana([]);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Cargar Balance Semanal',
        mensaje: err.message || 'No se pudo obtener el historial de saldos semanales desde el servidor.',
      });
    } finally {
      setCargandoSemanas(false);
    }
  }, [construirParametrosQuery]);

  const cargarMasSemanas = useCallback(async () => {
    if (cargandoMas || !haySiguiente) return;
    setCargandoMas(true);
    const siguientePagina = pagina + 1;
    try {
      const params = construirParametrosQuery(siguientePagina);
      const res = await fetchAuth(`${API_URL}/RC_SaldoSemanal/?${params.toString()}`);
      if (!res.ok) {
        const errorDetallado = await extraerMensajeError(res);
        throw new Error(errorDetallado);
      }

      const data = await res.json();
      const nuevos = data.results ?? (Array.isArray(data) ? data : []);
      setSaldosSemanales((prev) => [...prev, ...nuevos]);
      setPagina(siguientePagina);
      setHaySiguiente(Boolean(data.next));
      console.log(`[BalanceSemanal] ✅ Cargadas ${nuevos.length} semanas adicionales (página ${siguientePagina}).`);
    } catch (err) {
      console.error(`[BalanceSemanal] ❌ Error al paginar saldos semanales (página ${siguientePagina}):`, err.message || err);
      setHaySiguiente(false);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error de Paginación',
        mensaje: err.message || 'No se pudieron cargar más registros semanales.',
      });
    } finally {
      setCargandoMas(false);
    }
  }, [cargandoMas, haySiguiente, pagina, construirParametrosQuery]);

  // Observer para Scroll Infinito en el panel de semanas
  useEffect(() => {
    if (!centinelaRef.current || !haySiguiente || cargandoSemanas) return;

    const observador = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && haySiguiente && !cargandoMas) {
          cargarMasSemanas();
        }
      },
      { threshold: 0.1 }
    );

    observador.observe(centinelaRef.current);
    return () => observador.disconnect();
  }, [haySiguiente, cargandoMas, cargandoSemanas, cargarMasSemanas]);

  useEffect(() => {
    cargarSaldosSemanales();
  }, [cargarSaldosSemanales]);

  // Cargar requerimientos de la semana cuando cambia la semana seleccionada
  useEffect(() => {
    if (!semanaSeleccionada) return;
    setCategoriaFiltro(null);

    const cargarRequerimientosDeSemana = async () => {
      setCargandoRequerimientos(true);
      try {
        let paramQuery = '';
        if (semanaSeleccionada.requerimientos) {
          const idsStr = Array.isArray(semanaSeleccionada.requerimientos)
            ? semanaSeleccionada.requerimientos.map((r) => (typeof r === 'object' ? r.id : r)).join(',')
            : String(semanaSeleccionada.requerimientos);
          paramQuery = `id__in=${idsStr}`;
        } else {
          paramQuery = `saldo_semanal_id=${semanaSeleccionada.id}`;
        }

        const res = await fetchAuth(
          `${API_URL}/Requerimiento_CajaChica/?format=json&top=1000&${paramQuery}`
        );
        if (res.ok) {
          const data = await res.json();
          const lista = data.results ?? data;
          const ordenadas = Array.isArray(lista) ? lista : [];
          setRequerimientosSemana(ordenadas);
          console.log(`[BalanceSemanal] ✅ Cargados ${ordenadas.length} requerimientos para la semana ${semanaSeleccionada.codigo_cierre || semanaSeleccionada.id}.`);
        } else {
          // Reintento con filtro directo alternativo
          const resAlt = await fetchAuth(
            `${API_URL}/Requerimiento_CajaChica/?format=json&top=1000&saldo_semanal_id=${semanaSeleccionada.id}`
          );
          if (resAlt.ok) {
            const dataAlt = await resAlt.json();
            const listaAlt = dataAlt.results ?? dataAlt;
            const ordenadasAlt = Array.isArray(listaAlt) ? listaAlt : [];
            setRequerimientosSemana(ordenadasAlt);
            console.log(`[BalanceSemanal] ✅ Cargados ${ordenadasAlt.length} requerimientos para la semana ${semanaSeleccionada.codigo_cierre || semanaSeleccionada.id}.`);
          } else {
            const errorDetallado = await extraerMensajeError(res);
            throw new Error(errorDetallado);
          }
        }
      } catch (err) {
        console.error(`[BalanceSemanal] ❌ Error al cargar requerimientos de la semana:`, err.message || err);
        setRequerimientosSemana([]);
        setNotificacion({
          tipo: 'error',
          titulo: 'Error al Cargar Requerimientos',
          mensaje: err.message || 'No se pudieron obtener los requerimientos asociados.',
        });
      } finally {
        setCargandoRequerimientos(false);
      }
    };

    cargarRequerimientosDeSemana();
  }, [semanaSeleccionada]);

  // Asegurar carga de comprobantes si el requerimiento no traía el detalle anidado
  useEffect(() => {
    if (!solicitudDetalle) {
      setDetallesCargadosManual(null);
      return;
    }

    const itemsExistentes = solicitudDetalle.detalle || solicitudDetalle.detalles;
    if (Array.isArray(itemsExistentes) && itemsExistentes.length > 0) {
      setDetallesCargadosManual(itemsExistentes);
      console.log(`[BalanceSemanal] ✅ Mostrando ${itemsExistentes.length} comprobantes para Requerimiento #${solicitudDetalle.id}.`);
    } else {
      const cargarDetallesRemotos = async () => {
        setCargandoDetalleSolicitud(true);
        try {
          // 1. Probar requerimiento individual serializado
          const resReq = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${solicitudDetalle.id}/?format=json`);
          if (resReq.ok) {
            const dataReq = await resReq.json();
            const itemsReq = dataReq.detalle || dataReq.detalles;
            if (Array.isArray(itemsReq) && itemsReq.length > 0) {
              setDetallesCargadosManual(itemsReq);
              console.log(`[BalanceSemanal] ✅ Cargados ${itemsReq.length} comprobantes para Requerimiento #${solicitudDetalle.id}.`);
              return;
            }
          }

          // 2. Fallback complementario vía RC_Detalle
          const resDet = await fetchAuth(`${API_URL}/RC_Detalle/?requerimiento_id=${solicitudDetalle.id}&format=json`);
          if (resDet.ok) {
            const dataDet = await resDet.json();
            const listaDet = dataDet.results ?? (Array.isArray(dataDet) ? dataDet : []);
            setDetallesCargadosManual(listaDet);
            console.log(`[BalanceSemanal] ✅ Cargados ${listaDet.length} comprobantes desde RC_Detalle para Requerimiento #${solicitudDetalle.id}.`);
          } else {
            console.warn(`[BalanceSemanal] ⚠️ No se encontraron comprobantes para Requerimiento #${solicitudDetalle.id}`);
            setDetallesCargadosManual([]);
          }
        } catch (errDet) {
          console.error(`[BalanceSemanal] ❌ Error al cargar comprobantes de Requerimiento #${solicitudDetalle.id}:`, errDet.message || errDet);
          setDetallesCargadosManual([]);
        } finally {
          setCargandoDetalleSolicitud(false);
        }
      };
      cargarDetallesRemotos();
    }
  }, [solicitudDetalle]);

  // ============================================================================
  // GESTIÓN DE EDICIÓN DE REQUERIMIENTOS (GERENTE DE OPERACIONES / SUPERUSUARIOS)
  // ============================================================================

  const manejarEditarRequerimiento = async (req) => {
    if (!puedeEditarRequerimientos || !req) return;

    // Si ya tiene los comprobantes completos en memoria como array de objetos
    const detallesExistentes = req.detalle || req.detalles;
    if (
      Array.isArray(detallesExistentes) &&
      detallesExistentes.length > 0 &&
      typeof detallesExistentes[0] === 'object'
    ) {
      navigate('/nueva-solicitud', { state: { requerimientoAEditar: req, desdeRuta: '/balance' } });
      return;
    }

    // Si solo tiene IDs o URLs, obtener el requerimiento completo con sus comprobantes
    try {
      const resReq = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${req.id}/?format=json`);
      if (resReq.ok) {
        const dataReq = await resReq.json();
        const itemsReq = dataReq.detalle || dataReq.detalles;
        if (Array.isArray(itemsReq) && itemsReq.length > 0 && typeof itemsReq[0] === 'object') {
          navigate('/nueva-solicitud', { state: { requerimientoAEditar: dataReq, desdeRuta: '/balance' } });
          return;
        }
      }

      // Fallback complementario desde RC_Detalle
      const resDet = await fetchAuth(`${API_URL}/RC_Detalle/?requerimiento_id=${req.id}&format=json`);
      if (resDet.ok) {
        const dataDet = await resDet.json();
        const listaDet = dataDet.results ?? (Array.isArray(dataDet) ? dataDet : []);
        const reqConDetalles = {
          ...req,
          detalle: listaDet,
          detalles: listaDet,
        };
        navigate('/nueva-solicitud', { state: { requerimientoAEditar: reqConDetalles, desdeRuta: '/balance' } });
        return;
      }

      navigate('/nueva-solicitud', { state: { requerimientoAEditar: req, desdeRuta: '/balance' } });
    } catch (err) {
      console.error(`[BalanceSemanal] Error al obtener detalles del requerimiento #${req.id} para edición:`, err);
      navigate('/nueva-solicitud', { state: { requerimientoAEditar: req, desdeRuta: '/balance' } });
    }
  };

  // ============================================================================
  // GESTIÓN DE REEMBOLSO DE CIERRE SEMANAL (GERENTE DE OPERACIONES / SUPERUSUARIOS)
  // ============================================================================

  const alternarReembolsoSemana = async (semTarget) => {
    const semanaAActualizar = semTarget || semanaSeleccionada;
    if (!semanaAActualizar || actualizandoReembolso) return;

    const nuevoEstado = !semanaAActualizar.reembolsado;
    setActualizandoReembolso(true);

    try {
      // 1. PATCH directo a RC_SaldoSemanal/<id>/
      const res = await fetchAuth(`${API_URL}/RC_SaldoSemanal/${semanaAActualizar.id}/?format=json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reembolsado: nuevoEstado }),
      });

      if (!res.ok) {
        const errorDetallado = await extraerMensajeError(res);
        throw new Error(errorDetallado);
      }

      const saldoActualizado = await res.json();
      const estadoFinal = Boolean(saldoActualizado?.reembolsado ?? nuevoEstado);

      // Actualizar estado en la lista local de saldos semanales
      setSaldosSemanales((prev) =>
        prev.map((s) => (s.id === semanaAActualizar.id ? { ...s, ...saldoActualizado, reembolsado: estadoFinal } : s))
      );

      // Actualizar la semana seleccionada si coincide
      if (semanaSeleccionada?.id === semanaAActualizar.id) {
        setSemanaSeleccionada((prev) => ({ ...prev, ...saldoActualizado, reembolsado: estadoFinal }));
      }

      setNotificacion({
        tipo: 'exito',
        titulo: estadoFinal ? 'Semana Marcada como Reembolsada' : 'Semana Marcada como Pendiente',
        mensaje: `El saldo ${semanaAActualizar.codigo_cierre || `#${semanaAActualizar.id}`} fue actualizado a: ${
          estadoFinal ? 'Reembolsado por Tesorería' : 'Falta Reembolsar'
        }.`,
      });
    } catch (err) {
      console.error('[BalanceSemanal] ❌ Error al actualizar estado de reembolso:', err);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Cambiar Estado de Reembolso',
        mensaje: err.message || 'No se pudo actualizar el estado de reembolso en el servidor.',
      });
    } finally {
      setActualizandoReembolso(false);
    }
  };

  // ============================================================================
  // REVERSIÓN DE CIERRE SEMANAL (GERENTE DE OPERACIONES / SUPERUSUARIOS)
  // ============================================================================

  const ejecutarRevertirCierre = async () => {
    if (!semanaSeleccionada || revirtiendoCierre) return;
    setRevirtiendoCierre(true);
    try {
      const idSaldo = semanaSeleccionada.id;
      const codigoSemana = semanaSeleccionada.codigo_cierre || `#${idSaldo}`;

      // 1. Intentar endpoint dedicado del backend: POST /RC_SaldoSemanal/<ID>/revertir-cierre/
      let res = await fetchAuth(`${API_URL}/RC_SaldoSemanal/${idSaldo}/revertir-cierre/?format=json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      // 2. Fallback complementario: DELETE /RC_SaldoSemanal/<ID>/ si responde 404 o 405
      if (!res.ok && (res.status === 404 || res.status === 405)) {
        res = await fetchAuth(`${API_URL}/RC_SaldoSemanal/${idSaldo}/?format=json`, {
          method: 'DELETE',
        });
      }

      if (!res.ok) {
        const errorDetallado = await extraerMensajeError(res);
        throw new Error(errorDetallado);
      }

      setNotificacion({
        tipo: 'exito',
        titulo: 'Cierre Semanal Revertido',
        mensaje: `Se eliminó el registro de saldo ${codigoSemana} y los requerimientos quedaron liberados en estado Liquidado (LQ).`,
      });

      setMostrarModalRevertir(false);
      setSemanaSeleccionada(null);
      setRequerimientosSemana([]);

      // Recargar lista de saldos semanales
      await cargarSaldosSemanales();
    } catch (err) {
      console.error('[BalanceSemanal] ❌ Error al revertir cierre semanal:', err);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Revertir Cierre',
        mensaje: err.message || 'No se pudo revertir el cierre semanal en el servidor.',
      });
    } finally {
      setRevirtiendoCierre(false);
    }
  };

  // ============================================================================
  // FILTRADO DE SEMANAS Y REQUERIMIENTOS
  // ============================================================================

  const semanasFiltradas = useMemo(() => {
    return saldosSemanales.filter((sem) => {
      // Filtro local de respaldo por reembolso
      if (filtroReembolso === 'PENDIENTES' && Boolean(sem.reembolsado)) return false;
      if (filtroReembolso === 'REEMBOLSADOS' && !sem.reembolsado) return false;

      // Filtro local de respaldo por mes
      if (mesFiltro !== 'TODOS') {
        const fechaRef = sem.fecha_fin || sem.fecha_inicio || '';
        const mesSemana = fechaRef.slice(5, 7);
        if (mesSemana && mesSemana !== mesFiltro) return false;
      }

      if (busqueda.trim() !== '') {
        const query = busqueda.toLowerCase().trim();
        const querySinHash = query.replace(/^#/, '');
        const idTexto = String(sem.id || '').toLowerCase();
        const codigoTexto = (sem.codigo_cierre || '').toLowerCase();
        const tieneReq = (sem.requerimientos || []).some((r) => {
          const idReq = typeof r === 'object' ? String(r.id || '') : String(r);
          const nombreSol = typeof r === 'object' ? obtenerNombreSolicitante(r.usuario_id).toLowerCase() : '';
          return idReq === querySinHash || idReq.includes(querySinHash) || nombreSol.includes(query);
        });
        return idTexto === querySinHash || idTexto.includes(querySinHash) || codigoTexto.includes(query) || tieneReq;
      }

      return true;
    });
  }, [saldosSemanales, mesFiltro, filtroReembolso, busqueda]);

  // Búsqueda Inteligente: En memoria primero; si no hay coincidencias o se busca por ID no cargado, consultar BD
  useEffect(() => {
    const termino = busqueda.trim();
    if (!termino) {
      setBuscandoRemoto(false);
      return;
    }

    const idLimpio = termino.replace(/^#/, '').trim();
    const esIdNumerico = /^\d+$/.test(idLimpio);
    const idEncontradoEnMemoria = esIdNumerico && saldosSemanales.some((s) => String(s.id) === idLimpio);

    // Si ya existe en memoria el ID o la búsqueda de texto ya tiene resultados locales, evitar consultar a la BD
    if (idEncontradoEnMemoria) return;
    if (!esIdNumerico && semanasFiltradas.length > 0) return;

    const temporizador = setTimeout(async () => {
      setBuscandoRemoto(true);
      try {
        if (esIdNumerico) {
          // 1. Probar si es ID directo de un Saldo Semanal
          const resSemana = await fetchAuth(`${API_URL}/RC_SaldoSemanal/${idLimpio}/?format=json`);
          if (resSemana.ok) {
            const semana = await resSemana.json();
            setSaldosSemanales((prev) => {
              const existe = prev.some((s) => s.id === semana.id);
              return existe ? prev : [semana, ...prev];
            });
            setSemanaSeleccionada(semana);
            return;
          }

          // 2. Si no es saldo semanal, comprobar si es ID de un requerimiento y traer su semana
          const resReq = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/${idLimpio}/?format=json`);
          if (resReq.ok) {
            const req = await resReq.json();
            const semanaId = req.saldo_semanal_id || (typeof req.saldo_semanal === 'object' ? req.saldo_semanal?.id : req.saldo_semanal);
            if (semanaId) {
              const resSem = await fetchAuth(`${API_URL}/RC_SaldoSemanal/${semanaId}/?format=json`);
              if (resSem.ok) {
                const semanaEncontrada = await resSem.json();
                setSaldosSemanales((prev) => {
                  const existe = prev.some((s) => s.id === semanaEncontrada.id);
                  return existe ? prev : [semanaEncontrada, ...prev];
                });
                setSemanaSeleccionada(semanaEncontrada);
              }
            }
          }
        } else {
          // Búsqueda general en BD por texto o código de cierre
          const params = new URLSearchParams({
            format: 'json',
            search: termino,
          });
          const res = await fetchAuth(`${API_URL}/RC_SaldoSemanal/?${params.toString()}`);
          if (res.ok) {
            const data = await res.json();
            const lista = data.results ?? (Array.isArray(data) ? data : []);
            if (lista.length > 0) {
              setSaldosSemanales((prev) => {
                const idsExistentes = new Set(prev.map((s) => s.id));
                const nuevos = lista.filter((s) => !idsExistentes.has(s.id));
                return nuevos.length > 0 ? [...prev, ...nuevos] : prev;
              });
              setSemanaSeleccionada(lista[0]);
            }
          }
        }
      } catch (err) {
        console.warn('[BalanceSemanal] Búsqueda remota sin resultados:', err.message);
      } finally {
        setBuscandoRemoto(false);
      }
    }, 400);

    return () => clearTimeout(temporizador);
    // Se vigila saldosSemanales.length (no la lista completa) para no reprogramar la búsqueda remota
    // cada vez que cambia un registro ya cargado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda, saldosSemanales.length, semanasFiltradas.length]);

  const requerimientosFiltradosPorCategoria = useMemo(() => {
    if (!categoriaFiltro) return requerimientosSemana;
    return requerimientosSemana.filter((req) => {
      const listaDet = req.detalle || req.detalles || [];
      return listaDet.some((det) => {
        const costo = parseFloat(det.costo || 0);
        if (isNaN(costo) || costo <= 0) return false;
        const nombreCat =
          det.subgasto_id?.tipogasto_id?.nombre ||
          det.subgasto_id?.nombre ||
          (typeof det.subgasto_id === 'string' ? det.subgasto_id : 'Otros Gastos');
        return nombreCat === categoriaFiltro;
      });
    });
  }, [requerimientosSemana, categoriaFiltro]);

  // Desglose por categorías de gasto de la semana activa
  const desgloseCategoriasSemana = useMemo(() => {
    if (!requerimientosSemana || requerimientosSemana.length === 0) return [];

    const mapaCategorias = {};
    let totalGeneral = 0;

    requerimientosSemana.forEach((req) => {
      const listaDet = req.detalle || req.detalles || [];
      listaDet.forEach((det) => {
        const costo = parseFloat(det.costo || 0);
        if (isNaN(costo) || costo <= 0) return;
        const nombreCat = det.subgasto_id?.tipogasto_id?.nombre || det.subgasto_id?.nombre || (typeof det.subgasto_id === 'string' ? det.subgasto_id : 'Otros Gastos');
        mapaCategorias[nombreCat] = (mapaCategorias[nombreCat] || 0) + costo;
        totalGeneral += costo;
      });
    });

    return Object.entries(mapaCategorias)
      .map(([nombre, monto]) => ({
        nombre,
        monto,
        porcentaje: totalGeneral > 0 ? (monto / totalGeneral) * 100 : 0,
      }))
      .sort((a, b) => b.monto - a.monto);
  }, [requerimientosSemana]);

  // Desglose multi-tabla por solicitante para el reporte en PDF (solo registros Tipo C con costo mayor a cero)
  const reportePorSolicitante = useMemo(() => {
    if (!requerimientosSemana || requerimientosSemana.length === 0) return [];

    const grupos = {};

    requerimientosSemana.forEach((req) => {
      const idUsuario = typeof req.usuario_id === 'object' ? req.usuario_id?.id : req.usuario_id;
      const nombreUsuario = obtenerNombreSolicitante(req.usuario_id);
      const clave = String(idUsuario || nombreUsuario);

      const listaDet = req.detalle || req.detalles || [];
      if (listaDet.length > 0) {
        // Filtrar exclusivamente gastos de Tipo C (Sin factura) con importe mayor a cero (ignorar sustentaciones en 0)
        const detallesTipoC = listaDet.filter((det) => {
          const costoVal = parseFloat(det.costo || 0);
          return resolverClaveTipoIndividual(det) === 'C' && !isNaN(costoVal) && costoVal > 0;
        });
        if (detallesTipoC.length === 0) return;

        if (!grupos[clave]) {
          grupos[clave] = {
            idUsuario,
            nombre: nombreUsuario,
            cantidadSolicitudes: 0,
            totalLiquidado: 0,
            totalGastado: 0,
            gastos: [],
          };
        }

        grupos[clave].cantidadSolicitudes += 1;

        detallesTipoC.forEach((det) => {
          const costoVal = parseFloat(det.costo || 0);
          grupos[clave].totalGastado += costoVal;
          grupos[clave].totalLiquidado += costoVal;

          const esTaxi = esGastoTipoTaxi(det);
          const { ruta } = resolverRutaOEntidad(det, entidades);

          grupos[clave].gastos.push({
            reqId: req.id,
            fecha: det.fecha_gasto || req.fecha_solicitud,
            subgasto: det.subgasto_id?.nombre || (typeof det.subgasto_id === 'string' ? det.subgasto_id : 'Gasto general'),
            categoria: det.subgasto_id?.tipogasto_id?.nombre || '',
            ruta: esTaxi && ruta ? ruta : '-',
            nroFactura: det.nro_factura || det.detalle || 'Comprobante',
            nroRuc: det.nro_ruc || '—',
            costo: costoVal,
          });
        });
      } else {
        // Si no tiene listaDet anidada, verificar si el requerimiento es Tipo C con gasto positivo
        const tipoReq = obtenerTipoCaja(req).tipo;
        if (tipoReq !== 'C') return;

        const gastadoReq = parseFloat(req.total_gastado || req.monto_solicitado || 0);
        if (isNaN(gastadoReq) || gastadoReq <= 0) return;

        if (!grupos[clave]) {
          grupos[clave] = {
            idUsuario,
            nombre: nombreUsuario,
            cantidadSolicitudes: 0,
            totalLiquidado: 0,
            totalGastado: 0,
            gastos: [],
          };
        }

        grupos[clave].cantidadSolicitudes += 1;
        grupos[clave].totalGastado += gastadoReq;
        grupos[clave].totalLiquidado += gastadoReq;

        grupos[clave].gastos.push({
          reqId: req.id,
          fecha: req.fecha_solicitud,
          subgasto: req.obs || 'Rendición de gastos',
          categoria: 'General',
          ruta: '-',
          nroFactura: `Req #${req.id}`,
          nroRuc: '—',
          costo: gastadoReq,
        });
      }
    });

    return Object.values(grupos).sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [requerimientosSemana, entidades]);

  // ============================================================================
  // EXPORTACIÓN E IMPRESIÓN AISLADA DEL DOCUMENTO
  // ============================================================================

  // Imprime exclusivamente la hoja de reporte dentro de un iframe aislado
  const manejarImprimirSoloDocumento = () => {
    const contenedor = document.getElementById('hoja-reporte-imprimible');
    if (!contenedor) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="utf-8" />
          <title>Reporte_Semanal_${semanaSeleccionada?.codigo_cierre || 'CajaChica'}</title>
          <style>
            @page {
              size: A4 portrait;
              margin: 10mm 8mm;
            }
            * {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
              color: #0f172a;
              margin: 0;
              padding: 0;
              background: #fff;
              font-size: 11px;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 10px;
            }
            th, td {
              border: 1px solid #cbd5e1;
              padding: 4px 6px;
            }
            th {
              background-color: #f1f5f9;
              font-weight: 700;
            }
            .seccion-solicitante {
              page-break-inside: avoid !important;
              break-inside: avoid !important;
              margin-bottom: 14px;
              border: 1px solid #cbd5e1;
              border-radius: 6px;
              overflow: hidden;
            }
            .cabecera-solicitante {
              background-color: #f8fafc;
              padding: 6px 8px;
              font-weight: bold;
              display: flex;
              justify-content: space-between;
              border-bottom: 1px solid #cbd5e1;
            }
          </style>
        </head>
        <body>
          ${contenedor.innerHTML}
        </body>
      </html>
    `);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }, 450);
  };

  // Descargar el reporte oficial en formato PDF generado por el backend vía action exportar_pdf
  const manejarGuardarPDF = async (semanaParam = null) => {
    const semana = semanaParam && typeof semanaParam === 'object' && (semanaParam.id || semanaParam.url)
      ? semanaParam
      : semanaSeleccionada;
    if (!semana) return;

    setDescargandoPdf(true);
    try {
      const urlsCandidatas = [];

      // 1. Si el registro tiene URL hipervinculada, usar directamente url + exportar_pdf/
      if (semana.url) {
        const urlBase = semana.url.replace(/\/$/, '');
        urlsCandidatas.push(`${urlBase}/exportar_pdf/`);
      }

      // 2. Rutas directas por ID
      if (semana.id) {
        urlsCandidatas.push(`${API_URL}/api/cajachica/RC_SaldoSemanal/${semana.id}/exportar_pdf/`);
        urlsCandidatas.push(`${API_URL}/RC_SaldoSemanal/${semana.id}/exportar_pdf/`);
      }

      // 3. Rutas por codigo_cierre
      if (semana.codigo_cierre) {
        urlsCandidatas.push(
          `${API_URL}/api/cajachica/RC_SaldoSemanal/exportar_pdf/?codigo_cierre=${encodeURIComponent(semana.codigo_cierre.trim())}`
        );
        urlsCandidatas.push(
          `${API_URL}/RC_SaldoSemanal/exportar_pdf/?codigo_cierre=${encodeURIComponent(semana.codigo_cierre.trim())}`
        );
      }

      let respuesta = null;
      let exito = false;

      for (const ruta of urlsCandidatas) {
        try {
          const res = await fetchAuth(ruta, {
            headers: {
              Accept: 'application/pdf, application/octet-stream, */*',
            },
          });
          if (res.ok) {
            respuesta = res;
            exito = true;
            break;
          }
        } catch (e) {
          console.warn(`[BalanceSemanal] Intento fallido en ${ruta}:`, e);
        }
      }

      if (!exito || !respuesta) {
        const errorMsg = respuesta
          ? await extraerMensajeError(respuesta)
          : 'No se pudo conectar con el servidor para exportar el archivo PDF.';
        throw new Error(errorMsg);
      }

      const blob = await respuesta.blob();

      // Extraer nombre de archivo desde Content-Disposition del backend si está presente
      let nombreArchivo = `Reporte Semanal - ${semana.codigo_cierre || semana.id}.pdf`;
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
        titulo: 'Reporte PDF Descargado',
        mensaje: `Se descargó con éxito el archivo "${nombreArchivo}".`,
      });
    } catch (err) {
      console.error('[BalanceSemanal] Error al descargar PDF:', err);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Exportar PDF',
        mensaje: err.message || 'Ocurrió un error al generar el archivo PDF desde el servidor.',
      });
    } finally {
      setDescargandoPdf(false);
    }
  };

  // Exportar el desglose semanal en formato Excel oficial (.xlsx) generado por el backend
  const manejarDescargarExcel = async (semanaParam = null) => {
    const semana = semanaParam && typeof semanaParam === 'object' && (semanaParam.id || semanaParam.url) ? semanaParam : semanaSeleccionada;
    if (!semana) return;

    setDescargandoExcel(true);
    try {
      const urlsCandidatas = [];

      // Priorizar url + exportar_excel/ si el registro viene serializado con su URL
      if (semana.url) {
        const urlBase = semana.url.replace(/\/$/, '');
        urlsCandidatas.push(`${urlBase}/exportar_excel/`);
      }

      if (semana.id) {
        urlsCandidatas.push(`${API_URL}/api/cajachica/RC_SaldoSemanal/${semana.id}/exportar_excel/`);
      }
      if (semana.codigo_cierre) {
        urlsCandidatas.push(
          `${API_URL}/api/cajachica/RC_SaldoSemanal/exportar_excel/?codigo_cierre=${encodeURIComponent(semana.codigo_cierre.trim())}`
        );
      }
      if (semana.id) {
        urlsCandidatas.push(`${API_URL}/RC_SaldoSemanal/${semana.id}/exportar_excel/`);
      }
      if (semana.codigo_cierre) {
        urlsCandidatas.push(
          `${API_URL}/RC_SaldoSemanal/exportar_excel/?codigo_cierre=${encodeURIComponent(semana.codigo_cierre.trim())}`
        );
      }

      let respuesta = null;
      let exito = false;

      for (const ruta of urlsCandidatas) {
        try {
          const res = await fetchAuth(ruta, {
            headers: {
              Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/octet-stream, */*',
            },
          });
          if (res.ok) {
            respuesta = res;
            exito = true;
            break;
          }
        } catch (e) {
          console.warn(`[BalanceSemanal] Intento fallido en ${ruta}:`, e);
        }
      }

      if (!exito || !respuesta) {
        const errorMsg = respuesta
          ? await extraerMensajeError(respuesta)
          : 'No se pudo conectar con el servidor para exportar el archivo Excel.';
        throw new Error(errorMsg);
      }

      const blob = await respuesta.blob();

      // Extraer nombre de archivo desde Content-Disposition del backend si está presente
      let nombreArchivo = `Reporte de Gastos de Caja Chica - ${semana.codigo_cierre || semana.id}.xlsx`;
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
        titulo: 'Reporte Excel Descargado',
        mensaje: `Se descargó con éxito el archivo "${nombreArchivo}".`,
      });
    } catch (err) {
      console.error('[BalanceSemanal] Error al descargar Excel:', err);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Exportar Excel',
        mensaje: err.message || 'Ocurrió un error al generar el archivo Excel desde el servidor.',
      });
    } finally {
      setDescargandoExcel(false);
    }
  };

  // Envío del reporte por correo electrónico con adjuntos oficiales desde el backend
  const manejarEnviarCorreo = async (e) => {
    if (e) e.preventDefault();
    if (!semanaSeleccionada) return;

    const listaDestinos = correoDestinatarios
      .split(/[,;\n]/)
      .map((d) => d.trim())
      .filter((d) => Boolean(d));

    if (listaDestinos.length === 0) {
      setNotificacion({
        tipo: 'error',
        titulo: 'Destinatario requerido',
        mensaje: 'Por favor ingrese al menos un correo electrónico de destino.',
      });
      return;
    }

    setEnviandoCorreo(true);
    try {
      const urlsCandidatas = [];

      if (semanaSeleccionada.id) {
        urlsCandidatas.push(`${API_URL}/RC_SaldoSemanal/${semanaSeleccionada.id}/enviar_correo/`);
        urlsCandidatas.push(`${API_URL}/api/cajachica/RC_SaldoSemanal/${semanaSeleccionada.id}/enviar_correo/`);
        urlsCandidatas.push(`${API_URL}/RC_SaldoSemanal/${semanaSeleccionada.id}/enviar-correo/`);
      }

      if (semanaSeleccionada.url) {
        const urlBase = semanaSeleccionada.url.replace(/\/$/, '');
        urlsCandidatas.push(`${urlBase}/enviar_correo/`);
        urlsCandidatas.push(`${urlBase}/enviar-correo/`);
      }

      let resExito = null;
      let errorMsg = null;

      for (const ruta of urlsCandidatas) {
        try {
          const res = await fetchAuth(ruta, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, */*',
            },
            body: JSON.stringify({
              destinatarios: listaDestinos,
              to: listaDestinos,
              asunto: `Reporte de Caja Chica - ${semanaSeleccionada.codigo_cierre || semanaSeleccionada.id}`,
              cuerpo: correoMensaje,
              mensaje: correoMensaje,
            }),
          });
          if (res.ok) {
            resExito = res;
            break;
          } else {
            errorMsg = await extraerMensajeError(res);
          }
        } catch (e) {
          console.warn(`[BalanceSemanal] Intento de envío en ${ruta} falló:`, e);
        }
      }

      if (!resExito) {
        throw new Error(errorMsg || 'No se pudo enviar el correo desde el servidor.');
      }

      setNotificacion({
        tipo: 'exito',
        titulo: 'Correo Enviado con Éxito',
        mensaje: `Se envió el reporte con los adjuntos en Excel y PDF a: ${listaDestinos.join(', ')}.`,
      });
      setMostrarModalCorreo(false);
    } catch (err) {
      console.error('[BalanceSemanal] Error al enviar correo:', err);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Enviar Correo',
        mensaje: err.message || 'Ocurrió un error al enviar el correo con los reportes.',
      });
    } finally {
      setEnviandoCorreo(false);
    }
  };

  // ============================================================================
  // IMPORTACIÓN DESDE EXCEL (requerimientos cerrados con IDs hacia el balance)
  // ============================================================================

  const cerrarModalImportar = () => {
    if (importandoExcel) return;
    setModalImportarAbierto(false);
    setArchivoExcelImportar(null);
    setResultadoImportacion(null);
    setSimularImportacion(true);
  };

  /** Descarga el Excel de respuesta (RESUMEN, RECHAZADOS con motivo, IMPORTADOS) que devuelve el backend. */
  const descargarExcelRespuesta = (archivo) => {
    if (!archivo?.contenido_base64) return;
    const binario = atob(archivo.contenido_base64);
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
    const url = URL.createObjectURL(
      new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    );
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = archivo.nombre || 'IMPORTACION_CAJA_CHICA_RESPUESTA.xlsx';
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const manejarImportarExcel = async () => {
    if (!archivoExcelImportar) {
      setNotificacion({ tipo: 'error', titulo: 'Archivo requerido', mensaje: 'Seleccione un archivo Excel (.xlsx).' });
      return;
    }

    setImportandoExcel(true);
    setResultadoImportacion(null);
    try {
      const cuerpo = new FormData();
      cuerpo.append('archivo', archivoExcelImportar);
      cuerpo.append('simular', simularImportacion ? 'true' : 'false');

      const res = await fetchAuth(`${API_URL}/Requerimiento_CajaChica/importar_excel/`, {
        method: 'POST',
        body: cuerpo,
      });
      if (!res.ok) throw new Error(await extraerMensajeError(res));

      const resultado = await res.json();
      setResultadoImportacion(resultado);
      descargarExcelRespuesta(resultado.archivo_respuesta);

      if (!resultado.simulacion) await cargarSaldosSemanales(true);

      const accion = resultado.simulacion ? 'son válidos' : 'se importaron';
      setNotificacion({
        tipo: resultado.rechazados > 0 ? 'advertencia' : 'success',
        titulo: resultado.simulacion ? 'Validación Completada (no se grabó)' : 'Importación Completada',
        mensaje: `${resultado.creados} registros ${accion}; ${resultado.rechazados} rechazados. Se descargó el Excel de respuesta.`,
      });
    } catch (err) {
      console.error('[BalanceSemanal] Error al importar Excel:', err);
      setNotificacion({
        tipo: 'error',
        titulo: 'Error al Importar',
        mensaje: err.message || 'Error al importar archivo Excel.',
      });
    } finally {
      setImportandoExcel(false);
    }
  };

  // ============================================================================
  // RENDERIZADO
  // ============================================================================

  const saldoInicialVal = parseFloat(semanaSeleccionada?.saldo_inicial || 4000);
  const totalGastoVal = parseFloat(semanaSeleccionada?.total_gasto || 0);
  const saldoFinalVal = parseFloat(semanaSeleccionada?.saldo_final || (saldoInicialVal - totalGastoVal));
  const nuevoIngresoVal = parseFloat(semanaSeleccionada?.nuevo_ingreso || totalGastoVal);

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

      {/* Encabezado Principal (Fijo) */}
      <div className="flex items-center justify-between shrink-0">
        <div>
          <h1 className="text-xl font-black text-brand-dark tracking-tight p-0 m-0">Balance Histórico Semanal</h1>
          <p className="text-xs text-gray-400 mt-0.5 p-0 m-0">
            Control cronológico de cierres de caja, arqueo de fondos y emisión de reportes oficiales.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={cargarSaldosSemanales}
            disabled={cargandoSemanas}
            className="p-2 rounded-2xl border border-gray-200 hover:border-brand-primary text-gray-500 hover:text-brand-primary bg-white transition-all disabled:opacity-50 shadow-sm"
            title="Recargar balances"
          >
            <RefreshCw size={15} className={cargandoSemanas ? 'animate-spin text-brand-primary' : ''} />
          </button>

          {/* Botón Importar Excel (requerimientos cerrados hacia el balance) */}
          {puedeEditarRequerimientos && (
            <button
              type="button"
              onClick={() => setModalImportarAbierto(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-white border border-gray-200 hover:border-brand-primary text-gray-700 hover:text-brand-primary text-xs font-bold shadow-xs hover:scale-[1.02] active:scale-[0.98] transition-all"
              title="Importar registros cerrados desde Excel (.xlsx)"
            >
              <Upload size={15} />
              <span className="hidden sm:inline">Importar Excel</span>
            </button>
          )}

          {semanaSeleccionada && (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => manejarDescargarExcel()}
                disabled={descargandoExcel}
                className="flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md shadow-emerald-600/20 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50"
                title="Descargar Reporte en Excel (.xlsx)"
              >
                <FileSpreadsheet size={15} className={descargandoExcel ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">
                  {descargandoExcel ? 'Descargando...' : 'Exportar Excel'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => manejarGuardarPDF()}
                disabled={descargandoPdf}
                className="flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-600/20 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50"
                title="Descargar Reporte en PDF (.pdf)"
              >
                <Download size={15} className={descargandoPdf ? 'animate-spin' : ''} />
                <span className="hidden sm:inline">
                  {descargandoPdf ? 'Descargando...' : 'Exportar PDF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMostrarModalCorreo(true)}
                className="flex items-center gap-2 px-3 py-2 sm:px-4 sm:py-2 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black shadow-md shadow-sky-600/20 hover:scale-[1.02] active:scale-[0.98] transition-all"
                title="Enviar Reporte por Correo"
              >
                <Mail className="w-5 h-5 sm:w-4 sm:h-4 shrink-0" />
                <span className="tracking-wide hidden sm:inline">Enviar Correo</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Barra de Filtros y Búsqueda */}
      <div className="bg-white px-3 py-2 sm:px-4 sm:py-2.5 rounded-2xl border border-gray-100 shadow-sm shrink-0 flex flex-col lg:flex-row items-center justify-between gap-2.5">
        <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full lg:w-auto flex-1">
          <div className="relative w-full sm:w-72">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar por código de cierre o ID..."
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

          {/* Filtro por Reembolso de Tesorería */}
          <div className="flex items-center gap-1 bg-gray-100/70 p-1 rounded-xl w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setFiltroReembolso('PENDIENTES')}
              className={`flex-1 sm:flex-none px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                filtroReembolso === 'PENDIENTES'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'text-gray-500 hover:text-gray-800'
              }`}
              title="Cierres de caja que aún no han sido reembolsados por Tesorería"
            >
              Falta reembolsar
            </button>
            <button
              type="button"
              onClick={() => setFiltroReembolso('REEMBOLSADOS')}
              className={`flex-1 sm:flex-none px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                filtroReembolso === 'REEMBOLSADOS'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-gray-500 hover:text-gray-800'
              }`}
              title="Cierres de caja reembolsados formalmente por Tesorería"
            >
              Reembolsados
            </button>
            <button
              type="button"
              onClick={() => setFiltroReembolso('TODOS')}
              className={`flex-1 sm:flex-none px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                filtroReembolso === 'TODOS'
                  ? 'bg-brand-primary text-white shadow-xs'
                  : 'text-gray-500 hover:text-gray-800'
              }`}
              title="Ver todos los registros de balance (obtiene los últimos 10)"
            >
              Todos (10)
            </button>
          </div>
        </div>

        {/* Filtro por Mes Dinámico */}
        <div className="flex items-center gap-1.5 overflow-x-auto w-full lg:w-auto no-scrollbar shrink-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 shrink-0 hidden sm:inline">
            Mes:
          </span>
          {listaMeses.map((m) => (
            <button
              key={`${m.clave}-${m.anio || 'all'}`}
              onClick={() => setMesFiltro(m.clave)}
              className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                mesFiltro === m.clave
                  ? 'bg-brand-primary text-white shadow-sm shadow-brand-primary/20'
                  : 'bg-gray-50 text-gray-500 hover:bg-gray-100'
              }`}
            >
              {m.etiqueta}
            </button>
          ))}
        </div>
      </div>

      {/* Aviso informativo cuando se selecciona "Todos" */}
      {filtroReembolso === 'TODOS' && (
        <div className="px-3.5 py-2 bg-blue-50/70 border border-blue-200/60 rounded-xl flex items-center justify-between text-[11px] text-blue-900 font-bold shrink-0 animate-fade-in">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
            <span>Mostrando los 10 últimos registros de balance semanal. Deslice hacia abajo en la lista para cargar los 10 siguientes automáticamente.</span>
          </div>
          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-blue-200/60 text-blue-800">
            Top 10
          </span>
        </div>
      )}

      {/* Contenedor Principal: Split Panel Desktop / Master-Detail Móvil */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-0 overflow-hidden pb-2">
        {/* Panel Izquierdo: Lista de Semanas Cerradas (4 Columnas en LG) */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-gray-100 shadow-sm p-3 flex flex-col min-h-0 overflow-hidden">
          <span className="text-[10px] font-black uppercase tracking-widest text-brand-primary block mb-2 shrink-0">
            Semanas de Cierre ({semanasFiltradas.length})
          </span>

          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {cargandoSemanas ? (
              <div className="flex flex-col items-center justify-center py-12 space-y-2">
                <div className="w-8 h-8 border-3 border-brand-primary border-t-transparent rounded-full animate-spin" />
                <span className="text-[10px] font-bold text-gray-400 uppercase">Cargando semanas...</span>
              </div>
            ) : semanasFiltradas.length > 0 ? (
              semanasFiltradas.map((sem) => {
                const seleccionada = semanaSeleccionada?.id === sem.id;
                const gasto = parseFloat(sem.total_gasto || 0);
                const saldoIni = parseFloat(sem.saldo_inicial || 4000);
                const pct = saldoIni > 0 ? (gasto / saldoIni) * 100 : 0;

                return (
                  <div
                    key={sem.id}
                    onClick={() => setSemanaSeleccionada(sem)}
                    className={`p-3 rounded-2xl border cursor-pointer transition-all flex flex-col gap-2 ${seleccionada
                        ? 'bg-brand-primary text-white border-brand-primary shadow-md shadow-brand-primary/20 scale-[1.01]'
                        : 'bg-white hover:bg-gray-50 border-gray-100 text-brand-dark'
                      }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSemanaSeleccionada(sem);
                            setMostrarPopupRequerimientos(true);
                          }}
                          className={`text-xs font-black px-2 py-0.5 rounded-lg transition-all hover:scale-105 active:scale-95 flex items-center gap-1 group/cod ${seleccionada ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-brand-light text-brand-dark hover:bg-brand-primary/10 hover:text-brand-primary'
                            }`}
                          title="Ver requerimientos de este cierre"
                        >
                          <span>{sem.codigo_cierre || `Cierre #${sem.id}`}</span>
                          <Eye size={12} className="opacity-70 group-hover/cod:opacity-100" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            manejarDescargarExcel(sem);
                          }}
                          className={`p-1 rounded-md transition-all hover:scale-110 active:scale-95 ${seleccionada ? 'text-white/80 hover:text-white hover:bg-white/20' : 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50'
                            }`}
                          title={`Exportar Excel de ${sem.codigo_cierre || `Cierre #${sem.id}`}`}
                        >
                          <FileSpreadsheet size={13} />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            manejarGuardarPDF(sem);
                          }}
                          className={`p-1 rounded-md transition-all hover:scale-110 active:scale-95 ${seleccionada ? 'text-white/80 hover:text-white hover:bg-white/20' : 'text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50'
                            }`}
                          title={`Exportar PDF de ${sem.codigo_cierre || `Cierre #${sem.id}`}`}
                        >
                          <Download size={13} />
                        </button>

                        {puedeEditarRequerimientos && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              alternarReembolsoSemana(sem);
                            }}
                            disabled={actualizandoReembolso}
                            className={`p-1 rounded-md transition-all hover:scale-110 active:scale-95 cursor-pointer ${
                              seleccionada
                                ? 'text-white/80 hover:text-white hover:bg-white/20'
                                : sem.reembolsado
                                ? 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50'
                                : 'text-amber-500 hover:text-amber-600 hover:bg-amber-50'
                            }`}
                            title={sem.reembolsado ? 'Marcar como pendiente de reembolso' : 'Marcar como reembolsado por tesorería'}
                          >
                            {sem.reembolsado ? (
                              <CheckSquare size={13} className="text-emerald-500" />
                            ) : (
                              <Square size={13} className="opacity-60" />
                            )}
                          </button>
                        )}

                        {Boolean(sem.reembolsado) && (
                          <span
                            className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md ${
                              seleccionada ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                            }`}
                            title="Reembolsado por Tesorería"
                          >
                            Reembolsado
                          </span>
                        )}
                      </div>

                      <span className={`text-xs font-black ${seleccionada ? 'text-white' : 'text-brand-primary'}`}>
                        S/ {gasto.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] opacity-80 font-medium">
                      <Calendar size={12} />
                      <span>
                        {formatearFechaCorta(sem.fecha_inicio)} al {formatearFechaCorta(sem.fecha_fin)}
                      </span>
                    </div>

                    {/* Barra de Consumo de Presupuesto */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[9px] font-bold opacity-70 uppercase">
                        <span>Consumo de Caja</span>
                        <span>{pct.toFixed(1)}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-black/10 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${seleccionada ? 'bg-white' : pct > 80 ? 'bg-red-500' : 'bg-brand-primary'
                            }`}
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="text-center py-10 text-gray-400 text-xs">
                No hay semanas cerradas registradas.
              </div>
            )}

            {/* Centinela para Infinite Scroll */}
            <div ref={centinelaRef} className="py-2.5 text-center">
              {cargandoMas ? (
                <div className="flex items-center justify-center gap-1.5 py-1 text-[10px] text-brand-primary font-bold">
                  <div className="w-3 h-3 border-2 border-brand-primary border-t-transparent rounded-full animate-spin" />
                  <span>Cargando semanas anteriores...</span>
                </div>
              ) : !haySiguiente && saldosSemanales.length > 0 ? (
                <div className="py-2 text-[10px] text-gray-400 font-bold tracking-wider uppercase border-t border-gray-100">
                  No hay más registros • Total cargado: {saldosSemanales.length} {totalRegistrosBD > 0 ? `de ${totalRegistrosBD}` : ''}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Panel Derecho: Detalle de Balance y Requerimientos de la Semana (8 Columnas en LG) */}
        <div className="lg:col-span-8 flex flex-col space-y-2.5 min-h-0 overflow-hidden">
          {semanaSeleccionada ? (
            <>
              {/* Tarjeta de Resumen Financiero KPI */}
              <div className="bg-white rounded-2xl p-3.5 sm:p-4 border border-gray-100 shadow-sm shrink-0 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <button
                      type="button"
                      onClick={() => setMostrarPopupRequerimientos(true)}
                      className="text-[10px] font-black uppercase tracking-widest text-brand-primary hover:underline flex items-center gap-1 group"
                      title="Ver lista de requerimientos en popup"
                    >
                      <span>{semanaSeleccionada.codigo_cierre || `Semana #${semanaSeleccionada.id}`}</span>
                      <Eye size={11} className="opacity-60 group-hover:opacity-100" />
                    </button>
                    <h3 className="text-sm sm:text-base font-black text-brand-dark">
                      Balance del {formatearFechaCorta(semanaSeleccionada.fecha_inicio)} al{' '}
                      {formatearFechaCorta(semanaSeleccionada.fecha_fin)}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Check / Botón de Reembolso para Gerencia de Operaciones y Superusuarios */}
                    {puedeEditarRequerimientos && (
                      <button
                        type="button"
                        onClick={() => alternarReembolsoSemana(semanaSeleccionada)}
                        disabled={actualizandoReembolso}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-95 border ${
                          semanaSeleccionada.reembolsado
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                            : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                        }`}
                        title={
                          semanaSeleccionada.reembolsado
                            ? 'Clic para marcar como FALTA REEMBOLSAR'
                            : 'Clic para marcar como REEMBOLSADO POR TESORERÍA'
                        }
                      >
                        {actualizandoReembolso ? (
                          <Loader2 size={13} className="animate-spin text-brand-primary" />
                        ) : semanaSeleccionada.reembolsado ? (
                          <CheckSquare size={14} className="text-emerald-600" />
                        ) : (
                          <Square size={14} className="text-amber-600" />
                        )}
                        <span>
                          {semanaSeleccionada.reembolsado ? 'Reembolsado' : 'Falta Reembolsar'}
                        </span>
                      </button>
                    )}

                    {puedeEditarRequerimientos && (
                      <button
                        type="button"
                        onClick={() => setMostrarModalRevertir(true)}
                        className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 hover:border-rose-300 text-rose-700 hover:text-rose-800 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer active:scale-95"
                        title="Revertir este cierre de caja y liberar los requerimientos a estado Liquidado (LQ)"
                      >
                        <RotateCcw size={12} className="shrink-0" />
                        <span>Revertir Cierre</span>
                      </button>
                    )}

                    <span className="text-xs font-black text-emerald-700 bg-emerald-50 px-2.5 py-1.5 rounded-xl border border-emerald-200 flex items-center gap-1">
                      <ShieldCheck size={13} />
                      Cerrado
                    </span>
                  </div>
                </div>

                {/* Grid de 4 Indicadores Financieros */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="bg-brand-light/50 p-2.5 rounded-xl border border-brand-primary/10">
                    <span className="text-[9px] font-bold text-gray-400 uppercase tracking-wider block">Saldo Inicial</span>
                    <span className="text-xs sm:text-sm font-black text-brand-dark">
                      S/ {saldoInicialVal.toFixed(2)}
                    </span>
                  </div>

                  <div className="bg-red-50/70 p-2.5 rounded-xl border border-red-200/60">
                    <span className="text-[9px] font-bold text-red-500 uppercase tracking-wider block">Total Gastado</span>
                    <span className="text-xs sm:text-sm font-black text-red-600">
                      S/ {totalGastoVal.toFixed(2)}
                    </span>
                  </div>

                  <div className="bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-200/60">
                    <span className="text-[9px] font-bold text-emerald-600 uppercase tracking-wider block">Saldo Final</span>
                    <span className="text-xs sm:text-sm font-black text-emerald-700">
                      S/ {saldoFinalVal.toFixed(2)}
                    </span>
                  </div>

                  <div className="bg-blue-50/70 p-2.5 rounded-xl border border-blue-200/60">
                    <span className="text-[9px] font-bold text-blue-600 uppercase tracking-wider block">Reposición Solicitada</span>
                    <span className="text-xs sm:text-sm font-black text-blue-700">
                      S/ {nuevoIngresoVal.toFixed(2)}
                    </span>
                  </div>
                </div>

                {/* Desglose rápido por Categorías de Gasto */}
                {desgloseCategoriasSemana.length > 0 && (
                  <div className="pt-2 border-t border-gray-50">
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                      Distribución por Categorías:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {desgloseCategoriasSemana.map((cat, idx) => {
                        const activa = categoriaFiltro === cat.nombre;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setCategoriaFiltro((prev) => (prev === cat.nombre ? null : cat.nombre))}
                            className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 text-[10px] border transition-all cursor-pointer ${
                              activa
                                ? 'bg-brand-primary text-white border-brand-primary shadow-xs'
                                : 'bg-gray-50 hover:bg-brand-light border-gray-100 hover:border-brand-primary/30'
                            }`}
                            title={activa ? 'Clic para quitar filtro de categoría' : `Filtrar requerimientos de ${cat.nombre}`}
                          >
                            <span className={`font-bold ${activa ? 'text-white' : 'text-brand-dark'}`}>{cat.nombre}:</span>
                            <span className={`font-black ${activa ? 'text-white' : 'text-brand-primary'}`}>S/ {cat.monto.toFixed(2)}</span>
                            <span className={`font-semibold ${activa ? 'text-white/80' : 'text-gray-400'}`}>({cat.porcentaje.toFixed(0)}%)</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Botón exclusivo móvil para ver los requerimientos cerrados */}
                <div className="lg:hidden pt-2 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => setMostrarPopupRequerimientos(true)}
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 bg-brand-light hover:bg-brand-primary/10 text-brand-dark rounded-xl border border-brand-primary/20 text-xs font-black transition-all shadow-xs"
                  >
                    <Eye size={14} className="text-brand-primary" />
                    <span>Ver {requerimientosSemana.length} Requerimientos Cerrados ({semanaSeleccionada.codigo_cierre})</span>
                  </button>
                </div>
              </div>

              {/* Lista Scrollable de Requerimientos de la Semana (Oculta en celular, visible en escritorio) */}
              <div className="hidden lg:flex bg-white rounded-2xl border border-gray-100 shadow-sm p-3 flex-col flex-1 min-h-0 overflow-hidden">
                <div className="flex items-center justify-between mb-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-brand-primary">
                      Requerimientos Cerrados ({requerimientosFiltradosPorCategoria.length}
                      {categoriaFiltro ? ` de ${requerimientosSemana.length}` : ''})
                    </span>
                    {categoriaFiltro && (
                      <button
                        type="button"
                        onClick={() => setCategoriaFiltro(null)}
                        className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-brand-light text-brand-primary hover:bg-brand-primary hover:text-white transition-colors flex items-center gap-1"
                      >
                        <span>{categoriaFiltro}</span>
                        <X size={10} />
                      </button>
                    )}
                  </div>
                  <span className="text-[11px] text-gray-400 font-medium">
                    Total: S/ {totalGastoVal.toFixed(2)}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {cargandoRequerimientos ? (
                    <div className="flex items-center justify-center py-8">
                      <div className="w-6 h-6 border-2 border-brand-primary border-t-transparent rounded-full animate-spin" />
                    </div>
                  ) : requerimientosFiltradosPorCategoria.length > 0 ? (
                    requerimientosFiltradosPorCategoria.map((req) => {
                      const totalGast = parseFloat(req.total_gastado || req.monto_solicitado || 0);
                      const nombreSolicitante = obtenerNombreSolicitante(req.usuario_id);
                      const listaDet = req.detalle || req.detalles || [];
                      const numComprobantes = listaDet.length;
                      const tipoCajaInfo = obtenerTipoCaja(req);

                      return (
                        <div
                          key={req.id}
                          className="p-3 bg-gray-50/70 hover:bg-gray-50 rounded-xl border border-gray-100 flex items-center justify-between gap-3 transition-all"
                        >
                          <div className="flex items-center gap-2.5 sm:gap-3">
                            <span className="text-xs font-black text-brand-dark bg-white border border-gray-200 px-2 py-1 rounded-lg shrink-0">
                              #{req.id}
                            </span>
                            <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border shrink-0 ${tipoCajaInfo.claseBadge}`}>
                              {tipoCajaInfo.etiqueta}
                            </span>
                            <div>
                              <h4 className="text-xs font-black text-brand-dark leading-tight">{nombreSolicitante}</h4>
                              <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-0.5">
                                <span>{req.fecha_solicitud ? req.fecha_solicitud.slice(0, 10) : ''}</span>
                                <span>• {numComprobantes} comprobante(s)</span>
                                {req.obs && <span className="italic line-clamp-1">"{req.obs}"</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                            <span className="text-xs font-black text-brand-dark">
                              S/ {totalGast.toFixed(2)}
                            </span>

                            {puedeEditarRequerimientos && (
                              <button
                                type="button"
                                onClick={() => manejarEditarRequerimiento(req)}
                                className="p-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 hover:border-amber-300 text-amber-700 hover:text-amber-800 rounded-lg transition-all cursor-pointer shadow-2xs flex items-center gap-1"
                                title="Editar requerimiento (Errores de registro)"
                              >
                                <Edit2 size={13} />
                                <span className="hidden xl:inline text-[10px] font-bold">Editar</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setSolicitudDetalle(req)}
                              className="p-1.5 bg-white border border-gray-200 hover:border-brand-primary text-gray-600 hover:text-brand-primary rounded-lg transition-colors cursor-pointer"
                              title="Ver detalle y fotos"
                            >
                              <Eye size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center py-8 text-xs text-gray-400">
                      No hay requerimientos vinculados a esta semana.
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white rounded-2xl p-12 border-2 border-dashed border-gray-200 text-center flex flex-col items-center justify-center space-y-2 h-full">
              <PieChart size={32} className="text-gray-300" />
              <h3 className="text-sm font-black text-brand-dark">Seleccione una Semana</h3>
              <p className="text-xs text-gray-400">
                Haga clic en una semana de la lista para visualizar su balance y detalle.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ========================================================================
          MODAL DE REPORTE OFICIAL EN PDF (VISTA PREVIA E IMPRESIÓN OFICIAL)
         ======================================================================== */}
      {mostrarModalReporte && semanaSeleccionada && createPortal(
        <div
          className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-brand-dark/80 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto"
          onClick={() => setMostrarModalReporte(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-4xl shadow-2xl border border-gray-100 flex flex-col max-h-[96vh] overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera del Modal de Reporte */}
            <div className="px-5 py-3.5 bg-brand-dark text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <FileText size={18} className="text-brand-accent" />
                <h3 className="text-sm font-black tracking-wide">
                  Reporte Semanal — {semanaSeleccionada.codigo_cierre}
                </h3>
              </div>

              {/* Botones de Acción Solicitados */}
              <div className="flex items-center gap-2">
                {/* Botón 1: Imprimir Documento Aislado */}
                <button
                  type="button"
                  onClick={manejarImprimirSoloDocumento}
                  title="Imprimir solo el documento"
                  className="p-2 sm:px-3 sm:py-1.5 rounded-xl bg-brand-primary hover:bg-brand-secondary text-white text-xs font-black shadow-md transition-all flex items-center gap-1.5"
                >
                  <Printer size={16} />
                  <span className="hidden sm:inline">Imprimir PDF</span>
                </button>

                {/* Botón: Enviar Correo a la derecha de Imprimir PDF */}
                <button
                  type="button"
                  onClick={() => setMostrarModalCorreo(true)}
                  title="Enviar reporte por correo electrónico con adjuntos oficiales"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black shadow-md transition-all"
                >
                  <Mail size={14} />
                  <span>Enviar Correo</span>
                </button>

                {/* Botón 2: Guardar PDF */}
                <button
                  type="button"
                  onClick={() => manejarGuardarPDF()}
                  disabled={descargandoPdf}
                  title="Descargar reporte oficial en formato PDF desde el servidor"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md transition-all disabled:opacity-50"
                >
                  <Download size={14} className={descargandoPdf ? 'animate-spin' : ''} />
                  <span>{descargandoPdf ? 'Descargando...' : 'Guardar PDF'}</span>
                </button>

                {/* Botón 3: Descargar en Excel */}
                <button
                  type="button"
                  onClick={() => manejarDescargarExcel()}
                  disabled={descargandoExcel}
                  title="Descargar reporte oficial en formato Excel (.xlsx)"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-md transition-all disabled:opacity-50"
                >
                  <FileSpreadsheet size={14} className={descargandoExcel ? 'animate-spin' : ''} />
                  <span>{descargandoExcel ? 'Generando...' : 'Descargar en Excel'}</span>
                </button>

                {/* Cerrar Modal */}
                <button
                  type="button"
                  onClick={() => setMostrarModalReporte(false)}
                  className="p-1.5 rounded-xl text-white/60 hover:text-white hover:bg-white/10 transition-colors ml-1"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Hoja Imprimible Oficial (Estilo A4 Corporativo) */}
            <div className="p-6 sm:p-8 overflow-y-auto bg-white font-sans text-brand-dark print:p-0 space-y-6" id="hoja-reporte-imprimible">
              {/* Encabezado Corporativo Surgicorp con Logo Original */}
              <div className="flex items-start justify-between border-b-2 border-brand-dark pb-4">
                <div className="flex items-center gap-3">
                  <img
                    src={LOGO_URL}
                    alt="Surgicorp Logo"
                    className="h-12 w-auto object-contain"
                  />
                  <div className="border-l border-gray-300 pl-3">
                    <h2 className="text-xl font-black text-brand-dark tracking-tighter uppercase leading-none">
                      CAJA <span className="text-brand-primary">CHICA</span>
                    </h2>
                    <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mt-1">
                      Control de Gastos de Caja Chica
                    </p>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-xs font-black bg-brand-light px-2.5 py-1 rounded-lg border border-brand-primary/20 inline-block mb-1 font-mono">
                    {semanaSeleccionada.codigo_cierre}
                  </span>
                  <p className="text-[11px] text-gray-500 font-medium">
                    Período: {formatearFechaCorta(semanaSeleccionada.fecha_inicio)} al {formatearFechaCorta(semanaSeleccionada.fecha_fin)}
                  </p>
                </div>
              </div>

              {/* Cuadro de Arqueo y Saldos */}
              <div className="grid grid-cols-4 gap-3 bg-gray-50 p-4 rounded-xl border border-gray-200 text-xs">
                <div>
                  <span className="text-[9px] font-bold text-gray-500 uppercase block">Saldo Inicial</span>
                  <span className="text-sm font-black text-brand-dark">S/ {saldoInicialVal.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold text-red-600 uppercase block">Total Gastado</span>
                  <span className="text-sm font-black text-red-600">S/ {totalGastoVal.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold text-emerald-700 uppercase block">Saldo Final</span>
                  <span className="text-sm font-black text-emerald-700">S/ {saldoFinalVal.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold text-blue-700 uppercase block">Reposición</span>
                  <span className="text-sm font-black text-blue-700">S/ {nuevoIngresoVal.toFixed(2)}</span>
                </div>
              </div>

              {/* Multi-Tablas de Rendición por cada Solicitante (Formato A4 sin cortes) */}
              <div className="space-y-5">
                <div className="flex items-center justify-between border-b border-gray-200 pb-1">
                  <h3 className="text-xs font-black uppercase tracking-wider text-brand-dark">
                    Liquidaciones por Solicitante ({reportePorSolicitante.length})
                  </h3>
                  <span className="text-[11px] text-gray-500 font-medium">
                    Formato A4 • Sin cortes por solicitante
                  </span>
                </div>

                {reportePorSolicitante.map((sol) => (
                  <div
                    key={sol.nombre}
                    className="seccion-solicitante border border-gray-300 rounded-xl overflow-hidden bg-white shadow-sm"
                    style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
                  >
                    {/* Encabezado del Solicitante */}
                    <div className="cabecera-solicitante bg-slate-100/90 px-4 py-2.5 border-b border-gray-300 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-gray-500">
                          Solicitante:
                        </span>
                        <span className="text-xs font-black text-brand-dark">
                          {sol.nombre}
                        </span>
                        <span className="text-[10px] font-bold text-gray-400 bg-white px-2 py-0.5 rounded-full border border-gray-200">
                          {sol.cantidadSolicitudes} {sol.cantidadSolicitudes === 1 ? 'solicitud' : 'solicitudes'}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-bold">
                        <div>
                          <span className="text-[10px] text-gray-500 uppercase font-semibold mr-1">Total Liquidado:</span>
                          <span className="text-slate-700">S/ {sol.totalLiquidado.toFixed(2)}</span>
                        </div>
                        <div className="border-l border-gray-300 pl-3">
                          <span className="text-[10px] text-gray-500 uppercase font-semibold mr-1">Total Gastado:</span>
                          <span className="text-red-600 font-black">S/ {sol.totalGastado.toFixed(2)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Tabla de comprobantes del solicitante */}
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-600 font-black text-[10px] uppercase border-b border-gray-200">
                          <th className="p-2 border-r border-gray-200 w-16 text-center"># Req</th>
                          <th className="p-2 border-r border-gray-200 w-24">Fecha</th>
                          <th className="p-2 border-r border-gray-200">Concepto / Subgasto</th>
                          <th className="p-2 border-r border-gray-200 w-36">Origen → Destino</th>
                          <th className="p-2 border-r border-gray-200">Comprobante / N° Doc</th>
                          <th className="p-2 border-r border-gray-200 w-28">RUC</th>
                          <th className="p-2 text-right w-24">Importe</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sol.gastos.map((g, idx) => (
                          <tr key={idx} className="border-b border-gray-100 hover:bg-slate-50/50">
                            <td className="p-2 border-r border-gray-200 text-center font-bold text-slate-700">#{g.reqId}</td>
                            <td className="p-2 border-r border-gray-200 text-slate-500 text-[11px]">{formatearFechaCorta(g.fecha)}</td>
                            <td className="p-2 border-r border-gray-200 text-slate-800 font-medium">
                              {g.subgasto}
                              {g.categoria && <span className="text-[10px] text-gray-400 block">{g.categoria}</span>}
                            </td>
                            <td className="p-2 border-r border-gray-200 text-slate-600 text-[11px]">
                              {g.ruta || '—'}
                            </td>
                            <td className="p-2 border-r border-gray-200 text-slate-600 text-[11px] font-mono">{g.nroFactura}</td>
                            <td className="p-2 border-r border-gray-200 text-slate-500 text-[11px] font-mono">{g.nroRuc}</td>
                            <td className="p-2 text-right font-black text-slate-800">S/ {g.costo.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-slate-50 font-black text-xs border-t border-gray-200">
                          <td colSpan={6} className="p-2 text-right uppercase text-[10px] text-slate-500">
                            Total Solicitante ({sol.nombre}):
                          </td>
                          <td className="p-2 text-right font-black text-slate-900 border-l border-gray-200">
                            S/ {sol.totalGastado.toFixed(2)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ))}

                {/* Total Consolidado de la Semana (Tipo C) */}
                <div
                  className="bg-slate-900 text-white p-3.5 rounded-xl flex items-center justify-between font-black text-sm"
                  style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
                >
                  <span className="uppercase tracking-wider text-slate-200">
                    TOTAL GASTOS SIN FACTURA (TIPO C):
                  </span>
                  <span className="text-emerald-400 text-base">
                    S/ {reportePorSolicitante.reduce((acc, s) => acc + s.totalGastado, 0).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================
          MODAL POPUP: ENVIAR REPORTE POR CORREO ELECTRÓNICO
         ======================================================================== */}
      {mostrarModalCorreo && semanaSeleccionada && createPortal(
        <div
          className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-brand-dark/75 backdrop-blur-sm p-4 overflow-y-auto"
          onClick={() => !enviandoCorreo && setMostrarModalCorreo(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-gray-100 flex flex-col overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera del Modal */}
            <div className="px-6 py-4 bg-brand-dark text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center border border-sky-400/30">
                  <Mail size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black tracking-wide">
                    Enviar Reporte por Correo
                  </h3>
                  <p className="text-[11px] text-gray-300">
                    Cierre: {semanaSeleccionada.codigo_cierre || `#${semanaSeleccionada.id}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMostrarModalCorreo(false)}
                disabled={enviandoCorreo}
                className="p-1.5 rounded-xl text-white/60 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Formulario con los 2 campos requeridos */}
            <form onSubmit={manejarEnviarCorreo} className="p-6 space-y-4 text-xs">
              {/* Campo 1: A quién se envía (correos destino) */}
              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-700 mb-1.5">
                  A quién se envía (Correos destino) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={correoDestinatarios}
                  onChange={(e) => setCorreoDestinatarios(e.target.value)}
                  placeholder="ej: jdcastillo@surgicorperu.com, jcabanillas@surgicorperu.com"
                  disabled={enviandoCorreo}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 outline-none text-xs text-slate-800 transition-all font-mono"
                />
                <p className="text-[10px] text-gray-400 mt-1">
                  Puede ingresar uno o varios correos separados por comas (,).
                </p>
              </div>

              {/* Campo 2: Cuerpo del mensaje */}
              <div>
                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-700 mb-1.5">
                  Cuerpo del mensaje <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={5}
                  value={correoMensaje}
                  onChange={(e) => setCorreoMensaje(e.target.value)}
                  placeholder="Escriba el cuerpo o mensaje a incluir en el correo..."
                  disabled={enviandoCorreo}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 outline-none text-xs text-slate-800 transition-all resize-none leading-relaxed"
                />
              </div>

              {/* Nota sobre los adjuntos del backend */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-start gap-2.5">
                <FileSpreadsheet size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-[11px] text-slate-600 leading-snug">
                  Se adjuntarán automáticamente los archivos oficiales <strong>Excel (.xlsx)</strong> y <strong>PDF (.pdf)</strong> generados desde el backend para este cierre.
                </p>
              </div>

              {/* Botones de Acción */}
              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setMostrarModalCorreo(false)}
                  disabled={enviandoCorreo}
                  className="px-4 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-slate-700 font-bold text-xs transition-all disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={enviandoCorreo}
                  className="flex items-center gap-2 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-black text-xs shadow-md shadow-sky-600/20 hover:scale-[1.01] active:scale-[0.99] transition-all disabled:opacity-50"
                >
                  <Send size={14} className={enviandoCorreo ? 'animate-spin' : ''} />
                  <span>{enviandoCorreo ? 'Enviando Reporte...' : 'Enviar Correo'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================
          MODAL POPUP DE REQUERIMIENTOS CERRADOS DE LA SEMANA (MÓVIL Y DESKTOP)
         ======================================================================== */}
      {mostrarPopupRequerimientos && semanaSeleccionada && createPortal(
        <div
          className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
          onClick={() => setMostrarPopupRequerimientos(false)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-gray-100 flex flex-col max-h-[92vh] overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera */}
            <div className="px-5 py-3.5 bg-white border-b border-gray-100 flex items-center justify-between shrink-0">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-brand-primary">
                  {semanaSeleccionada.codigo_cierre || `Cierre #${semanaSeleccionada.id}`}
                </span>
                <h3 className="text-sm font-black text-brand-dark">
                  Requerimientos Cerrados ({requerimientosSemana.length})
                </h3>
                <span className="text-[11px] text-gray-500 font-semibold">
                  Total: S/ {totalGastoVal.toFixed(2)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMostrarPopupRequerimientos(false)}
                className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
                title="Cerrar modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Lista de Requerimientos */}
            <div className="p-4 overflow-y-auto space-y-2 flex-1">
              {cargandoRequerimientos ? (
                <div className="flex flex-col items-center justify-center py-10 space-y-2">
                  <div className="w-6 h-6 border-2 border-brand-primary border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs text-gray-400 font-bold">Cargando requerimientos...</span>
                </div>
              ) : requerimientosSemana.length > 0 ? (
                requerimientosSemana.map((req) => {
                  const totalGast = parseFloat(req.total_gastado || req.monto_solicitado || 0);
                  const nombreSolicitante = obtenerNombreSolicitante(req.usuario_id);
                  const listaDet = req.detalle || req.detalles || [];
                  const numComprobantes = listaDet.length;
                  const tipoCajaInfo = obtenerTipoCaja(req);

                  return (
                    <div
                      key={req.id}
                      onClick={() => setSolicitudDetalle(req)}
                      className="p-3 bg-gray-50/70 hover:bg-brand-light/60 rounded-xl border border-gray-100 flex items-center justify-between gap-3 transition-all cursor-pointer group hover:border-brand-primary/30"
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3">
                        <span className="text-xs font-black text-brand-dark bg-white border border-gray-200 px-2 py-1 rounded-lg shrink-0 group-hover:border-brand-primary">
                          #{req.id}
                        </span>
                        <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border shrink-0 ${tipoCajaInfo.claseBadge}`}>
                          {tipoCajaInfo.etiqueta}
                        </span>
                        <div>
                          <h4 className="text-xs font-black text-brand-dark leading-tight group-hover:text-brand-primary transition-colors">
                            {nombreSolicitante}
                          </h4>
                          <div className="flex items-center gap-2 text-[10px] text-gray-400 mt-0.5">
                            <span>{req.fecha_solicitud ? req.fecha_solicitud.slice(0, 10) : ''}</span>
                            <span>• {numComprobantes} comprobante(s)</span>
                            {req.obs && <span className="italic line-clamp-1">"{req.obs}"</span>}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-black text-brand-dark">
                          S/ {totalGast.toFixed(2)}
                        </span>

                        {puedeEditarRequerimientos && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMostrarPopupRequerimientos(false);
                              manejarEditarRequerimiento(req);
                            }}
                            className="p-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 hover:text-amber-800 rounded-lg transition-all cursor-pointer shadow-2xs flex items-center gap-1"
                            title="Editar requerimiento (Errores de registro)"
                          >
                            <Edit2 size={13} />
                            <span className="text-[10px] font-bold">Editar</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSolicitudDetalle(req);
                          }}
                          className="p-1.5 bg-white border border-gray-200 group-hover:border-brand-primary text-gray-600 group-hover:text-brand-primary rounded-lg transition-colors cursor-pointer"
                          title="Ver detalle y fotos de comprobantes"
                        >
                          <Eye size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-8 text-xs text-gray-400">
                  No hay requerimientos vinculados a esta semana.
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-100 flex justify-end">
              <button
                type="button"
                onClick={() => setMostrarPopupRequerimientos(false)}
                className="px-4 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-white transition-all"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================
          MODAL IMPORTAR EXCEL (REQUERIMIENTOS CERRADOS → BALANCE SEMANAL)
         ======================================================================== */}
      {modalImportarAbierto && createPortal(
        <div
          className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto animate-fade-in"
          onClick={cerrarModalImportar}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-gray-100 flex flex-col max-h-[90vh] overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-emerald-50/80 border-b border-emerald-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-emerald-100 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                  <FileSpreadsheet size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-brand-dark">Importar al Balance Semanal</h3>
                  <span className="text-[10px] text-gray-400 font-bold">Carga masiva de historial vía Excel (.xlsx)</span>
                </div>
              </div>
              <button
                type="button"
                disabled={importandoExcel}
                onClick={cerrarModalImportar}
                className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-white/80 transition-colors"
                title="Cerrar ventana"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-3.5 overflow-y-auto flex-1 text-xs">
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Cada <strong>FECHA CAJA</strong> se carga a su cierre semanal (si ya existe, se le suma el monto). Los gastos
                se agrupan por usuario y tipo de caja y quedan <strong>cerrados, revisados y aprobados</strong>. Al terminar se
                descarga un Excel con lo importado y lo rechazado con su motivo; corrija la hoja <strong>RECHAZADOS</strong> y
                vuelva a subir ese mismo archivo.
              </p>

              <label className="flex flex-col items-center justify-center w-full py-6 px-4 border-2 border-dashed border-gray-200 hover:border-emerald-400 rounded-2xl bg-gray-50/60 hover:bg-emerald-50/40 cursor-pointer transition-colors text-center">
                <Upload size={22} className="text-emerald-600 mb-1.5" />
                <span className="text-xs font-bold text-brand-dark break-all">
                  {archivoExcelImportar ? archivoExcelImportar.name : 'Haz clic para seleccionar el archivo'}
                </span>
                <span className="text-[10px] text-gray-400 mt-0.5">Formatos soportados: .xlsx, .csv</span>
                <input
                  type="file"
                  accept=".xlsx, .csv"
                  className="hidden"
                  disabled={importandoExcel}
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      setArchivoExcelImportar(e.target.files[0]);
                      setResultadoImportacion(null);
                    }
                    e.target.value = '';
                  }}
                />
              </label>

              <label className="flex items-start gap-2 p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/80 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-amber-600"
                  checked={simularImportacion}
                  disabled={importandoExcel}
                  onChange={(e) => setSimularImportacion(e.target.checked)}
                />
                <span className="text-[11px] text-amber-900 leading-snug">
                  <strong>Solo validar (no graba nada).</strong> Desmárquelo para importar de verdad.
                </span>
              </label>

              {resultadoImportacion && (
                <div
                  className={`p-3 rounded-2xl border space-y-2 ${
                    resultadoImportacion.rechazados > 0
                      ? 'bg-amber-50 border-amber-200/80 text-amber-900'
                      : 'bg-emerald-50 border-emerald-200/80 text-emerald-900'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    {resultadoImportacion.rechazados > 0
                      ? <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                      : <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />}
                    <span>
                      {resultadoImportacion.simulacion ? 'Validación (no se grabó nada)' : 'Importación grabada'}
                    </span>
                  </div>
                  <ul className="text-[11px] space-y-0.5">
                    <li>Filas leídas: <strong>{resultadoImportacion.filas_leidas}</strong></li>
                    <li>
                      {resultadoImportacion.simulacion ? 'Válidas' : 'Importadas'}: <strong>{resultadoImportacion.creados}</strong>
                      {' '}· Rechazadas: <strong>{resultadoImportacion.rechazados}</strong>
                    </li>
                    <li>
                      Cierres afectados: <strong>{resultadoImportacion.cierres?.length ?? 0}</strong>
                      {' '}· Monto: <strong>S/ {Number(resultadoImportacion.monto_importado || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })}</strong>
                    </li>
                  </ul>
                  {resultadoImportacion.motivos?.length > 0 && (
                    <ul className="max-h-32 overflow-y-auto text-[11px] list-disc pl-4 space-y-0.5">
                      {resultadoImportacion.motivos.map((m) => (
                        <li key={m.motivo}>{m.motivo}: <strong>{m.cantidad}</strong></li>
                      ))}
                    </ul>
                  )}
                  <button
                    type="button"
                    onClick={() => descargarExcelRespuesta(resultadoImportacion.archivo_respuesta)}
                    className="w-full py-2 rounded-xl bg-white border border-gray-200 hover:border-emerald-400 text-xs font-bold text-brand-dark flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Download size={13} />
                    <span>Descargar Excel de respuesta</span>
                  </button>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={importandoExcel}
                onClick={cerrarModalImportar}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-white transition-all disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!archivoExcelImportar || importandoExcel}
                onClick={manejarImportarExcel}
                className="py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md shadow-emerald-600/20 transition-all flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                {importandoExcel ? (
                  <>
                    <RefreshCw size={13} className="animate-spin" />
                    <span>Importando...</span>
                  </>
                ) : (
                  <span>{simularImportacion ? 'Validar archivo' : 'Subir e Importar'}</span>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================
          MODAL POPUP PARA REVERTIR CIERRE SEMANAL (GERENTE DE OPERACIONES / SUPERUSUARIO)
         ======================================================================== */}
      {mostrarModalRevertir && semanaSeleccionada && createPortal(
        <div
          className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto animate-fade-in"
          onClick={() => {
            if (!revirtiendoCierre) setMostrarModalRevertir(false);
          }}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-gray-100 flex flex-col max-h-[90vh] overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera del Popup */}
            <div className="px-5 py-4 bg-rose-50/80 border-b border-rose-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                  <RotateCcw size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-brand-dark">Revertir Cierre Semanal</h3>
                  <p className="text-[11px] font-semibold text-rose-700">
                    {semanaSeleccionada.codigo_cierre || `Cierre #${semanaSeleccionada.id}`} ({formatearFechaCorta(semanaSeleccionada.fecha_inicio)} - {formatearFechaCorta(semanaSeleccionada.fecha_fin)})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={revirtiendoCierre}
                onClick={() => setMostrarModalRevertir(false)}
                className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-white/80 transition-colors cursor-pointer"
                title="Cerrar ventana"
              >
                <X size={18} />
              </button>
            </div>

            {/* Resumen explicativo de la acción */}
            <div className="p-5 overflow-y-auto space-y-3.5 flex-1 text-xs">
              <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200/80 flex items-start gap-2.5 text-amber-900">
                <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">
                    ¿Está seguro de revertir este cierre de caja semanal?
                  </p>
                  <p className="text-[11px] text-amber-800 leading-relaxed">
                    Se <strong className="text-amber-950">eliminará el registro de saldo semanal</strong> y se liberarán los siguientes <strong className="text-amber-950">{requerimientosSemana.length} requerimiento(s)</strong>, revirtiéndolos a estado <strong>Liquidado (LQ)</strong> para que puedan ser editados o incluidos nuevamente en un futuro balance.
                  </p>
                </div>
              </div>

              {/* Listado de Requerimientos a Liberar */}
              <div>
                <div className="flex items-center justify-between mb-1.5 px-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-gray-400">
                    Registros que volverán a estado Liquidado (LQ):
                  </span>
                  <span className="text-[10px] font-bold text-brand-primary">
                    {requerimientosSemana.length} registros
                  </span>
                </div>

                <div className="max-h-48 overflow-y-auto border border-gray-100 rounded-2xl p-2 bg-gray-50/60 divide-y divide-gray-100">
                  {requerimientosSemana.length === 0 ? (
                    <p className="text-center py-3 text-gray-400 text-[11px] font-medium">
                      No hay requerimientos asociados a este cierre.
                    </p>
                  ) : (
                    requerimientosSemana.map((req) => {
                      const reqId = typeof req === 'object' ? req.id : req;
                      const solicitante = typeof req === 'object' ? obtenerNombreSolicitante(req.usuario_id) : '—';
                      const fecha = typeof req === 'object' && req.fecha_solicitud ? formatearFechaCorta(req.fecha_solicitud) : '';
                      const totalGasto = typeof req === 'object' ? parseFloat(req.total_gastado || req.monto_solicitado || 0) : 0;

                      return (
                        <div key={reqId} className="py-1.5 px-2 flex items-center justify-between text-xs hover:bg-white rounded-lg transition-colors">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-black text-brand-dark shrink-0">#{reqId}</span>
                            <span className="text-gray-600 truncate font-semibold">{solicitante}</span>
                            {fecha && <span className="text-[10px] text-gray-400 hidden sm:inline">({fecha})</span>}
                          </div>
                          <span className="font-bold text-brand-dark shrink-0 ml-2">
                            S/ {totalGasto.toFixed(2)}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Footer con 2 Botones: Cancelar y Aceptar */}
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                disabled={revirtiendoCierre}
                onClick={() => setMostrarModalRevertir(false)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-white hover:text-gray-800 transition-all cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>

              <button
                type="button"
                disabled={revirtiendoCierre}
                onClick={ejecutarRevertirCierre}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md shadow-rose-600/20 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {revirtiendoCierre ? (
                  <>
                    <RefreshCw size={13} className="animate-spin" />
                    <span>Revirtiendo...</span>
                  </>
                ) : (
                  <>
                    <RotateCcw size={13} />
                    <span>Aceptar y Revertir Cierre</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================
          MODAL DETALLE DE COMPROBANTES DE LA SOLICITUD
         ======================================================================== */}
      {solicitudDetalle && createPortal(
        <div
          className="fixed inset-0 !m-0 z-[60] flex items-center justify-center bg-brand-dark/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
          onClick={() => setSolicitudDetalle(null)}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-gray-100 flex flex-col max-h-[92vh] overflow-hidden animate-scale-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-white border-b border-gray-100 flex items-center justify-between shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-brand-primary">
                    Requerimiento #{solicitudDetalle.id}
                  </span>
                  {(() => {
                    const tipoModal = obtenerTipoCaja(solicitudDetalle);
                    return (
                      <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border ${tipoModal.claseBadge}`}>
                        {tipoModal.etiqueta}
                      </span>
                    );
                  })()}
                </div>
                <h3 className="text-sm font-black text-brand-dark">Comprobantes Adjuntos</h3>
              </div>
              <div className="flex items-center gap-2">
                {puedeEditarRequerimientos && (
                  <button
                    type="button"
                    onClick={() => {
                      const reqParaEditar = {
                        ...solicitudDetalle,
                        detalle: detallesCargadosManual || solicitudDetalle.detalle || solicitudDetalle.detalles || [],
                        detalles: detallesCargadosManual || solicitudDetalle.detalle || solicitudDetalle.detalles || [],
                      };
                      setSolicitudDetalle(null);
                      manejarEditarRequerimiento(reqParaEditar);
                    }}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                    title="Editar requerimiento completo en el formulario"
                  >
                    <Edit2 size={13} />
                    <span>Editar Requerimiento</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSolicitudDetalle(null)}
                  className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
                  title="Cerrar modal"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto space-y-3">
              <div className="grid grid-cols-2 gap-2 text-xs bg-brand-light/50 p-3 rounded-xl">
                <div>
                  <span className="text-[10px] text-gray-400 block font-bold">Solicitante:</span>
                  <span className="font-bold text-brand-dark">{obtenerNombreSolicitante(solicitudDetalle.usuario_id)}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-gray-400 block font-bold">Total Gastado:</span>
                  <span className="font-black text-brand-primary">S/ {parseFloat(solicitudDetalle.total_gastado || 0).toFixed(2)}</span>
                </div>
              </div>

              {cargandoDetalleSolicitud ? (
                <div className="flex flex-col items-center justify-center py-8 space-y-2">
                  <div className="w-6 h-6 border-2 border-brand-primary border-t-transparent rounded-full animate-spin" />
                  <span className="text-[11px] text-gray-400 font-bold">Cargando comprobantes...</span>
                </div>
              ) : (() => {
                const listaDetalles = detallesCargadosManual || solicitudDetalle.detalle || solicitudDetalle.detalles || [];
                return listaDetalles.length > 0 ? (
                  listaDetalles.map((det, idx) => {
                    const nombreSubgasto = det.subgasto_id?.nombre || (typeof det.subgasto_id === 'string' ? det.subgasto_id : 'Gasto');
                    const costoVal = parseFloat(det.costo || 0);
                    const { ruta } = resolverRutaOEntidad(det, entidades);
                    const rutaOrigenDestino = ruta || (det.origen_nombre && det.destino_nombre
                      ? `${det.origen_nombre} → ${det.destino_nombre}`
                      : (det.origen_nombre || det.destino_nombre || ''));
                    const rucConRazon = det.nro_ruc ? `RUC: ${det.nro_ruc}${det.razon_social ? ` • ${det.razon_social}` : ''}` : '';
                    const docTexto = det.nro_factura
                      ? `Doc: ${det.nro_factura}${rucConRazon ? ` • ${rucConRazon}` : ''}`
                      : rucConRazon;
                    const tipoIndividual = obtenerTipoCaja(det);

                    return (
                      <div key={det.id || det.url || idx} className="p-3 bg-white rounded-xl border border-gray-100 flex items-center justify-between gap-3 shadow-xs hover:border-gray-200 transition-colors">
                        <div className="flex items-center gap-3 min-w-0">
                          {det.adj_cajachica ? (
                            <button
                              type="button"
                              onClick={() => setImagenModal(det.adj_cajachica)}
                              className="w-12 h-12 rounded-lg overflow-hidden border border-gray-200 shrink-0 hover:opacity-85 transition-opacity bg-white"
                              title="Ver comprobante completo"
                            >
                              {esArchivoPdf(det.adj_cajachica) ? (
                                <div className="w-full h-full bg-red-50 text-red-600 flex flex-col items-center justify-center font-bold">
                                  <FileText size={18} />
                                  <span className="text-[7px] font-black uppercase tracking-wider mt-0.5">PDF</span>
                                </div>
                              ) : (
                                <img src={resolverUrlAdjunto(det.adj_cajachica)} alt="Comprobante" className="w-full h-full object-cover" />
                              )}
                            </button>
                          ) : (
                            <div className="w-12 h-12 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 shrink-0">
                              <Receipt size={18} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4 className="text-xs font-black text-brand-dark leading-tight">{nombreSubgasto}</h4>
                              {/* Tipo de caja individual por comprobante */}
                              <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${tipoIndividual.claseBadge}`}>
                                {tipoIndividual.etiqueta}
                              </span>
                              {det.lima_provincia && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">
                                  {det.lima_provincia === 'L' ? 'Lima' : 'Provincia'}
                                </span>
                              )}
                            </div>
                            {rutaOrigenDestino && (
                              <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-700 bg-blue-50/80 border border-blue-200/60 px-2 py-0.5 rounded-md mt-1 w-fit">
                                <MapPin size={12} className="text-blue-600 shrink-0" />
                                <span>{rutaOrigenDestino}</span>
                              </div>
                            )}
                            {(det.placa_nombre || det.placa) && (
                              <span className="text-[10px] text-amber-700 font-bold block mt-0.5">
                                Placa: {det.placa_nombre || det.placa}
                              </span>
                            )}
                            {det.detalle && (
                              <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-2">{det.detalle}</p>
                            )}
                            {docTexto && (
                              <span className="text-[10px] text-gray-400 font-medium block mt-0.5">{docTexto}</span>
                            )}
                          </div>
                        </div>
                        <span className="text-xs font-black text-brand-dark shrink-0">S/ {costoVal.toFixed(2)}</span>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center py-8 text-gray-400 text-xs">
                    No se encontraron comprobantes o detalles registrados para este requerimiento.
                  </div>
                );
              })()}
            </div>

            <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
              {puedeEditarRequerimientos ? (
                <button
                  type="button"
                  onClick={() => {
                    const reqParaEditar = {
                      ...solicitudDetalle,
                      detalle: detallesCargadosManual || solicitudDetalle.detalle || solicitudDetalle.detalles || [],
                      detalles: detallesCargadosManual || solicitudDetalle.detalle || solicitudDetalle.detalles || [],
                    };
                    setSolicitudDetalle(null);
                    manejarEditarRequerimiento(reqParaEditar);
                  }}
                  className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit2 size={13} />
                  <span>Editar este requerimiento</span>
                </button>
              ) : <div />}
              <button
                type="button"
                onClick={() => setSolicitudDetalle(null)}
                className="px-4 py-1.5 rounded-xl border border-gray-200 text-xs font-bold text-gray-600 hover:bg-white transition-all cursor-pointer"
              >
                Cerrar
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

      {/* Notificación flotante Toast */}
      {notificacion && (
        <Toast
          tipo={notificacion.tipo}
          titulo={notificacion.titulo}
          mensaje={notificacion.mensaje}
          onClose={() => setNotificacion(null)}
        />
      )}
    </div>
  );
};

export default BalanceSemanal;
