import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { Roles } from '../auth/auth.types';

@Injectable()
export class AuditService {
  constructor(private readonly dbService: DatabaseService) {}

  async log(
    userId: number | null,
    username: string,
    entityType: string,
    entityId: number,
    action: string,
    changeSummary: string,
  ): Promise<void> {
    await this.dbService.query(
      'INSERT INTO audit_logs (user_id, username, entity_type, entity_id, action, change_summary) VALUES ($1, $2, $3, $4, $5, $6)',
      [userId, username, entityType, entityId, action, changeSummary],
    );
  }

  async list(limit = 100, entityType?: string) {
    const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
    if (entityType) {
      return this.dbService.query(
        'SELECT * FROM audit_logs WHERE entity_type = $1 ORDER BY id DESC LIMIT $2',
        [entityType, safeLimit],
      );
    }
    return this.dbService.query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT $1', [safeLimit]);
  }
}

@Controller('api/audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Roles('admin', 'operator')
  @Get()
  list(@Query('limit') limit?: string, @Query('entityType') entityType?: string) {
    return this.auditService.list(Number(limit) || 100, entityType);
  }
}
