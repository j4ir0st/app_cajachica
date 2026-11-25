import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Wallet,
  Plus,
  RefreshCw,
  User,
  X,
  Banknote,
  Smartphone,
  Pencil,
  Eye,
  Receipt,
  Clock,
  HandCoins,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import { fetchAuth, extraerMensajeError } from '../utils/fetchAuth';
import { CLAVES_CATALOGO, leerDeCache, guardarEnCache } from '../utils/catalogoCache';
import { obtenerAreaLimpia, obtenerPuestoLimpio, esGerenteOperaciones } from '../utils/permisos';
import Toast from '../components/Toast';
import Combobox from '../components/Combobox';

const API_URL = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const URL_ASIGNACIONES = `${API_URL}/RC_AsignacionPresupuesto`;

// ==============================================================================
// CONSTANTES DEL CUADRE DE CAJA
// ==============================================================================

const PRESUPUESTO_BASE_DEFECTO = 4000;
const TOLERANCIA_CUADRE = 0.005;

const FONDOS = {
  BASE: { id: 'BASE', titulo: 'Presupuesto a Cuadrar' },
  EFECTIVO: { id: 'EFECTIVO', titulo: 'Caja - Efectivo', icono: Banknote, color: 'emerald' },
  DIGITAL: { id: 'DIGITAL', titulo: 'Caja - Yape', icono: Smartphone, color: 'blue' },
};

const MODOS_FONDO = [
  { id: 'SUMAR', label: 'Sumar ingreso' },
  { id: 'FIJAR', label: 'Corregir monto actual' },
];

const ORIGENES_ADELANTO = [
  { id: 'EFECTIVO', label: 'Efectivo' },
  { id: 'DIGITAL', label: 'Yape' },
];

// Clases completas por color (Tailwind no detecta clases armadas dinámicamente)
const ESTILOS_COLOR = {
  emerald: { texto: 'text-emerald-600', titulo: 'text-emerald-700', fondo: 'bg-emerald-50', barra: 'bg-emerald-500', borde: 'hover:border-emerald-300' },
  blue: { texto: 'text-blue-600', titulo: 'text-blue-700', fondo: 'bg-blue-50', barra: 'bg-blue-500', borde: 'hover:border-blue-300' },
  amber: { texto: 'text-amber-600', titulo: 'text-amber-700', fondo: 'bg-amber-50', barra: 'bg-amber-500', borde: 'hover:border-amber-300' },
  slate: { texto: 'text-slate-600', titulo: 'text-slate-700', fondo: 'bg-slate-100', barra: 'bg-slate-400', borde: 'hover:border-slate-300' },
  rose: { texto: 'text-rose-600', titulo: 'text-rose-700', fondo: 'bg-rose-50', barra: 'bg-rose-500', borde: 'hover:border-rose-300' },
};

// ==============================================================================
// FUNCIONES AUXILIARES DE FORMATEO Y CÁLCULO
// ==============================================================================

const aNumero = (valor) => {
  const numero = parseFloat(valor);
  return isNaN(numero) ? 0 : numero;
};

const redondear = (valor) => Math.round(aNumero(valor) * 100) / 100;

const formatearSoles = (valor) =>
  `S/ ${aNumero(valor).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatearFecha = (cadenaFecha) => {
  if (!cadenaFecha) return '—';
  const d = new Date(cadenaFecha);
  if (isNaN(d.getTime())) return String(cadenaFecha);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

const obtenerNombreUsuario = (u) =>
  u?.full_name || `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.username || 'Usuario';

// Un adelanto negativo es un préstamo del Gerente de Operaciones a la caja
const esPrestamo = (adelanto) => aNumero(adelanto.monto_asignado) < 0;

const calcularPendienteAdelanto = (adelanto) => {
  const asignado = aNumero(adelanto.monto_asignado);
  if (asignado < 0) return asignado;
  return Math.max(0, asignado - aNumero(adelanto.monto_rendido));
};

// Se evalúa sin el atajo de superusuario para que solo el Gerente de Operaciones pueda recibir montos negativos
const puedeRecibirPrestamo = (usuario) => esGerenteOperaciones({ ...usuario, is_superuser: false });

const describirDiferencia = (diferencia) => {
  if (Math.abs(diferencia) < TOLERANCIA_CUADRE) {
    return { texto: 'Caja cuadrada', clase: 'bg-emerald-50 text-emerald-700 border-emerald-200', icono: CheckCircle2 };
  }
  if (diferencia > 0) {
    return { texto: `Faltan ${formatearSoles(diferencia)}`, clase: 'bg-rose-50 text-rose-700 border-rose-200', icono: AlertTriangle };
  }
  return { texto: `Sobran ${formatearSoles(-diferencia)}`, clase: 'bg-amber-50 text-amber-700 border-amber-200', icono: AlertTriangle };
};

