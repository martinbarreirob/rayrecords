import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { expandSections, type User } from '@rayrecords/shared';
import { of, throwError, type Observable } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { DemoBar } from '../../core/auth/demo-bar';
import { PageReload } from '../../core/auth/page-reload';
import { DemoPage } from './demo-page';

const ANA: User = {
  id: '1'.repeat(24),
  username: 'ana',
  displayName: 'Ana García',
  theme: 'light',
  contrast: false,
  role: 'user',
  services: ['personal'],
  sections: expandSections(['personal']),
  mustChangePassword: false,
};
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const visitor = (minutes = 20): User => ({
  ...ANA,
  id: '2'.repeat(24),
  username: 'demo-citas',
  displayName: undefined,
  demoEndsAt: inMinutes(minutes),
});
const gone = (status: number, code = '') =>
  throwError(() => new HttpErrorResponse({ status, error: { error: { code, message: 'x' } } }));

function setup(me: () => Observable<User>, open: () => Observable<User> = () => of(visitor())) {
  const reload = { go: vi.fn() };
  const api = { me: vi.fn(me), openDemoLink: vi.fn(open), logout: vi.fn(() => of(undefined)) };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ApiClient, useValue: api },
      { provide: PageReload, useValue: reload },
    ],
  });
  return { api, reload, auth: TestBed.inject(AuthStore) };
}

describe('DemoPage', () => {
  function render(token?: string) {
    const fixture = TestBed.createComponent(DemoPage);
    fixture.componentRef.setInput('token', token);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('enters by itself with the link', () => {
    const { api, reload } = setup(() => gone(401));
    render('raw');
    expect(api.openDemoLink).toHaveBeenCalledWith('raw');
    expect(reload.go).toHaveBeenCalledWith('/');
  });

  it('asks somebody with an account open first', () => {
    const { api, reload } = setup(() => of(ANA));
    const { fixture, el } = render('raw');
    expect(api.openDemoLink).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Ana García');
    el.querySelector<HTMLButtonElement>('.btn.primary')!.click();
    fixture.detectChanges();
    expect(reload.go).toHaveBeenCalledWith('/');
  });

  it('goes from one demo to another without asking', () => {
    const { api } = setup(() => of(visitor()));
    render('raw');
    expect(api.openDemoLink).toHaveBeenCalled();
  });

  it('says when the link no longer works, and when it could not try', () => {
    const { api } = setup(
      () => gone(401),
      () => gone(410, 'demo_ended'),
    );
    expect(render('raw').el.querySelector('h1')?.textContent).toContain('ya no sirve');
    api.openDemoLink.mockImplementation(() => gone(0));
    expect(render('raw').el.textContent).toContain('Reintentar');
  });

  it('without a link, says that the demo is over', () => {
    const { api } = setup(() => gone(401));
    expect(render().el.querySelector('h1')?.textContent).toContain('ha terminado');
    expect(api.openDemoLink).not.toHaveBeenCalled();
  });
});

describe('DemoBar', () => {
  afterEach(() => vi.useRealTimers());

  it('counts the minutes, and when they are over the server has the last word', () => {
    vi.useFakeTimers();
    const { api, auth, reload } = setup(() => of(visitor(2)));
    auth.user.set(visitor(2));
    const fixture = TestBed.createComponent(DemoBar);
    const el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    expect(el.textContent).toContain('Quedan 2 minutos');
    vi.advanceTimersByTime(70_000);
    fixture.detectChanges();
    expect(el.textContent).toContain('Queda 1 minuto');
    expect(api.me).not.toHaveBeenCalled();
    // The clock of this device was ahead: still in.
    vi.advanceTimersByTime(60_000);
    expect(api.me).toHaveBeenCalled();
    expect(reload.go).not.toHaveBeenCalled();
    auth.user.set({ ...visitor(), demoEndsAt: inMinutes(-1) });
    api.me.mockImplementation(() => gone(401));
    vi.advanceTimersByTime(10_000);
    expect(reload.go).toHaveBeenCalledWith('/demostracion');
    fixture.destroy();
  });

  it('leaves to the page that says goodbye, not to the login', () => {
    const { auth, reload } = setup(() => of(visitor()));
    auth.user.set(visitor());
    const fixture = TestBed.createComponent(DemoBar);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button').click();
    expect(reload.go).toHaveBeenCalledWith('/demostracion');
    fixture.destroy();
  });
});
