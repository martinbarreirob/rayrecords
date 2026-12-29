import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  MAX_SERVICES,
  SAMPLE_SALON_SERVICES,
  doesService,
  type AppointmentService,
  type Product,
} from '@rayrecords/shared';
import type { MenuItem } from 'primeng/api';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { durationLabel, joinSpanish } from '../../core/day-labels';
import { formatCents, servicePrice } from '../../core/format';
import { moveItem } from '../../core/move-item';
import { AddButton } from '../../core/ui/add-button';
import { CardModal } from '../../core/ui/card-modal';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { PageHeader } from '../../core/ui/page-header';
import { DRAG_THRESHOLD, trackPointerDrag } from '../../core/ui/pointer-drag';
import { RowMenu } from '../../core/ui/row-menu';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { cardMenu, injectFocus } from './item-cards';
import { ServiceForm } from './service-form';
import { newServiceId, nextColor, serviceIcon } from './service-look';
import { StaffAvatar } from './staff-avatar';

/**
 * «Servicios»: a card for each thing the business does. Pressed, it opens to be changed right there
 * and saves on its own; a new one is written in a modal. Their order, dragged by the grip or with the
 * arrows on it, is the one of the public page.
 */
@Component({
  selector: 'app-appointment-services-page',
  imports: [AddButton, CardModal, Icon, PageHeader, RowMenu, ServiceForm, StaffAvatar],
  providers: [AppointmentSettingsStore],
  host: { class: 'page' },
  styles: `
    @use './item-cards';

    @include item-cards.cards;

    .disc {
      display: grid;
      place-items: center;
      flex: none;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: var(--hue-text);
      color: var(--hue-soft);
      font-size: 22px;

      &.letter {
        font-size: var(--text-lg);
        font-weight: 700;
      }
    }

    .who {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
      margin: var(--space-3) 0 14px;
      color: var(--muted);
      font-size: var(--text-sm);

      app-staff-avatar {
        --avatar: 24px;
      }

      app-staff-avatar + app-staff-avatar {
        margin-left: -4px;
      }

      &.nobody {
        color: var(--danger-text);
      }
    }

    .grip {
      cursor: grab;
      touch-action: none;
    }

    .price {
      margin-top: var(--space-4);
      font-size: var(--text-xl);
      font-weight: 700;

      small {
        margin-right: 4px;
        color: var(--muted);
        font-size: var(--text-sm);
        font-weight: 600;
      }

      &.none {
        color: var(--muted);
        font-size: var(--text-base);
        font-weight: 400;
      }
    }

    .empty .btn {
      margin: var(--space-3) var(--space-1) 0;
    }

    app-card-modal {
      --modal-width: 480px;
    }
  `,
  template: `
    <app-page-header title="Servicios" eyebrow="Citas" [hideEyebrowOnMobile]="true">
      @if (store.loaded() && services().length < most) {
        <app-add-button label="Nuevo servicio" [iconOnMobile]="true" (pressed)="add()" />
      }
    </app-page-header>

    @if (store.error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    @if (store.loaded()) {
      @if (services().length === 0) {
        <div class="empty">
          <p>Añade lo que ofreces: con su duración se calculan las horas libres.</p>
          <button type="button" class="btn primary" (click)="add()">
            <app-icon name="plus" /> Añadir servicio
          </button>
          <button type="button" class="btn" (click)="useSamples()">
            Empezar con ejemplos de peluquería
          </button>
        </div>
      } @else {
        <ul #list class="cards">
          @for (s of services(); track s.id; let i = $index) {
            <li
              class="card entry"
              [class.editing]="editing() === s.id"
              [class.lifted]="drag()?.id === s.id"
              [attr.data-service]="s.id"
            >
              @if (editing() === s.id) {
                <app-service-form
                  class="form"
                  [products]="products()"
                  [service]="s"
                  [askRemove]="askingRemove()"
                  (saved)="save($event)"
                  (removed)="remove(s)"
                  (cancelled)="leave(s.id)"
                />
              } @else {
                <div class="top">
                  @let icon = iconOf(s.name);
                  <span
                    [class]="'disc face hue-' + s.color"
                    [class.letter]="!icon"
                    aria-hidden="true"
                  >
                    @if (icon) {
                      <app-icon [name]="icon" />
                    } @else {
                      {{ s.name[0]?.toUpperCase() }}
                    }
                  </span>
                  <div class="what">
                    <h2>
                      <button
                        type="button"
                        class="open truncate"
                        [attr.aria-label]="'Editar ' + s.name"
                        (click)="edit(s.id)"
                      >
                        {{ s.name }}
                      </button>
                    </h2>
                    <p class="muted num">
                      {{ duration(s.minutes) }}
                      <span class="short">{{ price(s) ? '· ' + price(s) : '' }}</span>
                    </p>
                  </div>
                  <div class="tools">
                    <button
                      type="button"
                      class="btn ghost icon sm grip wide-only"
                      [attr.aria-label]="
                        'Mover ' + s.name + ', puesto ' + (i + 1) + '. Usa las flechas'
                      "
                      title="Arrastra para ordenar"
                      (pointerdown)="lift($event, s.id)"
                      (keydown)="moveByKey($event, i)"
                    >
                      <app-icon name="grip-vertical" />
                    </button>
                    <button
                      type="button"
                      class="btn ghost icon sm"
                      aria-haspopup="menu"
                      [attr.aria-label]="'Opciones de ' + s.name"
                      (click)="menu.toggle($event, options(s, i))"
                    >
                      <app-icon name="dots" />
                    </button>
                  </div>
                </div>
                <p class="price num wide-only" [class.none]="s.priceCents === null">
                  @if (s.priceCents === null) {
                    Sin precio a la vista
                  } @else {
                    @if (s.fromPrice) {
                      <small>desde</small>
                    }
                    {{ cents(s.priceCents) }}
                  }
                </p>
                @if (doneBy().get(s.id); as who) {
                  <p class="who wide-only" [class.nobody]="who.people.length === 0">
                    @for (p of who.people.slice(0, 4); track p.id) {
                      <app-staff-avatar [person]="p" />
                    }
                    <span class="truncate">{{ who.text }}</span>
                  </p>
                }
                <div class="bottom">
                  <span>{{ s.online ? 'Reserva online' : 'Solo la apuntas tú' }}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    [attr.aria-label]="'Reserva online de ' + s.name"
                    [checked]="s.online"
                    (change)="set(s.id, { online: $any($event.target).checked })"
                  />
                </div>
              }
            </li>
          }
          @if (services().length < most) {
            <li>
              <button type="button" class="add" (click)="add()">
                <span><app-icon name="plus" /></span>Añadir servicio
              </button>
            </li>
          }
        </ul>
      }
    } @else if (!store.error()) {
      <div class="empty" role="status">Cargando servicios…</div>
    }

    <app-row-menu #menu />

    @if (draft(); as fresh) {
      <app-card-modal
        #modal
        heading="Nuevo servicio"
        label="Nuevo servicio"
        (closed)="draft.set(null)"
      >
        <app-service-form
          [products]="products()"
          [service]="fresh"
          [isNew]="true"
          (saved)="create($event); modal.close()"
          (cancelled)="modal.close()"
        />
      </app-card-modal>
    }
  `,
})
export class ServicesPage {
  protected readonly store = inject(AppointmentSettingsStore);
  private readonly notices = inject(NoticeService);
  private readonly api = inject(ApiClient);
  private readonly focus = injectFocus();
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  protected readonly most = MAX_SERVICES;
  protected readonly duration = durationLabel;
  protected readonly price = servicePrice;
  protected readonly cents = formatCents;
  protected readonly iconOf = serviceIcon;