// ==============================================================================
// COMPONENTES DE PRESENTACIÓN REUTILIZABLES
// ==============================================================================

const TarjetaKpi = ({ titulo, color = 'slate', icono: Icono, alClicIcono, tituloIcono, className = '', children }) => {
  const estilos = ESTILOS_COLOR[color] || ESTILOS_COLOR.slate;
  return (
    <div className={`bg-white p-3.5 rounded-2xl border border-gray-100 shadow-sm flex flex-col justify-between gap-2 transition-all ${estilos.borde} ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`text-[10px] font-black uppercase tracking-wider truncate ${estilos.titulo}`}>{titulo}</span>
        {Icono && (
          alClicIcono ? (
            <button
              type="button"
              onClick={alClicIcono}
              title={tituloIcono}
              className={`p-1.5 rounded-lg ${estilos.fondo} ${estilos.texto} hover:scale-110 active:scale-95 transition-transform shrink-0`}
            >
              <Icono size={14} />
            </button>
          ) : (
            <span className={`p-1.5 rounded-lg ${estilos.fondo} ${estilos.texto} shrink-0`}>
              <Icono size={14} />
            </span>
          )
        )}
      </div>
      {children}
    </div>
  );
};

const VentanaModal = ({ titulo, icono: Icono, alCerrar, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-brand-dark/40 backdrop-blur-xs animate-fade-in">
    <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-gray-100 overflow-hidden">
      <div className="p-4 bg-brand-dark text-white flex items-center justify-between">
        <div className="flex items-center gap-2">
          {Icono && <Icono size={18} className="text-brand-accent" />}
          <h3 className="text-sm font-black tracking-tight">{titulo}</h3>
        </div>
        <button type="button" onClick={alCerrar} className="p-1 rounded-lg text-white/50 hover:text-white hover:bg-white/10">
          <X size={18} />
        </button>
      </div>
      <div className="p-4 space-y-3.5">{children}</div>
    </div>
  </div>
);

const CampoMonto = ({ etiqueta, valor, alCambiar, icono = Wallet, ayuda, autoFocus = false, permitirNegativo = false }) => {
  const Icono = icono;
  return (
  <div>
    <label className="block text-[11px] font-black text-gray-700 uppercase tracking-wider mb-1">{etiqueta}</label>
    <div className="relative">
      <Icono size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-primary" />
      <input
        type="number"
        step="0.01"
        min={permitirNegativo ? undefined : '0'}
        placeholder="0.00"
        autoFocus={autoFocus}
        value={valor}
        onChange={(e) => alCambiar(e.target.value)}
        className="w-full pl-8 pr-3 py-2 rounded-xl border border-gray-200 text-sm font-black text-brand-dark focus:border-brand-primary outline-none"
      />
    </div>
    {ayuda && <span className="text-[10px] text-gray-400 font-medium block mt-0.5">{ayuda}</span>}
  </div>
  );
};

const SelectorSegmentado = ({ opciones, valor, alCambiar }) => (
  <div className="grid gap-1 p-1 bg-gray-100 rounded-xl" style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))` }}>
    {opciones.map((op) => (
      <button
        key={op.id}
        type="button"
        onClick={() => alCambiar(op.id)}
        className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
          valor === op.id ? 'bg-white text-brand-primary shadow-sm' : 'text-gray-500 hover:text-gray-700'
        }`}
      >
        {op.label}
      </button>
    ))}
  </div>
);

const PieModal = ({ alCerrar, alConfirmar, guardando, textoConfirmar = 'Confirmar' }) => (
  <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
    <button type="button" onClick={alCerrar} className="px-3 py-1.5 rounded-xl text-xs font-bold text-gray-500 hover:text-gray-700 hover:bg-gray-50">
      Cancelar
    </button>
    <button
      type="button"
      onClick={alConfirmar}
      disabled={guardando}
      className="px-4 py-1.5 rounded-xl bg-brand-primary hover:bg-brand-secondary text-white text-xs font-bold shadow-md shadow-brand-primary/20 disabled:opacity-50"
    >
      {guardando ? 'Guardando...' : textoConfirmar}
    </button>
  </div>
);

const FilaResumen = ({ etiqueta, valor, destacado = false }) => (
  <div className="flex items-center justify-between text-xs">
    <span className="font-bold text-gray-500">{etiqueta}</span>
    <span className={`font-black ${destacado ? 'text-brand-dark text-sm' : 'text-gray-700'}`}>{valor}</span>
  </div>
);

// ==============================================================================
// MODALES DE ACCIÓN
// ==============================================================================

const ModalFondo = ({ tipo, montoActual, guardando, alCerrar, alConfirmar, notificarError }) => {
  const esBase = tipo === FONDOS.BASE.id;
  const [modo, setModo] = useState(esBase ? 'FIJAR' : 'SUMAR');
  const [monto, setMonto] = useState(esBase ? String(montoActual) : '');
  const montoNum = aNumero(monto);
  const montoResultante = modo === 'SUMAR' ? montoActual + montoNum : montoNum;

  const confirmar = () => {
    if (monto === '' || montoNum < 0 || (modo === 'SUMAR' && montoNum === 0)) {
      notificarError('Ingrese un monto válido.');
      return;
    }
    alConfirmar({ tipo, modo, monto: montoNum });
  };

  return (
    <VentanaModal titulo={FONDOS[tipo].titulo} icono={FONDOS[tipo].icono || Wallet} alCerrar={alCerrar}>
      {!esBase && <SelectorSegmentado opciones={MODOS_FONDO} valor={modo} alCambiar={setModo} />}
      <CampoMonto
        etiqueta={esBase ? 'Monto que debe cuadrar (S/)' : modo === 'SUMAR' ? 'Monto a ingresar (S/)' : 'Monto real en caja (S/)'}
        valor={monto}
        alCambiar={setMonto}
        icono={FONDOS[tipo].icono || Wallet}
        autoFocus
        ayuda={esBase ? `Por defecto ${formatearSoles(PRESUPUESTO_BASE_DEFECTO)}` : modo === 'FIJAR' ? 'Use esta opción tras contar el dinero (arqueo).' : 'Se suma al monto actual.'}
      />
      <div className="p-2.5 bg-brand-light/60 border border-brand-primary/20 rounded-xl space-y-1">
        <FilaResumen etiqueta="Monto actual" valor={formatearSoles(montoActual)} />
        <FilaResumen etiqueta="Quedará en" valor={formatearSoles(montoResultante)} destacado />
      </div>
      <PieModal alCerrar={alCerrar} alConfirmar={confirmar} guardando={guardando} />
    </VentanaModal>
  );
};

const ModalAdelanto = ({ opcionesUsuarios, idsConPrestamo, cargandoUsuarios, fondos, guardando, alCerrar, alConfirmar, notificarError }) => {
  const [responsableId, setResponsableId] = useState('');
  const [monto, setMonto] = useState('');
  const [origen, setOrigen] = useState(FONDOS.EFECTIVO.id);
  const [motivo, setMotivo] = useState('');
  const disponible = fondos[origen];
  const permiteNegativo = idsConPrestamo.has(responsableId);
  const montoNum = aNumero(monto);
  const esMontoPrestamo = montoNum < 0;

  const confirmar = () => {
    if (!responsableId) {
      notificarError('Seleccione el usuario al que se entrega el adelanto.');
      return;
    }
    if (montoNum === 0) {
      notificarError('Ingrese un monto distinto de 0.');
      return;
    }
    if (esMontoPrestamo && !permiteNegativo) {
      notificarError('Solo el Gerente de Operaciones puede registrar montos negativos (préstamo a caja).');
      return;
    }
    if (!esMontoPrestamo && montoNum > disponible + TOLERANCIA_CUADRE) {
      notificarError(`El monto supera lo disponible en ${FONDOS[origen].titulo} (${formatearSoles(disponible)}).`);
      return;
    }
    alConfirmar({ responsableId, monto: montoNum, origen, motivo: motivo.trim() });
  };

  return (
    <VentanaModal titulo="Nuevo Adelanto" icono={HandCoins} alCerrar={alCerrar}>
      <div>
        <label className="block text-[11px] font-black text-gray-700 uppercase tracking-wider mb-1">
          Usuario <span className="text-rose-500">*</span>
        </label>
        <Combobox
          options={opcionesUsuarios}
          value={responsableId}
          onChange={(val) => setResponsableId(val ? String(val) : '')}
          placeholder={cargandoUsuarios ? 'Cargando usuarios...' : 'Buscar usuario por nombre o área...'}
          disabled={cargandoUsuarios}
          icon={<User size={14} className="text-brand-primary" />}
          emptyMessage="Sin usuarios disponibles (los que tienen un adelanto activo no aparecen)"
        />
      </div>
      <div>
        <label className="block text-[11px] font-black text-gray-700 uppercase tracking-wider mb-1">
          {esMontoPrestamo ? 'Ingresa a' : 'Sale de'}
        </label>
        <SelectorSegmentado opciones={ORIGENES_ADELANTO} valor={origen} alCambiar={setOrigen} />
        <span className="text-[10px] text-gray-400 font-medium block mt-0.5">Disponible: {formatearSoles(disponible)}</span>
      </div>
      <CampoMonto
        etiqueta={esMontoPrestamo ? 'Monto prestado a caja (S/)' : 'Monto entregado (S/)'}
        valor={monto}
        alCambiar={setMonto}
        icono={HandCoins}
        permitirNegativo={permiteNegativo}
        ayuda={permiteNegativo ? 'Si el gerente puso dinero de su cuenta en caja, ingréselo en negativo (préstamo).' : undefined}
      />
      <div>
        <label className="block text-[11px] font-black text-gray-700 uppercase tracking-wider mb-1">Concepto</label>
        <textarea
          rows={2}
          placeholder="Para qué se entrega el adelanto..."
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className="w-full px-3 py-1.5 rounded-xl border border-gray-200 text-xs focus:border-brand-primary outline-none resize-none font-medium"
        />
      </div>
      <PieModal
        alCerrar={alCerrar}
        alConfirmar={confirmar}
        guardando={guardando}
        textoConfirmar={esMontoPrestamo ? 'Registrar préstamo' : 'Entregar adelanto'}
      />
    </VentanaModal>
  );
};

const ModalLiberar = ({ adelanto, guardando, alCerrar, alConfirmar, notificarError }) => {
  const prestamo = esPrestamo(adelanto);
  // En un préstamo se trabaja con el valor absoluto: lo que la caja devuelve al gerente
  const sugerido = Math.abs(calcularPendienteAdelanto(adelanto));
  const [devuelto, setDevuelto] = useState(sugerido.toFixed(2));
  const [destino, setDestino] = useState(adelanto.origen || FONDOS.EFECTIVO.id);
  const descuadre = redondear(sugerido - aNumero(devuelto));

  const confirmar = () => {
    if (devuelto === '' || aNumero(devuelto) < 0) {
      notificarError('Ingrese el monto devuelto (puede ser 0).');
      return;
    }
    const montoDevuelto = prestamo ? -aNumero(devuelto) : aNumero(devuelto);
    alConfirmar({ id: adelanto.id, montoDevuelto, destino });
  };

  return (
    <VentanaModal
      titulo={prestamo ? `Devolver préstamo a ${adelanto.responsable_nombre}` : `Liberar adelanto de ${adelanto.responsable_nombre}`}
      icono={HandCoins}
      alCerrar={alCerrar}
    >
      <div className="p-2.5 bg-brand-light/60 border border-brand-primary/20 rounded-xl space-y-1">
        {prestamo ? (
          <FilaResumen etiqueta="Prestado a caja" valor={formatearSoles(sugerido)} destacado />
        ) : (
          <>
            <FilaResumen etiqueta="Asignado" valor={formatearSoles(adelanto.monto_asignado)} />
            <FilaResumen etiqueta="Rendido (liquidado y revisado)" valor={formatearSoles(adelanto.monto_rendido)} />
            <FilaResumen etiqueta="Debe devolver" valor={formatearSoles(sugerido)} destacado />
          </>
        )}
      </div>
      <CampoMonto
        etiqueta={prestamo ? 'Monto devuelto al gerente (S/)' : 'Monto devuelto (S/)'}
        valor={devuelto}
        alCambiar={setDevuelto}
        icono={Banknote}
        autoFocus
      />
      <div>
        <label className="block text-[11px] font-black text-gray-700 uppercase tracking-wider mb-1">
          {prestamo ? 'Sale de' : 'Ingresa a'}
        </label>
        <SelectorSegmentado opciones={ORIGENES_ADELANTO} valor={destino} alCambiar={setDestino} />
      </div>
      {Math.abs(descuadre) >= TOLERANCIA_CUADRE && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-700 flex gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>
            {descuadre > 0 ? `Faltan ${formatearSoles(descuadre)}` : `Sobran ${formatearSoles(-descuadre)}`}{' '}
            {prestamo ? 'respecto a lo prestado.' : 'respecto a lo rendido.'}
            La caja quedará descuadrada por esa diferencia.
          </span>
        </div>
      )}
      <PieModal
        alCerrar={alCerrar}
        alConfirmar={confirmar}
        guardando={guardando}
        textoConfirmar={prestamo ? 'Devolver préstamo' : 'Liberar adelanto'}
      />
    </VentanaModal>
  );
};

const ModalNoReembolsados = ({ cierres, total, alCerrar, alIrABalance }) => (
  <VentanaModal titulo="Cierres con reembolso pendiente" icono={Receipt} alCerrar={alCerrar}>
    <div className="max-h-72 overflow-y-auto space-y-1.5">
      {cierres.map((c) => (
        <div key={c.id} className="flex items-center justify-between p-2.5 rounded-xl border border-gray-100 text-xs">
          <div>
            <span className="font-black text-brand-dark block">{c.codigo_cierre || `#${c.id}`}</span>
            <span className="text-[10px] text-gray-400 font-medium">Cerrado al {formatearFecha(c.fecha_fin)}</span>
          </div>
          <span className="font-black text-rose-600">{formatearSoles(c.total_gasto)}</span>
        </div>
      ))}
    </div>
    <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl">
      <FilaResumen etiqueta="Total pendiente de reembolso" valor={formatearSoles(total)} destacado />
    </div>
    <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100">
      <span className="text-[10px] text-gray-400 font-medium">Salen de la lista al marcarlos como reembolsados.</span>
      <button
        type="button"
        onClick={alIrABalance}
        className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-brand-primary hover:bg-brand-secondary text-white text-xs font-bold shrink-0"
      >
        Balance Semanal <ArrowRight size={13} />
      </button>
    </div>
  </VentanaModal>
);

