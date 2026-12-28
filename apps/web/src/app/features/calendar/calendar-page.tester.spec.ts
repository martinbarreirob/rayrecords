import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DEFAULT_TIME_ZONE, todayIn, type CalendarEntry } from '@rayrecords/shared';
import { of } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { CalendarPage } from './calendar-page';

/*
 * The calendar on view while the user no longer has the personal service (an admin took it away
 * meanwhile): the screen must not ask the API for lists, which answers 403 service_forbidden and
 * makes the interceptor show «No tienes acceso a esta sección.» again and again.
 */
describe('CalendarPage without the personal service (tester)', () => {
  const today = todayIn(DEFAULT_TIME_ZONE);
  const event = {
    id: 'b'.repeat(24),
    title: 'Cena',
    dueDate: today,
    kind: 'event',
  } as CalendarEntry;

  async function setup() {
    const api = {
      lists: vi.fn(() => of([])),
      calendar: vi.fn(() => of([event])),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
    TestBed.inject(AuthStore).user.set({
      id: 'u'.repeat(24),
      username: 'cal',
      theme: 'system',
      contrast: false,
      role: 'user',
      services: ['management'],
      sections: ['management.stock'],
      mustChangePassword: false,
    });
    const fixture = TestBed.createComponent(CalendarPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, api };
  }

  it('does not request the lists', async () => {
    const { api } = await setup();
    expect(api.lists).not.toHaveBeenCalled();
  });

  it('names the «Eventos» list of an event without linking to /listas', async () => {
    const { fixture } = await setup();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('a.list-link')).toBeNull();
  });
});
