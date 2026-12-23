import type { Routes } from '@angular/router';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';

/**
 * The management area: dashboard, stock, sales, tickets, the cash close, purchases and
 * manufacturers, each loaded on first visit.
 */
export const MANAGEMENT_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    title: 'Dashboard · Gestión · RayRecords',
    loadComponent: () => import('./dashboard/dashboard-page').then((m) => m.DashboardPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'stock',
    title: 'Stock · Gestión · RayRecords',
    loadComponent: () => import('./stock/stock-page').then((m) => m.StockPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'ventas',
    title: 'Ventas · Gestión · RayRecords',
    loadComponent: () => import('./sales/sales-page').then((m) => m.SalesPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'tickets',
    title: 'Tickets · Gestión · RayRecords',
    loadComponent: () => import('./tickets/tickets-page').then((m) => m.TicketsPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'tickets/formato',
    title: 'Formato de ticket · Gestión · RayRecords',
    loadComponent: () => import('./tickets/ticket-format-page').then((m) => m.TicketFormatPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'caja',
    title: 'Caja · Gestión · RayRecords',
    loadComponent: () => import('./cash/cash-page').then((m) => m.CashPage),
    providers: [providePrimeNgTheme()],
  },
  // The till's own export became the export module, common to every service.
  { path: 'caja/exportar', redirectTo: 'exportacion' },
  {
    path: 'exportacion',
    title: 'Exportación · Gestión · RayRecords',
    loadComponent: () => import('../exports/export-page').then((m) => m.ExportPage),
    data: { service: 'management' },
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'compras',
    title: 'Compras · Gestión · RayRecords',
    loadComponent: () => import('./purchases/purchases-page').then((m) => m.PurchasesPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'compras/:id',
    title: 'Compra · Gestión · RayRecords',
    loadComponent: () => import('./purchases/purchase-page').then((m) => m.PurchasePage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'proveedores',
    title: 'Proveedores · Gestión · RayRecords',
    loadComponent: () =>
      import('./manufacturers/manufacturers-page').then((m) => m.ManufacturersPage),
    providers: [providePrimeNgTheme()],
  },
];
