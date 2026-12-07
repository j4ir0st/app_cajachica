import React, { useState, useMemo } from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  PlusCircle,
  FileText,
  FileCheck,
  History,
  PieChart,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  CreditCard,
  Receipt,
  Fuel,
  Wallet,
  Bike
} from 'lucide-react';
import { useUserStore } from '../store/userStore';
import { puedeAccederRuta } from '../utils/permisos';

// Opciones del menú (fijas); cada una se muestra según los permisos del usuario
const menuItems = [
  {
    title: 'Cuadre de Caja',
    icon: Wallet,
    path: '/asignacion-presupuesto',
  },
  {
    title: 'Mis Solicitudes',
    icon: FileText,
    path: '/mis-solicitudes',
  },
  {
    title: 'Aprobaciones',
    icon: FileCheck,
    path: '/aprobaciones',
  },
  {
    title: 'Gastos Motorizados',
    icon: Bike,
    path: '/gastos-motorizados',
  },
  {
    title: 'Cierre de Caja',
    icon: History,
    path: '/cierre-caja',
  },
  {
    title: 'Balance Semanal',
    icon: PieChart,
    path: '/balance',
  },
  {
    title: 'Gastos Edenred',
    icon: Fuel,
    path: '/combustibles',
  },
];

// Item separado para Registro de Facturas S/. + (ubicado fuera de la lista principal, arriba de v2.2)
const itemFacturasMayores = {
  title: 'Registro de Facturas S/. +',
  icon: Receipt,
  path: '/facturas-mayores',
};

/**
 * Sidebar Responsivo Premium con diseño colapsable y estados de alta fidelidad.
 * Utiliza gradientes institucionales y micro-animaciones superiores.
 */
