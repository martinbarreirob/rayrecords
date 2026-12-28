import { Component, computed, inject, signal } from '@angular/core';
import type { SessionInfo } from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { formatDateTime } from '../../core/format';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { describeDevice } from './account-logic';

/**
 * The sessions open with the account, this one first: on which device, since when and when last
 * seen. Any other can be closed, one by one or all at once; this one is closed by logging out.
 */
@Component({
  selector: 'app-account-sessions',
  imports: [Icon],
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-3);
    }

    .head p {
      margin: 0;
      color: var(--muted);
    }

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    li {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      padding: var(--space-3) 0;
    }

    li + li {
      border-top: 1px solid var(--line);
    }

    .device {
      flex: none;
      color: var(--muted);
      font-size: 20px;
    }

    .text {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-width: 0;
    }

    .name {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      font-weight: 500;
    }

    small {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .alert {
      margin: 0;
    }
  `,
  template: `
    <div class="head">
      <p>Cierra las sesiones de los dispositivos que ya no uses o no reconozcas.</p>
      @if (others() > 0) {
        <button
          type="button"
          class="btn sm revoke-others"
          [disabled]="busy()"
          (click)="revokeOthers()"
        >
          <app-icon name="logout" />
          Cerrar las demás
        </button>
      }
    </div>

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    @if (loading()) {
      <p class="muted" role="status">Cargando sesiones…</p>
    } @else if (sessions().length) {
      <ul aria-label="Sesiones abiertas">
        @for (session of sessions(); track session.id) {
          <li class="session">
            <app-icon
              class="device"
              [name]="isPhone(session) ? 'device-mobile' : 'device-desktop'"
            />
            <span class="text">
              <span class="name">
                {{ device(session.userAgent) }}
                @if (session.current) {
                  <span class="badge success">Esta sesión</span>
                }
              </span>
              <small>
                Iniciada el {{ when(session.createdAt) }} · última actividad el
                {{ when(session.lastSeenAt) }}
              </small>
            </span>
            @if (!session.current) {
              <button
                type="button"
                class="btn sm"
                [disabled]="busy()"
                [attr.aria-label]="'Cerrar la sesión de ' + device(session.userAgent)"
                (click)="revoke(session)"
              >
                Cerrar
              </button>
            }
          </li>
        }
      </ul>
    }
  `,
})
export class AccountSessions {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);

  protected readonly sessions = signal<SessionInfo[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly others = computed(
    () => this.sessions().filter((session) => !session.current).length,
  );
  protected readonly when = formatDateTime;
  protected readonly device = describeDevice;

  constructor() {
    this.load();
  }

  private load(): void {
    this.api.sessions().subscribe({
      next: (sessions) => {
        // This one first, then the most recently used.
        this.sessions.set(
          [...sessions].sort(
            (a, b) =>
              Number(b.current) - Number(a.current) || b.lastSeenAt.localeCompare(a.lastSeenAt),
          ),
        );
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error, 'No se pudieron cargar las sesiones.'));
        this.loading.set(false);
      },
    });
  }

  protected isPhone(session: SessionInfo): boolean {
    return /iPhone|Android|Mobile/.test(session.userAgent ?? '');
  }

  protected revoke(session: SessionInfo): void {
    this.busy.set(true);
    this.error.set('');
    this.api.revokeSession(session.id).subscribe({
      next: () => {
        this.busy.set(false);
        this.sessions.update((list) => list.filter(({ id }) => id !== session.id));
        this.notices.show('Sesión cerrada.', 'check');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(error, 'No se pudo cerrar la sesión.'));
      },
    });
  }

  protected revokeOthers(): void {
    this.busy.set(true);
    this.error.set('');
    this.api.revokeOtherSessions().subscribe({
      next: ({ closed }) => {
        this.busy.set(false);
        this.sessions.update((list) => list.filter((session) => session.current));
        this.notices.show(
          closed === 1 ? 'Se ha cerrado 1 sesión.' : `Se han cerrado ${closed} sesiones.`,
          'check',
        );
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(apiErrorMessage(error, 'No se pudieron cerrar las sesiones.'));
      },
    });
  }
}
