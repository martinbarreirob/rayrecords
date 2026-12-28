import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DEFAULT_APPOINTMENT_SETTINGS,
  type AppointmentService,
  type AppointmentSettings,
} from '@rayrecords/shared';
import { of } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { signIn } from '../../core/auth/sign-in.testing';
import { ServicesPage } from './services-page';

const cut: AppointmentService = {
  id: 'corte',
  name: 'Corte',
  minutes: 30,
  priceCents: 1500,
  fromPrice: false,
  online: true,
  color: 'blue',
  productId: 'a'.repeat(24),
};

describe('ServicesPage', () => {
  it('unties a service from its product of the till', async () => {
    const settings = {
      ...DEFAULT_APPOINTMENT_SETTINGS,
      services: [cut],
      scheduled: true,
      version: 1,
    };
    const saveAppointmentSettings = vi.fn((change: Partial<AppointmentSettings>) =>
      of({ ...settings, ...change, version: 2 }),
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ApiClient,
          useValue: {
            appointmentSettings: () => of(settings),
            products: () => of([{ id: cut.productId, name: 'Corte de pelo', noStock: true }]),
            saveAppointmentSettings,
          },
        },
      ],
    });
    signIn();
    const fixture = TestBed.createComponent(ServicesPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLElement>('[data-service="corte"] .open')!.click();
    await fixture.whenStable();

    const product = root.querySelector<HTMLSelectElement>('select[id$="-product"]')!;
    expect(product.value).toBe(cut.productId);
    product.value = '';
    product.dispatchEvent(new Event('change'));
    root.querySelector('app-service-form form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    const { productId: _, ...untied } = cut;
    expect(saveAppointmentSettings.mock.calls[0]![0].services).toEqual([untied]);
    fixture.destroy();
  });
});
