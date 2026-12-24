import { beforeEach, describe, expect, it, vi } from 'vitest';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('./api', () => ({ apiRequest: request }));
import { locationService } from './locationService';

beforeEach(() => {
  locationService.clearCache();
  request.mockReset();
});

describe('geography requests', () => {
  it('requests each level using its parent ID', async () => {
    request.mockResolvedValue([{ id: 'id', name_en: 'Name' }]);
    await locationService.getRegions();
    await locationService.getZones('r');
    await locationService.getWoredas('z');
    await locationService.getKebeles('w');
    for (const [index, params] of [
      { level: 'regions', parent_id: undefined }, { level: 'zones', parent_id: 'r' },
      { level: 'woredas', parent_id: 'z' }, { level: 'kebeles', parent_id: 'w' },
    ].entries()) {
      expect(request).toHaveBeenNthCalledWith(index + 1, '/api/auth/geography', expect.objectContaining({ params }));
    }
  });

  it('rejects malformed responses and allows retry after failure', async () => {
    request.mockResolvedValueOnce({ message: 'Unexpected response' });
    await expect(locationService.getRegions()).rejects.toThrow('unexpected response');
    request.mockResolvedValueOnce([{ id: 'r', name_en: 'Amhara' }]);
    await expect(locationService.getRegions()).resolves.toEqual([{ id: 'r', value: 'Amhara', label: 'Amhara' }]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('preserves a genuine empty result', async () => {
    request.mockResolvedValue([]);
    await expect(locationService.getRegions()).resolves.toEqual([]);
  });
});
