import { Injectable, computed, inject, signal } from '@angular/core';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  TEAM_SECTION,
  setDays,
  type Appointment,
  type AppointmentSettings,
  type AppointmentSettingsState,
  type AppointmentStaff,
  type CloseDays,
} from '@rayrecords/shared';
import {
  EMPTY,
  Subject,
  catchError,
  concatMap,
  defer,
  map,
  tap,
  throwError,
  type Observable,
} from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorSummary } from '../../core/api/errors';
import { AuthStore } from '../../core/auth/auth.store';

/**
 * What to change, worked out from the settings there are. They may be newer than the ones on
 * screen (another device), so it touches only what the user did and keeps the rest.
 */
export type SettingsChange = (settings: AppointmentSettings) => Partial<AppointmentSettings>;

/** How many times a change starts again from newer settings before giving up. */
const TRIES = 3;

/**
 * The settings of the appointments, for the screen that provides it. A change shows at once and is
 * saved behind it, one after another, always over the last ones of the API; a refused one is undone.
 */
@Injectable()
export class AppointmentSettingsStore {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);

  readonly value = signal<AppointmentSettingsState>({
    ...DEFAULT_APPOINTMENT_SETTINGS,
    scheduled: true,
    version: 0,
  });
  /** As the API has them. */
  private saved = this.value();
  readonly loaded = signal(false);
  readonly error = signal('');
  private readonly waiting = signal(0);
  readonly saving = computed(() => this.waiting() > 0);

  /**
   * Who gives the appointments: the people of a team, or nobody in particular while the agenda is
   * of one person (the account has no «Personal», or no one is in it yet).
   */
  readonly people = computed<readonly AppointmentStaff[]>(() =>
    this.auth.can(TEAM_SECTION) ? this.value().staff : [],
  );
  readonly team = computed(() => this.people().length > 0);

  /**
   * The colour of an appointment is the one of its service, or in a team that of whoever gives it.
   * What is no longer there has none.
   */
  private readonly colors = computed(
    () =>
      new Map((this.team() ? this.people() : this.value().services).map((x) => [x.id, x.color])),
  );

  /** The minutes of the shortest service: where not even that fits there is no room. */
  readonly least = computed(() => {
    const minutes = this.value().services.map((s) => s.minutes);
    return minutes.length > 0 ? Math.min(...minutes) : 15;
  });

  private readonly queue = new Subject<Observable<unknown>>();

  constructor() {
    this.api.appointmentSettings().subscribe({
      next: (settings) => {
        this.take(settings);
        this.loaded.set(true);
      },
      error: (error: unknown) =>
        this.error.set(apiErrorSummary(error, 'No se han podido cargar los ajustes')),
    });
    // Not ended with the screen: leaving it must not cancel what is being saved.
    this.queue.pipe(concatMap((request) => request)).subscribe();
  }

  colorOf(item: Pick<Appointment, 'serviceId' | 'staffId'>): string {
    return this.colors().get((this.team() ? item.staffId : item.serviceId) ?? '') ?? 'grey';
  }

  personOf(id: string | undefined): AppointmentStaff | undefined {
    return this.people().find((person) => person.id === id);
  }

  /** Who gives an appointment, as they are called now or were when it was given. */
  nameOf(item: Pick<Appointment, 'staffId' | 'staffName'>): string | undefined {
    return this.personOf(item.staffId)?.name ?? item.staffName;
  }

  /** Reads them again, for a screen that stays open; what is being saved comes first. */
  refresh(): void {
    if (!this.loaded() || this.saving()) return;
    this.api.appointmentSettings().subscribe({
      next: (settings) => !this.saving() && this.take(settings),
      // The screen goes on with the ones it has.
      error: () => undefined,
    });
  }

  /** `done` runs once it is saved, not when it is refused. */
  save(change: SettingsChange, done?: () => void): void {
    this.enqueue(change, () => this.send(change), done);
  }

  /** Closes days; `done` gets the appointments cancelled with them. */
  closeDays(days: CloseDays, done: (cancelled: readonly Appointment[]) => void): void {
    let cancelled: readonly Appointment[] = [];
    this.enqueue(
      ({ exceptions }) => ({ exceptions: setDays(exceptions, days) }),
      () =>
        this.api.closeDays(days).pipe(
          tap((result) => (cancelled = result.cancelled)),
          map((result) => result.settings),
        ),
      () => done(cancelled),
    );
  }

  private send(change: SettingsChange, tries = TRIES): Observable<AppointmentSettingsState> {
    return this.api.saveAppointmentSettings(change(this.saved), this.saved.version).pipe(
      catchError((error: unknown) => {
        if (tries === 1 || apiErrorCode(error) !== 'settings_changed') {
          return throwError(() => error);
        }
        return this.api.appointmentSettings().pipe(
          tap((settings) => (this.saved = settings)),
          concatMap(() => this.send(change, tries - 1)),
        );
      }),
    );
  }

  private enqueue(
    change: SettingsChange,
    request: () => Observable<AppointmentSettingsState>,
    done?: () => void,
  ): void {
    // Nothing may be saved over settings that could not be read.
    if (!this.loaded()) return;
    this.error.set('');
    this.waiting.update((n) => n + 1);
    this.value.update((v) => {
      const parts = change(v);
      return { ...v, ...parts, scheduled: v.scheduled || !!parts.week };
    });
    this.queue.next(
      defer(request).pipe(
        tap((settings) => {
          this.saved = settings;
          this.settle();
          done?.();
        }),
        catchError((error: unknown) => {
          this.settle(true);
          this.error.set(apiErrorSummary(error, 'No se ha podido guardar el cambio'));
          return EMPTY;
        }),
      ),
    );
  }

  /** What the API answered is what there is, unless a later change is still on its way. */
  private settle(refused = false): void {
    this.waiting.update((n) => n - 1);
    if (refused || this.waiting() === 0) this.value.set(this.saved);
  }

  /** An answer asked for before the last save brings older ones: they are not taken. */
  private take(settings: AppointmentSettingsState): void {
    if (this.loaded() && settings.version <= this.saved.version) return;
    this.saved = settings;
    this.value.set(settings);
  }
}
