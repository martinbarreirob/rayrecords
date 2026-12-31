import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_TIME_ZONE,
  EXPORT_BLOCK_IDS,
  EXPORT_FORMATS,
  EXPORT_FORMAT_LABELS,
  EXPORT_OPTIONS,
  SERVICE_LABELS,
  exportBlock,
  exportBlocksFor,
  exportPeriodProblem,
  exportPlan,
  exportServicesOf,
  todayIn,
  type ExportBlockId,
  type ExportCellKind,
  type ExportFormat,
  type ExportPreview,
  type ExportRequest,
} from '@rayrecords/shared';
import { SelectModule } from 'primeng/select';
import type { Subscription } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';
import { formatCents } from '../../core/format';
import { downloadBlob } from '../../core/text-export';
import { DateField } from '../../core/ui/date-field';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { NoticeService } from '../../core/ui/notice.service';
import {
  EXPORT_PERIODS,
  cellText,
  monthOptions,
  quarterOptions,
  rangeLabel,
  readChoice,
  saveChoice,
  spansMonths,
  toggled,
  yearOptions,
  type ExportChoice,
  type PeriodOption,
} from './export-logic';

/** How long the choice stays still before the period is read again, in milliseconds. */
const SETTLE_MS = 300;

/**
 * «Exportación», one screen for the whole business (docs/EXPORTS.md): the period, the blocks of
 * each service whose exports the user has, with their options, the formats, a preview with the
 * figures and checks of each service, and the download, which joins them. What was picked is
 * remembered.
 */
