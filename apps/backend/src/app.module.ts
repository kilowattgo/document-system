import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuditController, AuditService } from './audit/audit.service';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { BillsController } from './bills/bills.controller';
import { BillsService } from './bills/bills.service';
import { CustomersController } from './customers/customers.controller';
import { CustomersService } from './customers/customers.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DatabaseService } from './database/database.service';
import { PdfRendererService } from './documents/pdf-renderer.service';
import { InvoicesController } from './invoices/invoices.controller';
import { InvoicesService } from './invoices/invoices.service';
import { ProductsController } from './products/products.controller';
import { ProductsService } from './products/products.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { SettingsController } from './settings/settings.controller';
import { SettingsService } from './settings/settings.service';
import { SuppliersController } from './suppliers/suppliers.controller';
import { SuppliersService } from './suppliers/suppliers.service';
import { TransactionsController } from './transactions/transactions.controller';
import { TransactionsService } from './transactions/transactions.service';

@Module({
  controllers: [
    AuthController,
    AuditController,
    SettingsController,
    CustomersController,
    SuppliersController,
    ProductsController,
    TransactionsController,
    InvoicesController,
    BillsController,
    ReportsController,
    DashboardController,
  ],
  providers: [
    DatabaseService,
    AuditService,
    AuthService,
    SettingsService,
    CustomersService,
    SuppliersService,
    ProductsService,
    PdfRendererService,
    InvoicesService,
    TransactionsService,
    BillsService,
    ReportsService,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule {}
