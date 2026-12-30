import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { unsavedChangesGuard } from './unsaved-changes.guard';

const run = (dirty: boolean, askToLeave: () => Promise<boolean>) =>
  unsavedChangesGuard(
    { hasUnsavedChanges: () => dirty, askToLeave },
    {} as ActivatedRouteSnapshot,
    {} as RouterStateSnapshot,
    {} as RouterStateSnapshot,
  );

describe('unsavedChangesGuard', () => {
  it('leaves freely without changes', () => {
    const ask = vi.fn();
    expect(run(false, ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks with changes, and the answer decides', async () => {
    expect(await run(true, () => Promise.resolve(false))).toBe(false);
    expect(await run(true, () => Promise.resolve(true))).toBe(true);
  });
});