@Component({
  selector: 'app-export-page',
  imports: [NgTemplateOutlet, FormsModule, SelectModule, DateField, Icon, PageHeader],
  host: { class: 'page' },
  styleUrl: './export-page.scss',
  template: `
    <app-page-header title="Exportación" eyebrow="Negocio" [hideEyebrowOnMobile]="true" />

    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    <div class="layout">
      <section class="card options" aria-label="Qué exportar">
        <div class="field">
          <span id="export-period">Periodo</span>
          <div class="segmented" role="group" aria-labelledby="export-period">
            @for (option of periods; track option.id) {
              <button
                type="button"
                [attr.aria-pressed]="choice().periodKind === option.id"
                (click)="update({ periodKind: option.id })"
              >
                {{ option.label }}
              </button>
            }
          </div>
        </div>

        @defer (when choice().periodKind === 'range'; prefetch on idle) {
          @if (choice().periodKind === 'range') {
            <div class="range">
              <div class="field">
                <label for="export-from">Desde</label>
                <app-date-field
                  inputId="export-from"
                  [value]="from()"
                  [max]="today"
                  (valueChange)="from.set($event)"
                />
              </div>
              <div class="field">
                <label for="export-to">Hasta</label>
                <app-date-field
                  inputId="export-to"
                  [value]="to()"
                  [max]="today"
                  (valueChange)="to.set($event)"
                />
              </div>
            </div>
          }
        }
        @if (choice().periodKind !== 'range') {
          <div class="field">
            <span id="export-which">{{ pickLabel() }}</span>
            <p-select
              [options]="options()"
              optionLabel="label"
              optionValue="key"
              [ngModel]="periodKey()"
              (ngModelChange)="periodKey.set($event)"
              ariaLabelledBy="export-which"
              appendTo="body"
              styleClass="w-full"
            />
          </div>
        }

        @for (group of groups(); track group.service) {
          <fieldset class="kinds">
            <legend>
              {{
                groups().length > 1
                  ? 'Qué incluir de ' + serviceLabels[group.service]
                  : 'Qué incluir'
              }}
            </legend>
            <div class="kind-list">
              @for (block of group.blocks; track block.id) {
                <div>
                  <label class="kind">
                    <input
                      type="checkbox"
                      [checked]="choice().blocks.includes(block.id)"
                      (change)="toggleBlock(block.id, $any($event.target).checked)"
                    />
                    <span>
                      <strong>{{ block.label }}</strong>
                      <small>{{ block.hint }}</small>
                    </span>
                  </label>
                  @if (
                    block.options?.includes('invoicesInSummary') &&
                    choice().blocks.includes(block.id)
                  ) {
                    <label class="option">
                      <input
                        type="checkbox"
                        [checked]="choice().invoicesInSummary"
                        (change)="update({ invoicesInSummary: $any($event.target).checked })"
                      />
                      <span>
                        <strong>{{ invoicesOption.label }}</strong>
                        <small>{{ invoicesOption.hint }}</small>
                      </span>
                    </label>
                  }
                </div>
              }
            </div>
          </fieldset>
        }

        <div class="field">
          <span id="export-format">Formato</span>
          <div class="segmented" role="group" aria-labelledby="export-format">
            @for (format of formats; track format) {
              <button
                type="button"
                [attr.aria-pressed]="choice().formats.includes(format)"
                (click)="toggleFormat(format)"
              >
                {{ formatLabels[format] }}
              </button>
            }
          </div>
          @if (manyMonths()) {
            <label class="option">
              <input
                type="checkbox"
                [checked]="choice().splitByMonth"
                (change)="update({ splitByMonth: $any($event.target).checked })"
              />
              <span>Un archivo por mes</span>
            </label>
          }
        </div>
      </section>

      <section class="card preview" aria-labelledby="preview-title" [attr.aria-busy]="loading()">
        <header class="row preview-head">
          <h2 id="preview-title">Vista previa</h2>
          <span class="muted">{{ label() }}</span>
        </header>

        @if (preview(); as p) {
          @for (part of p.services; track part.service) {
            <section class="service" [attr.aria-label]="serviceLabels[part.service]">
              <h3 [class.sr-only]="p.services.length === 1">{{ serviceLabels[part.service] }}</h3>
              <dl class="stat-strip wrap-phone figures">
                @for (figure of part.figures; track figure.label) {
                  <div>
                    <dt>{{ figure.label }}</dt>
                    <dd>{{ figure.kind === 'money' ? money(figure.value) : figure.value }}</dd>
                  </div>
                }
              </dl>

              @if (part.checks.length) {
                <ul class="checks">
                  @for (check of part.checks; track check.label) {
                    <li>
                      <span
                        class="state-dot"
                        [class]="check.ok ? 'success' : 'warning'"
                        aria-hidden="true"
                      ></span>
                      <span>
                        <strong
                          >{{ check.ok ? 'Correcto' : 'Revisar' }} · {{ check.label }}.</strong
                        >
                        {{ check.detail }}
                      </span>
                    </li>
                  }
                </ul>
              }

              @for (block of part.blocks; track block.id) {
                <section class="block" [attr.aria-label]="blockLabel(block.id)">
                  <h4>
                    {{ blockLabel(block.id) }}
                    <span class="muted num">{{ rowsLabel(block.rowCount) }}</span>
                  </h4>
                  @if (block.rowCount) {
                    <div class="rows">
                      <table class="table">
                        <thead>
                          <tr>
                            @for (column of block.columns; track $index) {
                              <th scope="col" [class.num]="numeric(column.kind)">
                                {{ column.label }}
                              </th>
                            }
                          </tr>
                        </thead>
                        <tbody>
                          @for (row of block.rows; track $index) {
                            <tr>
                              <ng-container
                                *ngTemplateOutlet="
                                  cells;
                                  context: { $implicit: row, columns: block.columns }
                                "
                              />
                            </tr>
                          }
                          @if (block.rowCount > block.rows.length) {
                            <tr>
                              <td class="more muted" [attr.colspan]="block.columns.length">
                                … {{ block.rowCount - block.rows.length }} filas más
                              </td>
                            </tr>
                          }
                        </tbody>
                        @if (block.footer.length) {
                          <tfoot>
                            @for (row of block.footer; track $index) {
                              <tr>
                                <ng-container
                                  *ngTemplateOutlet="
                                    cells;
                                    context: { $implicit: row, columns: block.columns }
                                  "
                                />
                              </tr>
                            }
                          </tfoot>
                        }
                      </table>
                    </div>
                  } @else {
                    <p class="empty">Nada en esos días.</p>
                  }
                </section>
              }
            </section>
          }
        } @else if (loading()) {
          <p class="sr-only" role="status">Cargando la vista previa…</p>
          <div class="skel" aria-hidden="true">
            @for (width of [100, 80, 90]; track $index) {
              <span class="skeleton line" [style.width.%]="width"></span>
            }
          </div>
        } @else if (problem(); as message) {
          <p class="empty">{{ message }}</p>
        }

        <footer class="row preview-foot">
          <span class="muted num">{{ fileName() }}</span>
          <button
            type="button"
            class="btn primary lg"
            [disabled]="!canDownload() || downloading()"
            (click)="download()"
          >
            <app-icon name="download" />
            {{ downloading() ? 'Preparando…' : 'Descargar' }}
          </button>
        </footer>
      </section>
    </div>

    <ng-template #cells let-row let-columns="columns">
      @for (cell of row; track $index) {
        <td [class.num]="numeric(columns[$index]?.kind)">
          {{ show(cell, columns[$index]?.kind) }}
        </td>
      }
    </ng-template>
  `,
})
export class ExportPage {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly notices = inject(NoticeService);

