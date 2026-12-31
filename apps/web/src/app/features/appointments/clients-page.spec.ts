import { gone, modalSave } from '../../core/ui/modal.testing';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Appointment, AppointmentClient } from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { signIn } from '../../core/auth/sign-in.testing';
import { ClientsPage } from './clients-page';
import { filterClients, visitLabel } from './clients-logic';

const iria: AppointmentClient = {
  id: 'a'.repeat(24),
  name: 'Iria Castro',
  phone: '600 112 233',
  email: 'iria@example.com',
  note: 'Tinte 6.1',
  visits: 3,
  missed: 1,
  cancelled: 0,
  spentCents: 4500,
  lastVisit: '2026-12-10',
  next: null,
};
const uxia: AppointmentClient = {
  ...iria,
  id: 'b'.repeat(24),
  name: 'Uxía Souto',
  phone: '611000000',
  email: 'uxia@example.com',
  note: '',
};
const visit: Appointment = {
  id: iria.id,
  kind: 'appointment',
  staffId: 'main',
  date: '2026-12-10',
  time: '11:00',
  minutes: 30,
  serviceName: 'Corte',
  name: iria.name,
  status: 'done',
  source: 'online',
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
};

describe('clients logic', () => {
  it('finds a client by name, note or phone, however it is written', () => {
    const names = (query: string) => filterClients([iria, uxia], query).map((c) => c.name);
    expect(names('uxia s')).toEqual(['Uxía Souto']);
    expect(names('600112')).toEqual(['Iria Castro']);
    expect(names('6.1')).toEqual(['Iria Castro']);
    expect(names('')).toHaveLength(2);
  });

  it('says the year of a visit only when it is another one', () => {
    expect(visitLabel('2026-12-10', '2026-12-28')).toBe('10 dic');
    expect(visitLabel('2025-12-10', '2026-12-28')).toBe('10 dic 2025');
  });
});

describe('ClientsPage', () => {
  async function setup(api: object = {}) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ApiClient,
          useValue: {
            appointmentClients: () => of([iria, uxia]),
            appointmentClient: () => of([visit]),
            ...api,
          },
        },
      ],
    });
    signIn();
    const fixture = TestBed.createComponent(ClientsPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
    const open = async (name: string) => {
      [...root.querySelectorAll<HTMLElement>('tbody tr')]
        .find((row) => row.textContent?.includes(name))!
        .click();
      await fixture.whenStable();
    };
    return { fixture, root, button, open };
  }

  it('opens the record of a client with their appointments and keeps the note', async () => {
    const saveClientNote = vi.fn((_id: string, note: string) => of(note.trim()));
    const { fixture, root, button, open } = await setup({ saveClientNote });
    await open('Iria');
    const card = root.querySelector('app-client-card')!;
    expect(card.querySelector('.history')?.textContent).toContain('Corte');
    expect(button('Guardar').disabled).toBe(true);
    const note = card.querySelector<HTMLTextAreaElement>('#client-note')!;
    note.value = 'Tinte 7';
    note.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    button('Guardar').click();
    await fixture.whenStable();
    expect(saveClientNote).toHaveBeenCalledWith(iria.id, 'Tinte 7');
    expect(root.querySelector('table')?.textContent).toContain('Tinte 7');
    fixture.destroy();
  });

  it('shows the latest appointments and, when asked, all of them', async () => {
    const visits = Array.from({ length: 13 }, (_, i) => ({
      ...visit,
      id: `${i}`.padStart(24, '0'),
    }));
    const { fixture, root, button, open } = await setup({ appointmentClient: () => of(visits) });
    await open('Iria');
    expect(root.querySelectorAll('.history li')).toHaveLength(10);
    button('Ver todas (13)').click();
    await fixture.whenStable();
    expect(root.querySelectorAll('.history li')).toHaveLength(13);
    expect(button('Ver todas (13)')).toBeUndefined();
    fixture.destroy();
  });

  it('erases a client only when it is confirmed, and says why it cannot', async () => {
    const message = 'Tiene alguna cita por venir';
    const refused = new HttpErrorResponse({
      status: 409,
      error: { error: { code: 'x', message } },
    });
    const eraseClient = vi
      .fn()
      .mockReturnValueOnce(throwError(() => refused))
      .mockReturnValue(of(undefined));
    const { fixture, root, button, open } = await setup({ eraseClient });
    await open('Iria');
    const erase = async () => {
      button('Borrar sus datos').click();
      await fixture.whenStable();
      modalSave('¿Borrar').click();
      await fixture.whenStable();
    };
    await erase();
    await gone(fixture);
    expect(root.querySelector('app-client-card')?.textContent).toContain(message);
    await erase();
    await gone(fixture);
    expect(root.querySelector('table')?.textContent).not.toContain('Iria');
    fixture.destroy();
  });
});
