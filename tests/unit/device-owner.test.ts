// I brani offline di «La tua musica» appartengono all'account che usa il dispositivo.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tracks: [] as { id: string; addedAt: number }[],
  clearAll: vi.fn(),
  removeTrack: vi.fn(),
  notify: vi.fn(),
  forgetCopies: vi.fn(),
}));

vi.mock('@/lib/local-music/store', () => ({
  isLocalMusicSupported: () => true,
  listTracks: async () => mocks.tracks.map((track) => ({ ...track })),
  clearAll: async () => {
    mocks.clearAll();
    mocks.tracks = [];
  },
  removeTrack: async (id: string) => {
    mocks.removeTrack(id);
    mocks.tracks = mocks.tracks.filter((track) => track.id !== id);
  },
}));
vi.mock('@/components/custom/music/offline-download', () => ({
  notifyLocalMusicChanged: mocks.notify,
}));
vi.mock('@/components/custom/music/featured-offline-copies', () => ({
  FEATURED_OFFLINE_COPIES_KEY: 'solco:featured-offline-copies:v1',
  FEATURED_OFFLINE_DISK_LOOK_KEY: 'solco:featured-offline-disk-look:v1',
  forgetFeaturedCopies: mocks.forgetCopies,
}));
vi.mock('@/lib/auth-client', () => ({ useSession: () => ({ data: null, isPending: true }) }));

import {
  claimDevice,
  DEVICE_OWNER_KEY,
  forgetDeviceLibrary,
  readDeviceOwner,
  resetDeviceClaimForTests,
} from '@/lib/local-music/device-owner';

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  mocks.tracks = [];
  mocks.clearAll.mockReset();
  mocks.removeTrack.mockReset();
  mocks.notify.mockReset();
  mocks.forgetCopies.mockReset();
  resetDeviceClaimForTests();
});

describe('proprietario del dispositivo per i brani offline', () => {
  it('un account diverso non trova i brani offline né lo stato locale del precedente', async () => {
    window.localStorage.setItem(DEVICE_OWNER_KEY, 'user-a');
    window.localStorage.setItem('solco:featured-offline-copies:v1', '[]');
    window.localStorage.setItem('solco.flashcards.v1.history', '{}');
    window.localStorage.setItem('solco:autoplay', '1');
    window.sessionStorage.setItem('solco.crea-playlist.bozza.v1', '{"prompt":"di A"}');
    mocks.tracks = [{ id: 't1', addedAt: Date.now() - DAY }];

    await claimDevice({ id: 'user-b', createdAt: new Date() });

    expect(mocks.clearAll).toHaveBeenCalledTimes(1);
    expect(mocks.tracks).toEqual([]);
    expect(readDeviceOwner()).toBe('user-b');
    expect(window.localStorage.getItem('solco:featured-offline-copies:v1')).toBeNull();
    expect(window.localStorage.getItem('solco.flashcards.v1.history')).toBeNull();
    expect(window.sessionStorage.getItem('solco.crea-playlist.bozza.v1')).toBeNull();
    // Le preferenze del dispositivo restano.
    expect(window.localStorage.getItem('solco:autoplay')).toBe('1');
    expect(mocks.notify).toHaveBeenCalled();
  });

  it('lo stesso account ritrova i suoi brani', async () => {
    window.localStorage.setItem(DEVICE_OWNER_KEY, 'user-a');
    mocks.tracks = [{ id: 't1', addedAt: Date.now() - DAY }];
    await claimDevice({ id: 'user-a', createdAt: new Date(Date.now() - 30 * DAY) });
    expect(mocks.clearAll).not.toHaveBeenCalled();
    expect(mocks.tracks).toHaveLength(1);
  });

  it('dispositivo senza proprietario: un account nuovo non eredita i brani di prima', async () => {
    mocks.tracks = [
      { id: 'old-1', addedAt: Date.now() - 10 * DAY },
      { id: 'old-2', addedAt: Date.now() - 5 * DAY },
    ];
    await claimDevice({ id: 'new-user', createdAt: new Date(Date.now() - 60_000) });
    expect(mocks.tracks).toEqual([]);
    expect(readDeviceOwner()).toBe('new-user');
  });

  it('dispositivo senza proprietario: un account esistente tiene i brani aggiunti dopo la sua creazione', async () => {
    mocks.tracks = [
      { id: 'before', addedAt: Date.now() - 100 * DAY },
      { id: 'mine', addedAt: Date.now() - DAY },
    ];
    await claimDevice({ id: 'old-user', createdAt: new Date(Date.now() - 30 * DAY).toISOString() });
    expect(mocks.tracks.map((track) => track.id)).toEqual(['mine']);
    expect(mocks.removeTrack).toHaveBeenCalledWith('before');
    expect(mocks.forgetCopies).toHaveBeenCalledWith(['before']);
    expect(mocks.clearAll).not.toHaveBeenCalled();
  });

  it('eliminando l’account si cancellano i brani offline e il proprietario', async () => {
    window.localStorage.setItem(DEVICE_OWNER_KEY, 'user-a');
    mocks.tracks = [{ id: 't1', addedAt: Date.now() }];
    await forgetDeviceLibrary();
    expect(mocks.tracks).toEqual([]);
    expect(readDeviceOwner()).toBeNull();
  });
});