  protected readonly money = formatCents;
  protected readonly show = cellText;
  protected readonly periods = EXPORT_PERIODS;
  protected readonly formats = EXPORT_FORMATS;
  protected readonly formatLabels = EXPORT_FORMAT_LABELS;
  protected readonly serviceLabels = SERVICE_LABELS;
  protected readonly invoicesOption = EXPORT_OPTIONS.invoicesInSummary;
  protected readonly today = todayIn(DEFAULT_TIME_ZONE);

  private readonly months = monthOptions(this.today);
  private readonly quarters = quarterOptions(this.today);
  private readonly years = yearOptions(this.today);

  /** The blocks of the sections the user has. */
  private readonly offered = computed(() => exportBlocksFor(this.auth.user()?.sections ?? []));
  /** The same, by service. */
  protected readonly groups = computed(() =>
    exportServicesOf(this.offered().map((block) => block.id)).map((service) => ({
      service,
      blocks: this.offered().filter((block) => block.service === service),
    })),
  );

  /** What is picked: read once, then saved on every change. */
  protected readonly choice = linkedSignal(() => readChoice(this.offered()));

  protected readonly options = computed<PeriodOption[]>(() => {
    const kind = this.choice().periodKind;
    return kind === 'quarter' ? this.quarters : kind === 'year' ? this.years : this.months;
  });
  /**
   * The month, quarter or year picked; the previous one by default (last month is what goes to the
   * accountant), the current one when there is no other.
   */
  protected readonly periodKey = linkedSignal(() => {
    const options = this.options();
    return (options[1] ?? options[0])!.key;
  });
  protected readonly from = signal(this.months[1]?.from ?? this.months[0]!.from);
  protected readonly to = signal(this.months[1]?.to ?? this.today);

  protected readonly preview = signal<ExportPreview | null>(null);
  protected readonly loading = signal(false);
  protected readonly downloading = signal(false);
  protected readonly error = signal('');

  protected readonly pickLabel = computed(
    () => this.periods.find((period) => period.id === this.choice().periodKind)?.label ?? '',
  );

  /** The days asked for, or `null` while the two dates do not make a period. */
  private readonly days = computed<{ from: string; to: string; label: string } | null>(() => {
    if (this.choice().periodKind === 'range') {
      const from = this.from();
      const to = this.to();
      if (exportPeriodProblem(from, to)) return null;
      return { from, to, label: rangeLabel(from, to) };
    }
    const option = this.options().find((o) => o.key === this.periodKey()) ?? this.options()[0]!;
    return { from: option.from, to: option.to, label: option.label };
  });

  protected readonly label = computed(() => this.days()?.label ?? '');
  protected readonly manyMonths = computed(() => {
    const days = this.days();
    return !!days && spansMonths(days.from, days.to);
  });

