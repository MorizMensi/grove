import { TestBed } from '@angular/core/testing';

import { BUILTIN_BLOCKS } from './blocks.builtin';
import { BlocksStore } from './blocks.store';

const STORAGE_KEY = 'grove.chat.blocks.v1';

function freshStore(): BlocksStore {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [BlocksStore] });
  return TestBed.inject(BlocksStore);
}

describe('BlocksStore', () => {
  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  it('starts with built-ins only when localStorage is empty', () => {
    const store = freshStore();
    expect(store.userBlocks().length).toBe(0);
    expect(store.blocks().length).toBe(BUILTIN_BLOCKS.length);
    expect(store.blocks().every((b) => b.builtin)).toBeTrue();
  });

  it('persists user blocks and reloads them', () => {
    const store = freshStore();
    const added = store.add({
      category: 'behavior',
      label: 'be-explicit',
      body: 'Be explicit about side effects.',
    });
    expect(added.builtin).toBeFalse();
    expect(store.blocks().some((b) => b.id === added.id)).toBeTrue();

    const reloaded = freshStore();
    expect(reloaded.userBlocks().length).toBe(1);
    expect(reloaded.userBlocks()[0].label).toBe('be-explicit');
    expect(reloaded.blocks().length).toBe(BUILTIN_BLOCKS.length + 1);
  });

  it('updates and removes user blocks, ignores built-ins', () => {
    const store = freshStore();
    const added = store.add({
      category: 'style',
      label: 'spaces',
      body: 'two-space indent',
    });

    store.update(added.id, { body: 'four-space indent' });
    expect(
      store.userBlocks().find((b) => b.id === added.id)?.body,
    ).toBe('four-space indent');

    const builtin = BUILTIN_BLOCKS[0];
    store.update(builtin.id, { body: 'hacked' });
    expect(store.blocks().find((b) => b.id === builtin.id)?.body).toBe(
      builtin.body,
    );

    store.remove(added.id);
    expect(store.userBlocks().length).toBe(0);
    store.remove(builtin.id);
    expect(store.blocks().some((b) => b.id === builtin.id)).toBeTrue();
  });

  it('duplicates any block into an editable user block', () => {
    const store = freshStore();
    const builtin = BUILTIN_BLOCKS[0];
    const clone = store.duplicate(builtin.id);
    expect(clone).not.toBeNull();
    expect(clone!.builtin).toBeFalse();
    expect(clone!.label).toBe(`${builtin.label}-copy`);
    expect(clone!.body).toBe(builtin.body);
    expect(clone!.category).toBe(builtin.category);
  });

  it('promoteToSource produces a new user block', () => {
    const store = freshStore();
    const created = store.promoteToSource({
      category: 'context',
      label: 'read-design',
      body: 'Before starting, read `design.md`.',
    });
    expect(created.builtin).toBeFalse();
    expect(store.userBlocks().some((b) => b.id === created.id)).toBeTrue();
  });
});
