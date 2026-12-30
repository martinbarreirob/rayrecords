import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmationService } from 'primeng/api';
import { FitViewport } from '../../core/ui/fit-viewport';
import { Icon } from '../../core/ui/icon';
import type { CategorizationRule, Category, RuleMatchType } from '@rayrecords/shared';
import { InputNumberModule } from 'primeng/inputnumber';
import { SelectModule } from 'primeng/select';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import type { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { RefreshBus } from '../../core/refresh';
import { FinanceStore } from './finance.store';
import { patternError } from './rules-logic';
import { CategoryLabel } from '../categories/category-label';
import { CategorySelect, type CategoryOption } from '../categories/category-select';
import { question } from '../../core/ui/confirmations';

const MATCH_LABELS: Record<RuleMatchType, string> = {
  contains: 'contiene',
  startsWith: 'empieza por',
  regex: 'expresión regular',
};

@Component({
  selector: 'app-rules-panel',
  imports: [
    FitViewport,
    Icon,
    CategoryLabel,
    CategorySelect,
    FormsModule,
    SelectModule,
    ToggleSwitchModule,
    InputNumberModule,
  ],
  styleUrl: './rules-panel.scss',
  template: `
    @if (error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }
    @if (notice(); as message) {
      <p class="alert success" role="status">{{ message }}</p>
    }

    <div class="actions">
      <button
        type="button"
        class="btn primary"
        [attr.aria-expanded]="adding()"
        (click)="adding.set(!adding())"
      >
        <app-icon name="plus" />
        Nueva regla
      </button>
      <button type="button" class="btn" [disabled]="busy()" (click)="apply()">
        {{ applying() ? 'Aplicando…' : 'Reaplicar a los movimientos sin categoría' }}
      </button>
    </div>

    @if (adding()) {
      <form id="rule-form" class="add card" (submit)="addRule($event)" novalidate>
        <h3>Nueva regla</h3>
        <div class="grid field-rows">
          <label class="field pattern-field">
            <span>Patrón</span>
            <input
              class="input"
              type="text"
              [ngModel]="pattern()"
              (ngModelChange)="pattern.set($event)"
              name="pattern"
              placeholder="p. ej. mercadona"
              autocomplete="off"
              autocapitalize="none"
              spellcheck="false"
              [attr.aria-invalid]="patternProblem() ? 'true' : null"
              aria-describedby="rule-pattern-help"
            />
            <small id="rule-pattern-help" class="help" [class.error]="patternProblem()">
              {{ patternProblem() || 'Sin acentos ni mayúsculas; se busca en la descripción.' }}
            </small>
          </label>
          <div class="field">
            <span>Tipo</span>
            <p-select
              [options]="matchTypes"
              optionLabel="label"
              optionValue="value"
              [ngModel]="matchType()"
              (ngModelChange)="matchType.set($event)"
              [ngModelOptions]="{ standalone: true }"
              ariaLabel="Tipo de coincidencia"
              appendTo="body"
            />
          </div>
          <div class="field">
            <span>Categoría</span>
            <app-category-select
              ariaLabel="Categoría de la regla"
              [options]="categoryOptions()"
              [value]="effectiveCategory()"
              (valueChange)="categoryKey.set($event ?? '')"
            />
          </div>
          <div class="field priority-field">
            <span id="rule-priority-label">Prioridad</span>
            <p-inputnumber
              [ngModel]="priority()"
              (ngModelChange)="priority.set($event ?? 0)"
              [ngModelOptions]="{ standalone: true }"
              [showButtons]="true"
              buttonLayout="horizontal"
              [step]="1"
              [min]="-999"
              [max]="999"
              [useGrouping]="false"
              ariaLabelledBy="rule-priority-label"
              inputStyleClass="num"
            >
              <ng-template #incrementbuttonicon><app-icon name="plus" /></ng-template>
              <ng-template #decrementbuttonicon><app-icon name="minus" /></ng-template>
            </p-inputnumber>
            <small class="help">Mayor = se evalúa antes.</small>
          </div>
          <button
            type="submit"
            class="btn primary submit"
            [disabled]="busy() || !pattern().trim() || !effectiveCategory() || !!patternProblem()"
          >
            Añadir regla
          </button>
        </div>
      </form>
    }

    <div class="columns" appFitViewport>
      <section class="card cats-card" aria-labelledby="cats-title">
        <h2 id="cats-title">Categorías</h2>
        @if (!store.ready()) {
          <div aria-busy="true">
            <p class="sr-only" role="status">Cargando categorías…</p>
            <ul class="cats skel-in" aria-hidden="true">
              @for (width of ghostCats; track $index) {
                <li class="skeleton ghost-cat" [style.width.px]="width"></li>
              }
            </ul>
          </div>
        } @else if (store.categories().length) {
          <ul class="cats">
            @for (category of store.categories(); track category.key) {
              <li>
                <button
                  type="button"
                  class="cat-row"
                  [attr.aria-label]="'Editar la categoría ' + category.name"
                  (click)="editCategory(category)"
                >
                  <app-category-label [look]="category" [name]="category.name" size="sm" />
                </button>
              </li>
            }
          </ul>
        } @else {
          <p class="empty">Todavía no hay categorías.</p>
        }
        <button type="button" class="btn manage" (click)="store.categoriesOpen.set(true)">
          <app-icon name="tag" />
          Categorías
        </button>
      </section>

      <section class="card rules-card" aria-labelledby="rules-title">
        <header class="rules-head">
          <div>
            <h2 id="rules-title">Reglas de categorización</h2>
            <p class="muted">
              Se evalúan de mayor a menor prioridad sobre la descripción, sin acentos ni mayúsculas.
              La primera que coincide gana, y nunca pisan una categoría corregida a mano.
            </p>
          </div>
          <span class="muted count">{{ rules().length }}</span>
        </header>
        @if (!rulesLoaded()) {
          <div aria-busy="true">
            <p class="sr-only" role="status">Cargando reglas…</p>
            <ul class="rules skel-in" aria-hidden="true">
              @for (width of ghostRules; track $index) {
                <li>
                  <span class="skeleton ghost-pattern" [style.width.px]="width"></span>
                  <span class="skeleton pill ghost-badge"></span>
                  <span class="skeleton pill ghost-badge"></span>
                  <span class="spacer"></span>
                  <span class="skeleton pill ghost-toggle"></span>
                  <span class="skeleton ghost-del"></span>
                </li>
              }
            </ul>
          </div>
        } @else if (rules().length) {
          <ul class="rules">
            @for (rule of rules(); track rule.id) {
              <li class="rule" [class.inactive]="!rule.active">
                <span class="pattern truncate" [title]="rule.pattern">«{{ rule.pattern }}»</span>
                <span class="badge match">{{ labels[rule.matchType] }}</span>
                <span class="arrow" aria-hidden="true">→</span>
                <app-category-label
                  class="rule-cat"
                  size="sm"
                  [look]="store.category(rule.categoryKey)"
                  [name]="store.categoryName(rule.categoryKey)"
                />
                <span class="muted priority" title="Las de mayor prioridad se evalúan antes">
                  prioridad {{ rule.priority }}
                </span>
                <p-toggleswitch
                  [ngModel]="rule.active"
                  (ngModelChange)="toggle(rule, $event)"
                  [disabled]="busy()"
                  [ariaLabel]="'Regla «' + rule.pattern + '» activa'"
                />
                <button
                  type="button"
                  class="btn ghost sm danger icon"
                  [attr.aria-label]="'Borrar la regla «' + rule.pattern + '»'"
                  [disabled]="busy()"
                  (click)="remove(rule)"
                >
                  <app-icon name="trash" />
                </button>
              </li>
            }
          </ul>
        } @else {
          <p class="empty">Todavía no hay reglas. Añade la primera con «Nueva regla».</p>
        }
      </section>
    </div>
  `,
})
export class RulesPanel {
  private readonly api = inject(ApiClient);
  private readonly bus = inject(RefreshBus);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly store = inject(FinanceStore);
  private readonly confirmation = inject(ConfirmationService);

  protected readonly labels = MATCH_LABELS;
  protected readonly matchTypes = Object.entries(MATCH_LABELS).map(([value, label]) => ({
    value,
    label,
  }));
  protected readonly rules = signal<CategorizationRule[]>([]);
  /** Rules have loaded (or failed); before that we cannot say there are none. */
  protected readonly rulesLoaded = signal(false);
  protected readonly ghostRules = [150, 112, 132];
  protected readonly ghostCats = [128, 104, 140, 116, 124, 98];
  protected readonly error = signal('');
  protected readonly notice = signal('');
  /** A request is running: buttons are locked to avoid repeating it. */
  protected readonly busy = signal(false);
  protected readonly applying = signal(false);
  /** The form of a new rule is open. */
  protected readonly adding = signal(false);

  protected readonly pattern = signal('');
  protected readonly matchType = signal<RuleMatchType>('contains');
  protected readonly categoryKey = signal('');
  protected readonly priority = signal(0);

  protected readonly patternProblem = computed(() =>
    patternError(this.matchType(), this.pattern()),
  );

  protected readonly categoryOptions = computed<CategoryOption[]>(() =>
    this.store.categories().map((c) => ({ value: c.key, label: c.name, look: c })),
  );

  protected effectiveCategory(): string {
    return this.categoryKey() || this.store.categories()[0]?.key || '';
  }

  constructor() {
    effect(() => {
      this.bus.version();
      untracked(() =>
        this.api.rules().subscribe({
          next: (rules) => {
            this.rules.set(rules);
            this.rulesLoaded.set(true);
          },
          error: (error: unknown) => {
            this.rulesLoaded.set(true);
            this.show('error', apiErrorMessage(error));
          },
        }),
      );
    });
  }

  /** Scrolls errors into view; success notices do not move the page. */
  private show(kind: 'error' | 'notice', message: string): void {
    this.error.set(kind === 'error' ? message : '');
    this.notice.set(kind === 'notice' ? message : '');
    if (kind !== 'error') return;
    afterNextRender(
      () => this.host.nativeElement.querySelector('.alert')?.scrollIntoView({ block: 'nearest' }),
      { injector: this.injector },
    );
  }

  /** Runs a request with the buttons locked; when done it reports the result and refreshes the screens. */
  private run(request: Observable<unknown>, success: string, onSuccess?: () => void): void {
    this.error.set('');
    this.notice.set('');
    this.busy.set(true);
    request.subscribe({
      next: () => {
        onSuccess?.();
        this.busy.set(false);
        this.show('notice', success);
        this.bus.changed();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.show('error', apiErrorMessage(error));
      },
    });
  }

  protected addRule(event: Event): void {
    event.preventDefault();
    const pattern = this.pattern().trim();
    if (this.busy() || !pattern || this.patternProblem()) return;
    this.run(
      this.api.createRule({
        pattern,
        matchType: this.matchType(),
        categoryKey: this.effectiveCategory(),
        priority: this.priority(),
        active: true,
      }),
      `Regla «${pattern}» añadida. «Reaplicar» la usa con los movimientos sin categoría.`,
      () => {
        this.pattern.set('');
        this.adding.set(false);
      },
    );
  }

  /** Opens the category manager on the chosen category, after asking. */
  protected editCategory(category: Category): void {
    this.confirmation.confirm(
      question({
        header: 'Editar categoría',
        message: `¿Abrir el gestor para modificar el icono o el nombre de «${category.name}»?`,
        acceptLabel: 'Editar',
        accept: () => this.store.manageCategory(category.key),
      }),
    );
  }

  protected toggle(rule: CategorizationRule, active: boolean): void {
    this.run(
      this.api.updateRule(rule.id, { active }),
      '', // the toggle itself already shows the change
    );
  }

  protected remove(rule: CategorizationRule): void {
    this.run(this.api.deleteRule(rule.id), `Regla «${rule.pattern}» borrada.`);
  }

  protected apply(): void {
    this.error.set('');
    this.notice.set('');
    this.busy.set(true);
    this.applying.set(true);
    this.api.applyRules().subscribe({
      next: ({ updated }) => {
        this.busy.set(false);
        this.applying.set(false);
        this.show(
          'notice',
          updated === 0
            ? 'Ningún movimiento sin categoría coincide con las reglas.'
            : updated === 1
              ? '1 movimiento categorizado.'
              : `${updated} movimientos categorizados.`,
        );
        this.bus.changed();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.applying.set(false);
        this.show('error', apiErrorMessage(error));
      },
    });
  }
}
