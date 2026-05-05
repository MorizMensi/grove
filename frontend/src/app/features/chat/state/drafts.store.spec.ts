import { TestBed } from '@angular/core/testing';

import type { PromptSpec } from '@shared/types/chat';

import { DraftsStore } from './drafts.store';

const STORAGE_KEY = 'grove.chat.drafts.v1';

function freshStore(): DraftsStore {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [DraftsStore] });
  return TestBed.inject(DraftsStore);
}

const sample: PromptSpec = {
  role: 'plan',
  mode: 'plan',
  allowedTools: ['Read', 'Grep'],
  cwd: '~/p/a',
  blocks: [
    {
      instanceId: 'b1',
      sourceId: null,
      category: null,
      label: null,
      body: 'free-form thought',
    },
  ],
};

describe('DraftsStore', () => {
  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  it('starts empty', () => {
    const store = freshStore();
    expect(store.get('~/p/a')).toBeUndefined();
    expect(Object.keys(store.drafts()).length).toBe(0);
  });

  it('persists per-cwd drafts and reloads them', () => {
    const store = freshStore();
    store.set('~/p/a', sample);
    expect(store.get('~/p/a')).toEqual(sample);

    const reloaded = freshStore();
    expect(reloaded.get('~/p/a')).toEqual(sample);
  });

  it('keeps separate drafts per cwd', () => {
    const store = freshStore();
    const other: PromptSpec = { ...sample, role: 'free-form', cwd: '~/p/b' };
    store.set('~/p/a', sample);
    store.set('~/p/b', other);
    expect(store.get('~/p/a')!.role).toBe('plan');
    expect(store.get('~/p/b')!.role).toBe('free-form');
  });

  it('clear drops only the requested cwd', () => {
    const store = freshStore();
    const other: PromptSpec = { ...sample, role: 'free-form', cwd: '~/p/b' };
    store.set('~/p/a', sample);
    store.set('~/p/b', other);
    store.clear('~/p/a');
    expect(store.get('~/p/a')).toBeUndefined();
    expect(store.get('~/p/b')).toEqual(other);
  });

  it('clearAll empties the store and persists the empty map', () => {
    const store = freshStore();
    store.set('~/p/a', sample);
    store.clearAll();
    expect(Object.keys(store.drafts()).length).toBe(0);
    const reloaded = freshStore();
    expect(reloaded.get('~/p/a')).toBeUndefined();
  });

  it('drops malformed entries on hydrate', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        '~/good': { role: 'plan', blocks: [] },
        '~/bad': { role: 'plan' /* missing blocks */ },
      }),
    );
    const store = freshStore();
    expect(store.get('~/good')).toBeDefined();
    expect(store.get('~/bad')).toBeUndefined();
  });
});
