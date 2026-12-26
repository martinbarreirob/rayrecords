import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import {
  EMPTY_SHOP,
  PAPER_WIDTHS,
  buildReceipt,
  MAX_GIFT_DAYS,
  MAX_VOUCHER_DAYS,
  RECEIPT_TEXT_MAX,
  expiryAfter,
  numberRange,
  numberingYear,
  type PaperWidth,
  type ReceiptShop,
  type Ticket,
} from '@rayrecords/shared';
import { imageToLogo } from '../../../core/print/logo';
import { BusinessStore } from '../../../core/business/business.store';
import { apiErrorMessage } from '../../../core/api/errors';
import { PrintSettingsStore } from '../../../core/print/print-settings';
import {
  DEFAULT_RECEIPT_TEXT,
  RECEIPT_TEXTS,
  RECEIPT_TEXT_LABELS,
  receiptHtml,
  type ReceiptCopy,
  type ReceiptText,
} from '../../../core/print/receipt-html';
import { RECEIPT_FORMAT } from '../../../core/print/ticket-printer';
import { FitViewport } from '../../../core/ui/fit-viewport';
import { Icon } from '../../../core/ui/icon';
import type { IconName } from '../../../core/ui/tabler-icons.generated';
import { PageHeader } from '../../../core/ui/page-header';

/** What the preview shows the receipt with: made up, so editing never needs a real ticket. */
const SAMPLE_TICKET: Ticket = {
  id: '0'.repeat(24),
  number: numberRange(numberingYear()).after + 128,
  lines: [
    { productId: '1'.repeat(24), name: 'Café con leche', quantity: 2, unitPriceCents: 150 },
    { productId: '2'.repeat(24), name: 'Tostada con tomate', quantity: 1, unitPriceCents: 220 },
    { productId: '3'.repeat(24), name: 'Agua mineral 50 cl', quantity: 1, unitPriceCents: 100 },
  ],
  totalCents: 620,
  giftCode: 'RG-7K3Q9X',
  createdAt: new Date().toISOString(),
};

/** Which receipt the preview shows. */
const PREVIEW_COPIES: readonly { id: ReceiptCopy; label: string }[] = [
  { id: 'customer', label: 'Cliente' },
  { id: 'gift', label: 'Regalo' },
  { id: 'voucher', label: 'Vale' },
];

/** The groups of the left menu: the receipt itself first, then the gift receipt and the voucher. */
type Section = 'business' | 'printing' | 'gift' | 'voucher';
interface MenuEntry {
  id: Section;
  label: string;
  icon: IconName;
  /** The copy the preview switches to when the section is picked. */
  copy: ReceiptCopy;
  /** A rule above it: the gift receipt and the voucher are set apart from the receipt itself. */
  divider?: true;
}
const SECTIONS: readonly MenuEntry[] = [
  { id: 'business', label: 'Datos del negocio', icon: 'building-store', copy: 'customer' },
  { id: 'printing', label: 'Impresión', icon: 'printer', copy: 'customer' },
  { id: 'gift', label: 'Ticket regalo', icon: 'gift', copy: 'gift', divider: true },
  { id: 'voucher', label: 'Vale', icon: 'file-invoice', copy: 'voucher' },
];

/** Printable width of each roll in mm, plus a little air for the preview's frame. */
const PREVIEW_MM: Record<PaperWidth, number> = { 58: 56, 80: 80 };

/**
 * The format of the receipts, on a screen of its own inside Tickets: a menu on the left groups what
 * can be set (the business data and the printing, then the gift receipt and the voucher), and the
 * receipt as it will print stays on the right, as tall as the screen allows and scrolling inside
 * when it is longer. The business data are saved in the account; the roll width and the text are
 * of this device.
 */
