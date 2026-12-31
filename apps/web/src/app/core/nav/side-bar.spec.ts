import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SERVICE_IDS, type User, expandSections } from '@rayrecords/shared';
import { of } from 'rxjs';
import { ApiClient } from '../api/api-client';
import { AuthStore } from '../auth/auth.store';
import { PaletteService } from '../palette/palette.service';
import { PIN_KEY, SideBar } from './side-bar';

describe('SideBar', () => {
  const originalMatchMedia = window.matchMedia;

  /** Which kind of window it is: the media queries that contain one of `matching` hold. */
  function windowIs(...matching: string[]) {
    window.matchMedia = ((query: string) => ({
      matches: matching.some((part) => query.includes(part)),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  }

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: ApiClient, useValue: { updateMe: () => of({}) } },
      ],
    });
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  async function render(url = '/gestion/stock', overrides: Record<string, unknown> = {}) {
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'light',
      contrast: false,
      role: 'admin',
      services: [...SERVICE_IDS],
      sections: expandSections([...SERVICE_IDS]),
      mustChangePassword: false,
      ...overrides,
    } as User);
    const fixture = TestBed.createComponent(SideBar);
    fixture.componentRef.setInput('url', url);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    return fixture;
  }

  const find = <T extends HTMLElement>(fixture: ComponentFixture<SideBar>, selector: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(selector)!;
  const isOpen = (fixture: ComponentFixture<SideBar>) =>
    find(fixture, '.bar').classList.contains('open');
  const point = (fixture: ComponentFixture<SideBar>, type: string, init: PointerEventInit = {}) => {
    find(fixture, '.bar').dispatchEvent(
      new PointerEvent(type, { pointerType: 'mouse', buttons: 0, ...init }),
    );
    fixture.detectChanges();
  };
  const press = (fixture: ComponentFixture<SideBar>, target: HTMLElement) => {
    target.click();
    fixture.detectChanges();
  };
  const escape = (fixture: ComponentFixture<SideBar>) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
  };

  it('lists every screen of an admin, each area named once, at its first row', async () => {
    const fixture = await render();
    const groups = [...find(fixture, 'nav').querySelectorAll('[role="group"]')];

    expect(find(fixture, 'nav').querySelectorAll('a')).toHaveLength(22);
    for (const group of groups) {
      const names = group.querySelectorAll('.area');
      expect(names).toHaveLength(1);
      expect(names[0]?.textContent).toBe(group.getAttribute('aria-label'));
      expect(names[0]?.getAttribute('aria-hidden')).toBe('true');
      expect(group.querySelector('a')?.contains(names[0]!)).toBe(true);
    }
  });

  it('the rows are taller for whoever has few screens', async () => {
    const all = await render();
    expect(find(all, '.bar').classList.contains('few')).toBe(false);
    const some = await render('/notas', {
      role: 'user',
      sections: expandSections(['personal', 'management']),
    });
    expect(find(some, '.bar').classList.contains('few')).toBe(true);
  });

  it('marks the screen on view, sub-pages and query included, and none on the own account', async () => {
    const fixture = await render('/listas/compras?vista=tabla');
    const current = () =>
      [...find(fixture, 'nav').querySelectorAll('[aria-current="page"]')].map((a) =>
        a.getAttribute('href'),
      );
    expect(current()).toEqual(['/listas']);
    fixture.componentRef.setInput('url', '/cuenta');
    fixture.detectChanges();
    expect(current()).toEqual([]);
  });

  it('opens with the mouse on it, but not with a finger nor in the middle of a drag', async () => {
    const fixture = await render();
    expect(isOpen(fixture)).toBe(false);
    point(fixture, 'pointerenter');
    expect(isOpen(fixture)).toBe(true);
    point(fixture, 'pointerleave');
    expect(isOpen(fixture)).toBe(false);
    point(fixture, 'pointerenter', { pointerType: 'touch' });
    expect(isOpen(fixture)).toBe(false);
    point(fixture, 'pointerenter', { buttons: 1 });
    expect(isOpen(fixture)).toBe(false);
  });

  it('opens with the focus of the keyboard and closes when it leaves or with Escape', async () => {
    const fixture = await render();
    const [first, second] = find(fixture, 'nav').querySelectorAll<HTMLElement>('a');
    vi.spyOn(first!, 'matches').mockReturnValue(true);
    first!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    fixture.detectChanges();
    expect(isOpen(fixture)).toBe(true);

    first!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: second }));
    fixture.detectChanges();
    expect(isOpen(fixture)).toBe(true);
    first!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    fixture.detectChanges();
    expect(isOpen(fixture)).toBe(false);

    first!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    escape(fixture);
    expect(isOpen(fixture)).toBe(false);
  });

  it('the pin keeps it open, tells the shell and is remembered', async () => {
    const fixture = await render();
    const pin = find(fixture, '.pin');
    expect(pin.getAttribute('aria-label')).toBe('Fijar el menú');
    expect(pin.getAttribute('aria-pressed')).toBe('false');

    press(fixture, pin);
    expect(isOpen(fixture)).toBe(true);
    expect(pin.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.nativeElement.classList.contains('pinned')).toBe(true);
    expect(localStorage.getItem(PIN_KEY)).toBe('1');

    const again = await render();
    expect(isOpen(again)).toBe(true);
    // Nobody pressed it in this one: the page is in its place from the start.
    expect(again.nativeElement.classList.contains('sliding')).toBe(false);

    press(again, find(again, '.pin'));
    expect(isOpen(again)).toBe(false);
    expect(isOpen(await render())).toBe(false);
  });

  it('a window too narrow for both has no pin, and the remembered one waits', async () => {
    localStorage.setItem(PIN_KEY, '1');
    windowIs('width < 1024px');
    const fixture = await render();
    expect(find(fixture, '.pin')).toBeNull();
    expect(isOpen(fixture)).toBe(false);
  });

  it('the search opens the palette', async () => {
    const fixture = await render();
    press(fixture, find(fixture, '.palette-trigger'));
    expect(TestBed.inject(PaletteService).isOpen()).toBe(true);
  });

  it('stays open while the user menu is, and Escape closes the menu', async () => {
    const fixture = await render();
    press(fixture, find(fixture, '.user-button'));
    const menu = find(fixture, '.actions');
    expect(menu.classList.contains('open')).toBe(true);
    expect(isOpen(fixture)).toBe(true);

    find(fixture, '.account-link').focus();
    escape(fixture);
    expect(menu.classList.contains('open')).toBe(false);
    expect(document.activeElement).toBe(find(fixture, '.user-button'));
  });

  it('while a password change is pending there is only the logo and the user', async () => {
    const fixture = await render('/cuenta/contrasena', { mustChangePassword: true });
    expect(find(fixture, '.brand')).not.toBeNull();
    expect(find(fixture, '.user-button')).not.toBeNull();
    for (const gone of ['nav', '.palette-trigger', '.pin', '.account-link', '.inspect']) {
      expect(find(fixture, gone), gone).toBeNull();
    }
  });

  describe('on a touch screen', () => {
    beforeEach(() => windowIs('hover: none'));

    it('the logo opens and closes it, and a press outside closes it', async () => {
      const fixture = await render();
      const logo = find(fixture, 'button.brand');
      expect(logo.getAttribute('aria-expanded')).toBe('false');
      press(fixture, logo);
      expect(isOpen(fixture)).toBe(true);
      expect(logo.getAttribute('aria-expanded')).toBe('true');
      press(fixture, logo);
      expect(isOpen(fixture)).toBe(false);

      press(fixture, logo);
      press(fixture, document.body);
      expect(isOpen(fixture)).toBe(false);
    });

    it('choosing a screen closes it', async () => {
      const fixture = await render();
      press(fixture, find(fixture, 'button.brand'));
      press(fixture, find(fixture, 'nav a'));
      expect(isOpen(fixture)).toBe(false);
    });
  });

  describe('on a phone', () => {
    beforeEach(() => windowIs('width < 768px', 'width < 1024px', 'hover: none'));

    it('a slim bar names the screen, with the search and the user', async () => {
      const fixture = await render();
      const title = () => find(fixture, '.topbar .title').textContent;
      expect(title()).toBe('Stock');
      expect(find(fixture, '.topbar .palette-trigger')).not.toBeNull();
      expect(find(fixture, '.topbar .user-button')).not.toBeNull();
      // One user menu: the drawer does not repeat it.
      expect(fixture.nativeElement.querySelectorAll('.user-button')).toHaveLength(1);
      fixture.componentRef.setInput('url', '/cuenta');
      fixture.detectChanges();
      expect(title()).toBe('Mi cuenta');
    });

    it('its button opens the drawer, with the focus inside and the bar behind out of reach', async () => {
      const fixture = await render();
      const button = find(fixture, '.home');
      const bar = find(fixture, '.bar');
      expect(bar.hasAttribute('inert')).toBe(true);
      expect(bar.hasAttribute('aria-modal')).toBe(false);

      press(fixture, button);
      await fixture.whenStable();
      expect(fixture.componentInstance.drawer()).toBe(true);
      expect(bar.hasAttribute('inert')).toBe(false);
      expect(bar.getAttribute('aria-modal')).toBe('true');
      expect(find(fixture, '.topbar').hasAttribute('inert')).toBe(true);
      expect(document.activeElement?.getAttribute('href')).toBe('/gestion/stock');

      escape(fixture);
      await fixture.whenStable();
      expect(fixture.componentInstance.drawer()).toBe(false);
      expect(document.activeElement).toBe(button);
    });

    it('takes the whole screen: the cross or a screen closes it', async () => {
      const fixture = await render();
      for (const closer of ['.head > button', 'nav a']) {
        press(fixture, find(fixture, '.home'));
        expect(fixture.componentInstance.drawer()).toBe(true);
        press(fixture, find(fixture, closer));
        expect(fixture.componentInstance.drawer(), closer).toBe(false);
      }
    });

    it('while a password change is pending there is no menu to open', async () => {
      const fixture = await render('/cuenta/contrasena', { mustChangePassword: true });
      expect(find(fixture, 'a.home')).not.toBeNull();
      expect(find(fixture, 'button.home')).toBeNull();
      expect(find(fixture, '.topbar .palette-trigger')).toBeNull();
    });
  });
});
