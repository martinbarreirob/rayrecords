import { Component, inject, input, signal } from '@angular/core';
import {
  DEMO_LINK_DAYS,
  DEMO_SESSION_MINUTES,
  type AdminUserDetail,
  type PasswordLink,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { formatDateTime } from '../../core/format';
import { CardModal } from '../../core/ui/card-modal';
import { Icon } from '../../core/ui/icon';
import { CopyField } from './copy-field';
import { Pending } from './pending';

/**
 * «Crear enlace de acceso» in the header of a demo account: a link to give to somebody, who enters
 * without a password for a while.
 */
@Component({
  selector: 'app-demo-link-action',
  imports: [CardModal, CopyField, Icon],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    :host {
      display: contents;
    }

    app-card-modal {
      --modal-width: 520px;
    }

    ul {
      display: grid;
      gap: var(--space-1);
      margin: var(--space-4) 0 0;
      padding-left: var(--space-4);
      color: var(--muted);
    }

    @include bp.below(tablet) {
      .create {
        flex: 1 1 auto;
      }
    }
  `,
  template: `
    <button
      type="button"
      class="btn create"
      [disabled]="pending.busy() || user().status === 'disabled'"
      (click)="create()"
    >
      <app-icon name="link" />
      Crear enlace de acceso
    </button>
    @if (pending.error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    @if (link(); as current) {
      <app-card-modal
        short
        heading="Enlace de acceso"
        label="Enlace de acceso a la demostración"
        (closed)="link.set(null)"
      >
        <app-copy-field
          label="Cópialo y envíaselo a quien quieras: entra sin contraseña"
          inputId="demo-link"
          [value]="current.url"
        />
        <ul>
          <li>Da {{ minutes }} minutos desde que se abre por primera vez, y después se cierra.</li>
          <li>Se pueden hacer cambios, que verán también los demás que entren en esta cuenta.</li>
          <li>Sin abrir, caduca el {{ when(current.expiresAt) }}, a los {{ days }} días.</li>
          <li>
            Solo se muestra ahora. «Cerrar todas sus sesiones», en Seguridad, anula los enlaces
            creados.
          </li>
        </ul>
      </app-card-modal>
    }
  `,
})
export class DemoLinkAction {
  private readonly api = inject(ApiClient);

  readonly user = input.required<AdminUserDetail>();

  protected readonly minutes = DEMO_SESSION_MINUTES;
  protected readonly days = DEMO_LINK_DAYS;
  protected readonly when = formatDateTime;
  protected readonly pending = new Pending();
  protected readonly link = signal<PasswordLink | null>(null);

  protected create(): void {
    this.pending.run(
      this.api.createDemoLink(this.user().id),
      'No se pudo crear el enlace.',
      (link) => this.link.set(link),
    );
  }
}