@Component({
  selector: 'app-ticket-format-page',
  imports: [FormsModule, FitViewport, Icon, PageHeader],
  host: { class: 'page' },
  styles: `
    /*
     * On a computer the screen is two columns as tall as the window: on the left the header, the
     * menu and the form (only the form scrolls); on the right the preview, from the top of the
     * page to the bottom, scrolling inside when the receipt is longer.
     */
    .shell {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(20rem, 24rem);
      gap: var(--space-5);
    }

    .editor {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
    }

    .body {
      display: grid;
      grid-template-columns: 13rem minmax(0, 1fr);
      gap: var(--space-5);
      min-height: 0;
    }

    .menu {
      align-self: start;
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }

    .menu hr {
      width: 100%;
      margin: var(--space-3) 0;
      border: 0;
      border-top: 1px solid var(--line);
    }

    .menu button {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-3);
      border: 0;
      border-radius: var(--radius-sm);
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .menu button:hover {
      background: var(--surface-2);
    }

    /* The picked option: its text and its icon grow bolder together. */
    .menu button[aria-current='true'] {
      --icon-stroke: 2.4;
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }

    .form {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-width: 0;
      min-height: 0;
    }

    .textarea {
      min-height: 6rem;
      line-height: 1.45;
    }

    /* The logo, boxed like the text fields: its label on the top edge, the image and its buttons. */
    .logo-field {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      padding: var(--space-2) var(--space-3) var(--space-3);
      border: 1px solid var(--line);
      border-radius: var(--radius-control);
      background: var(--surface);
    }

    .logo-label {
      color: var(--muted);
      font-size: var(--text-2xs);
      font-weight: 500;
    }

    .logo-body {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-3);
    }

    .logo-frame {
      display: grid;
      place-items: center;
      flex: 0 1 12rem;
      height: 4.5rem;
      padding: var(--space-2);
      border: 1px dashed var(--line-strong);
      border-radius: var(--radius-sm);
      background: var(--surface-2);
    }

    .logo-thumb {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }

    .logo-empty {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .logo-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }

    .hint {
      margin: 0;
      color: var(--muted);
      font-size: var(--text-xs);
    }

    /* Under each form: that it saves itself, and how the last change is doing. */
    .hint .state {
      margin-left: var(--space-1);
    }

    .hint .saved {
      color: var(--success);
    }

    .preview {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-width: 0;
      min-height: 0;
    }

    /* Which copy is previewed, as wide as the column. */
    .preview .segmented {
      display: flex;
      width: 100%;
    }

    .preview .segmented > button {
      flex: 1;
    }

    .scroller {
      flex: 1;
      min-height: 0;
      overflow: auto;
      padding: var(--space-3);
      border-radius: var(--radius-md);
      background: var(--surface-2);
    }

    /* The roll as a sheet lifted off the page: no outline, a soft layered shadow instead. */
    .paper {
      --paper: #fff;
      width: fit-content;
      margin: 0 auto;
      overflow: hidden;
      border-radius: var(--radius-sm);
      box-shadow: var(--shadow-md);
    }

    iframe {
      display: block;
      min-height: 120px;
      border: 0;
      background: var(--paper);
    }

    @media (width >= 1024px) {
      /* Less air under the screen: it already reaches the bottom of the window. */
      :host.page {
        padding-bottom: var(--space-4);
      }

      .shell {
        height: max(20rem, calc(100dvh - var(--fit-top, 0px) - var(--space-4)));
      }

      .editor app-page-header {
        flex: none;
      }

      .body {
        flex: 1;
      }

      /* Only the form scrolls; a little room so the focus ring is not cut. */
      .form {
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 2px var(--space-2) var(--space-4) 2px;
      }
    }

    /* A narrower window keeps the form wide enough: a slimmer menu and just the roll's width. */
    @media (1024px <= width <= 1279px) {
      .shell {
        grid-template-columns: minmax(0, 1fr) 21rem;
        gap: var(--space-4);
      }

      .body {
        grid-template-columns: 10.5rem minmax(0, 1fr);
        gap: var(--space-4);
      }
    }

    @media (width <= 1023px) {
      .shell {
        grid-template-columns: minmax(0, 1fr);
      }

      .body {
        grid-template-columns: 11rem minmax(0, 1fr);
      }

      .scroller {
        flex: none;
      }
    }

    @media (width <= 767px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }

      .menu {
        flex-flow: row wrap;
      }

      .menu hr {
        display: none;
      }

      .menu button {
        min-height: var(--touch-target);
      }

      .logo-frame {
        flex-basis: 100%;
      }

      .logo-actions .btn {
        min-height: var(--control-height);
      }
    }
  `,
  template: `
    <div class="shell" appFitViewport>
      <div class="editor">
        <app-page-header title="Formato de ticket" crumb="Tickets" crumbLink="/gestion/tickets" />

        <div class="body">
          <nav class="menu" aria-label="Apartados del formato">
            @for (entry of sections; track entry.id) {
              @if (entry.divider) {
                <hr />
              }
              <button
                type="button"
                [attr.aria-current]="section() === entry.id"
                (click)="pick(entry)"
              >
                <app-icon [name]="entry.icon" />
                {{ entry.label }}
              </button>
            }
          </nav>

          <form
            id="ticket-format-form"
            class="form"
            novalidate
            [attr.aria-label]="sectionLabel()"
            (submit)="$event.preventDefault()"
          >
            @switch (section()) {
              @case ('business') {
                <div class="logo-field" role="group" aria-labelledby="ticket-logo">
                  <span id="ticket-logo" class="logo-label">Logo</span>
                  <div class="logo-body">
                    <div class="logo-frame">
                      @if (draft().logo) {
                        <img class="logo-thumb" alt="Logo actual" [src]="draft().logo" />
                      } @else {
                        <span class="logo-empty">Sin logo</span>
                      }
                    </div>
                    <div class="logo-actions">
                      <label class="btn sm">
                        <app-icon name="upload" />
                        {{ draft().logo ? 'Cambiar logo' : 'Elegir logo' }}
                        <input
                          class="sr-only"
                          type="file"
                          accept="image/*"
                          aria-labelledby="ticket-logo"
                          (change)="pickLogo($event)"
                        />
                      </label>
                      @if (draft().logo) {
                        <button type="button" class="btn ghost sm" (click)="patch({ logo: '' })">
                          <app-icon name="trash" />
                          Quitar logo
                        </button>
                      }
                    </div>
                  </div>
                  <p class="hint">Se imprime en escala de grises, centrado sobre el título.</p>
                  @if (logoError(); as message) {
                    <p class="alert" role="alert">{{ message }}</p>
                  }
                </div>
                <label class="float-field">
                  <input
                    class="input"
                    name="name"
                    autocomplete="off"
                    placeholder="Nombre del negocio"
                    [ngModel]="draft().name"
                    (ngModelChange)="patch({ name: $event })"
                  />
                  <span class="float-label">Título</span>
                </label>
                <label class="float-field">
                  <input
                    class="input"
                    name="taxId"
                    autocomplete="off"
                    placeholder="B12345678"
                    [ngModel]="draft().taxId"
                    (ngModelChange)="patch({ taxId: $event })"
                  />
                  <span class="float-label">NIF</span>
                </label>
                <label class="float-field">
                  <textarea
                    class="textarea"
                    name="address"
                    rows="3"
                    autocomplete="off"
                    placeholder="Calle, número, ciudad y teléfono"
                    [attr.maxlength]="textMax"
                    [ngModel]="draft().address"
                    (ngModelChange)="patch({ address: $event })"
                  ></textarea>
                  <span class="float-label">Dirección y datos del local</span>
                </label>
                <label class="float-field">
                  <textarea
                    class="textarea"
                    name="footer"
                    rows="3"
                    autocomplete="off"
                    placeholder="Gracias por su compra"
                    [attr.maxlength]="textMax"
                    [ngModel]="draft().footer"
                    (ngModelChange)="patch({ footer: $event })"
                  ></textarea>
                  <span class="float-label">Mensaje al pie</span>
                </label>
                <p class="hint">El logo y el título también encabezan la aplicación.</p>
              }
              @case ('printing') {
                <div class="field">
                  <span id="print-width">Ancho del papel</span>
                  <div class="segmented" role="group" aria-labelledby="print-width">
                    @for (option of widths; track option) {
                      <button
                        type="button"
                        [attr.aria-pressed]="width() === option"
                        (click)="setWidth(option)"
                      >
                        {{ option }} mm
                      </button>
                    }
                  </div>
                </div>
                <div class="field">
                  <span id="print-text">Texto</span>
                  <div class="segmented" role="group" aria-labelledby="print-text">
                    @for (option of texts; track option) {
                      <button
                        type="button"
                        [attr.aria-pressed]="text() === option"
                        (click)="setText(option)"
                      >
                        {{ textLabels[option] }}
                      </button>
                    }
                  </div>
                </div>
                <p class="hint">
                  Para que no salga el diálogo de impresión, abre Chrome con el parámetro
                  --kiosk-printing.
                </p>
              }
              @case ('gift') {
                <label class="float-field">
                  <input
                    class="input"
                    name="giftDays"
                    autocomplete="off"
                    placeholder="15"
                    type="number"
                    min="0"
                    [attr.max]="giftDaysMax"
                    step="1"
                    inputmode="numeric"
                    [ngModel]="draft().giftDays"
                    (ngModelChange)="setDays('giftDays', $event, giftDaysMax)"
                  />
                  <span class="float-label">Plazo de cambio por defecto (días)</span>
                </label>
                <label class="float-field">
                  <textarea
                    class="textarea"
                    name="giftNote"
                    rows="4"
                    autocomplete="off"
                    placeholder="Cambios presentando este ticket"
                    [attr.maxlength]="textMax"
                    [ngModel]="draft().giftNote"
                    (ngModelChange)="patch({ giftNote: $event })"
                  ></textarea>
                  <span class="float-label">Nota del ticket regalo</span>
                </label>
                <p class="hint">
                  Con 0 días el ticket regalo no caduca. Si la venta es un regalo se imprimen dos
                  tickets en el mismo trabajo: el del cliente, con precios, y este, sin ellos.
                </p>
              }
              @case ('voucher') {
                <label class="float-field">
                  <input
                    class="input"
                    name="voucherDays"
                    autocomplete="off"
                    placeholder="180"
                    type="number"
                    min="0"
                    [attr.max]="voucherDaysMax"
                    step="1"
                    inputmode="numeric"
                    [ngModel]="draft().voucherDays"
                    (ngModelChange)="setDays('voucherDays', $event, voucherDaysMax)"
                  />
                  <span class="float-label">Validez por defecto (días)</span>
                </label>
                <label class="float-field">
                  <textarea
                    class="textarea"
                    name="voucherNote"
                    rows="4"
                    autocomplete="off"
                    placeholder="No canjeable por dinero"
                    [attr.maxlength]="textMax"
                    [ngModel]="draft().voucherNote"
                    (ngModelChange)="patch({ voucherNote: $event })"
                  ></textarea>
                  <span class="float-label">Nota del vale</span>
                </label>
                <p class="hint">
                  Cuando un cambio deja dinero a favor del cliente se imprime un vale con ese saldo;
                  nunca se devuelve dinero. 180 días son unos seis meses; con 0 el vale no caduca.
                </p>
              }
            }
            @if (section() !== 'printing') {
              <p class="hint">
                Admite Markdown: **negrita**, *cursiva*, # título, - lista y --- para una línea.
                Cada salto de línea se imprime tal cual.
              </p>
            }
            <p class="hint" role="status">
              @if (section() === 'printing') {
                Se guarda automáticamente en este equipo.
              } @else {
                Se guarda automáticamente en tu cuenta.
              }
              @switch (saveState()) {
                @case ('saving') {
                  <span class="state">Guardando…</span>
                }
                @case ('saved') {
                  <span class="state saved">Guardado.</span>
                }
              }
            </p>
            @if (saveError(); as message) {
              <p class="alert" role="alert">{{ message }}</p>
            }
          </form>
        </div>
      </div>

      <aside class="preview" aria-label="Vista previa del ticket">
        <div class="segmented" role="group" aria-label="Ticket de la vista previa">
          @for (option of previewCopies; track option.id) {
            <button
              type="button"
              [attr.aria-pressed]="previewCopy() === option.id"
              (click)="previewCopy.set(option.id)"
            >
              {{ option.label }}
            </button>
          }
        </div>
        <div class="scroller">
          <div class="paper">
            <iframe
              title="Vista previa del ticket"
              [style.width.mm]="previewWidth()"
              [style.height.px]="previewHeight()"
              [srcdoc]="preview()"
              (load)="fitPreview($event)"
            ></iframe>
          </div>
        </div>
      </aside>
    </div>
  `,
})
export class TicketFormatPage {
  private readonly store = inject(PrintSettingsStore);
  private readonly businessStore = inject(BusinessStore);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly textMax = RECEIPT_TEXT_MAX;
  protected readonly giftDaysMax = MAX_GIFT_DAYS;
  protected readonly voucherDaysMax = MAX_VOUCHER_DAYS;
  protected readonly sections = SECTIONS;
  protected readonly section = signal<Section>('business');
  protected readonly widths = PAPER_WIDTHS;
  protected readonly draft = signal<ReceiptShop>(EMPTY_SHOP);
  protected readonly width = signal<PaperWidth>(this.store.settings().width);
  protected readonly texts = RECEIPT_TEXTS;
  protected readonly textLabels = RECEIPT_TEXT_LABELS;
  protected readonly text = signal<ReceiptText>(this.store.settings().text ?? DEFAULT_RECEIPT_TEXT);
  protected readonly previewCopies = PREVIEW_COPIES;
  protected readonly previewCopy = signal<ReceiptCopy>('customer');
  protected readonly logoError = signal('');
  protected readonly saveError = signal('');
  /** How the last change is doing: nothing to say, on its way to the server, or kept. */
  protected readonly saveState = signal<'idle' | 'saving' | 'saved'>('idle');
  protected readonly previewWidth = computed(() => PREVIEW_MM[this.width()]);
  /** Height of the receipt's content, so the frame ends where the paper does. */
  protected readonly previewHeight = signal(420);
  /** Set on the first edit: from then on what arrives from the server no longer replaces it. */
  private edited = false;
  /** The business waits this long after the last keystroke before it is sent. */
  private static readonly SAVE_DELAY_MS = 500;
  /** Set while a change waits to be sent: it is sent at once if the screen is left before. */
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * One save at a time: a change made while one is on its way waits for it, so the server never
   * gets an older draft after a newer one.
   */
  private inFlight = false;
  private queued = false;

