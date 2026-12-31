import {
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import {
  BOOKING_SLUG_MAX,
  DEFAULT_TIME_ZONE,
  SLOT_MINUTES_OPTIONS,
  bookingPath,
  bookingSlugProblem,
  openingHours,
  slugify,
  todayIn,
  type AppointmentRules,
  type BookingPage,
} from '@rayrecords/shared';
import { renderSVG } from 'uqr';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorSummary } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { IfCan } from '../../core/auth/if-can';
import { monthsLabel } from '../../core/day-labels';
import { copyText, downloadText } from '../../core/text-export';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { PageHeader } from '../../core/ui/page-header';
import { BusinessHead } from '../booking/business-head';
import { ServiceOffers } from '../booking/service-offers';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { countLabel } from '../../core/format';

const EMPTY: BookingPage = {
  slug: '',
  enabled: false,
  name: '',
  intro: '',
  address: '',
  phone: '',
  email: '',
  legalName: '',
  taxId: '',
};

/** Services in the preview: enough to see how they look. */
const PREVIEWED = 3;

/** How long the address must rest before asking whether it is free. */
const TYPING_MS = 350;

interface Choice {
  value: number;
  label: string;
}

/** The usual choices, and the stored one when it is none of them. */
function choices(
  values: readonly number[],
  current: number,
  label: (n: number) => string,
): Choice[] {
  return [...new Set([...values, current])]
    .sort((a, b) => a - b)
    .map((value) => ({ value, label: label(value) }));
}

/** «Sin límite», «1 hora antes», «2 días antes». */
function noticeLabel(minutes: number): string {
  if (minutes === 0) return 'Sin límite';
  const [n, unit] =
    minutes % 1440 === 0
      ? [minutes / 1440, 'día']
      : minutes % 60 === 0
        ? [minutes / 60, 'hora']
        : [minutes, 'minuto'];
  return `${n} ${unit}${n === 1 ? '' : 's'} antes`;
}

const NOTICES = [0, 60, 120, 180, 360, 720, 1440, 2880];

/**
 * «Página pública»: what the clients see, with a preview as it is written, the address they book at,
 * its QR and what they may do there.
 */
