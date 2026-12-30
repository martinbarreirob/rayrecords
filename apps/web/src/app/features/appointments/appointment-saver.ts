import { inject, signal } from '@angular/core';
import {
  APPOINTMENT_STATUS_LABELS,
  type Appointment,
  type AppointmentStatus,
} from '@rayrecords/shared';
import type { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { NoticeService } from '../../core/ui/notice.service';

/** Saves something of the agenda from a form and says how it went. */
export function injectAppointmentSaver<Day extends string | null>(options: {
  /** It is saved: the day to show, or `null` to stay where the agenda is. */
  saved: (day: Day) => void;
  /** Whether what is being saved can go over another appointment. */
  canForce?: () => boolean;
  failed?: () => void;
}) {
  const { saved, canForce = () => true, failed } = options;
  const api = inject(ApiClient);
  const notices = inject(NoticeService);
  const saving = signal(false);
  const error = signal('');
  /** The API found another appointment there: the next save goes over it. */
  const clash = signal(false);

  const run = <T>(
    request: Observable<T>,
    done: string,
    day: Day,
    /** What to do with what the API answers. */
    then?: (value: T) => void,
  ) => {
    saving.set(true);
    error.set('');
    request.subscribe({
      next: (value) => {
        saving.set(false);
        notices.done(done);
        then?.(value);
        saved(day);
      },
      error: (cause: unknown) => {
        saving.set(false);
        error.set(apiErrorMessage(cause));
        clash.set(apiErrorCode(cause) === 'slot_busy' && canForce());
        failed?.();
      },
    });
  };
  return {
    saving,
    error,
    clash,
    run,
    setStatus: (item: Appointment, status: AppointmentStatus, day: Day) =>
      run(
        api.setAppointmentStatus(item.id, status),
        `Cita de ${item.name}: ${APPOINTMENT_STATUS_LABELS[status].toLowerCase()}.`,
        day,
      ),
  };
}
