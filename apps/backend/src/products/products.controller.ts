import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { AuthUser, Roles } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { ProductInput, ProductsService } from './products.service';

@Controller('api/products')
export class ProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  list(@Query('q') q?: string, @Query('active') active?: string) {
    return this.productsService.list({ q, active });
  }

  @Get(':id')
  getById(@Param('id', ParseIntPipe) id: number) {
    return this.productsService.getById(id);
  }

  @Roles('admin', 'operator')
  @Post()
  async create(@Body() body: ProductInput, @Req() req: { user: AuthUser }) {
    const created = (await this.productsService.create(body)) as { id: number; name: string };
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'product',
      created.id,
      'create',
      `เพิ่มสินค้า ${created.name}`,
    );
    return created;
  }

  @Roles('admin', 'operator')
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Partial<ProductInput>,
    @Req() req: { user: AuthUser },
  ) {
    const updated = (await this.productsService.update(id, body)) as { id: number; name: string };
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'product',
      id,
      'update',
      `แก้ไขสินค้า ${updated.name}`,
    );
    return updated;
  }
}
