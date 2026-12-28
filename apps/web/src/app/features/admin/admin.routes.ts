import type { Routes } from '@angular/router';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';

/** The administration area (admins only, see `authChildGuard`): the users and the activity log. */
export const ADMIN_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'usuarios' },
  {
    path: 'usuarios',
    title: 'Usuarios · Administración · RayRecords',
    loadComponent: () => import('./users-page').then((m) => m.UsersPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'usuarios/:id',
    title: 'Usuario · Administración · RayRecords',
    loadComponent: () => import('./user-page').then((m) => m.UserPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'actividad',
    title: 'Actividad · Administración · RayRecords',
    loadComponent: () => import('./audit-page').then((m) => m.AuditPage),
    providers: [providePrimeNgTheme()],
  },
];