// ==============================================================================
// COMPONENTE PRINCIPAL: CUADRE DE CAJA
// ==============================================================================

const AsignacionPresupuesto = () => {
  const navigate = useNavigate();
  const [estadoCaja, setEstadoCaja] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [usuarios, setUsuarios] = useState([]);
  const [cargandoUsuarios, setCargandoUsuarios] = useState(false);
  const [modal, setModal] = useState(null); // { tipo: 'FONDO' | 'ADELANTO' | 'LIBERAR' | 'REEMBOLSOS', datos }
  const [notificacion, setNotificacion] = useState(null);

  const mostrarMensaje = useCallback((mensaje, tipo = 'info') => {
    const titulos = { error: 'Error', exito: 'Operación Exitosa', info: 'Aviso' };
    setNotificacion({ tipo, titulo: titulos[tipo], mensaje });
  }, []);
  const notificarError = useCallback((mensaje) => mostrarMensaje(mensaje, 'error'), [mostrarMensaje]);
  const cerrarModal = useCallback(() => setModal(null), []);

  // ============================================================================
  // CARGA DE DATOS (UNA SOLA CONSULTA AL SERVIDOR)
  // ============================================================================

  const cargarEstado = useCallback(async () => {
    setCargando(true);
    try {
      const res = await fetchAuth(`${URL_ASIGNACIONES}/estado-caja/?format=json`);
      if (!res.ok) throw new Error(await extraerMensajeError(res));
      setEstadoCaja(await res.json());
    } catch (err) {
      notificarError(err.message || 'No se pudo cargar el estado de la caja.');
    } finally {
      setCargando(false);
    }
  }, [notificarError]);

  useEffect(() => {
    cargarEstado();
  }, [cargarEstado]);

  // Los usuarios solo se cargan al abrir el modal de adelanto para no consultar de más
  const cargarUsuarios = useCallback(async () => {
    if (usuarios.length > 0) return;
    const enCache = leerDeCache(CLAVES_CATALOGO.usuarios);
    if (enCache?.length) {
      setUsuarios(enCache);
      return;
    }
    setCargandoUsuarios(true);
    try {
      const res = await fetchAuth(`${API_URL}/users/?is_active=true&top=1000&format=json`);
      if (!res.ok) throw new Error(await extraerMensajeError(res));
      const data = await res.json();
      const lista = data.results || data || [];
      guardarEnCache(CLAVES_CATALOGO.usuarios, lista);
      setUsuarios(lista);
    } catch (err) {
      notificarError(err.message || 'No se pudo cargar la lista de usuarios.');
    } finally {
      setCargandoUsuarios(false);
    }
  }, [usuarios.length, notificarError]);

  // ============================================================================
  // MÉTRICAS DEL CUADRE
  // ============================================================================

  const cuadre = useMemo(() => {
    const fondos = estadoCaja?.fondos || {};
    const adelantos = estadoCaja?.adelantos || [];
    const cierresPendientes = estadoCaja?.no_reembolsados || [];

    const base = fondos.BASE ? aNumero(fondos.BASE.monto) : PRESUPUESTO_BASE_DEFECTO;
    const efectivo = aNumero(fondos.EFECTIVO?.monto);
    const digital = aNumero(fondos.DIGITAL?.monto);
    const enAdelantos = adelantos.reduce((suma, a) => suma + calcularPendienteAdelanto(a), 0);
    const sinCierre = aNumero(estadoCaja?.gastos_sin_cierre);
    const noReembolsado = cierresPendientes.reduce((suma, c) => suma + aNumero(c.total_gasto), 0);
    const real = efectivo + digital + enAdelantos + sinCierre + noReembolsado;

    return {
      base,
      real,
      diferencia: redondear(base - real),
      adelantos,
      cierresPendientes,
      componentes: [
        { id: 'efectivo', etiqueta: 'Efectivo', monto: efectivo, color: 'emerald' },
        { id: 'digital', etiqueta: 'Yape', monto: digital, color: 'blue' },
        { id: 'adelantos', etiqueta: 'Adelantos', monto: enAdelantos, color: 'amber' },
        { id: 'sinCierre', etiqueta: 'Sin cierre', monto: sinCierre, color: 'slate' },
        { id: 'noReembolsado', etiqueta: 'No reembolsado', monto: noReembolsado, color: 'rose' },
      ],
    };
  }, [estadoCaja]);

  const montosPorComponente = useMemo(
    () => Object.fromEntries(cuadre.componentes.map((c) => [c.id, c.monto])),
    [cuadre.componentes]
  );

  const opcionesUsuarios = useMemo(() => {
    const conAdelanto = new Set(cuadre.adelantos.map((a) => String(a.responsable_id)));
    return usuarios
      .filter((u) => !conAdelanto.has(String(u.id)))
      .map((u) => {
        const cargo = obtenerPuestoLimpio(u);
        const area = obtenerAreaLimpia(u);
        return {
          value: String(u.id),
          label: obtenerNombreUsuario(u),
          sublabel: [cargo, area].filter(Boolean).join(' • ').toUpperCase(),
        };
      });
  }, [usuarios, cuadre.adelantos]);

  const idsConPrestamo = useMemo(
    () => new Set(usuarios.filter(puedeRecibirPrestamo).map((u) => String(u.id))),
    [usuarios]
  );

  // ============================================================================
  // ACCIONES CONTRA EL SERVIDOR
  // ============================================================================

  const ejecutarAccion = async (url, payload, mensajeExito) => {
    setGuardando(true);
    try {
      const res = await fetchAuth(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(await extraerMensajeError(res));
      mostrarMensaje(mensajeExito, 'exito');
      setModal(null);
      await cargarEstado();
    } catch (err) {
      notificarError(err.message || 'No se pudo completar la operación.');
    } finally {
      setGuardando(false);
    }
  };

  const guardarFondo = ({ tipo, modo, monto }) =>
    ejecutarAccion(
      `${URL_ASIGNACIONES}/fijar-fondo/`,
      { tipo, modo, monto: monto.toFixed(2) },
      `${FONDOS[tipo].titulo} actualizado.`
    );

  const crearAdelanto = ({ responsableId, monto, origen, motivo }) =>
    ejecutarAccion(
      `${URL_ASIGNACIONES}/`,
      {
        tipo_asignacion: 'ADELANTO',
        responsable: responsableId,
        monto_asignado: monto.toFixed(2),
        monto_efectivo: origen === FONDOS.EFECTIVO.id ? monto.toFixed(2) : '0.00',
        monto_digital: origen === FONDOS.DIGITAL.id ? monto.toFixed(2) : '0.00',
        motivo: motivo || 'Adelanto para gastos operativos',
      },
      'Adelanto registrado.'
    );

  const liberarAdelanto = ({ id, montoDevuelto, destino }) =>
    ejecutarAccion(
      `${URL_ASIGNACIONES}/${id}/liberar/`,
      { monto_devuelto: montoDevuelto.toFixed(2), destino },
      'Adelanto liberado.'
    );

  const abrirModalAdelanto = () => {
    setModal({ tipo: 'ADELANTO' });
    cargarUsuarios();
  };

  // ============================================================================
  // RENDER
  // ============================================================================

  const estadoDiferencia = describirDiferencia(cuadre.diferencia);
  const IconoDiferencia = estadoDiferencia.icono;
  const escalaBarra = Math.max(cuadre.base, cuadre.real, 1);

  return (
    <div className="flex flex-col h-full space-y-3 p-2 sm:p-4 animate-fade-in font-sans overflow-y-auto">
      {notificacion && (
        <Toast
          tipo={notificacion.tipo}
          titulo={notificacion.titulo}
          mensaje={notificacion.mensaje}
          alCerrar={() => setNotificacion(null)}
        />
      )}

      {/* Encabezado */}
      <div className="flex items-center justify-between gap-3 bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-100 shadow-sm shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-2 bg-brand-primary/10 rounded-xl text-brand-primary shrink-0">
            <Wallet size={20} />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-black text-brand-dark tracking-tight">Cuadre de Caja</h1>
            <p className="text-xs text-gray-400 font-medium truncate">Dónde se encuentra cada sol del presupuesto de caja chica</p>
          </div>
        </div>
        <button
          type="button"
          onClick={cargarEstado}
          disabled={cargando}
          className="p-2 rounded-xl border border-gray-200 hover:border-brand-primary text-gray-500 hover:text-brand-primary bg-white transition-all shrink-0"
          title="Recargar"
        >
          <RefreshCw size={15} className={cargando ? 'animate-spin text-brand-primary' : ''} />
        </button>
      </div>

      {cargando && !estadoCaja ? (
        <div className="flex flex-col items-center justify-center py-16 space-y-3">
          <div className="w-8 h-8 border-4 border-brand-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">Cargando cuadre...</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {/* KPI principal: presupuesto que debe cuadrar vs. lo que cuadra realmente */}
          <TarjetaKpi
            titulo={FONDOS.BASE.titulo}
            color="slate"
            icono={Pencil}
            tituloIcono="Cambiar presupuesto a cuadrar"
            alClicIcono={() => setModal({ tipo: 'FONDO', datos: { tipo: FONDOS.BASE.id, montoActual: cuadre.base } })}
            className="sm:col-span-2"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-[10px] font-bold text-gray-400 uppercase block">Debe cuadrar</span>
                <span className="text-lg sm:text-xl font-black text-brand-dark">{formatearSoles(cuadre.base)}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-gray-400 uppercase block">Cuadra realmente</span>
                <span className="text-lg sm:text-xl font-black text-brand-primary">{formatearSoles(cuadre.real)}</span>
              </div>
            </div>
            <div className="flex w-full h-2 bg-gray-100 rounded-full overflow-hidden">
              {cuadre.componentes.map((c) => (
                <div
                  key={c.id}
                  title={`${c.etiqueta}: ${formatearSoles(c.monto)}`}
                  className={`h-full transition-all duration-500 ${ESTILOS_COLOR[c.color].barra}`}
                  style={{ width: `${(Math.max(0, c.monto) / escalaBarra) * 100}%` }}
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-x-2.5 gap-y-0.5 flex-wrap">
                {cuadre.componentes.map((c) => (
                  <span key={c.id} className="flex items-center gap-1 text-[9px] font-bold text-gray-500">
                    <span className={`w-1.5 h-1.5 rounded-full ${ESTILOS_COLOR[c.color].barra}`} />
                    {c.etiqueta}
                  </span>
                ))}
              </div>
              <span className={`flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-md border ${estadoDiferencia.clase}`}>
                <IconoDiferencia size={12} />
                {estadoDiferencia.texto}
              </span>
            </div>
          </TarjetaKpi>

          {/* Fondos vivos: Efectivo y Yape */}
          {[FONDOS.EFECTIVO, FONDOS.DIGITAL].map((fondo) => {
            const monto = fondo.id === FONDOS.EFECTIVO.id ? montosPorComponente.efectivo : montosPorComponente.digital;
            const estilos = ESTILOS_COLOR[fondo.color];
            return (
              <TarjetaKpi
                key={fondo.id}
                titulo={fondo.titulo}
                color={fondo.color}
                icono={fondo.icono}
                tituloIcono="Ingresar o corregir monto"
                alClicIcono={() => setModal({ tipo: 'FONDO', datos: { tipo: fondo.id, montoActual: monto } })}
              >
                <span className={`text-lg sm:text-xl font-black ${estilos.texto}`}>{formatearSoles(monto)}</span>
                <span className={`text-[10px] font-medium ${estilos.titulo}`}>Clic en el ícono para ingresar o corregir</span>
              </TarjetaKpi>
            );
          })}

          {/* Gastos liquidados que aún no entran a un cierre */}
          <TarjetaKpi titulo="Gastos sin cierre" color="slate" icono={Clock}>
            <span className="text-lg sm:text-xl font-black text-slate-600">{formatearSoles(montosPorComponente.sinCierre)}</span>
            <span className="text-[10px] font-medium text-slate-500">Liquidados y revisados, pendientes de cierre</span>
          </TarjetaKpi>

          {/* Cierres enviados que Tesorería aún no reembolsa */}
          {cuadre.cierresPendientes.length > 0 && (
            <TarjetaKpi
              titulo="Montos no reembolsados"
              color="rose"
              icono={Eye}
              tituloIcono="Ver cierres pendientes de reembolso"
              alClicIcono={() => setModal({ tipo: 'REEMBOLSOS' })}
            >
              <span className="text-lg sm:text-xl font-black text-rose-600">{formatearSoles(montosPorComponente.noReembolsado)}</span>
              <span className="text-[10px] font-medium text-rose-700 truncate">
                {cuadre.cierresPendientes.map((c) => c.codigo_cierre || `#${c.id}`).join(', ')}
              </span>
            </TarjetaKpi>
          )}

          {/* Una tarjeta por cada usuario con adelanto activo */}
          {cuadre.adelantos.map((adelanto) => {
            const asignado = aNumero(adelanto.monto_asignado);
            if (asignado < 0) {
              return (
                <TarjetaKpi
                  key={adelanto.id}
                  titulo={adelanto.responsable_nombre}
                  color="rose"
                  icono={HandCoins}
                  tituloIcono="Devolver préstamo"
                  alClicIcono={() => setModal({ tipo: 'LIBERAR', datos: adelanto })}
                >
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold text-gray-400 uppercase block">Préstamo a caja</span>
                      <span className="text-lg sm:text-xl font-black text-rose-600">{formatearSoles(asignado)}</span>
                    </div>
                    <span className="text-[10px] font-bold text-gray-400 text-right">{formatearFecha(adelanto.fecha_asignacion)}</span>
                  </div>
                  <span className="text-[10px] font-medium text-rose-700 truncate" title={adelanto.motivo}>
                    Pendiente de devolver al gerente{adelanto.motivo ? ` • ${adelanto.motivo}` : ''}
                  </span>
                </TarjetaKpi>
              );
            }
            const rendido = aNumero(adelanto.monto_rendido);
            const porcentaje = asignado > 0 ? Math.min(100, Math.round((rendido / asignado) * 100)) : 0;
            return (
              <TarjetaKpi
                key={adelanto.id}
                titulo={adelanto.responsable_nombre}
                color="amber"
                icono={HandCoins}
                tituloIcono="Liberar adelanto"
                alClicIcono={() => setModal({ tipo: 'LIBERAR', datos: adelanto })}
              >
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 uppercase block">Por rendir</span>
                    <span className="text-lg sm:text-xl font-black text-amber-600">{formatearSoles(calcularPendienteAdelanto(adelanto))}</span>
                  </div>
                  <span className="text-[10px] font-bold text-gray-400 text-right">
                    de {formatearSoles(asignado)}
                    <br />
                    {formatearFecha(adelanto.fecha_asignacion)}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden" title={`Rendido: ${formatearSoles(rendido)}`}>
                  <div className="h-full bg-amber-500 rounded-full transition-all duration-500" style={{ width: `${porcentaje}%` }} />
                </div>
                <span className="text-[10px] font-medium text-amber-700 truncate" title={adelanto.motivo}>
                  Rendido {formatearSoles(rendido)} ({porcentaje}%){adelanto.motivo ? ` • ${adelanto.motivo}` : ''}
                </span>
              </TarjetaKpi>
            );
          })}

          {/* Acceso para entregar un nuevo adelanto */}
          <button
            type="button"
            onClick={abrirModalAdelanto}
            className="min-h-[104px] p-3.5 rounded-2xl border-2 border-dashed border-gray-200 hover:border-brand-primary text-gray-400 hover:text-brand-primary bg-white/60 transition-all flex flex-col items-center justify-center gap-1"
          >
            <Plus size={20} strokeWidth={3} />
            <span className="text-xs font-black">Nuevo adelanto</span>
            <span className="text-[10px] font-medium">Entregar dinero a un usuario</span>
          </button>
        </div>
      )}

      {/* Modales */}
      {modal?.tipo === 'FONDO' && (
        <ModalFondo
          tipo={modal.datos.tipo}
          montoActual={modal.datos.montoActual}
          guardando={guardando}
          alCerrar={cerrarModal}
          alConfirmar={guardarFondo}
          notificarError={notificarError}
        />
      )}
      {modal?.tipo === 'ADELANTO' && (
        <ModalAdelanto
          opcionesUsuarios={opcionesUsuarios}
          idsConPrestamo={idsConPrestamo}
          cargandoUsuarios={cargandoUsuarios}
          fondos={{ EFECTIVO: montosPorComponente.efectivo, DIGITAL: montosPorComponente.digital }}
          guardando={guardando}
          alCerrar={cerrarModal}
          alConfirmar={crearAdelanto}
          notificarError={notificarError}
        />
      )}
      {modal?.tipo === 'LIBERAR' && (
        <ModalLiberar
          adelanto={modal.datos}
          guardando={guardando}
          alCerrar={cerrarModal}
          alConfirmar={liberarAdelanto}
          notificarError={notificarError}
        />
      )}
      {modal?.tipo === 'REEMBOLSOS' && (
        <ModalNoReembolsados
          cierres={cuadre.cierresPendientes}
          total={montosPorComponente.noReembolsado}
          alCerrar={cerrarModal}
          alIrABalance={() => navigate('/balance')}
        />
      )}
    </div>
  );
};

export default AsignacionPresupuesto;
