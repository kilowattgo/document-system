import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { DatabaseService } from '../database/database.service';
import { AuthUser, UserRole } from './auth.types';

const JWT_SECRET = process.env.JWT_SECRET || 'taweesak-billing-dev-secret-change-in-prod';

@Injectable()
export class AuthService {
  constructor(private readonly dbService: DatabaseService) {}

  async login(username: string, password: string): Promise<{ token: string; user: AuthUser }> {
    const cleanUsername = (username ?? '').trim();
    if (!cleanUsername || !password) {
      throw new BadRequestException('กรุณาระบุชื่อผู้ใช้งานและรหัสผ่าน');
    }

    const row = await this.dbService.queryOne<{
      id: number;
      username: string;
      display_name: string;
      password_hash: string;
      role: UserRole;
      active: boolean;
    }>('SELECT id, username, display_name, password_hash, role, active FROM users WHERE username = $1', [
      cleanUsername,
    ]);

    if (!row || !row.active || !bcrypt.compareSync(password, row.password_hash)) {
      throw new UnauthorizedException('ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง หรือบัญชีถูกระงับ');
    }

    const user: AuthUser = {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
    };
    const token = jwt.sign(
      { sub: user.id, username: user.username, displayName: user.displayName, role: user.role },
      JWT_SECRET,
      { expiresIn: '12h' },
    );
    return { token, user };
  }

  async verifyToken(token: string): Promise<AuthUser> {
    try {
      const payload = jwt.verify(token, JWT_SECRET) as unknown as {
        sub: number;
        username: string;
        displayName: string;
        role: UserRole;
      };
      const row = await this.dbService.queryOne<{
        id: number;
        username: string;
        display_name: string;
        role: UserRole;
        active: boolean;
      }>('SELECT id, username, display_name, role, active FROM users WHERE id = $1', [payload.sub]);

      if (!row || !row.active) {
        throw new UnauthorizedException('เซสชันหมดอายุหรือผู้ใช้งานถูกระงับ');
      }
      return {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
      };
    } catch {
      throw new UnauthorizedException('โทเคนไม่ถูกต้องหรือหมดอายุ');
    }
  }

  async listUsers() {
    return this.dbService.query(
      'SELECT id, username, display_name, role, active, created_at, updated_at FROM users ORDER BY id ASC',
    );
  }

  async createUser(input: { username: string; displayName: string; password: string; role: UserRole }) {
    const username = (input.username ?? '').trim();
    const displayName = (input.displayName ?? '').trim();
    if (!username || !displayName || !input.password || input.password.length < 6) {
      throw new BadRequestException('กรุณากรอกข้อมูลผู้ใช้ให้ครบ (รหัสผ่านอย่างน้อย 6 ตัวอักษร)');
    }
    const existing = await this.dbService.queryOne('SELECT id FROM users WHERE username = $1', [username]);
    if (existing) {
      throw new ConflictException('ชื่อผู้ใช้งานนี้มีอยู่ในระบบแล้ว');
    }
    const role: UserRole = ['admin', 'operator', 'viewer'].includes(input.role) ? input.role : 'operator';
    const hash = bcrypt.hashSync(input.password, 10);
    return this.dbService.queryOne(
      `INSERT INTO users (username, display_name, password_hash, role, active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING id, username, display_name, role, active, created_at`,
      [username, displayName, hash, role],
    );
  }

  async updateUser(
    id: number,
    input: { displayName?: string; role?: UserRole; active?: boolean; password?: string },
  ) {
    const existing = await this.dbService.queryOne<{
      id: number;
      username: string;
      display_name: string;
      role: UserRole;
      active: boolean;
    }>('SELECT id, username, display_name, role, active FROM users WHERE id = $1', [id]);
    if (!existing) {
      throw new NotFoundException('ไม่พบผู้ใช้งาน');
    }

    const displayName = input.displayName?.trim() || existing.display_name;
    const role = input.role && ['admin', 'operator', 'viewer'].includes(input.role) ? input.role : existing.role;
    const active = input.active === undefined ? existing.active : Boolean(input.active);

    if (input.password && input.password.trim().length > 0) {
      if (input.password.trim().length < 6) {
        throw new BadRequestException('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
      }
      const hash = bcrypt.hashSync(input.password.trim(), 10);
      await this.dbService.query(
        'UPDATE users SET display_name = $1, role = $2, active = $3, password_hash = $4, updated_at = NOW() WHERE id = $5',
        [displayName, role, active, hash, id],
      );
    } else {
      await this.dbService.query(
        'UPDATE users SET display_name = $1, role = $2, active = $3, updated_at = NOW() WHERE id = $4',
        [displayName, role, active, id],
      );
    }

    return this.dbService.queryOne(
      'SELECT id, username, display_name, role, active, created_at, updated_at FROM users WHERE id = $1',
      [id],
    );
  }
}
