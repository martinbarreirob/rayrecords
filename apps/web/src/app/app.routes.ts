import type { Routes } from '@angular/router';
import { authChildGuard, authGuard, guestGuard, homeGuard } from './core/auth/auth.guard';

/**
 * One lazy-loaded section per feature module: the initial bundle only holds the shell and each
 * module is downloaded on first visit. Everything except `/login`, `/restablecer`,
 * `/demostracion` and the booking pages (`/barberia-pepe`) requires a session; `authChildGuard` also checks every address
 * against the areas (`canVisit`): each section requires its service (the administration, an
 * admin). The root goes to the first section the user may open.
 */
export const routes: Routes = [
  {
    path: 'login',
    title: 'Iniciar sesión · RayRecords',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login-page').then((m) => m.LoginPage),
  },
  {
    // Public: the link an admin sends to set or reset a password.
    path: 'restablecer',
    title: 'Elegir contraseña · RayRecords',
    loadComponent: () =>
      import('./features/auth/reset-password-page').then((m) => m.ResetPasswordPage),
  },
  {
    // Public: the link an admin gives to try a demo account, and where the visit ends.
    path: 'demostracion',
    title: 'Demostración · RayRecords',
    loadComponent: () => import('./features/auth/demo-page').then((m) => m.DemoPage),
  },
  {
    path: '',
    canActivate: [authGuard],
    canActivateChild: [authChildGuard],
    children: [
      { path: '', pathMatch: 'full', canActivate: [homeGuard], children: [] },
      {
        path: 'notas',
        title: 'Notas · RayRecords',
        loadChildren: () => import('./features/notes/notes.routes').then((m) => m.NOTES_ROUTES),
      },
      {
        path: 'listas',
        title: 'Listas · RayRecords',
        loadChildren: () => import('./features/lists/lists.routes').then((m) => m.LISTS_ROUTES),
      },
      {
        path: 'calendario',
        title: 'Calendario · RayRecords',
        loadChildren: () =>
          import('./features/calendar/calendar.routes').then((m) => m.CALENDAR_ROUTES),
      },
      {
        path: 'gastos',
        title: 'Gastos · RayRecords',
        loadChildren: () =>
          import('./features/expenses/expenses.routes').then((m) => m.EXPENSES_ROUTES),
      },
      {
        path: 'dashboard',
        title: 'Dashboard · RayRecords',
        loadComponent: () =>
          import('./features/dashboard/dashboard-page').then((m) => m.DashboardPage),
      },
      {
        path: 'exportacion',
        title: 'Exportación · RayRecords',
        loadChildren: () =>
          import('./features/exports/exports.routes').then((m) => m.EXPORT_ROUTES),
      },
      {
        path: 'gestion',
        loadChildren: () =>
          import('./features/management/management.routes').then((m) => m.MANAGEMENT_ROUTES),
      },
      {
        path: 'restauracion',
        loadChildren: () =>
          import('./features/restaurant/restaurant.routes').then((m) => m.RESTAURANT_ROUTES),
      },
      {
        path: 'citas',
        loadChildren: () =>
          import('./features/appointments/appointments.routes').then((m) => m.APPOINTMENT_ROUTES),
      },
      {
        path: 'cuenta',
        loadChildren: () =>
          import('./features/account/account.routes').then((m) => m.ACCOUNT_ROUTES),
      },
      {
        path: 'admin',
        loadChildren: () => import('./features/admin/admin.routes').then((m) => m.ADMIN_ROUTES),
      },
    ],
  },
  {
    // Public: the booking page of a business (`/barberia-pepe`) and a client's own appointment. After
    // every screen of the app, whose names no business can take (`isReservedSlug`): a new one at the
    // root goes in that list too.
    path: ':slug',
    loadChildren: () => import('./features/booking/booking.routes').then((m) => m.BOOKING_ROUTES),
  },
  { path: '**', redirectTo: '' },
];