  /** Why there is nothing to preview, when there is not. */
  protected readonly problem = computed(() => {
    if (!this.choice().blocks.length) return 'Elige al menos un bloque.';
    if (this.choice().periodKind === 'range' && !this.days()) {
      return exportPeriodProblem(this.from(), this.to()) ?? 'Elige dos fechas.';
    }
    return '';
  });

  /**
   * The preview request, without formats. It only changes with what it asks for: picking a format
   * does not read the period again.
   */
  private readonly request = computed<ExportRequest | null>(
    () => {
      const days = this.days();
      const { blocks, invoicesInSummary } = this.choice();
      if (!days || !blocks.length) return null;
      return { from: days.from, to: days.to, blocks, invoicesInSummary };
    },
    { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
  );

  /** The download request: the same, with the formats. */
  private readonly fileRequest = computed(() => {
    const request = this.request();
    const { formats, splitByMonth } = this.choice();
    return request && { ...request, formats, splitByMonth: splitByMonth && this.manyMonths() };
  });

  /** The name the download gets, from the same rule the server packs it with. */
  protected readonly fileName = computed(() => {
    const request = this.fileRequest();
    return request ? exportPlan(request).fileName : '';
  });

  protected readonly canDownload = computed(() => !!this.fileName() && !!this.preview());

  /** The preview on its way: a newer one cancels it, so a slow answer never replaces it. */
  private pending?: Subscription;

  constructor() {
    let first = true;
    effect((onCleanup) => {
      const request = this.request();
      const load = () => this.load(request);
      if (first || !request) {
        first = false;
        untracked(load);
        return;
      }
      // Several ticks in a row read the period once.
      untracked(() => {
        this.pending?.unsubscribe();
        this.loading.set(true);
      });
      const timer = setTimeout(load, SETTLE_MS);
      onCleanup(() => clearTimeout(timer));
    });
    effect(() => {
      const choice = this.choice();
      // Nothing is on offer once the session is closed: what was picked stays for the next one.
      untracked(() => this.offered().length && saveChoice(choice));
    });
    inject(DestroyRef).onDestroy(() => this.pending?.unsubscribe());
  }

  protected update(change: Partial<ExportChoice>): void {
    this.choice.update((choice) => ({ ...choice, ...change }));
  }

  protected toggleBlock(id: ExportBlockId, on: boolean): void {
    this.update({ blocks: toggled(this.choice().blocks, id, on, EXPORT_BLOCK_IDS) });
  }

  /** A format on or off; the last one cannot go, so there is always something to download. */
  protected toggleFormat(format: ExportFormat): void {
    const formats = this.choice().formats;
    const on = !formats.includes(format);
    if (!on && formats.length === 1) return;
    this.update({ formats: toggled(formats, format, on, EXPORT_FORMATS) });
  }

  protected blockLabel(id: ExportBlockId): string {
    return exportBlock(id).label;
  }

  protected rowsLabel(count: number): string {
    return `${count} ${count === 1 ? 'fila' : 'filas'}`;
  }

  protected numeric(kind: ExportCellKind | undefined): boolean {
    return kind === 'int' || kind === 'money' || kind === 'signed';
  }

  protected download(): void {
    const request = this.fileRequest();
    if (!request || this.downloading()) return;
    const name = this.fileName();
    this.downloading.set(true);
    this.error.set('');
    this.api.exportFile(request).subscribe({
      next: (blob) => {
        this.downloading.set(false);
        downloadBlob(name, blob);
        this.notices.done(`Exportación lista: ${name}.`);
      },
      error: (error: unknown) => {
        this.downloading.set(false);
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  private load(request: ExportRequest | null): void {
    this.pending?.unsubscribe();
    this.error.set('');
    if (!request) {
      this.preview.set(null);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.pending = this.api.exportPreview(request).subscribe({
      next: (preview) => {
        this.loading.set(false);
        this.preview.set(preview);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.preview.set(null);
        this.error.set(apiErrorMessage(error));
      },
    });
  }
}
