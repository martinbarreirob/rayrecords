import { Component, computed, input, output } from '@angular/core';
import type { TileSpan } from '@rayrecords/shared';
import { RouterLink } from '@angular/router';
import {
  EVENTS_LIST_NAME,
  EVENTS_LIST_SLUG,
  type CalendarEvent,
  type Item,
  type List,
} from '@rayrecords/shared';
import { Icon } from '../../core/ui/icon';
import { shortDate, todayLocal } from './board-logic';
import { eventsCountText } from './events-logic';
import { StatusIcon } from './status-icon';
import {
  boardCards,
  boardPreview,
  previewCount,
  previewItems,
  previewRows,
  progressOf,
  progressText,
  tableFields,
  tableRowCount,
  tileIcon,
  tileKind,
  upcomingEvents,
} from './tile-logic';

/**
 * A list on the lists mosaic: its type icon, name and capture alias, a preview and the progress of
 * its items. The preview depends on the kind of list (plain, table or board) and on the size of the
 * tile (`w` columns by `h` rows of the mosaic): each of the four sizes shows what fits in it. The
 * whole tile is the link; «Archivar» stays on top of it.
 */
@Component({
  selector: 'app-list-tile',
  imports: [Icon, RouterLink, StatusIcon],
  host: {
    '[class.wide]': 'w() === 2',
    '[class.tall]': 'h() === 2',
    '[class.editing]': 'editing()',
  },
  styleUrl: './list-tile.scss',
  template: `
    <article class="card tile">
      <div class="head">
        <h2>
          <app-icon class="type" [name]="icon()" />
          <a
            class="truncate"
            [routerLink]="['/listas', list().slug]"
            [attr.tabindex]="editing() ? -1 : null"
          >
            {{ list().name }}
          </a>
        </h2>
        @if (list().captureAlias) {
          <span class="kbd">{{ list().captureAlias }}:</span>
        }
      </div>

      @if (items()) {
        <div class="preview">
          @switch (kind()) {
            @case ('board') {
              @if (h() === 1) {
                <!-- Short: only how many cards each column holds. -->
                <ul class="tally">
                  @for (column of columns(); track column.key) {
                    <li [class]="'hue-' + column.hue" [style]="column.style">
                      <app-status-icon [kind]="column.icon" />
                      <span class="label truncate">{{ column.label }}</span>
                      <span class="count">{{ column.count }}</span>
                    </li>
                  }
                </ul>
              } @else {
                <!-- Side by side, or stacked where the lanes would get too narrow (the styles say). -->
                <div [class]="'cols n' + columns().length" [class.stack]="w() === 1">
                  @for (column of columns(); track column.key) {
                    <div class="col" [class]="'hue-' + column.hue" [style]="column.style">
                      <h3>
                        <app-status-icon [kind]="column.icon" />
                        <span class="label truncate">{{ column.label }}</span>
                        <span class="count">{{ column.count }}</span>
                      </h3>
                      @for (title of column.titles; track $index) {
                        <div class="mini">
                          <span>{{ title }}</span>
                        </div>
                      }
                    </div>
                  }
                </div>
              }
            }
            @case ('table') {
              @if (tableRows().length) {
                <div class="table" [style.--fields]="fields().length">
                  @if (h() === 2) {
                    <div class="row th">
                      <span class="truncate">Elemento</span>
                      @for (field of fields(); track field.key) {
                        <span class="truncate">{{ field.label }}</span>
                      }
                    </div>
                  }
                  @for (row of tableRows(); track row.id) {
                    <div class="row" [class.done]="row.done">
                      <span class="main">
                        <span class="box">
                          @if (row.done) {
                            <app-icon name="check" />
                          }
                        </span>
                        <span class="title truncate">{{ row.title }}</span>
                      </span>
                      @for (value of row.values; track $index) {
                        <span class="value truncate">{{ value }}</span>
                      }
                    </div>
                  }
                </div>
              } @else {
                <p class="empty">Sin elementos todavía.</p>
              }
            }
            @default {
              @if (rows().length) {
                <ul class="items">
                  @for (row of rows(); track row.id) {
                    <li [class.done]="row.done">
                      <span class="box">
                        @if (row.done) {
                          <app-icon name="check" />
                        }
                      </span>
                      <span class="title truncate">{{ row.title }}</span>
                    </li>
                  }
                </ul>
              } @else {
                <p class="empty">Sin elementos todavía.</p>
              }
            }
          }
        </div>
      }

      <div class="foot">
        <div
          class="bar"
          role="progressbar"
          aria-label="Progreso"
          aria-valuemin="0"
          aria-valuemax="100"
          [attr.aria-valuenow]="progress().percent"
        >
          <span [style.width.%]="progress().percent"></span>
        </div>
        <div class="nums">
          <span>{{ text() }}</span>
          <button
            type="button"
            class="btn ghost sm archive"
            [attr.aria-label]="'Archivar ' + list().name"
            (click)="archive.emit()"
          >
            Archivar
          </button>
        </div>
      </div>
    </article>
  `,
})
export class ListTile {
  readonly list = input.required<List>();
  /** The items of the list; `undefined` until they load. */
  readonly items = input<readonly Item[]>();
  /** Columns and rows of the mosaic the tile takes. */
  readonly w = input<TileSpan>(1);
  readonly h = input<TileSpan>(1);
  /** The mosaic is being arranged: the tile is not a link and has no actions. */
  readonly editing = input(false);
  readonly archive = output<void>();