const Sidebar = () => {
  const [collapsed, setCollapsed] = useState(false);
  // En celular (< md) el menú se muestra abierto al entrar, para que elijan primero la sección
  const [mobileOpen, setMobileOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
  );
  const { user } = useUserStore();
  const apiUrl = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
  const logoPath = (import.meta.env.VITE_SURGI_LOGO).replace(/^\//, '');
  const logoUrl = apiUrl ? `${apiUrl}/${logoPath}` : `/${logoPath}`;

  // Filtrar estrictamente por permisos del usuario (Gerencia de Operaciones / Finanzas / Superusuario)
  const filteredItems = useMemo(() => {
    return menuItems.filter((item) => puedeAccederRuta(item.path, user));
  }, [user]);

  const puedeVerFacturasMayores = useMemo(() => {
    return puedeAccederRuta(itemFacturasMayores.path, user);
  }, [user]);

  // Contenido compartido por el menú de escritorio y el de celular
  const contenidoSidebar = (
    <div className="flex flex-col h-full bg-brand-dark text-white relative">
      {/* Brand Header */}
      <div className={`flex items-center justify-between p-6 mb-2 ${collapsed ? 'flex-col gap-4' : 'flex-row'}`}>
        {!collapsed ? (
          <div className="flex items-center justify-between w-full">
            <img
              src={logoUrl}
              alt="Surgicorp Logo"
              className="h-16 object-contain filter brightness-0 invert"
            />
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="p-2 rounded-lg hover:bg-white/10 text-white/40 hover:text-white transition-premium"
            >
              <Menu size={20} />
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-6">
            <button
              onClick={() => setCollapsed(!collapsed)}
              className="p-2 rounded-xl bg-brand-primary/20 text-brand-primary hover:bg-brand-primary hover:text-white transition-premium"
            >
              <Menu size={22} />
            </button>
          </div>
        )}
      </div>

      {/* Nav Menu */}
      <nav className={`flex-1 ${collapsed ? 'px-2' : 'px-4'} space-y-2 overflow-y-auto pt-4 scrollbar-hide`}>
        {filteredItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            onClick={() => {
              setMobileOpen(false);
            }}
            className={({ isActive }) => `
              flex items-center ${collapsed ? 'justify-center px-0' : 'gap-4 px-4'} py-3.5 rounded-2xl transition-premium group relative
              ${isActive
                ? 'bg-gradient-to-r from-brand-primary to-brand-primary/60 text-white shadow-lg shadow-brand-primary/20'
                : 'text-white/50 hover:text-white hover:bg-white/5'}
            `}
          >
            <item.icon size={collapsed ? 22 : 20} className={`shrink-0 transition-premium group-hover:scale-110`} />
            {!collapsed && (
              <span className="font-bold text-sm tracking-wide transition-premium">
                {item.title}
              </span>
            )}

            {/* Activo Indicator pill */}
            <div className={`absolute left-0 w-1.5 h-6 bg-white rounded-r-full transition-all duration-500 scale-y-0 opacity-0 group-[.active]:scale-y-100 group-[.active]:opacity-100`}></div>
          </NavLink>
        ))}
      </nav>

      {/* Sección Separada: Registro de Facturas S/. + (Fuera de la lista de caja chica) */}
      {puedeVerFacturasMayores && (
        <div className={`mt-auto ${collapsed ? 'px-2' : 'px-4'} pt-2 pb-1 border-t border-white/5`}>
          <NavLink
            to={itemFacturasMayores.path}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) => `
              flex items-center ${collapsed ? 'justify-center px-0' : 'gap-4 px-4'} py-3 rounded-2xl transition-premium group relative
              ${isActive
                ? 'bg-gradient-to-r from-teal-600 to-emerald-700 text-white shadow-lg shadow-teal-600/20'
                : 'text-teal-300/70 hover:text-white hover:bg-teal-500/10 border border-teal-500/20'}
            `}
            title={collapsed ? itemFacturasMayores.title : undefined}
          >
            <itemFacturasMayores.icon size={collapsed ? 22 : 20} className="shrink-0 transition-premium group-hover:scale-110 text-teal-400 group-hover:text-white" />
            {!collapsed && (
              <span className="font-black text-xs tracking-wide transition-premium truncate">
                {itemFacturasMayores.title}
              </span>
            )}
            <div className={`absolute left-0 w-1.5 h-6 bg-white rounded-r-full transition-all duration-500 scale-y-0 opacity-0 group-[.active]:scale-y-100 group-[.active]:opacity-100`}></div>
          </NavLink>
        </div>
      )}

      {/* Info Badge (Desktop colapsado) */}
      {!collapsed && (
        <div className="p-5 mx-4 mb-4 rounded-3xl bg-brand-primary/10 border border-white/5 animate-fade-in">
          <p className="text-[10px] font-black text-brand-accent uppercase tracking-[0.2em] mb-1">Sistema v2.2</p>
          <p className="text-xs text-white/50 font-medium">Control de Caja Chica</p>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Botón Flotante Móvil (Centrado para no interferir con botones del footer) */}
      <button
        onClick={() => setMobileOpen(!mobileOpen)}
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 p-3.5 bg-brand-primary text-white rounded-2xl shadow-2xl md:hidden transition-premium active:scale-90"
      >
        {mobileOpen ? <X size={24} /> : <Menu size={24} />}
      </button>

      {/* Sidebar Desktop */}
      <aside
        className={`hidden md:flex flex-col h-screen sticky top-0 transition-all duration-500 ease-in-out border-r border-white/5 z-40
          ${collapsed ? 'w-24' : 'w-72'}
        `}
      >
        {contenidoSidebar}
      </aside>

      {/* Overlay & Sidebar Móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-[60] md:hidden">
          <div className="absolute inset-0 bg-brand-dark/80 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className={`absolute inset-y-0 left-0 transition-all duration-300 ${collapsed ? 'w-20' : 'w-72'} bg-brand-dark shadow-2xl animate-in slide-in-from-left`}>
            {contenidoSidebar}
          </aside>
        </div>
      )}
    </>
  );
};

export default Sidebar;
