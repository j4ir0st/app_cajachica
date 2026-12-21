/**
 * motorizados.js
 * Identificación del personal con puesto Motorizado.
 * Sus rendiciones SIN FACTURA se gestionan solo en la vista "Gastos Motorizados" (se pagan desde otra sede),
 * por lo que se excluyen de Aprobaciones y del Cierre de Caja general. Las facturadas a una empresa
 * siguen el flujo normal. El backend las separa con el filtro gastos_motorizados=true/false.
 */

import { obtenerPuestoLimpio } from './permisos';
import { extraerIdNumerico } from './requerimientos';
import { leerUsuariosActivos } from './usuariosActivos';

/**
 * Determina si un puesto (texto normalizado) corresponde a Motorizado / Motorizados.
 */
const esPuestoMotorizado = (puestoNormalizado) => puestoNormalizado.includes('motorizad');

/**
 * Determina si el usuario (objeto del catálogo /users/ o del serializer del requerimiento) es motorizado.
 */
export const esUsuarioMotorizado = (usuario) => {
  if (!usuario || typeof usuario !== 'object') return false;
  return esPuestoMotorizado(obtenerPuestoLimpio(usuario));
};

/**
 * Obtiene los IDs de los usuarios motorizados del catálogo de usuarios.
 */
export const obtenerIdsUsuariosMotorizados = (usuarios = []) =>
  usuarios.filter(esUsuarioMotorizado).map((u) => u.id).filter(Boolean);

/**
 * Indica si el catálogo de usuarios trae información de puestos (para decidir si es confiable).
 */
export const catalogoTienePuestos = (usuarios = []) => usuarios.some((u) => Boolean(obtenerPuestoLimpio(u)));

/**
 * Determina si el requerimiento pertenece a un usuario motorizado.
 * Primero usa el puesto que trae el propio requerimiento (usuario_id serializado);
 * si no viene, lo resuelve por ID en el catálogo de usuarios (el recibido o el de memoria/caché).
 */
export const esRequerimientoMotorizado = (req, listaUsuarios = null) => {
  const usuario = req?.usuario_id || req?.usuario;
  if (!usuario) return false;

  if (typeof usuario === 'object' && obtenerPuestoLimpio(usuario)) {
    return esUsuarioMotorizado(usuario);
  }

  const idUsuario = extraerIdNumerico(usuario);
  if (!idUsuario) return false;

  const catalogo = Array.isArray(listaUsuarios) && listaUsuarios.length > 0 ? listaUsuarios : leerUsuariosActivos();
  const encontrado = catalogo.find((u) => u.id === idUsuario);
  return esUsuarioMotorizado(encontrado);
};

/**
 * Indica si algún requerimiento de la lista no trae el puesto de su solicitante
 * y por lo tanto necesita el catálogo de usuarios para clasificarse.
 */
export const necesitaCatalogoUsuarios = (requerimientos = []) =>
  requerimientos.some((req) => {
    const usuario = req?.usuario_id || req?.usuario;
    return Boolean(usuario) && !(typeof usuario === 'object' && obtenerPuestoLimpio(usuario));
  });