  protected readonly kind = computed(() => tileKind(this.list()));
  private readonly size = computed(() => ({ w: this.w(), h: this.h() }));

  protected readonly icon = computed(() => tileIcon(this.list()));
  protected readonly progress = computed(() => progressOf(this.items() ?? []));
  protected readonly text = computed(() => (this.items() ? progressText(this.progress()) : ''));
  protected readonly columns = computed(() => {
    const board = this.list().board;
    const items = this.items();
    if (!board || !items) return [];
    return boardPreview(board.columns, items, boardCards(this.size(), board.columns.length));
  });
  protected readonly fields = computed(() => tableFields(this.list().fieldDefs, this.size()));
  protected readonly tableRows = computed(() =>
    this.kind() === 'table'
      ? previewRows(this.items() ?? [], this.fields(), tableRowCount(this.size()))
      : [],
  );
  protected readonly rows = computed(() =>
    this.kind() === 'simple' ? previewItems(this.items() ?? [], previewCount(this.size())) : [],
  );
}

/** The locked calendar list on the mosaic: the next events and how many there are. */
@Component({
  selector: 'app-events-tile',
  imports: [Icon, RouterLink],
  host: {
    '[class.wide]': 'w() === 2',
    '[class.tall]': 'h() === 2',
    '[class.editing]': 'editing()',
  },
  styleUrl: './list-tile.scss',
  template: `
    <article class="card tile">
      <div class="head">
        <h2>
          <app-icon class="type" name="calendar" />
          <a
            class="truncate"
            [routerLink]="['/listas', slug]"
            [attr.tabindex]="editing() ? -1 : null"
            >{{ name }}</a
          >
        </h2>
        <span class="lock" title="Bloqueada" role="img" aria-label="Bloqueada">
          <app-icon name="lock" />
        </span>
      </div>

      @if (events(); as all) {
        <div class="preview">
          @if (next().length) {
            <ul class="items">
              @for (event of next(); track event.id) {
                <li>
                  <span class="title truncate">{{ event.title }}</span>
                  <span class="when">{{ date(event.date) }}</span>
                </li>
              }
            </ul>
          } @else {
            <p class="empty">Nada pendiente en el calendario.</p>
          }
        </div>
        <div class="foot">
          <div class="nums">
            <span>{{ count(all.length) }}</span>
          </div>
        </div>
      }
    </article>
  `,
})
export class EventsTile {
  /** The events of the calendar; `null` until they load. */
  readonly events = input<readonly CalendarEvent[] | null>(null);
  /** Columns and rows of the mosaic the tile takes: the bigger, the more events it lists. */
  readonly w = input<TileSpan>(1);
  readonly h = input<TileSpan>(1);
  readonly editing = input(false);

  protected readonly name = EVENTS_LIST_NAME;
  protected readonly slug = EVENTS_LIST_SLUG;
  protected readonly date = shortDate;
  protected readonly count = eventsCountText;
  protected readonly next = computed(() =>
    upcomingEvents(this.events() ?? [], todayLocal(), previewCount({ w: this.w(), h: this.h() })),
  );
}
