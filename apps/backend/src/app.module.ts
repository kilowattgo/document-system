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
import { SettingsController } from './settings/settings.controller';
import { SettingsService } from './settings/settings.service';

@Module({
  controllers: [
    AuthController,
    AuditController,
    SettingsController,
    CustomersController,
    ProductsController,
    InvoicesController,
    BillsController,
    DashboardController,
  ],
  providers: [
    DatabaseService,
    AuditService,
    AuthService,
    SettingsService,
    CustomersService,
    ProductsService,
    PdfRendererService,
    InvoicesService,
    BillsService,
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
  ],
})
export class AppModule {}