  /** The card being dragged and the place it would take. */
  protected readonly drag = signal<{ id: string; to: number } | null>(null);
  protected readonly services = computed(() => {
    const { services } = this.store.value();
    const drag = this.drag();
    return drag ? place(services, drag.id, drag.to) : services;
  });
  /** In a team, who does each. */
  protected readonly doneBy = computed(() => {
    const staff = this.store.people();
    if (staff.length === 0) return new Map();
    return new Map(
      this.store.value().services.map(({ id }) => {
        const people = staff.filter((p) => doesService(p, id));
        const text =
          people.length === 0
            ? 'Nadie lo hace'
            : people.length === staff.length && people.length > 1
              ? 'Todo el personal'
              : joinSpanish(people.map((p) => p.name));
        return [id, { people, text }] as const;
      }),
    );
  });
  protected readonly editing = signal('');
  protected readonly askingRemove = signal(false);
  protected readonly draft = signal<AppointmentService | null>(null);
  private stopDrag: (() => void) | undefined;

  /** What a service can be in the till: only what does not work with stock. */
  protected readonly products = signal<readonly Product[]>([]);

  constructor() {
    if (inject(AuthStore).can('management.sales', 'management.stock')) {
      this.api.products().subscribe({
        next: (all) => this.products.set(all.filter((product) => product.noStock)),
        // Without them the form does not ask, and keeps what each service had.
        error: () => undefined,
      });
    }
    inject(DestroyRef).onDestroy(() => this.stopDrag?.());
  }

