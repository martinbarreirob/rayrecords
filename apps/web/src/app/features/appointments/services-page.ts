import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  MAX_SERVICES,
  SAMPLE_SALON_SERVICES,
  type AppointmentService,
  type Product,
} from '@rayrecords/shared';
import type { MenuItem } from 'primeng/api';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { durationLabel } from '../../core/day-labels';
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
import { ServiceForm } from './service-form';
import { newServiceId, nextColor, serviceIcon } from './service-look';

/**
 * «Servicios»: a card for each thing the business does. Pressed, it opens to be changed right there
 * and saves on its own; a new one is written in a modal. Their order, dragged by the grip or with the
 * arrows on it, is the one of the public page.
 */
@Component({
  selector: 'app-appointment-services-page',
  imports: [AddButton, CardModal, Icon, PageHeader, RowMenu, ServiceForm],
  providers: [AppointmentSettingsStore],
  host: { class: 'page' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr));
      grid-auto-rows: minmax(204px, auto);
      gap: var(--gap);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .service {
      position: relative;
      display: flex;
      flex-direction: column;
      padding: 20px;

      /* As tall as two: the rest of the row does not grow with it. */
      &.editing {
        grid-row: span 2;
      }

      &.lifted {
        z-index: 1;
        opacity: 0.55;
      }

      app-service-form {
        flex: 1 1 auto;
      }
    }

    .top {
      display: flex;
      align-items: center;
      gap: var(--space-3);
    }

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

    .what {
      flex: 1 1 auto;
      min-width: 0;

      h2 {
        font-size: var(--text-lg);
        font-weight: 600;
      }
    }

    /* The whole card opens it; what else can be pressed lies over this. */
    .open {
      max-width: 100%;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;

      &::after {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: var(--radius-container);
      }

      &:focus-visible {
        outline: 0;

        &::after {
          outline: 2px solid var(--accent-text);
          outline-offset: 2px;
        }
      }
    }

    .tools {
      position: relative;
      display: flex;
      align-self: flex-start;
      margin: -4px -8px 0 0;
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

    .bottom {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      margin-top: auto;
      padding-top: 14px;
      border-top: 1px solid var(--line);

      input {
        position: relative;
      }
    }

    .short {
      display: none;
    }

    .add {
      display: grid;
      place-content: center;
      justify-items: center;
      gap: var(--space-3);
      width: 100%;
      height: 100%;
      border: 0;
      border-radius: var(--radius-container);
      background: color-mix(in srgb, var(--surface) 25%, var(--bg));
      color: var(--text);
      font: inherit;
      font-weight: 600;
      cursor: pointer;

      &:hover {
        background: color-mix(in srgb, var(--surface) 45%, var(--bg));
      }

      span {
        display: grid;
        place-items: center;
        width: 44px;
        height: 44px;
        border-radius: 50%;
        background: var(--accent);
        color: var(--on-accent);
        font-size: 20px;
      }
    }

    .empty .btn {
      margin: var(--space-3) var(--space-1) 0;
    }

    app-card-modal {
      --modal-width: 480px;
    }

    @include bp.below(tablet) {
      .cards {
        grid-auto-rows: auto;
        gap: var(--space-3);
      }

      /* One line: the switch goes up next to the name, and the price under it. */
      .service:not(.editing) {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--space-2);
        padding: 14px var(--space-4);
      }

      .service.editing {
        padding: var(--space-4);
      }

      .top {
        display: contents;
      }

      .disc {
        position: absolute;
        left: var(--space-4);
      }

      .what {
        margin-left: 56px;
      }

      .grip,
      .price,
      .bottom > span {
        display: none;
      }

      .tools {
        grid-row: 1;
        grid-column: 3;
        align-self: center;
        margin: 0 -8px 0 0;
      }

      .bottom {
        grid-row: 1;
        grid-column: 2;
        margin: 0;
        padding: 0;
        border: 0;
      }

      .short {
        display: inline;
      }

      .add {
        min-height: 64px;
        grid-auto-flow: column;
        align-items: center;

        span {
          width: 32px;
          height: 32px;
        }
      }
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
              class="card service"
              [class.editing]="editing() === s.id"
              [class.lifted]="drag()?.id === s.id"
              [attr.data-service]="s.id"
            >
              @if (editing() === s.id) {
                <app-service-form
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
                  <span [class]="'disc hue-' + s.color" [class.letter]="!icon" aria-hidden="true">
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
                      class="btn ghost icon sm grip"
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
                <p class="price num" [class.none]="s.priceCents === null">
                  @if (s.priceCents === null) {
                    Sin precio a la vista
                  } @else {
                    @if (s.fromPrice) {
                      <small>desde</small>
                    }
                    {{ cents(s.priceCents) }}
                  }
                </p>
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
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
    const last = this.services().length - 1;
    return [
      { label: 'Editar', icon: 'pencil', command: () => this.edit(service.id) },
      ...(index > 0
        ? [
            {
              label: 'Mover antes',
              icon: 'arrow-back-up',
              command: () => this.move(service.id, index - 1),
            },
          ]
        : []),
      ...(index < last
        ? [
            {
              label: 'Mover después',
              icon: 'arrow-forward-up',
              command: () => this.move(service.id, index + 1),
            },
          ]
        : []),
      { separator: true },
      {
        label: 'Borrar',
        icon: 'trash',
        styleClass: 'menu-danger',
        command: () => this.edit(service.id, true),
      },
    ];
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

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}

const place = (services: readonly AppointmentService[], id: string, to: number) =>
  moveItem(
    services,
    services.findIndex((s) => s.id === id),
    to,
  );