  constructor() {
    this.businessStore.load();
    // Leaving the screen does not lose what was typed in the last instant.
    inject(DestroyRef).onDestroy(() => {
      if (this.saveTimer !== undefined) this.saveBusiness();
    });
    // The business may arrive after the screen opens: it fills the form until the user types.
    effect(() => {
      const business = this.businessStore.business();
      untracked(() => {
        if (!this.edited) this.draft.set(business);
      });
    });
  }

  /** The name of the section on screen, for screen readers (no visible title: the menu says it). */
  protected readonly sectionLabel = computed(
    () => SECTIONS.find((entry) => entry.id === this.section())!.label,
  );

  protected pick(entry: MenuEntry): void {
    this.section.set(entry.id);
    this.previewCopy.set(entry.copy);
  }

  protected fitPreview(event: Event): void {
    // The body's own height: the document's scrollHeight never drops below the frame's.
    const body = (event.target as HTMLIFrameElement).contentDocument?.body;
    if (body) this.previewHeight.set(Math.ceil(body.offsetHeight));
  }

  /** The sample ticket, with a voucher that lasts the days typed so far. */
  private sample(): Ticket {
    if (this.previewCopy() !== 'voucher') return SAMPLE_TICKET;
    const expiresAt = expiryAfter(new Date(), this.draft().voucherDays);
    return {
      ...SAMPLE_TICKET,
      voucherIssued: {
        code: 'VL-4M8T2Q',
        amountCents: 2500,
        expiresAt: expiresAt?.toISOString() ?? null,
      },
    };
  }

