import { offerFieldClear } from './field-clear';

describe('offerFieldClear', () => {
  let stop: () => void;
  const cross = () => document.querySelector<HTMLButtonElement>('.field-clear');
  const field = (id: string) => document.getElementById(id) as HTMLInputElement;
  const write = (input: HTMLInputElement, text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  beforeEach(() => {
    document.body.innerHTML = `
      <label class="field"><span>Nombre</span><input id="name" class="input" /></label>
      <label class="field"><span>Email</span><input id="email" type="email" class="input" value="a@b.es" /></label>
      <label class="field"><span>Código</span><input id="code" class="input" value="X" readonly /></label>
      <label class="search"><input id="search" type="search" class="input" value="café" /></label>`;
    stop = offerFieldClear(document);
  });

  afterEach(() => {
    stop();
    document.body.innerHTML = '';
  });

  it('shows the cross while the field with the focus holds something', () => {
    field('name').focus();
    expect(cross()).toBeNull();
    write(field('name'), 'Ana');
    expect(cross()?.previousElementSibling).toBe(field('name'));
    write(field('name'), '');
    expect(cross()).toBeNull();

    // It goes with the focus to the next field, and away with it.
    field('email').focus();
    expect(cross()?.previousElementSibling).toBe(field('email'));
    field('email').blur();
    expect(cross()).toBeNull();
  });

  it('empties the field, tells its form and leaves the focus in it', () => {
    const input = field('email');
    const heard: string[] = [];
    input.addEventListener('input', () => heard.push(input.value));
    input.focus();
    cross()!.click();
    expect(input.value).toBe('');
    expect(heard).toEqual(['']);
    expect(document.activeElement).toBe(input);
    expect(cross()).toBeNull();
  });

  it('leaves alone what cannot be written and the search boxes, which bring their own', () => {
    field('code').focus();
    expect(cross()).toBeNull();
    field('search').focus();
    expect(cross()).toBeNull();
  });

  it('is neither a stop of the keyboard nor part of the name of the field', () => {
    field('email').focus();
    expect(cross()?.tabIndex).toBe(-1);
    expect(cross()?.getAttribute('aria-hidden')).toBe('true');
  });
});