  protected add(): void {
    if (this.draft()) return;
    this.draft.set({
      id: '',
      name: '',
      minutes: 30,
      priceCents: null,
      fromPrice: false,
      online: true,
      color: nextColor(this.services()),
    });
  }

  protected create(service: AppointmentService): void {
    this.write(
      (services) => [...services, { ...service, id: newServiceId(service.name, services) }],
      `Servicio «${service.name}» añadido.`,
    );
  }

  protected useSamples(): void {
    this.write(() => structuredClone(SAMPLE_SALON_SERVICES));
  }

  protected edit(id: string, remove = false): void {
    this.askingRemove.set(remove);
    this.editing.set(id);
    this.focus(`[data-service="${id}"] ${remove ? '.foot .btn' : 'input'}`);
  }

  /** Closes the card and leaves the focus on it. */
  protected leave(id: string): void {
    this.editing.set('');
    this.focus(`[data-service="${id}"] .open`);
  }

  protected save(service: AppointmentService): void {
    this.leave(service.id);
    // Whole, not merged: what the form left out (the product of the till) is gone.
    this.write((services) => services.map((s) => (s.id === service.id ? service : s)));
  }

  protected set(id: string, patch: Partial<AppointmentService>): void {
    this.write((services) => services.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  protected remove(service: AppointmentService): void {
    this.editing.set('');
    this.write(
      (services) => services.filter((s) => s.id !== service.id),
      `Servicio «${service.name}» borrado.`,
    );
  }

  protected options(service: AppointmentService, index: number): MenuItem[] {
    return cardMenu({
      index,
      count: this.services().length,
      edit: () => this.edit(service.id),
      move: (to) => this.move(service.id, to),
      remove: () => this.edit(service.id, true),
    });
  }

  private move(id: string, to: number): void {
    this.write((services) => place(services, id, to));
  }

  protected moveByKey(event: KeyboardEvent, index: number): void {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const to = index + by;
    if (to < 0 || to >= this.services().length) return;
    const { id } = this.services()[index]!;
    this.move(id, to);
    // Moving the card in the page takes the focus away from its grip.
    this.focus(`[data-service="${id}"] .grip`);
  }

  /** The card takes the place of the one under the pointer, and the rest make room. */
  protected lift(event: PointerEvent, id: string): void {
    if (event.button !== 0 || !event.isPrimary) return;
    const start = { x: event.clientX, y: event.clientY };
    const list = this.list()!.nativeElement;
    this.stopDrag?.();
    this.stopDrag = trackPointerDrag({
      move: ({ clientX: x, clientY: y }) => {
        if (!this.drag() && Math.abs(x - start.x) + Math.abs(y - start.y) < DRAG_THRESHOLD) return;
        const over = [...list.querySelectorAll<HTMLElement>('[data-service]')].find((card) => {
          const box = card.getBoundingClientRect();
          return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
        });
        const services = this.services();
        const to = services.findIndex((s) => s.id === over?.dataset['service']);
        const here = services.findIndex((s) => s.id === id);
        if (to !== this.drag()?.to) this.drag.set({ id, to: to < 0 ? here : to });
      },
      end: (commit) => {
        const drag = this.drag();
        this.drag.set(null);
        const from = this.services().findIndex((s) => s.id === id);
        if (commit && drag && drag.to !== from) this.move(id, drag.to);
      },
    });
  }

  private write(
    change: (services: readonly AppointmentService[]) => AppointmentService[],
    done?: string,
  ): void {
    this.store.save(
      ({ services }) => ({ services: change(services) }),
      done ? () => this.notices.done(done) : undefined,
    );
  }
}

const place = (services: readonly AppointmentService[], id: string, to: number) =>
  moveItem(
    services,
    services.findIndex((s) => s.id === id),
    to,
  );
