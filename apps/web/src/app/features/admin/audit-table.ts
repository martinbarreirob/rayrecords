import { NgTemplateOutlet } from '@angular/common';
import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AuditEvent } from '@rayrecords/shared';
import { formatDateTime } from '../../core/format';
import { injectStacked } from '../../core/ui/viewport';
import { actionLabel, actionTone, actorLabel, detailLines, targetLabel } from './audit-logic';

/** Narrower than this the columns do not fit. */
const COLUMNS_WIDTH = 740;

/**
 * Events of the audit log as a table: when, the action, who did it, to whom, the extra facts and
 * where from. The activity screen and the user page share it; `compact` drops the address column.
 * Where the columns do not fit (a phone, a small tablet) each event is a block of lines instead, so
 * nothing scrolls sideways.
 */
@Component({
  selector: 'app-audit-table',
  imports: [NgTemplateOutlet, RouterLink],
  styles: `
    @use '../../core/ui/surface';

    :host {
      display: block;
    }

    .when {
      white-space: nowrap;
    }

    .details {
      display: flex;
      flex-direction: column;
      color: var(--muted);
      font-size: var(--text-sm);
    }

    a {
      color: var(--accent-text);
    }

    /* In the tones of the rows of a table: a card on the page, a block inside a card. */
    .events {
      @include surface.on-rows;

      margin: 0;
      padding: var(--rows-pad) var(--space-4);
      border-radius: var(--rows-radius);
      background: var(--rows);
      list-style: none;
    }

    .events > .event {
      display: grid;
      gap: var(--space-1);
      padding: var(--space-3) 0;

      + .event {
        border-top: 1px solid var(--line);
      }
    }

    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-1) var(--space-3);
    }

    .head .when {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .events .details {
      overflow-wrap: anywhere;
    }
  `,
  template: `
    <ng-template #who let-event>
      @if (event.actorId && event.actorUsername) {
        <a [routerLink]="['/admin/usuarios', event.actorId]">{{ actor(event) }}</a>
      } @else {
        <span class="muted">{{ actor(event) }}</span>
      }
    </ng-template>
    <ng-template #whom let-event>
      @if (event.targetId && event.targetUsername) {
        <a [routerLink]="['/admin/usuarios', event.targetId]">{{ target(event) }}</a>
      } @else {
        <span class="muted">{{ target(event) }}</span>
      }
    </ng-template>

    @if (stacked()) {
      <ul class="events">
        @for (event of events(); track event.id) {
          <li class="event">
            <span class="head">
              <span [class]="'badge ' + tone(event.action)">{{ label(event.action) }}</span>
              <span class="when">{{ when(event.at) }}</span>
            </span>
            <span>
              <ng-container *ngTemplateOutlet="who; context: { $implicit: event }" />
              @if (target(event)) {
                <span class="muted"> a </span>
                <ng-container *ngTemplateOutlet="whom; context: { $implicit: event }" />
              }
              @if (!compact() && event.ip) {
                <span class="muted"> · {{ event.ip }}</span>
              }
            </span>
            @if (event.details) {
              <span class="details">
                @for (line of details(event); track $index) {
                  <span>{{ line }}</span>
                }
              </span>
            }
          </li>
        }
      </ul>
    } @else {
      <table class="table">
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            <th scope="col">Acción</th>
            <th scope="col">Quién</th>
            <th scope="col">A quién</th>
            <th scope="col">Detalles</th>
            @if (!compact()) {
              <th scope="col">Dirección IP</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (event of events(); track event.id) {
            <tr class="event">
              <td class="when">{{ when(event.at) }}</td>
              <td>
                <span [class]="'badge ' + tone(event.action)">{{ label(event.action) }}</span>
              </td>
              <td>
                <ng-container *ngTemplateOutlet="who; context: { $implicit: event }" />
              </td>
              <td>
                @if (target(event)) {
                  <ng-container *ngTemplateOutlet="whom; context: { $implicit: event }" />
                }
              </td>
              <td>
                <span class="details">
                  @for (line of details(event); track $index) {
                    <span>{{ line }}</span>
                  }
                </span>
              </td>
              @if (!compact()) {
                <td class="muted">{{ event.ip ?? '—' }}</td>
              }
            </tr>
          }
        </tbody>
      </table>
    }
  `,
})
export class AuditTable {
  readonly events = input.required<readonly AuditEvent[]>();
  readonly compact = input(false);

  protected readonly stacked = injectStacked(() => COLUMNS_WIDTH);

  protected readonly when = formatDateTime;
  protected readonly details = detailLines;
  protected readonly actor = actorLabel;
  protected readonly target = targetLabel;
  protected readonly label = actionLabel;
  protected readonly tone = actionTone;
}
