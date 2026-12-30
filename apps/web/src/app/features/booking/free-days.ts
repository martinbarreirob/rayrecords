import { Injectable, computed, inject, signal } from '@angular/core';
import type { FreeDay, PublicBookingPage } from '@rayrecords/shared';
import { map, shareReplay, tap, type Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { askedDays } from './booking-logic';

/** Days asked for at once, with the ones that have room. */
export interface Stretch {
  from: string;
  to: string;
  days: readonly FreeDay[];
}

type Asked = Map<string, Observable<Stretch>>;

/**
 * The free times of the services of a page. They are asked for in stretches as long as the API gives,
 * each of them once: going back to a service, or to other days, shows what was read.
 */
@Injectable()
export class FreeDays {
  private readonly api = inject(ApiClient);
  private readonly services = new Map<string, Asked>();
  private service = '';
  private asked: Asked = new Map();

  /** Those of the service before stay until the first ones of the new one arrive. */
  private readonly read = signal<{ of?: Asked; stretches: readonly Stretch[] }>({ stretches: [] });
  /** The days with room read so far. */
  readonly days = computed(
    () => new Map(this.read().stretches.flatMap((s) => s.days.map((day) => [day.date, day]))),
  );

  use(service: string): void {
    this.service = service;
    this.asked = this.services.get(service) ?? new Map();
    this.services.set(service, this.asked);
  }

  /** The times there were may be taken: whatever is needed is asked for again. */
  forget(): void {
    this.services.clear();
    this.use(this.service);
  }

  /** Whether it is known if there is room on `date`. */
  has(date: string): boolean {
    return this.read().stretches.some((s) => s.from <= date && date <= s.to);
  }

  /** The stretch `date` is in, which joins `days`. */
  load(date: string, page: PublicBookingPage): Observable<Stretch> {
    const range = askedDays(date, page.from, page.to);
    const { asked, service: serviceId } = this;
    let request = asked.get(range.from);
    if (!request) {
      request = this.api.freeTimes(page.slug, { serviceId, ...range }).pipe(
        map((days) => ({ ...range, days })),
        tap({ error: () => asked.delete(range.from) }),
        shareReplay(1),
      );
      asked.set(range.from, request);
    }
    return request.pipe(
      tap({ next: (stretch) => this.join(asked, stretch), error: () => this.join(asked) }),
    );
  }

  private join(of: Asked, stretch?: Stretch): void {
    this.read.update((read) => {
      const stretches = read.of === of ? read.stretches : [];
      if (!stretch) return { of, stretches };
      return stretches.includes(stretch) ? read : { of, stretches: [...stretches, stretch] };
    });
  }
}
