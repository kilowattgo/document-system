import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { AppShellComponent } from './layout/app-shell.component';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    component: AppShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'home' },
      {
        path: 'home',
        loadComponent: () => import('./pages/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'invoices',
        loadComponent: () => import('./pages/invoices/invoices-list.component').then((m) => m.InvoicesListComponent),
      },
      {
        path: 'invoices/new',
        loadComponent: () => import('./pages/invoices/invoice-form.component').then((m) => m.InvoiceFormComponent),
      },
      {
        path: 'invoices/:id',
        loadComponent: () => import('./pages/invoices/invoice-form.component').then((m) => m.InvoiceFormComponent),
      },
      {
        path: 'bills',
        loadComponent: () => import('./pages/bills/bills-list.component').then((m) => m.BillsListComponent),
      },
      {
        path: 'bills/new',
        loadComponent: () => import('./pages/bills/bill-form.component').then((m) => m.BillFormComponent),
      },
      {
        path: 'bills/:id',
        loadComponent: () => import('./pages/bills/bill-form.component').then((m) => m.BillFormComponent),
      },
      {
        path: 'customers',
        loadComponent: () => import('./pages/customers/customers.component').then((m) => m.CustomersComponent),
      },
      {
        path: 'products',
        loadComponent: () => import('./pages/products/products.component').then((m) => m.ProductsComponent),
      },
      {
        path: 'settings',
        loadComponent: () => import('./pages/settings/settings.component').then((m) => m.SettingsComponent),
      },
    ],
  },
  { path: '**', redirectTo: 'home' },
];
