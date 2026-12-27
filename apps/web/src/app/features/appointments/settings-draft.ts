import { Injectable, computed, inject, signal } from '@angular/core';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  scheduleProblems,
  type AppointmentSettings,
} from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorSummary } from '../../core/api/errors';
import { NoticeService } from '../../core/ui/notice.service';

/**
 * The settings being edited by «Servicios» or «Horario»: read when the screen opens, changed here
 * and saved whole with «Guardar». Each screen provides its own.
 */
@Injectable()
export class SettingsDraft {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);

  private readonly saved = signal<AppointmentSettings>(DEFAULT_APPOINTMENT_SETTINGS);
  readonly value = signal<AppointmentSettings>(DEFAULT_APPOINTMENT_SETTINGS);
  readonly loading = signal(true);
  readonly saving = signal(false);
  /** Nothing may be saved over settings that could not be read. */
  readonly failed = signal(false);
  readonly error = signal('');

  readonly dirty = computed(() => JSON.stringify(this.value()) !== JSON.stringify(this.saved()));
  readonly problems = computed(() => scheduleProblems(this.value()));

  constructor() {
    this.api.appointmentSettings().subscribe({
      next: (settings) => {
        this.saved.set(settings);
        this.value.set(settings);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.failed.set(true);
        this.loading.set(false);
        this.error.set(apiErrorSummary(error, 'No se han podido cargar los ajustes'));
      },
    });
  }

  patch(patch: Partial<AppointmentSettings>): void {
    this.value.update((v) => ({ ...v, ...patch }));
  }

  problemAt(path: string): string {
    return this.problems().find((p) => p.path === path)?.message ?? '';
  }

  discard(): void {
    this.value.set(this.saved());
    this.error.set('');
  }

  save(): void {
    if (this.saving() || this.failed() || !this.dirty() || this.problems().length > 0) return;
    this.saving.set(true);
    this.error.set('');
    this.api.saveAppointmentSettings(this.value()).subscribe({
      next: (settings) => {
        this.saving.set(false);
        this.saved.set(settings);
        this.value.set(settings);
        this.notices.done('Cambios guardados.');
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(apiErrorSummary(error, 'No se han podido guardar los cambios'));
      },
    });
  }
}
