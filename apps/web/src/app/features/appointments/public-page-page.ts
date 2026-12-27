import { Component, computed, inject, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { bookingSlugProblem, slugify, type BookingPage } from '@rayrecords/shared';
import { renderSVG } from 'uqr';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorSummary } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { PageHeader } from '../../core/ui/page-header';

const EMPTY: BookingPage = {
  slug: '',
  enabled: false,
  name: '',
  intro: '',
  address: '',
  phone: '',
  email: '',
};

/** «Página pública»: the address clients book at, what it says, its QR and the switch that opens it. */
@Component({
  selector: 'app-public-page-page',
  imports: [Icon, PageHeader],
  host: { class: 'page' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    .body {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 18rem;
      align-items: start;
      gap: var(--space-5);
      max-width: 64rem;
    }

    form {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-4);
    }

    .wide {
      grid-column: 1 / -1;
    }

    .address {
      display: flex;
      align-items: center;

      span {
        padding-right: var(--space-1);
        color: var(--muted);
        font-size: var(--text-sm);
        white-space: nowrap;
      }

      .input {
        flex: 1;
        min-width: 0;
      }
    }

    .hint {
      margin: 0;
      color: var(--muted);
      font-size: var(--text-xs);
    }

    .problem {
      color: var(--danger);
    }

    .switch-row {
      display: flex;
      align-items: flex-start;
      gap: var(--space-2);
      font-size: var(--text-sm);
    }

    .share {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      text-align: center;
    }

    /* A QR is always dark on white, or many cameras do not read it. */
    .qr {
      padding: var(--space-2);
      border-radius: var(--radius-md);
      background: #fff;
    }

    .qr ::ng-deep svg {
      display: block;
      width: 100%;
      height: auto;
    }

    .url {
      overflow-wrap: anywhere;
      font-size: var(--text-sm);
    }

    @include bp.below(laptop) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }

      .share {
        max-width: 18rem;
      }
    }

    @include bp.below(tablet) {
      form {
        grid-template-columns: minmax(0, 1fr);
      }

      .address {
        flex-wrap: wrap;
      }
    }
  `,
  template: `
    <app-page-header title="Página pública" eyebrow="Citas" [hideEyebrowOnMobile]="true">
      <button
        type="submit"
        form="public-page-form"
        class="btn primary"
        [disabled]="!dirty() || saving() || slugProblem() !== ''"
      >
        <app-icon name="device-floppy" /> {{ saving() ? 'Guardando…' : 'Guardar' }}
      </button>
    </app-page-header>

    @if (error()) {
      <p class="alert" role="alert">{{ error() }}</p>
    }

    @if (loading()) {
      <div class="empty" role="status">Cargando…</div>
    } @else if (loaded()) {
      <div class="body">
        <form
          id="public-page-form"
          class="card"
          novalidate
          aria-label="Página pública"
          (submit)="$event.preventDefault(); save()"
        >
          <label class="switch-row wide">
            <input
              id="page-enabled"
              type="checkbox"
              [checked]="draft().enabled"
              (change)="patch({ enabled: $any($event.target).checked })"
            />
            <span
              ><strong>Aceptar reservas online</strong><br />
              <span class="hint"
                >Desmárcalo para pausarlas: la página seguirá abierta y dirá que llamen.</span
              ></span
            >
          </label>
          <label class="field">
            <span>Nombre del negocio</span>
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
            <label for="page-slug">Dirección de la página</label>
            <div class="address">
              <span>{{ host }}/&#64;</span>
              <input
                id="page-slug"
                class="input"
                maxlength="40"
                autocapitalize="none"
                autocomplete="off"
                spellcheck="false"
                aria-describedby="slug-hint"
                [attr.aria-invalid]="slugProblem() !== ''"
                [placeholder]="suggestion()"
                [value]="draft().slug"
                (input)="patch({ slug: $any($event.target).value.trim().toLowerCase() })"
              />
            </div>
            <p id="slug-hint" class="hint" [class.problem]="slugProblem() !== ''">
              {{
                slugProblem() ||
                  'Si la cambias, la anterior seguirá llevando aquí. No puede ser tu nombre de usuario.'
              }}
            </p>
          </div>
          <label class="field wide">
            <span>Dónde estás</span>
            <input
              id="page-address"
              class="input"
              maxlength="200"
              [value]="draft().address"
              (input)="patch({ address: $any($event.target).value })"
            />
          </label>
          <label class="field wide">
            <span>Presentación (opcional)</span>
            <textarea
              id="page-intro"
              class="textarea"
              rows="3"
              maxlength="500"
              [value]="draft().intro"
              (input)="patch({ intro: $any($event.target).value })"
            ></textarea>
          </label>
          <label class="field wide">
            <span>Email para los avisos</span>
            <input
              id="page-email"
              class="input"
              type="email"
              maxlength="254"
              [value]="draft().email"
              (input)="patch({ email: $any($event.target).value.trim() })"
            />
            <span class="hint"
              >Aquí te llega cada reserva y cancelación. No sale en la página, pero sí lo ve quien
              responda a su email de confirmación.</span
            >
          </label>
        </form>

        @if (url(); as address) {
          <aside class="card share" aria-label="Compartir la página">
            <div class="qr" role="img" aria-label="Código QR de la página" [innerHTML]="qr()"></div>
            <a class="url" [href]="address" target="_blank" rel="noopener">{{ address }}</a>
            <button type="button" class="btn" (click)="copy(address)">
              <app-icon name="copy" /> Copiar enlace
            </button>
            <button type="button" class="btn" (click)="download()">
              <app-icon name="download" /> Descargar QR
            </button>
            @if (!saved().enabled) {
              <p class="hint">Las reservas online están pausadas.</p>
            }
          </aside>
        }
      </div>
    }
  `,
})
export class PublicPagePage {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly notices = inject(NoticeService);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly host = location.host;
  protected readonly saved = signal<BookingPage>(EMPTY);
  protected readonly draft = signal<BookingPage>(EMPTY);
  protected readonly loading = signal(true);
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');

  protected readonly dirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.saved()),
  );
  protected readonly suggestion = computed(
    () => slugify(this.draft().name).slice(0, 40) || 'mi-negocio',
  );
  protected readonly slugProblem = computed(() => {
    const { slug, enabled } = this.draft();
    if (!slug) return enabled || this.saved().slug ? 'Elige una dirección' : '';
    return bookingSlugProblem(slug, this.auth.user()?.username ?? '') ?? '';
  });
  /** The address as saved: one still being typed leads nowhere. */
  protected readonly url = computed(() => {
    const { slug } = this.saved();
    return slug ? `${location.origin}/@${slug}` : '';
  });
  private readonly qrSvg = computed(() => (this.url() ? renderSVG(this.url(), { border: 2 }) : ''));
  // Drawn here from our own address: there is nothing in it to sanitize.
  protected readonly qr = computed(() => this.sanitizer.bypassSecurityTrustHtml(this.qrSvg()));

  constructor() {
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

  protected save(): void {
    if (this.saving() || !this.dirty() || this.slugProblem()) return;
    this.saving.set(true);
    this.error.set('');
    this.api.saveAppointmentsPage(this.draft()).subscribe({
      next: (page) => {
        this.saving.set(false);
        this.saved.set(page);
        this.draft.set(page);
        this.notices.done('Página guardada.');
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(apiErrorSummary(error, 'No se ha podido guardar la página'));
      },
    });
  }

  protected copy(address: string): void {
    // Missing on plain HTTP, and it can be refused: the address is still on screen to select.
    const copied = navigator.clipboard?.writeText(address) ?? Promise.reject(new Error('none'));
    copied.then(
      () => this.notices.done('Enlace copiado.'),
      () => this.notices.show('No se ha podido copiar: selecciona el enlace.', 'alert-circle'),
    );
  }

  protected download(): void {
    const link = document.createElement('a');
    const href = URL.createObjectURL(new Blob([this.qrSvg()], { type: 'image/svg+xml' }));
    link.href = href;
    link.download = `qr-${this.saved().slug}.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
}
