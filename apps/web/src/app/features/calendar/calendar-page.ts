import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConfirmationService, type MenuItem } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { Menu, MenuModule } from 'primeng/menu';
import type { Observable } from 'rxjs';
import {
  DEFAULT_TIME_ZONE,
  EVENTS_LIST_NAME,
  EVENTS_LIST_SLUG,
  monthOf,
  todayIn,
  type CalendarEntry,
  type Item,
  type List,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { RefreshBus } from '../../core/refresh';
import { AddButton } from '../../core/ui/add-button';
import { FitViewport } from '../../core/ui/fit-viewport';
import { PageHeader } from '../../core/ui/page-header';
import { DateField } from '../../core/ui/date-field';
import { TimeField } from '../../core/ui/time-field';
import { EventDialog } from './event-dialog';
import { ItemDialog } from '../lists/item-dialog';
import { ListsStore } from '../lists/lists.store';
import { AuthStore } from '../../core/auth/auth.store';
import {
  arrowTarget,
  buildMonthGrid,
  dayParts,
  dayTitle,
  defaultSelection,
  ghostPills,
  groupByDate,
  isOverdueEntry,
  monthTitle,
  rangeKey,
  slideDirection,
  sortDayEntries,
  splitVisible,
  type SlideDirection,
} from './calendar-grid';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import type { Period } from '../expenses/movements-logic';
import { PeriodPicker } from '../expenses/period-picker';

type CalendarView = 'month' | 'agenda';

/** Items that fit in a grid cell before "+n más". */
const CELL_LIMIT = 3;
const NARROW_QUERY = '(max-width: 767px)';
const GRID_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

@Component({
  selector: 'app-calendar-page',
  imports: [
    Icon,
    AddButton,
    PageHeader,
    PeriodPicker,
    RouterLink,
    NgTemplateOutlet,
    DateField,
    TimeField,
    EventDialog,
    ItemDialog,
    MenuModule,
    ConfirmDialogModule,
  ],
  providers: [ConfirmationService],
  hostDirectives: [FitViewport],
  template: `
    <div class="page">
      <app-page-header title="Calendario" [eyebrow]="monthLabel()" [split]="true">
        <div class="tools">
          <app-period-picker
            [single]="true"
            [period]="monthPeriod()"
            (periodChange)="onMonthPicked($event)"
          />

          <app-add-button label="Nuevo evento" (pressed)="openAdd(selected())" />
        </div>
      </app-page-header>

      <p class="sr-only" role="status">{{ loading() ? 'Cargando el calendario…' : '' }}</p>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      @if (adding()) {
        <form class="card add" (submit)="add($event)" (keydown.escape)="closeForm()">
          <label class="field title-field">
            <span>Título</span>
            <input
              #titleInput
              class="input"
              type="text"
              name="title"
              autocomplete="off"
              placeholder="Qué hay que hacer"
              [value]="newTitle()"
              (input)="newTitle.set(titleInput.value)"
            />
          </label>
          <div class="field">
            <label for="cal-date">Fecha</label>
            <app-date-field
              inputId="cal-date"
              [required]="true"
              [value]="newDate()"
              (valueChange)="onDateEdited($event)"
            />
          </div>
          <div class="field">
            <label for="cal-time">Hora (opcional)</label>
            <app-time-field inputId="cal-time" [(value)]="newTime" />
          </div>
          <div class="row actions">
            <button type="button" class="btn ghost" (click)="closeForm()">Cancelar</button>
            <button type="submit" class="btn primary" [disabled]="!newTitle().trim() || !newDate()">
              Añadir
            </button>
          </div>
        </form>
      }

      @if (view() === 'month') {
        <div class="month-layout">
          <section
            #gridCard
            class="card grid-card"
            aria-label="Mes"
            [class.is-refreshing]="refreshing()"
            [attr.aria-busy]="loading()"
          >
            <!--
              The outline of the selected day is one element that glides from cell to cell, like the
              cursor of a spreadsheet; the cell itself carries no border.
            -->
            @if (cursor(); as box) {
              <span
                class="cursor"
                aria-hidden="true"
                [class.ready]="cursorReady()"
                [style.left.px]="box.left"
                [style.top.px]="box.top"
                [style.width.px]="box.width"
                [style.height.px]="box.height"
              ></span>
            }
            <table class="grid" (keydown)="onGridKeydown($event)">
              <caption class="sr-only">
                {{
                  monthLabel()
                }}
              </caption>
              <thead>
                <tr>
                  @for (day of weekdays; track day) {
                    <th scope="col">{{ day }}</th>
                  }
                </tr>
              </thead>
              @if (loading()) {
                <tbody class="skel-in" aria-hidden="true">
                  @for (week of weeks(); track week[0].date; let w = $index) {
                    <tr>
                      @for (day of week; track day.date; let d = $index) {
                        <td [class.outside]="!day.inMonth">
                          <span class="num"><span class="skeleton circle"></span></span>
                          <ul class="chips">
                            @for (width of pills(w * 7 + d); track $index) {
                              <li class="skeleton ghost-chip" [style.width.%]="width"></li>
                            }
                          </ul>
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              } @else {
                <tbody>
                  @for (week of weeks(); track week[0].date) {
                    <tr>
                      @for (day of week; track day.date) {
                        <td
                          [class.outside]="!day.inMonth"
                          [class.today]="day.date === today"
                          [class.selected]="day.date === selected()"
                        >
                          <button
                            type="button"
                            class="day"
                            [attr.data-date]="day.date"
                            [attr.tabindex]="day.date === selected() ? 0 : -1"
                            [attr.aria-label]="dayLabel(day.date, day.total)"
                            [attr.aria-pressed]="day.date === selected()"
                            [attr.aria-current]="day.date === today ? 'date' : null"
                            (click)="selected.set(day.date)"
                          >
                            <span class="num">{{ dayNumber(day.date) }}</span>
                          </button>
                          <span class="dots" aria-hidden="true">
                            @for (entry of day.shown; track entry.id) {
                              <i [class.done]="entry.doneAt" [class.overdue]="isOverdue(entry)"></i>
                            }
                          </span>
                          <!--
                            The first entry of the day across the foot of the cell, and a chip with how
                            many more there are; the day card lists them all.
                          -->
                          <ul
                            class="chips"
                            [class.overdue]="day.shown[0] && isOverdue(day.shown[0])"
                            [class.done]="day.shown[0]?.doneAt"
                          >
                            @if (day.shown[0]; as entry) {
                              <li
                                class="entry"
                                [class.done]="entry.doneAt"
                                [class.overdue]="isOverdue(entry)"
                                [attr.title]="entryTip(entry)"
                                (click)="selected.set(day.date)"
                              >
                                <span class="t">{{ entry.title }}</span>
                              </li>
                              @if (day.total > 1) {
                                <li class="extra" [attr.title]="day.total - 1 + ' más este día'">
                                  +{{ day.total - 1 }}
                                </li>
                              }
                            }
                          </ul>
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              }
            </table>
          </section>

          <div class="side">
            <ng-container *ngTemplateOutlet="viewSwitch" />
            <!--
              One card per selected day: it is created again when the day changes, which plays the
              slide-in over the whole card (see slideDirection): later date down, earlier date up.
            -->
            @for (day of [selectedSlide()]; track day.date) {
              <aside
                class="card day-panel"
                aria-label="Detalle del día"
                [class.slide-down]="day.direction === 'down'"
                [class.slide-up]="day.direction === 'up'"
                [class.is-refreshing]="refreshing()"
                [attr.aria-busy]="loading()"
              >
                <div class="day-head">
                  <h2>{{ selectedLabel() }}</h2>
                  @if (selected() === today) {
                    <span class="badge accent">Hoy</span>
                  }
                </div>
                <div class="day-body">
                  @if (loading()) {
                    <ul class="rows skel-in" aria-hidden="true">
                      @for (n of ghostRows; track n) {
                        <ng-container *ngTemplateOutlet="ghostRow" />
                      }
                    </ul>
                  } @else if (selectedEntries().length) {
                    <ul class="rows">
                      @for (entry of selectedEntries(); track entry.id) {
                        <ng-container *ngTemplateOutlet="row; context: { $implicit: entry }" />
                      }
                    </ul>
                  } @else {
                    <p class="empty">No hay nada este día.</p>
                  }
                </div>
                <button type="button" class="btn sm add-here" (click)="openAdd(selected())">
                  <app-icon name="plus" />
                  Añadir evento
                </button>
              </aside>
            }
          </div>
        </div>
      } @else {
        <div class="month-layout agenda-mode">
          <section
            class="agenda"
            aria-label="Agenda"
            [class.is-refreshing]="refreshing()"
            [attr.aria-busy]="loading()"
          >
            @if (loading()) {
              @for (count of ghostAgenda; track $index) {
                <article class="card agenda-day skel-in" aria-hidden="true">
                  <div class="agenda-date">
                    <span class="skeleton ghost-wd"></span>
                    <span class="skeleton ghost-dn"></span>
                  </div>
                  <div class="agenda-body">
                    <ul class="rows">
                      @for (n of ghostRows.slice(0, count); track n) {
                        <ng-container *ngTemplateOutlet="ghostRow" />
                      }
                    </ul>
                  </div>
                </article>
              }
            } @else {
              @for (group of agenda(); track group.date) {
                <article class="card agenda-day" [class.today]="group.date === today">
                  <div class="agenda-date" aria-hidden="true">
                    <span class="wd">{{ group.weekday }}</span>
                    <span class="dn">{{ group.day }}</span>
                  </div>
                  <div class="agenda-body">
                    <h2 class="sr-only">{{ group.title }}</h2>
                    <ul class="rows">
                      @for (entry of group.entries; track entry.id) {
                        <ng-container *ngTemplateOutlet="row; context: { $implicit: entry }" />
                      }
                    </ul>
                  </div>
                </article>
              } @empty {
                <p class="empty">
                  No hay nada con fecha en {{ monthLabel() }}. Pulsa «Añadir» para crear un evento.
                </p>
              }
            }
          </section>
          <div class="side">
            <ng-container *ngTemplateOutlet="viewSwitch" />
          </div>
        </div>
      }
    </div>

    <ng-template #viewSwitch>
      <div class="segmented view-switch" role="group" aria-label="Vista">
        <button type="button" [attr.aria-pressed]="view() === 'month'" (click)="setView('month')">
          Mes
        </button>
        <button type="button" [attr.aria-pressed]="view() === 'agenda'" (click)="setView('agenda')">
          Agenda
        </button>
      </div>
    </ng-template>

    <ng-template #ghostRow>
      <li class="row-entry">
        <span class="skeleton circle ghost-check"></span>
        <div class="body">
          <span class="ghost-line"><span class="skeleton ghost-title"></span></span>
          <span class="ghost-line small"><span class="skeleton ghost-list"></span></span>
        </div>
      </li>
    </ng-template>

    <ng-template #row let-entry>
      <li class="row-entry" [class.done]="entry.doneAt" [class.overdue]="isOverdue(entry)">
        <input
          #check
          type="checkbox"
          class="check"
          [attr.aria-label]="'Hecho: ' + entry.title"
          [checked]="!!entry.doneAt"
          (change)="toggleDone(entry, check.checked)"
        />
        <div
          class="body tappable"
          role="button"
          tabindex="0"
          (click)="onBody(entry, $event)"
          (keydown.enter)="onBody(entry, $event)"
        >
          <div class="line">
            <span class="t" [attr.title]="entry.title">{{ entry.title }}</span>
          </div>
          <!-- Where the time goes: an overdue entry says so there instead. -->
          <div class="sub">
            @if (isOverdue(entry)) {
              <span class="badge danger">Vencida</span>
              <span class="sep" aria-hidden="true">·</span>
            } @else if (entry.time) {
              <span class="time">{{ entry.time }}</span>
              <span class="sep" aria-hidden="true">·</span>
            }
            @if (canOpenLists()) {
              <a
                class="list-link"
                [routerLink]="['/listas', entry.kind === 'item' ? entry.listSlug : eventsSlug]"
              >
                {{ entry.kind === 'item' ? entry.listName : eventsName }}
              </a>
            } @else {
              <span class="list-link">{{
                entry.kind === 'item' ? entry.listName : eventsName
              }}</span>
            }
          </div>
        </div>
        <button
          type="button"
          class="btn icon ghost row-menu"
          aria-haspopup="menu"
          [attr.aria-label]="'Opciones: ' + entry.title"
          (click)="openMenu($event, entry, menu)"
        >
          <app-icon name="dots" />
        </button>
      </li>
    </ng-template>

    <p-menu #menu [model]="menuItems()" [popup]="true" appendTo="body">
      <ng-template #item let-item>
        <a class="p-menu-item-link" role="menuitem" tabindex="-1">
          <app-icon class="p-menu-item-icon" [name]="$any(item.icon)" />
          <span class="p-menu-item-label">{{ item.label }}</span>
        </a>
      </ng-template>
    </p-menu>

    @if (editingItem(); as target) {
      <app-item-dialog
        [item]="target.item"
        [list]="target.list"
        (saved)="onItemSaved($event)"
        (closed)="editingItem.set(null)"
        (removed)="askRemoveItem($event)"
      />
    }

    <p-confirmdialog />

    <app-event-dialog
      [open]="!!editing()"
      [event]="editing()"
      (saved)="onEdited($event)"
      (closed)="editing.set(null)"
    />
  `,
  styleUrls: ['./calendar-page.scss', './calendar-skeleton.scss'],
})
export class CalendarPage {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly bus = inject(RefreshBus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly confirmation = inject(ConfirmationService);
  private readonly lists = inject(ListsStore);
  /**
   * Without the personal service the rows name their list but do not link to it (the screen would
   * be refused). The calendar itself is personal, so in practice it only matters if it is revoked.
   */
  private readonly auth = inject(AuthStore);
  protected readonly canOpenLists = computed(() => this.auth.can('personal'));

  /** An event belongs to the locked «Eventos» list, like an item belongs to its own. */
  protected readonly eventsName = EVENTS_LIST_NAME;
  protected readonly eventsSlug = EVENTS_LIST_SLUG;
  protected readonly weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  protected readonly today = todayIn(DEFAULT_TIME_ZONE);

  protected readonly month = signal(monthOf(this.today));
  protected readonly selected = signal(this.today);
  protected readonly error = signal('');

  /** Items already loaded per requested range: going back to a seen month does not empty the screen. */
  private readonly cache = signal<ReadonlyMap<string, CalendarEntry[]>>(new Map());
  /** Range whose request failed (so it does not stay "loading" forever). */
  private readonly failedKey = signal('');
  /** Range with a request in flight. */
  private readonly pendingKey = signal('');

  protected readonly ghostRows = [0, 1];
  protected readonly ghostAgenda = [2, 1, 2];
  protected readonly pills = ghostPills;

  /** On narrow screens it starts on the agenda (easier with a finger); the grid is one tap away. */
  protected readonly view = signal<CalendarView>(
    typeof matchMedia === 'function' && matchMedia(NARROW_QUERY)?.matches ? 'agenda' : 'month',
  );

  protected readonly adding = signal(false);
  protected readonly newTitle = signal('');
  protected readonly newDate = signal('');
  protected readonly newTime = signal('');
  /** The event open in the edit dialog. */
  protected readonly editing = signal<CalendarEntry | null>(null);
  /** A list item opened from the calendar, with the list it belongs to (its fields and columns). */
  protected readonly editingItem = signal<{ item: Item; list: List } | null>(null);
  /**
   * The form date follows the selected calendar day until the user types a date in the form
   * itself; from then on the form keeps their choice.
   */
  private readonly dateEdited = signal(false);
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  protected readonly grid = computed(() => buildMonthGrid(this.month()));
  private readonly key = computed(() => rangeKey(this.grid()));

  private readonly entries = computed(() => this.cache().get(this.key()) ?? []);

  /** No data for this month yet (first load or unvisited month): the skeleton is drawn, not "empty". */
  protected readonly loading = computed(
    () => !this.cache().has(this.key()) && this.failedKey() !== this.key(),
  );

  /** There is data for the month and it is being refreshed: shown dimmed. */
  protected readonly refreshing = computed(
    () => this.pendingKey() === this.key() && this.cache().has(this.key()),
  );
  protected readonly monthPeriod = computed<Period>(() => ({
    from: this.month(),
    to: this.month(),
  }));
  protected readonly monthLabel = computed(() => monthTitle(this.month()));
  /**
   * The selected day with the way the day panel slides in: later date down, earlier date up, none
   * for the first render.
   */
  protected readonly selectedSlide = linkedSignal<
    string,
    { date: string; direction: SlideDirection | null }
  >({
    source: this.selected,
    computation: (date, previous) => ({
      date,
      direction: previous ? slideDirection(previous.source, date) : null,
    }),
  });
  protected readonly selectedLabel = computed(() => dayTitle(this.selected()));

  /** Where the selected cell is inside the grid card: what the gliding outline is drawn at. */
  protected readonly cursor = signal<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  /** The outline only glides once it has been placed: the first placement is not animated. */
  protected readonly cursorReady = signal(false);
  private readonly gridCard = viewChild<ElementRef<HTMLElement>>('gridCard');

  private readonly byDate = computed(() => {
    const groups = groupByDate(this.entries());
    for (const [date, group] of groups) groups.set(date, sortDayEntries(group));
    return groups;
  });

  /** Weeks with what is drawn in each cell. */
  protected readonly weeks = computed(() =>
    this.grid().map((week) =>
      week.map((day) => {
        const all = this.byDate().get(day.date) ?? [];
        return { ...day, ...splitVisible(all, CELL_LIMIT), total: all.length };
      }),
    ),
  );

  protected readonly selectedEntries = computed(() => this.byDate().get(this.selected()) ?? []);

  /** Days with items in the shown month, in order. */
  protected readonly agenda = computed(() => {
    const month = this.month();
    return [...this.byDate()]
      .filter(([date]) => date.startsWith(month))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, entries]) => ({ date, entries, title: dayTitle(date), ...dayParts(date) }));
  });

  constructor() {
    // The outline follows the selected cell: measured after each render that can move it (another
    // day or month, the grid loading) and whenever the card changes size (the window, the fitted
    // height).
    afterRenderEffect(() => {
      this.selected();
      this.grid();
      this.loading();
      this.view();
      this.placeCursor();
    });
    // The card is a new element each time the month view comes back: it is watched while it lives.
    effect((onCleanup) => {
      const card = this.gridCard()?.nativeElement;
      if (!card || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => this.placeCursor());
      observer.observe(card);
      onCleanup(() => observer.disconnect());
    });

    effect(() => {
      const weeks = this.grid();
      this.bus.version();
      const from = weeks[0]![0]!.date;
      const to = weeks.at(-1)!.at(-1)!.date;
      untracked(() => this.load(from, to));
    });

    // A new-event form that has not had its date edited follows the selected day.
    effect(() => {
      const date = this.selected();
      if (untracked(() => this.adding() && !this.dateEdited())) {
        untracked(() => this.newDate.set(date));
      }
    });

    // When the form opens, focus goes to the title.
    effect(() => {
      const input = this.titleInput();
      if (input) untracked(() => input.nativeElement.focus());
    });
  }

  private load(from: string, to: string): void {
    const key = `${from}..${to}`;
    this.pendingKey.set(key);
    this.api.calendar(from, to).subscribe({
      next: (entries) => {
        this.cache.update((cache) => new Map(cache).set(key, entries));
        this.failedKey.update((failed) => (failed === key ? '' : failed));
        if (this.pendingKey() === key) this.pendingKey.set('');
        this.error.set('');
      },
      error: (error: unknown) => {
        this.failedKey.set(key);
        if (this.pendingKey() === key) this.pendingKey.set('');
        this.error.set(apiErrorMessage(error));
      },
    });
  }

  protected setView(view: CalendarView): void {
    this.view.set(view);
  }

  /** Puts the outline over the selected cell, in the coordinates of the grid card. */
  private placeCursor(): void {
    const card = this.gridCard()?.nativeElement;
    const cell = card?.querySelector<HTMLElement>('td.selected');
    if (!card || !cell) {
      this.cursor.set(null);
      this.cursorReady.set(false);
      return;
    }
    const at = card.getBoundingClientRect();
    const box = cell.getBoundingClientRect();
    const next = {
      // Relative to the padding box of the card, which sits inside its 1px border.
      left: Math.round((box.left - at.left - card.clientLeft) * 10) / 10,
      top: Math.round((box.top - at.top - card.clientTop) * 10) / 10,
      width: Math.round(box.width * 10) / 10,
      height: Math.round(box.height * 10) / 10,
    };
    const was = untracked(() => this.cursor());
    if (
      was &&
      was.left === next.left &&
      was.top === next.top &&
      was.width === next.width &&
      was.height === next.height
    )
      return;
    this.cursor.set(next);
    // Glide from the second placement on.
    if (!untracked(() => this.cursorReady()))
      requestAnimationFrame(() => this.cursorReady.set(true));
  }

  /** Keyboard in the grid: arrows (day and week), Home and End (Monday and Sunday of the week). */
  protected onGridKeydown(event: KeyboardEvent): void {
    if (!GRID_KEYS.includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-date]');
    if (!target?.dataset['date']) return;
    event.preventDefault();
    const date = arrowTarget(target.dataset['date'], event.key);
    this.month.set(monthOf(date));
    this.selected.set(date);
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`[data-date="${date}"]`)?.focus(),
      { injector: this.injector },
    );
  }

  protected dayNumber(date: string): number {
    return Number(date.slice(8));
  }

  protected dayLabel(date: string, total: number): string {
    const count = total === 0 ? 'sin elementos' : total === 1 ? '1 elemento' : `${total} elementos`;
    return `${dayTitle(date)}, ${count}`;
  }

  protected isOverdue(entry: CalendarEntry): boolean {
    return isOverdueEntry(entry, this.today);
  }

  /** A month picked in the selector: shows it and selects today (if it is that month) or day 1. */
  protected onMonthPicked(period: Period): void {
    const month = period.from;
    if (!month) return;
    this.month.set(month);
    this.selected.set(defaultSelection(month, this.today));
  }

  protected openAdd(date: string): void {
    this.dateEdited.set(false);
    this.newDate.set(date);
    this.adding.set(true);
  }

  /** What the options menu of a row offers; set when it opens, for the event it opens on. */
  protected readonly menuItems = signal<MenuItem[]>([]);

  protected openMenu(event: Event, entry: CalendarEntry, menu: Menu): void {
    const edit = { label: 'Editar', icon: 'pencil', command: () => this.openEdit(entry) };
    this.menuItems.set([
      edit,
      {
        label: 'Eliminar',
        icon: 'trash',
        styleClass: 'menu-danger',
        // A list item is removed with a confirmation: it belongs to a list, not to the calendar.
        command: () =>
          entry.kind === 'item' ? this.askRemoveItem(entry) : this.removeEvent(entry),
      },
    ]);
    menu.toggle(event);
  }

  /** Full name with the time, shown when the pointer rests on a chip of the grid. */
  protected entryTip(entry: CalendarEntry): string {
    return entry.time ? `${entry.time} · ${entry.title}` : entry.title;
  }

  /** Clicking or pressing Enter on the text of a row edits it; the link to its list does not. */
  protected onBody(entry: CalendarEntry, event: Event): void {
    if ((event.target as Element).closest('a')) return;
    this.openEdit(entry);
  }

  /** An event opens its own dialog; a list item opens the editor of its list, with its fields. */
  protected openEdit(entry: CalendarEntry): void {
    if (entry.kind === 'event') {
      this.editing.set(entry);
      return;
    }
    const list = this.lists.lists()?.find((candidate) => candidate.slug === entry.listSlug);
    if (!list) {
      this.error.set('No se encontró la lista de este elemento.');
      return;
    }
    this.api.items(list.id).subscribe({
      next: (items) => {
        const item = items.find((candidate) => candidate.id === entry.id);
        if (item) this.editingItem.set({ item, list });
        else this.error.set('El elemento ya no existe.');
      },
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  /** After saving, the calendar shows the day where the item ended up. */
  protected onItemSaved(item: Item): void {
    this.editingItem.set(null);
    this.error.set('');
    if (item.dueDate) {
      this.month.set(monthOf(item.dueDate));
      this.selected.set(item.dueDate);
    }
    this.bus.changed();
  }

  protected askRemoveItem(item: Pick<Item, 'id' | 'title'>): void {
    this.confirmation.confirm({
      header: 'Borrar elemento',
      message: `¿Borrar «${item.title}»? No se puede deshacer.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Borrar',
      rejectLabel: 'Cancelar',
      acceptButtonProps: { severity: 'danger' },
      rejectButtonProps: { severity: 'secondary', outlined: true },
      accept: () =>
        this.api.deleteItem(item.id).subscribe({
          next: () => {
            this.editingItem.set(null);
            this.bus.changed();
            this.notices.done(`«${item.title}» borrado.`);
          },
          error: (error: unknown) => this.error.set(apiErrorMessage(error)),
        }),
    });
  }

  /** After saving, the calendar shows the day where the event ended up. */
  protected onEdited(date: string): void {
    this.editing.set(null);
    this.error.set('');
    this.month.set(monthOf(date));
    this.selected.set(date);
    this.bus.changed();
  }

  protected onDateEdited(date: string): void {
    this.dateEdited.set(true);
    this.newDate.set(date);
  }

  protected closeForm(): void {
    this.adding.set(false);
  }

  protected add(event: Event): void {
    event.preventDefault();
    const title = this.newTitle().trim();
    const date = this.newDate();
    if (!title || !date) return;
    this.api
      .createEvent({ title, date, ...(this.newTime() && { time: this.newTime() }) })
      .subscribe({
        next: () => {
          this.newTitle.set('');
          this.newTime.set('');
          this.error.set('');
          // Shows the day where the event ended up.
          this.month.set(monthOf(date));
          this.selected.set(date);
          this.titleInput()?.nativeElement.focus();
          this.bus.changed();
          this.notices.done(`Evento «${title}» creado.`);
        },
        error: (error: unknown) => this.error.set(apiErrorMessage(error)),
      });
  }

  protected toggleDone(entry: CalendarEntry, done: boolean): void {
    const request: Observable<unknown> =
      entry.kind === 'event'
        ? this.api.updateEvent(entry.id, { done })
        : this.api.updateItem(entry.id, { done });
    request.subscribe({
      next: () => this.bus.changed(),
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }

  protected removeEvent(entry: CalendarEntry): void {
    this.api.deleteEvent(entry.id).subscribe({
      next: () => {
        this.bus.changed();
        this.notices.done(`Evento «${entry.title}» borrado.`);
      },
      error: (error: unknown) => this.error.set(apiErrorMessage(error)),
    });
  }
}
