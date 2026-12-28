import type { Confirmation } from 'primeng/api';

/** A question before something happens: «Cancelar», in grey, leaves everything as it was. */
export function question(ask: Confirmation): Confirmation {
  return {
    rejectLabel: 'Cancelar',
    rejectButtonProps: { severity: 'secondary', outlined: true },
    ...ask,
  };
}

/** The same before deleting, voiding or turning something off: what goes ahead is in red. */
export function dangerQuestion(ask: Confirmation): Confirmation {
  return question({ acceptButtonProps: { severity: 'danger' }, ...ask });
}
