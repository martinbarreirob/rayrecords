import { Component, ElementRef, computed, inject, input, model } from '@angular/core';
import {
  SECTION_LABELS,
  SERVICE_DESCRIPTIONS,
  SERVICE_IDS,
  SERVICE_LABELS,
  TEAM_SECTION,
  baseSectionsOf,
  sectionsOf,
  type SectionId,
  type ServiceId,
} from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import type { IconName } from '../../core/ui/tabler-icons.generated';
import { toggleSections } from './users-logic';

/** The icon of each service, as the cards show it. */
export const SERVICE_ICONS: Readonly<Record<ServiceId, IconName>> = {
  personal: 'user',
  management: 'building-store',
  restaurant: 'tools-kitchen-2',
  appointments: 'calendar',
};

/** Who gives the appointments: what the agenda and its screens are made for. */
const TEAM_CHOICES: readonly { team: boolean; icon: IconName; label: string; detail: string }[] = [
  { team: false, icon: 'user', label: 'Una persona', detail: 'Pensada para el móvil' },
  { team: true, icon: 'users', label: 'Un equipo', detail: 'Personal, horarios y columnas' },
];

/** What the cards say when the role is admin: whatever is chosen, they cannot be locked out. */
export const ADMIN_SERVICES_NOTE =
  'Administración no se puede quitar: un administrador la tiene siempre.';

/**
 * What a user may use: one card per service with a switch for the whole of it and, while it is on,
 * its sections as chips to keep or leave out. With only some of them the switch stays half way, and
 * pressing it turns the rest on. Citas also asks who gives them, one person or a team. Used by the «Rol y servicios» card of the user page and by «Nuevo
 * usuario».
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

    .service {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      padding: var(--space-3) var(--space-4);
      border-radius: var(--radius-md);
      background: var(--control);
    }

    .cards {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .cards.invalid .service {
      outline: 2px solid var(--danger-solid);
      outline-offset: -2px;
    }

    .head {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-height: var(--control-height-sm);
      cursor: pointer;
    }

    .icon {
      flex: none;
      font-size: var(--text-xl);
    }

    .text {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }

    .name {
      font-weight: 600;
    }

    .detail {
      color: var(--muted);
      font-size: var(--text-sm);
      line-height: 1.35;
    }

    /* Only some of the sections: the knob stops half way. */
    .head input:indeterminate {
      background: var(--faint);
    }

    .head input:indeterminate::after {
      transform: translateX(9px);
    }

    .sections {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }

    /* The card is as grey as a chip: what is left out is one step darker on it. */
    .sections .chip:not([aria-pressed='true']) {
      background: var(--control-press);
    }

    .who {
      display: grid;
      gap: var(--space-2);
      padding-top: var(--space-3);
      border-top: 1px solid var(--border);
    }

    .who strong {
      font-weight: 600;
    }

    .choices {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-2);
    }

    .choices button {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      min-width: 0;
      padding: 14px var(--space-4);
      border: 0;
      border-radius: var(--radius-md);
      background: var(--surface);
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .choices button:hover {
      background: var(--surface-2);
    }

    .choices button[aria-pressed='true'] {
      background: var(--accent);
      color: var(--on-accent);
    }

    .choices app-icon {
      flex: none;
      font-size: var(--text-xl);
    }

    .choices small {
      display: block;
      color: var(--muted);
      font-size: var(--text-sm);
      line-height: 1.35;
    }

    .choices [aria-pressed='true'] small {
      color: inherit;
    }

    @media (width <= 767px) {
      .choices {
        grid-template-columns: 1fr;
      }
    }

    .note {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      margin: 0;
      color: var(--muted);
      font-size: var(--text-sm);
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
      @for (service of cards(); track service.id) {
        <div class="service" [attr.data-service]="service.id">
          <label class="head">
            <app-icon class="icon" [name]="service.icon" />
            <span class="text">
              <span class="name">{{ service.label }}</span>
              <span class="detail" [id]="service.inputId + '-detail'">{{ service.detail }}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              [id]="service.inputId"
              [checked]="service.all"
              [indeterminate]="service.some && !service.all"
              [attr.aria-label]="service.label"
              [attr.aria-describedby]="service.inputId + '-detail'"
              (change)="toggleService(service.id, $event)"
            />
          </label>
          @if (service.some) {
            <div class="sections" role="group" [attr.aria-label]="'Secciones de ' + service.label">
              @for (section of service.sections; track section.id) {
                <button
                  type="button"
                  class="chip"
                  [attr.data-section]="section.id"
                  [attr.aria-pressed]="section.on"
                  (click)="toggleSection(service.id, section.id, !section.on)"
                >
                  {{ section.label }}
                </button>
              }
            </div>
            @if (service.id === 'appointments') {
              <div class="who" role="group" aria-label="Quién da las citas">
                <strong>Quién da las citas</strong>
                <div class="choices">
                  @for (choice of teamChoices; track choice.team) {
                    <button
                      type="button"
                      [attr.aria-pressed]="team() === choice.team"
                      (click)="set([teamSection], choice.team)"
                    >
                      <app-icon [name]="choice.icon" />
                      <span>
                        <strong>{{ choice.label }}</strong>
                        <small>{{ choice.detail }}</small>
                      </span>
                    </button>
                  }
                </div>
              </div>
            }
          }
        </div>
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The sections chosen; two-way: `[(sections)]`. */
  readonly sections = model<SectionId[]>([]);
  /** The account is an admin: a note says that the administration always stays. */
  readonly admin = input(false);
  /** Prefix of the switch ids, unique on the page (`user-service`, `new-user-service`). */
  readonly idPrefix = input('service');
  /** Accessible name of the group. */
  readonly label = input('Servicios');
  /** Marks the group as wrong (nothing chosen) and points to the message. */
  readonly invalid = input(false);
  readonly describedBy = input<string | null>(null);

  protected readonly adminNote = ADMIN_SERVICES_NOTE;
  protected readonly teamChoices = TEAM_CHOICES;
  protected readonly teamSection = TEAM_SECTION;
  protected readonly team = computed(() => this.sections().includes(TEAM_SECTION));

  protected readonly cards = computed(() => {
    const chosen = this.sections();
    return SERVICE_IDS.map((id) => {
      const sections = baseSectionsOf(id).map((section) => ({
        id: section,
        label: SECTION_LABELS[section],
        on: chosen.includes(section),
      }));
      const count = sections.filter(({ on }) => on).length;
      return {
        id,
        inputId: `${this.idPrefix()}-${id}`,
        label: SERVICE_LABELS[id],
        icon: SERVICE_ICONS[id],
        detail: count ? `${count} de ${sections.length} secciones` : SERVICE_DESCRIPTIONS[id],
        sections,
        some: count > 0,
        all: count === sections.length,
      };
    });
  });

  protected toggleService(service: ServiceId, event: Event): void {
    const on = (event.target as HTMLInputElement).checked;
    this.set(on ? baseSectionsOf(service) : sectionsOf(service), on);
  }

  protected toggleSection(service: ServiceId, section: SectionId, on: boolean): void {
    this.set([section], on);
    // The last one off takes the chips away: the focus goes to the switch that brings them back.
    if (!baseSectionsOf(service).some((id) => this.sections().includes(id))) {
      // Nor does what goes with them stay on its own.
      this.set(sectionsOf(service), false);
      this.host.querySelector<HTMLElement>(`#${this.idPrefix()}-${service}`)?.focus();
    }
  }

  protected set(changed: readonly SectionId[], on: boolean): void {
    this.sections.update((sections) => toggleSections(sections, changed, on));
  }
}
