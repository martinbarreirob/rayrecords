import { Component, computed, inject, signal } from '@angular/core';
import { MAX_STAFF, newStaffId, type AppointmentStaff } from '@rayrecords/shared';
import type { MenuItem } from 'primeng/api';
import { moveItem } from '../../core/move-item';
import { AddButton } from '../../core/ui/add-button';
import { CardModal } from '../../core/ui/card-modal';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { PageHeader } from '../../core/ui/page-header';
import { RowMenu } from '../../core/ui/row-menu';
import { AppointmentSettingsStore } from './appointment-settings.store';
import { cardMenu, injectFocus } from './item-cards';
import { nextColor } from './service-look';
import { StaffAvatar } from './staff-avatar';
import { StaffForm } from './staff-form';
import { StaffHours } from './staff-hours';
import { WeekChart } from './week-chart';
import { daysLabel, weekSpan, weekTotal } from './week-groups';

/**
 * «Personal»: a card for each person who gives appointments, with their week at a glance. Pressed,
 * it opens to be changed right there; a new one is written in a modal. Their order is the one of the
 * columns of the agenda.
 */
@Component({
  selector: 'app-appointment-staff-page',
  imports: [
    AddButton,
    CardModal,
    Icon,
    PageHeader,
    RowMenu,
    StaffAvatar,
    StaffForm,
    StaffHours,
    WeekChart,
  ],
  providers: [AppointmentSettingsStore],
  host: { class: 'page' },
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use './item-cards';

    @include item-cards.cards;

    /* All of a height: the one being edited does not stretch the rest. */
    .cards {
      align-items: start;
    }

    .add {
      min-height: 238px;
    }

    .face {
      --avatar: 44px;
    }

    .sum {
      display: flex;
      justify-content: space-between;
      gap: var(--space-3);
      margin: 14px 0;
    }

    app-week-chart {
      margin-top: 18px;
    }

    app-card-modal {
      --modal-width: 480px;
    }

    @include bp.below(tablet) {
      .entry:not(.editing) .bottom {
        display: none;
      }

      .add {
        min-height: 64px;
      }
    }
  `,
  template: `
    <app-page-header title="Personal" eyebrow="Citas" [hideEyebrowOnMobile]="true">
      @if (store.loaded() && people().length < most) {
        <app-add-button label="Nueva persona" [iconOnMobile]="true" (pressed)="add()" />
      }
    </app-page-header>

    @if (store.error(); as message) {
      <p class="alert" role="alert">{{ message }}</p>
    }

    @if (store.loaded()) {
      @if (people().length === 0) {
        <div class="empty">
          <p>
            Añade a quien da citas: cada persona tendrá su horario y su columna en la agenda.
            Mientras no haya nadie, la agenda es la de una sola persona.
          </p>
          <button type="button" class="btn primary" (click)="add()">
            <app-icon name="plus" /> Añadir persona
          </button>
        </div>
      } @else {
        <ul class="cards">
          @for (p of people(); track p.id; let i = $index) {
            <li class="card entry" [class.editing]="editing() === p.id" [attr.data-staff]="p.id">
              @if (editing() === p.id) {
                <app-staff-form
                  class="form"
                  [person]="p"
                  (saved)="save($event)"
                  (removed)="removing.set(p)"
                  (cancelled)="leave(p.id)"
                />
              } @else {
                @let week = p.week ?? store.value().week;
                <div class="top">
                  <app-staff-avatar class="face" [person]="p" />
                  <div class="what">
                    <h2>
                      <button
                        type="button"
                        class="open truncate"
                        [attr.aria-label]="'Editar a ' + p.name"
                        (click)="edit(p.id)"
                      >
                        {{ p.name }}
                      </button>
                    </h2>
                    <p class="muted truncate">{{ p.position || 'Sin puesto' }}</p>
                    <p class="muted num short">{{ days(week) }} · {{ total(week) }} a la semana</p>
                  </div>
                  <div class="tools">
                    <button
                      type="button"
                      class="btn ghost icon sm"
                      aria-haspopup="menu"
                      [attr.aria-label]="'Opciones de ' + p.name"
                      (click)="menu.toggle($event, options(p, i))"
                    >
                      <app-icon name="dots" />
                    </button>
                  </div>
                </div>
                <app-week-chart class="wide-only" [week]="week" [color]="p.color" [span]="span()" />
                <p class="sum num wide-only">
                  <span>{{ days(week) }}</span>
                  <strong>{{ total(week) }} a la semana</strong>
                </p>
                <div class="bottom">
                  <span>Reserva online</span>
                  <input
                    type="checkbox"
                    role="switch"
                    [attr.aria-label]="'Reserva online de ' + p.name"
                    [checked]="p.online"
                    (change)="set({ ...p, online: $any($event.target).checked })"
                  />
                </div>
              }
            </li>
          }
          @if (people().length < most) {
            <li>
              <button type="button" class="add" (click)="add()">
                <span><app-icon name="plus" /></span>Añadir persona
              </button>
            </li>
          }
        </ul>
      }
    } @else if (!store.error()) {
      <div class="empty" role="status">Cargando el personal…</div>
    }

    <app-row-menu #menu />

    @if (draft(); as fresh) {
      <app-card-modal
        #modal
        heading="Nueva persona"
        label="Nueva persona"
        (closed)="draft.set(null)"
      >
        <app-staff-form
          [person]="fresh"
          [isNew]="true"
          [note]="
            people().length === 0 ? 'Las citas que ya hay en la agenda pasan a ser suyas.' : ''
          "
          (saved)="create($event); modal.close()"
          (cancelled)="modal.close()"
        />
      </app-card-modal>
    }

    @if (hoursOf(); as p) {
      <app-staff-hours [person]="p" (saved)="set($event)" (closed)="hoursOf.set(null)" />
    }

    @if (removing(); as p) {
      <app-card-modal
        #question
        role="alertdialog"
        short
        [heading]="'¿Borrar a ' + p.name + '?'"
        label="Borrar a una persona"
        (closed)="removing.set(null)"
      >
        <p>{{ removeNote() }}</p>
        <div foot class="dialog-foot">
          <button type="button" class="btn" data-autofocus (click)="question.close()">
            Cancelar
          </button>
          <button type="button" class="btn danger" (click)="remove(p); question.close()">
            Sí, borrar
          </button>
        </div>
      </app-card-modal>
    }
  `,
})
export class StaffPage {
  protected readonly store = inject(AppointmentSettingsStore);
  private readonly notices = inject(NoticeService);
  private readonly focus = injectFocus();

  protected readonly most = MAX_STAFF;
  protected readonly days = daysLabel;
  protected readonly total = weekTotal;

  protected readonly people = computed(() => this.store.value().staff);
  /** One scale for everybody, so their weeks can be compared. */
  protected readonly span = computed(() => {
    const { week, staff } = this.store.value();
    return weekSpan([week, ...staff.flatMap((p) => (p.week ? [p.week] : []))]);
  });
  protected readonly editing = signal('');
  protected readonly draft = signal<AppointmentStaff | null>(null);
  protected readonly hoursOf = signal<AppointmentStaff | null>(null);
  protected readonly removing = signal<AppointmentStaff | null>(null);
  protected readonly removeNote = computed(() =>
    [
      'Sus citas pasadas se conservan. Si tiene alguna por venir, antes hay que dársela a otra persona o cancelarla.',
      this.people().length === 1 && 'La agenda vuelve a ser la de una sola persona.',
    ]
      .filter(Boolean)
      .join(' '),
  );

  protected add(): void {
    if (this.draft()) return;
    this.draft.set({
      id: '',
      name: '',
      position: '',
      color: nextColor(this.people()),
      serviceIds: null,
      week: null,
      exceptions: [],
      online: true,
    });
  }

  protected create(person: AppointmentStaff): void {
    this.store.save(
      ({ staff }) => ({ staff: [...staff, { ...person, id: newStaffId(person.name, staff) }] }),
      () => this.notices.done(`${person.name} ya está en la agenda.`),
    );
  }

  protected edit(id: string): void {
    this.editing.set(id);
    this.focus(`[data-staff="${id}"] input`);
  }

  /** Closes the card and leaves the focus on it. */
  protected leave(id: string): void {
    this.editing.set('');
    this.focus(`[data-staff="${id}"] .open`);
  }

  protected save(person: AppointmentStaff): void {
    this.leave(person.id);
    this.set(person);
  }

  protected set(person: AppointmentStaff): void {
    this.store.save(({ staff }) => ({
      staff: staff.map((p) => (p.id === person.id ? person : p)),
    }));
  }

  protected remove(person: AppointmentStaff): void {
    this.editing.set('');
    this.store.save(
      ({ staff }) => ({ staff: staff.filter((p) => p.id !== person.id) }),
      () => this.notices.done(`${person.name} ya no está en el personal.`),
    );
  }

  protected options(person: AppointmentStaff, index: number): MenuItem[] {
    return cardMenu({
      index,
      count: this.people().length,
      edit: () => this.edit(person.id),
      extra: [{ label: 'Horario', icon: 'clock', command: () => this.hoursOf.set(person) }],
      move: (to) =>
        this.store.save(({ staff }) => {
          const from = staff.findIndex((p) => p.id === person.id);
          return { staff: moveItem(staff, from, to) };
        }),
      remove: () => this.removing.set(person),
    });
  }
}
