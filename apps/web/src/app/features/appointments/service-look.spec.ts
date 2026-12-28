import { newServiceId, nextColor, serviceIcon } from './service-look';

describe('how a service looks', () => {
  it('takes its icon from the name, most precise word first', () => {
    expect(serviceIcon('Corte infantil')).toBe('mood-kid');
    expect(serviceIcon('Corte y barba')).toBe('scissors');
    expect(serviceIcon('Arreglo de barba')).toBe('razor-electric');
    expect(serviceIcon('Depilación')).toBeNull();
  });

  it('a new one gets the colour least used and an id of its own', () => {
    expect(nextColor([])).toBe('blue');
    expect(nextColor([{ color: 'blue' }, { color: 'teal' }])).toBe('violet');
    expect(newServiceId('Corte', [{ id: 'corte' }, { id: 'corte-2' }])).toBe('corte-3');
  });
});
