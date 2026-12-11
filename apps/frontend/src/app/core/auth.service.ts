import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

export type UserRole = 'admin' | 'operator' | 'viewer';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
}

const TOKEN_KEY = 'tw_billing_token';
const USER_KEY = 'tw_billing_user';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  readonly token = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  readonly user = signal<AuthUser | null>(this.loadStoredUser());

  readonly isAuthenticated = computed(() => Boolean(this.token() && this.user()));
  readonly isAdmin = computed(() => this.user()?.role === 'admin');
  readonly canWrite = computed(() => {
    const role = this.user()?.role;
    return role === 'admin' || role === 'operator';
  });

  private loadStoredUser(): AuthUser | null {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? (JSON.parse(raw) as AuthUser) : null;
    } catch {
      return null;
    }
  }

  async login(username: string, password: string): Promise<AuthUser> {
    const res = await firstValueFrom(
      this.http.post<{ token: string; user: AuthUser }>('/api/auth/login', { username, password }),
    );
    localStorage.setItem(TOKEN_KEY, res.token);
    localStorage.setItem(USER_KEY, JSON.stringify(res.user));
    this.token.set(res.token);
    this.user.set(res.user);
    return res.user;
  }

  async refreshMe(): Promise<void> {
    if (!this.token()) return;
    try {
      const me = await firstValueFrom(this.http.get<AuthUser>('/api/auth/me'));
      localStorage.setItem(USER_KEY, JSON.stringify(me));
      this.user.set(me);
    } catch {
      this.logout();
    }
  }

  logout(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    this.token.set(null);
    this.user.set(null);
    void this.router.navigate(['/login']);
  }
}
