/** The fields that can be emptied at once: one line of text, alone in its box. */
const FIELD = '.field > input.input';
const TYPED = new Set(['text', 'email', 'tel', 'url', 'number', 'password']);

/**
 * Puts the cross that empties a field at the end of the one being written, while it holds
 * something, as iOS does. It is one button for the whole app, drawn next to the field with the
 * focus, so no screen has to add it. It is out of the keyboard and of screen readers: there,
 * selecting and deleting does the same. Returns how to stop.
 */
export function offerFieldClear(document: Document): () => void {
  let field: HTMLInputElement | null = null;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'field-clear';
  button.tabIndex = -1;
  button.title = 'Borrar';
  button.setAttribute('aria-hidden', 'true');

  const draw = (): void => {
    if (!field?.isConnected || !field.value) button.remove();
    else if (button.previousSibling !== field) field.after(button);
  };
  const enter = (event: Event): void => {
    const target = event.target;
    const fits =
      target instanceof HTMLInputElement &&
      target.matches(FIELD) &&
      TYPED.has(target.type) &&
      !target.readOnly;
    field = fits ? target : null;
    draw();
  };
  const leave = (): void => {
    field = null;
    draw();
  };
  const typed = (event: Event): void => {
    if (event.target === field) draw();
  };
  // The field keeps the focus, and a phone its keyboard.
  const keepFocus = (event: Event): void => event.preventDefault();
  const clear = (event: Event): void => {
    event.preventDefault();
    if (!field) return;
    field.value = '';
    // The form only learns the value from an input event.
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
  };

  button.addEventListener('mousedown', keepFocus);
  button.addEventListener('click', clear);
  document.addEventListener('focusin', enter);
  document.addEventListener('focusout', leave);
  document.addEventListener('input', typed);
  return () => {
    button.remove();
    document.removeEventListener('focusin', enter);
    document.removeEventListener('focusout', leave);
    document.removeEventListener('input', typed);
  };
}