@Component({
  selector: 'app-public-page-page',
  imports: [BusinessHead, Icon, IfCan, PageHeader, RouterLink, ServiceOffers],
  providers: [AppointmentSettingsStore],
  host: { class: 'page' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/surface';
    @use '../restaurant/setting-rows';

    @include setting-rows.rows(190px);

    .body {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 400px;
      align-items: start;
      gap: var(--gap);
    }

    form {
      display: grid;
      gap: var(--gap);
      min-width: 0;
    }

    .fields {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-4);
    }

    .wide {
      grid-column: 1 / -1;
    }

    .seen {
      display: grid;
      gap: var(--space-4);
    }

    .switch-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-4);
      padding-bottom: var(--space-4);
      border-bottom: 1px solid var(--line);
      cursor: pointer;

      strong {
        font-size: var(--text-lg);
        font-weight: 600;
      }
    }

    /* One field: what goes before the name is part of it, but not to be changed. */
    .address {
      display: flex;
      align-items: center;
      gap: 0;
      cursor: text;

      &:focus-within {
        outline: 2px solid var(--accent-text);
      }

      span:first-child {
        flex: none;
        color: var(--muted);
      }

      input {
        flex: 1 1 auto;
        min-width: 0;
        height: 100%;
        padding: 0;
        border: 0;
        outline: 0;
        background: none;
        color: inherit;
        font: inherit;
        font-weight: 600;
      }
    }

    .free {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: none;
      padding-left: var(--space-2);
      color: var(--success);
      font-weight: 500;
    }

    .problem {
      color: var(--danger);
    }

    .settings h2 {
      padding-top: var(--space-3);
      font-size: var(--text-lg);
      font-weight: 600;
    }

    .settings .fields {
      padding-block: var(--space-2) var(--space-4);
    }

    .settings .title {
      padding-bottom: var(--space-2);

      + .setting::before {
        display: none;
      }
    }

    .share {
      display: grid;
      gap: var(--space-4);
      padding: 12px;
    }

    /* As the client sees it, but nothing in it can be pressed. */
    .preview {
      --control: var(--page-control);

      display: grid;
      gap: var(--space-4);
      padding: 20px var(--space-4);
      border-radius: calc(var(--radius-container) - 12px);
      background: var(--bg);

      h2 {
        font-size: var(--text-lg);
        font-weight: 600;
      }
    }

    /* On the narrowest phones the buttons go under the QR. */
    .link {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-4);
      padding: 0 var(--space-2) var(--space-2);
    }

    /* A QR is always dark on white, or many cameras do not read it. */
    .qr {
      flex: none;
      width: 124px;
      padding: var(--space-1);
      border-radius: var(--radius-md);
      background: #fff;
    }

    .qr ::ng-deep svg {
      display: block;
      width: 100%;
      height: auto;
    }

    .actions {
      flex: 1 1 0;
      display: grid;
      gap: var(--space-2);
    }

    .none {
      padding: 0 var(--space-2) var(--space-2);
      color: var(--muted);
      line-height: 20px;
    }

    @include bp.below(laptop) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }

      .share {
        max-width: 480px;
      }
    }

    @include bp.below(tablet) {
      .save {
        flex: 1 1 auto;
      }

      .seen {
        gap: 0;
        padding-block: var(--space-1);
      }

      .switch-row {
        padding-block: var(--space-3);
      }

      .settings .fields {
        padding-block: 0;
      }

      /* Rows of the card itself, up to its edges. */
      .card > .fields {
        --control: transparent;
        --hint-gap: -8px;

        margin-inline: calc(-1 * var(--card-pad));
      }

      /* It is one block: a note does not end it. */
      .fields > :is(.hint, .field:has(> .hint)) + .field::after {
        content: '';
        z-index: 1;
        grid-area: 1 / 1 / 2 / -1;
        align-self: start;
        height: 1px;
        margin-inline: var(--space-4);
        background: var(--line);
      }

      .card > .fields::before {
        inset-inline: var(--card-pad);
      }

      .share {
        max-width: none;
      }
    }
  `,
  template: `
    <app-page-header
      title="Página pública"
      eyebrow="Citas"
      [hideEyebrowOnMobile]="true"
      [stretchActions]="true"
    >
      @if (url(); as address) {
        <a class="btn" [href]="address" target="_blank" rel="noopener">
          <app-icon name="external-link" /> Ver la página
        </a>
      }
      <button
        type="submit"
        form="public-page-form"
        class="btn primary save"
        [disabled]="!dirty() || saving() || slugProblem() !== ''"
      >
        <app-icon name="device-floppy" /> {{ saving() ? 'Guardando…' : 'Guardar' }}
      </button>
    </app-page-header>

    @if (error() || settings.error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    @if (draft().enabled && !settings.value().scheduled) {
      <p class="alert info">
        Aún no se puede reservar: falta decir cuándo trabajas.
        <ng-container *appIfCan="'/citas/agenda'">
          <a routerLink="/citas/agenda">Ponlo en la agenda</a>.
        </ng-container>
      </p>
    }

    @if (loading()) {
      <div class="empty" role="status">Cargando…</div>
    } @else if (loaded()) {
      <div class="body">
        <form
          id="public-page-form"
          novalidate
          aria-label="Página pública"
          (submit)="$event.preventDefault(); save()"
        >
          <section class="card seen" aria-label="Lo que ve tu cliente">
            <label class="switch-row">
              <span
                ><strong>Aceptar reservas online</strong><br />
                <span class="hint"
                  >Si lo apagas, la página sigue abierta y pide que llamen.</span
                ></span
              >
              <input
                id="page-enabled"
                type="checkbox"
                role="switch"
                [checked]="draft().enabled"
                (change)="patch({ enabled: $any($event.target).checked })"
              />
            </label>
            <div class="fields field-rows">
              <label class="field">
                <span>Nombre</span>
                <input
                  id="page-name"
                  class="input"
                  maxlength="80"
                  [value]="draft().name"
                  (input)="patch({ name: $any($event.target).value })"
                />
              </label>
              <label class="field">
                <span>Teléfono</span>
                <input
                  id="page-phone"
                  class="input"
                  type="tel"
                  maxlength="32"
                  [value]="draft().phone"
                  (input)="patch({ phone: $any($event.target).value })"
                />
              </label>
              <div class="field wide">
                <label for="page-slug">Enlace</label>
                <label class="input address">
                  <span>{{ root }}</span>
                  <input
                    id="page-slug"
                    [attr.maxlength]="slugMax"
                    autocapitalize="none"
                    autocomplete="off"
                    spellcheck="false"
                    aria-describedby="slug-hint"
                    [attr.aria-invalid]="slugProblem() !== ''"
                    [placeholder]="suggestion()"
                    [value]="draft().slug"
                    (input)="patch({ slug: $any($event.target).value.trim().toLowerCase() })"
                  />
                  @if (free()) {
                    <span class="free" role="status"><app-icon name="check" /> Libre</span>
                  }
                </label>
                <p id="slug-hint" class="hint" [class.problem]="slugProblem() !== ''">
                  {{ slugProblem() || 'Si lo cambias, el anterior seguirá llevando aquí.' }}
                </p>
              </div>
              <label class="field">
                <span>Dirección</span>
                <input
                  id="page-address"
                  class="input"
                  maxlength="200"
                  [value]="draft().address"
                  (input)="patch({ address: $any($event.target).value })"
                />
              </label>
              <label class="field">
                <span>Email</span>
                <input
                  id="page-email"
                  class="input"
                  type="email"
                  maxlength="254"
                  aria-describedby="email-hint"
                  [value]="draft().email"
                  (input)="patch({ email: $any($event.target).value.trim() })"
                />
              </label>
              <p id="email-hint" class="hint wide">
                Al email te llega cada reserva y cancelación. No sale en la página, pero sí lo ve
                quien responda a su confirmación.
              </p>
              <label class="field wide">
                <span>Descripción</span>
                <textarea
                  placeholder="Opcional"
                  id="page-intro"
                  class="textarea"
                  rows="2"
                  maxlength="500"
                  [value]="draft().intro"
                  (input)="patch({ intro: $any($event.target).value })"
                ></textarea>
              </label>
            </div>
          </section>

          @if (settings.loaded()) {
            <section class="card settings" aria-labelledby="rules-title">
              <div class="title">
                <h2 id="rules-title">Reglas de la reserva</h2>
                <p class="hint">Lo que puede hacer tu cliente al reservar.</p>
              </div>
              @for (row of ruleRows(); track row.key) {
                <label class="setting">
                  <span>{{ row.label }}</span>
                  <select
                    class="select"
                    [id]="'rule-' + row.key"
                    (change)="setNumber(row.key, +$any($event.target).value)"
                  >
                    @for (choice of row.choices; track choice.value) {
                      <option [value]="choice.value" [selected]="choice.value === rules()[row.key]">
                        {{ choice.label }}
                      </option>
                    }
                  </select>
                </label>
              }
              <label class="setting">
                <span
                  >Recordar la cita el día antes
                  <span class="hint"
                    >Un email a quien lo haya dejado, con el enlace para cancelar.</span
                  ></span
                >
                <input
                  id="rule-reminder"
                  type="checkbox"
                  role="switch"
                  [checked]="rules().reminder"
                  (change)="setRule({ reminder: $any($event.target).checked })"
                />
              </label>
              <label class="setting">
                <span
                  >Confirmar las reservas automáticamente
                  <span class="hint"
                    >Si no, la hora queda guardada hasta que la confirmes en la agenda.</span
                  ></span
                >
                <input
                  id="rule-autoConfirm"
                  type="checkbox"
                  role="switch"
                  [checked]="rules().autoConfirm"
                  (change)="setRule({ autoConfirm: $any($event.target).checked })"
                />
              </label>
            </section>
            <section class="card settings" aria-labelledby="privacy-title">
              <div class="title">
                <h2 id="privacy-title">Datos de los clientes</h2>
                <p class="hint">
                  Con esto se escribe el aviso de privacidad que ve quien reserva.
                  @if (url(); as address) {
                    <a [href]="address + '/privacidad'" target="_blank" rel="noopener"
                      >Ver el aviso</a
                    >
                  }
                </p>
              </div>
              <div class="fields field-rows">
                <label class="field">
                  <span>Titular</span>
                  <input
                    id="page-legal-name"
                    class="input"
                    maxlength="120"
                    placeholder="Tu nombre completo o el de la empresa"
                    [value]="draft().legalName"
                    (input)="patch({ legalName: $any($event.target).value })"
                  />
                </label>
                <label class="field">
                  <span>NIF</span>
                  <input
                    id="page-tax-id"
                    class="input"
                    maxlength="32"
                    autocomplete="off"
                    [value]="draft().taxId"
                    (input)="patch({ taxId: $any($event.target).value })"
                  />
                </label>
              </div>
              <label class="setting">
                <span
                  >Borrar sus datos después de
                  <span class="hint"
                    >La cita se queda, con su servicio y su precio, pero ya no dice de quién
                    era.</span
                  ></span
                >
                <select
                  id="rule-keepMonths"
                  class="select"
                  (change)="setNumber('keepMonths', +$any($event.target).value)"
                >
                  @for (choice of keepChoices(); track choice.value) {
                    <option [value]="choice.value" [selected]="choice.value === rules().keepMonths">
                      {{ choice.label }}
                    </option>
                  }
                </select>
              </label>
            </section>
          }
        </form>

        <aside class="card share" aria-label="Así la ve tu cliente">
          <div class="preview" inert>
            <app-business-head [business]="preview()" />
            @if (draft().enabled && settings.value().scheduled && offered().length > 0) {
              <h2>¿Qué necesitas?</h2>
              <app-service-offers [services]="offered()" />
            } @else {
              <p>Ahora mismo no se puede reservar online.</p>
            }
          </div>
          @if (url(); as address) {
            <div class="link">
              <div
                class="qr"
                role="img"
                [attr.aria-label]="'Código QR de ' + address"
                [innerHTML]="qr()"
              ></div>
              <div class="actions">
                <button type="button" class="btn" (click)="copy(address)">
                  <app-icon name="copy" /> Copiar enlace
                </button>
                <button type="button" class="btn" (click)="download()">
                  <app-icon name="download" /> Descargar QR
                </button>
              </div>
            </div>
          } @else {
            <p class="none">Escribe tu enlace y guarda para poder compartirlo con su QR.</p>
          }
        </aside>
      </div>
    }
  `,
})
export class PublicPagePage {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly notices = inject(NoticeService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly settings = inject(AppointmentSettingsStore);

  protected readonly slugMax = BOOKING_SLUG_MAX;
  /** What goes before the slug in the address. */
  protected readonly root = location.host + bookingPath('');
  protected readonly saved = signal<BookingPage>(EMPTY);
  protected readonly draft = signal<BookingPage>(EMPTY);
  protected readonly loading = signal(true);
  protected readonly loaded = signal(false);
  private readonly savingPage = signal(false);
  protected readonly saving = computed(() => this.savingPage() || this.settings.saving());
  protected readonly error = signal('');

  /** The rules being changed; the ones saved again once they are. */
  protected readonly rules = linkedSignal<AppointmentRules>(() => this.settings.value().rules);
  private readonly pageDirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.saved()),
  );
  private readonly rulesDirty = computed(
    () => JSON.stringify(this.rules()) !== JSON.stringify(this.settings.value().rules),
  );
  protected readonly dirty = computed(() => this.pageDirty() || this.rulesDirty());
  protected readonly ruleRows = computed(() => {
    const rules = this.rules();
    const days = (n: number) => countLabel(n, 'día', 'días');
    return [
      {
        key: 'slotMinutes',
        label: 'Ofrecer una hora cada',
        choices: choices(SLOT_MINUTES_OPTIONS, rules.slotMinutes, (n) => `${n} min`),
      },
      {
        key: 'minNoticeMinutes',
        label: 'Reservar como tarde',
        choices: choices(NOTICES, rules.minNoticeMinutes, noticeLabel),
      },
      {
        key: 'maxDaysAhead',
        label: 'Con cuántos días de adelanto',
        choices: choices([7, 15, 30, 60, 90, 180, 365], rules.maxDaysAhead, days),
      },
      {
        key: 'cancelNoticeMinutes',
        label: 'Cancelar como tarde',
        choices: choices(NOTICES, rules.cancelNoticeMinutes, noticeLabel),
      },
      {
        key: 'maxActivePerClient',
        label: 'Citas pendientes por cliente',
        choices: choices([1, 2, 3, 5, 10, 20], rules.maxActivePerClient, String),
      },
    ] as const;
  });

  protected readonly keepChoices = computed(() =>
    choices([6, 12, 24, 36, 60], this.rules().keepMonths, monthsLabel),
  );

  /** What the page would say now, saved or not. */
  protected readonly preview = computed(() => {
    const { name, intro, address, phone } = this.draft();
    const settings = this.settings.value();
    const today = settings.scheduled
      ? [...openingHours(settings, todayIn(DEFAULT_TIME_ZONE))]
      : null;
    return { name: name || 'Tu negocio', intro, address, phone, logo: '', today };
  });
  protected readonly offered = computed(() =>
    this.settings
      .value()
      .services.filter((s) => s.online)
      .slice(0, PREVIEWED),
  );

  protected readonly suggestion = computed(
    () => slugify(this.draft().name).slice(0, BOOKING_SLUG_MAX) || 'mi-negocio',
  );
  protected readonly slugProblem = computed(() => {
    const { slug, enabled } = this.draft();
    if (!slug) return enabled || this.saved().slug ? 'Elige un enlace' : '';
    const problem = bookingSlugProblem(slug, this.auth.user()?.username ?? '');
    return (
      problem ??
      (this.asked()?.slug === slug && !this.asked()!.free ? 'Ya lo usa otro negocio' : '')
    );
  });
  private readonly slug = computed(() => this.draft().slug);
  /** What the API said of the last address it was asked about. */
  private readonly asked = signal<{ slug: string; free: boolean } | null>(null);
  protected readonly free = computed(() => {
    const { slug } = this.draft();
    return slug !== this.saved().slug && this.asked()?.slug === slug && this.asked()!.free;
  });
  /** The address as saved: one still being typed leads nowhere. */
  protected readonly url = computed(() => {
    const { slug } = this.saved();
    return slug ? location.origin + bookingPath(slug) : '';
  });
  private readonly qrSvg = computed(() => (this.url() ? renderSVG(this.url(), { border: 2 }) : ''));
  // Drawn here from our own address: there is nothing in it to sanitize.
  protected readonly qr = computed(() => this.sanitizer.bypassSecurityTrustHtml(this.qrSvg()));

  constructor() {
    effect((onCleanup) => {
      const slug = this.slug();
      if (!slug || slug === this.saved().slug || untracked(this.slugProblem)) return;
      if (untracked(this.asked)?.slug === slug) return;
      const timer = setTimeout(
        () =>
          this.api.isBookingSlugFree(slug).subscribe({
            next: (free) => this.asked.set({ slug, free }),
            // Saving asks again, and says why it cannot be.
            error: () => undefined,
          }),
        TYPING_MS,
      );
      onCleanup(() => clearTimeout(timer));
    });
    this.api.appointmentsPage().subscribe({
      next: (page) => {
        this.saved.set(page);
        this.draft.set(page);
        this.loading.set(false);
        this.loaded.set(true);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(apiErrorSummary(error, 'No se ha podido cargar la página'));
      },
    });
  }

  protected patch(patch: Partial<BookingPage>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  protected setNumber(key: keyof AppointmentRules, value: number): void {
    this.setRule({ [key]: value });
  }

  protected setRule(patch: Partial<AppointmentRules>): void {
    this.rules.update((rules) => ({ ...rules, ...patch }));
  }

  protected save(): void {
    if (this.saving() || !this.dirty() || this.slugProblem()) return;
    if (this.rulesDirty()) {
      const done = this.pageDirty() ? undefined : () => this.notices.done('Reglas guardadas.');
      const rules = this.rules();
      this.settings.save(() => ({ rules }), done);
    }
    if (!this.pageDirty()) return;
    this.savingPage.set(true);
    this.error.set('');
    this.api.saveAppointmentsPage(this.draft()).subscribe({
      next: (page) => {
        this.savingPage.set(false);
        this.saved.set(page);
        this.draft.set(page);
        this.notices.done('Página guardada.');
      },
      error: (error: unknown) => {
        this.savingPage.set(false);
        this.error.set(apiErrorSummary(error, 'No se ha podido guardar la página'));
      },
    });
  }

  protected copy(address: string): void {
    void copyText(address).then((copied) =>
      copied
        ? this.notices.done('Enlace copiado.')
        : this.notices.show('No se ha podido copiar: selecciona el enlace.', 'alert-circle'),
    );
  }

  protected download(): void {
    downloadText(`qr-${this.saved().slug}.svg`, this.qrSvg(), 'image/svg+xml');
  }
}