  /** The receipt as it would print with what is typed so far (trusted: it is built here, escaped). */
  protected readonly preview = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(
      receiptHtml(buildReceipt(this.sample(), this.draft()), this.width(), RECEIPT_FORMAT, {
        text: this.text(),
        copies: [this.previewCopy()],
      }),
    ),
  );

  /**
   * A days box, as a whole number from 0 to `max`. An emptied box is left alone: it is on its way
   * to another number, and saving 0 there would mean "no limit".
   */
  protected setDays(field: 'giftDays' | 'voucherDays', value: unknown, max: number): void {
    if (value === null || value === undefined || value === '') return;
    const days = Math.trunc(Number(value));
    if (!Number.isFinite(days)) return;
    this.patch({ [field]: Math.min(max, Math.max(0, days)) });
  }

  /** Every change to the business is saved on its own, a moment after the last one. */
  protected patch(changes: Partial<ReceiptShop>): void {
    this.edited = true;
    this.draft.update((shop) => ({ ...shop, ...changes }));
    this.saveState.set('saving');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveBusiness(), TicketFormatPage.SAVE_DELAY_MS);
  }

  /** The roll and the text are of this device: kept in the browser at once. */
  protected setWidth(width: PaperWidth): void {
    this.width.set(width);
    this.savePrinting();
  }

  protected setText(text: ReceiptText): void {
    this.text.set(text);
    this.savePrinting();
  }

  private savePrinting(): void {
    this.store.save({ width: this.width(), text: this.text() });
    this.saveState.set('saved');
  }

  private saveBusiness(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (this.inFlight) {
      this.queued = true;
      return;
    }
    this.inFlight = true;
    const done = (error?: unknown) => {
      this.inFlight = false;
      if (this.queued) {
        // A newer draft is waiting: it goes now, and its answer is the one that counts.
        this.queued = false;
        this.saveBusiness();
        return;
      }
      this.saveError.set(error === undefined ? '' : apiErrorMessage(error));
      this.saveState.set(error === undefined ? 'saved' : 'idle');
    };
    this.businessStore.save(this.draft()).subscribe({
      next: () => done(),
      error: (error: unknown) => done(error),
    });
  }

  protected async pickLogo(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      this.patch({ logo: await imageToLogo(file) });
      this.logoError.set('');
    } catch (error) {
      this.logoError.set(error instanceof Error ? error.message : 'No se pudo usar la imagen.');
    }
  }
}
