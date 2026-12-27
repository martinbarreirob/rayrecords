import { Component, input, model } from '@angular/core';
import {
  SERVICE_DESCRIPTIONS,
  SERVICE_IDS,
  SERVICE_LABELS,
  type ServiceId,
} from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import type { IconName } from '../../core/ui/tabler-icons.generated';
import { toggleService } from './users-logic';

/** The icon of each service, as the cards show it. */
export const SERVICE_ICONS: Readonly<Record<ServiceId, IconName>> = {
  personal: 'user',
  management: 'building-store',
  restaurant: 'tools-kitchen-2',
  appointments: 'calendar',
};

/** What the cards say when the role is admin and every card is fixed as checked. */
export const ADMIN_SERVICES_NOTE = 'Un administrador tiene todos los servicios';

/**
 * The services of a user as one selectable card each: icon, name and a line of what it holds,
 * with a check mark and a stronger border and background when chosen. Each card is a real
 * checkbox (visually hidden, the card is its label), so Tab moves between them, Space toggles and
 * screen readers announce the state. For an admin every card shows checked and disabled, with a
 * note saying why. Used by the «Rol y servicios» card of the user page and by «Nuevo usuario».
 */
@Component({
  selector: 'app-service-cards',
  imports: [Icon],
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: var(--space-2);
    }

    .card {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      min-height: 96px;
      padding: var(--space-3);
      padding-right: calc(var(--space-3) + 24px);
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      background: var(--surface);
      color: var(--text);
      cursor: pointer;
      transition:
        background-color 0.12s,
        border-color 0.12s,
        box-shadow 0.12s;
    }

    .card:hover:not(.disabled) {
      border-color: var(--line-strong);
      background: var(--surface-2);
    }

    /* Chosen: a 2 px border all around (the inset shadow adds the second pixel without moving the
       content) and the soft accent background, besides the filled check. */
    .card.checked {
      border-color: var(--accent);
      background: var(--accent-soft);
      box-shadow: inset 0 0 0 1px var(--accent);
    }

    .card:has(input:focus-visible) {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .card.disabled {
      cursor: not-allowed;
    }

    .card.disabled .name,
    .card.disabled .description,
    .card.disabled .icon {
      opacity: 0.75;
    }

    .cards.invalid .card:not(.checked) {
      border-color: var(--danger);
    }

    input {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .icon {
      font-size: var(--text-xl);
      color: var(--text);
    }

    .name {
      font-size: var(--text-sm);
      font-weight: 600;
    }

    .description {
      color: var(--muted);
      font-size: var(--text-xs);
      line-height: 1.35;
    }

    .check {
      position: absolute;
      top: var(--space-2);
      right: var(--space-2);
      display: grid;
      place-items: center;
      width: 20px;
      height: 20px;
      border: 1px solid var(--line-strong);
      border-radius: var(--radius-pill);
      background: var(--surface);
      color: var(--on-accent);
      font-size: var(--text-xs);
      --icon-stroke: 3;
    }

    .card.checked .check {
      border-color: var(--accent);
      background: var(--accent);
    }

    .note {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: 0;
      color: var(--muted);
      font-size: var(--text-xs);
    }
  `,
  template: `
    <div
      class="cards"
      role="group"
      [class.invalid]="invalid()"
      [attr.aria-label]="label()"
      [attr.aria-invalid]="invalid() ? 'true' : null"
      [attr.aria-describedby]="describedBy()"
    >
      @for (service of serviceIds; track service) {
        <label
          class="card"
          [class.checked]="isChecked(service)"
          [class.disabled]="admin()"
          [attr.data-service]="service"
        >
          <input
            type="checkbox"
            [id]="idPrefix() + '-' + service"
            [checked]="isChecked(service)"
            [disabled]="admin()"
            [attr.aria-describedby]="idPrefix() + '-' + service + '-description'"
            (change)="toggle(service, $event)"
          />
          <app-icon class="icon" [name]="icons[service]" />
          <span class="name">{{ labels[service] }}</span>
          <span class="description" [id]="idPrefix() + '-' + service + '-description'">{{
            descriptions[service]
          }}</span>
          <span class="check" aria-hidden="true">
            @if (isChecked(service)) {
              <app-icon name="check" />
            }
          </span>
        </label>
      }
    </div>
    @if (admin()) {
      <p class="note admin-note">
        <app-icon name="shield-lock" />
        {{ adminNote }}
      </p>
    }
  `,
})
export class ServiceCards {
  /** The services chosen (for a user); two-way: `[(services)]`. */
  readonly services = model<ServiceId[]>([]);
  /** An admin has every service: all cards checked and disabled. */
  readonly admin = input(false);
  /** Prefix of the checkbox ids, unique on the page (`user-service`, `new-user-service`). */
  readonly idPrefix = input('service');
  /** Accessible name of the group. */
  readonly label = input('Servicios');
  /** Marks the group as wrong (no service chosen) and points to the message. */
  readonly invalid = input(false);
  readonly describedBy = input<string | null>(null);

  protected readonly serviceIds = SERVICE_IDS;
  protected readonly labels = SERVICE_LABELS;
  protected readonly descriptions = SERVICE_DESCRIPTIONS;
  protected readonly icons = SERVICE_ICONS;
  protected readonly adminNote = ADMIN_SERVICES_NOTE;

  protected isChecked(service: ServiceId): boolean {
    return this.admin() || this.services().includes(service);
  }

  protected toggle(service: ServiceId, event: Event): void {
    if (this.admin()) return;
    const on = (event.target as HTMLInputElement).checked;
    this.services.update((services) => toggleService(services, service, on));
  }
}
