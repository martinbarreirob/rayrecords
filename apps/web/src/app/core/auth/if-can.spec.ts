import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthStore } from './auth.store';
import { IfCan } from './if-can';
import { signIn } from './sign-in.testing';
import { ApiClient } from '../api/api-client';

@Component({
  imports: [IfCan],
  template: `<a *appIfCan="'/gestion/stock'">Ver stock</a>`,
})
class Host {}

describe('IfCan', () => {
  it('draws its element only while the user has the section', () => {
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: {} }] });
    signIn({ sections: ['management.sales'] });
    const fixture = TestBed.createComponent(Host);
    const link = () => (fixture.nativeElement as HTMLElement).querySelector('a');
    fixture.detectChanges();
    expect(link()).toBeNull();

    signIn({ sections: ['management.stock'] });
    fixture.detectChanges();
    expect(link()?.textContent).toBe('Ver stock');

    TestBed.inject(AuthStore).user.set(null);
    fixture.detectChanges();
    expect(link()).toBeNull();
  });

  it('gives an address only to who may open it', () => {
    TestBed.configureTestingModule({ providers: [{ provide: ApiClient, useValue: {} }] });
    signIn({ sections: ['management.stock'] });
    const auth = TestBed.inject(AuthStore);
    expect(auth.link('/gestion/stock')).toBe('/gestion/stock');
    expect(auth.link('/gestion/tickets')).toBeNull();
    expect(auth.can('management.tickets', 'management.stock')).toBe(true);
  });
});
