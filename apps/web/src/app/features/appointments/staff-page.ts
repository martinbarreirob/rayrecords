import { Component, computed, inject, signal, viewChild } from '@angular/core';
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

    p.sum {
      display: flex;
      justify-content: space-between;
      gap: var(--space-3);
      margin: 14px 0;
    }

    /* At the foot of their hours. */
    span.sum {
      display: block;
      flex: 1 1 0;
      text-wrap: balance;
    }

    app-week-chart {
      margin-top: 18px;
    }

    @include bp.below(tablet) {
      .entry .bottom {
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
            <li class="card entry" [attr.data-staff]="p.id">
              @let week = p.week ?? store.value().week;
              <div class="top">
                <app-staff-avatar class="face" [person]="p" />
                <div class="what">
                  <h2>
                    <button
                      type="button"
                      class="open truncate"
                      [attr.aria-label]="'Editar a ' + p.name"
                      (click)="edit(p)"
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

    @if (form(); as p) {
      <app-card-modal
        #modal
        [width]="600"
        [heading]="heading()"
        [guarded]="!!fields()?.dirty() || !!hours()?.dirty()"
        [error]="(hours() ? hours()!.problem() : fields()?.error()) || ''"
        [back]="inHours() && !onlyHours()"
        [freeBack]="!hours()?.dirty()"
        (backed)="inHours.set(false)"
        [saveLabel]="inHours() || p.id ? 'Guardar' : 'Añadir'"
        [saveForm]="inHours() ? '' : 'staff-form'"
        [saveDisabled]="!!hours()?.problem()"
        (confirmed)="saveHours(modal)"
        (closed)="form.set(null)"
      >
        @if (!onlyHours()) {
          <app-staff-form
            [hidden]="inHours()"
            [person]="p"
            [note]="
              people().length === 0 ? 'Las citas que ya hay en la agenda pasan a ser suyas.' : ''
            "
            (hours)="inHours.set(true)"
            (saved)="p.id ? set($event) : create($event); modal.close()"
          />
        }
        @if (inHours()) {
          <app-staff-hours [person]="fields()?.fields() ?? p" />
        }
        @if (hours(); as h) {
          <span foot class="sum"
            >{{ h.rest() ? h.rest() + ' · ' : ''
            }}<strong>{{ h.total() }} a la semana</strong></span
          >
        } @else if (p.id && !inHours()) {
          <button foot type="button" class="btn ghost danger start" (click)="removing.set(p)">
            <app-icon name="trash" /> Borrar
          </button>
        }
      </app-card-modal>
    }

    @if (removing(); as p) {
      <app-card-modal
        #question
        role="alertdialog"
        short
        detached
        [width]="440"
        [heading]="'¿Borrar a ' + p.name + '?'"
        saveLabel="Borrar"
        saveTone="danger"
        (confirmed)="remove(p)"
        (closed)="removing.set(null)"
      >
        <p class="muted">{{ removeNote() }}</p>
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
  /** Who is in the form, without `id` while they are new. */
  protected readonly form = signal<AppointmentStaff | null>(null);
  /** The step of their hours, which can also be the only one. */
  protected readonly inHours = signal(false);
  protected readonly onlyHours = signal(false);
  protected readonly fields = viewChild(StaffForm);
  protected readonly hours = viewChild(StaffHours);
  protected readonly heading = computed(() => {
    const name = this.fields()?.fields().name || this.form()?.name;
    if (this.inHours()) return name ? `Horario de ${name}` : 'Su horario';
    return this.form()?.id ? 'Editar persona' : 'Nueva persona';
  });
  private readonly modal = viewChild<CardModal>('modal');
  private readonly question = viewChild<CardModal>('question');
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
    if (this.form()) return;
    this.edit({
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

  protected edit(person: AppointmentStaff, onlyHours = false): void {
    this.onlyHours.set(onlyHours);
    this.inHours.set(onlyHours);
    this.form.set(person);
  }

  /** From the form, the hours wait there to be saved with the rest. */
  protected saveHours(modal: CardModal): void {
    const person = this.hours()!.result();
    if (this.onlyHours()) {
      this.set(person);
      modal.close();
      return;
    }
    this.fields()!.patch({ week: person.week, exceptions: person.exceptions });
    this.inHours.set(false);
  }

  protected set(person: AppointmentStaff): void {
    this.store.save(({ staff }) => ({
      staff: staff.map((p) => (p.id === person.id ? person : p)),
    }));
  }

  protected remove(person: AppointmentStaff): void {
    this.question()?.close();
    this.modal()?.close();
    this.store.save(
      ({ staff }) => ({ staff: staff.filter((p) => p.id !== person.id) }),
      () => this.notices.done(`${person.name} ya no está en el personal.`),
    );
  }

  protected options(person: AppointmentStaff, index: number): MenuItem[] {
    return cardMenu({
      index,
      count: this.people().length,
      edit: () => this.edit(person),
      extra: [{ label: 'Horario', icon: 'clock', command: () => this.edit(person, true) }],
      move: (to) =>
        this.store.save(({ staff }) => {
          const from = staff.findIndex((p) => p.id === person.id);
          return { staff: moveItem(staff, from, to) };
        }),
      remove: () => this.removing.set(person),
    });
  }
}
