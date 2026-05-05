import { TestBed } from '@angular/core/testing';

import type { Role } from '@shared/types/chat';

import { BUILTIN_ROLES } from './roles.builtin';
import { RolesStore } from './roles.store';

const STORAGE_KEY = 'grove.chat.roles.v1';

function freshStore(): RolesStore {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [RolesStore] });
  return TestBed.inject(RolesStore);
}

describe('RolesStore', () => {
  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
  });

  it('starts with built-ins only when localStorage is empty', () => {
    const store = freshStore();
    expect(store.userRoles().length).toBe(0);
    expect(store.roles().length).toBe(BUILTIN_ROLES.length);
    expect(store.roles().every((r) => r.builtin)).toBeTrue();
  });

  it('persists user-added roles and merges them after a reload', () => {
    const store = freshStore();
    const added = store.add({
      label: 'Test role',
      prefix: '/test',
      mode: 'plan',
      allowedTools: ['Read'],
    });
    expect(added.builtin).toBeFalse();
    expect(store.roles().some((r) => r.id === added.id)).toBeTrue();

    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as Role[];
    expect(parsed.length).toBe(1);
    expect(parsed[0].label).toBe('Test role');

    // Fresh store reads from localStorage and surfaces the same role.
    const reloaded = freshStore();
    expect(reloaded.userRoles().length).toBe(1);
    expect(reloaded.userRoles()[0].label).toBe('Test role');
    expect(reloaded.roles().length).toBe(BUILTIN_ROLES.length + 1);
  });

  it('updates and removes user roles, ignores built-ins', () => {
    const store = freshStore();
    const added = store.add({
      label: 'Editable',
      prefix: '',
      mode: 'default',
      allowedTools: [],
    });

    store.update(added.id, { label: 'Edited' });
    expect(
      store.userRoles().find((r) => r.id === added.id)?.label,
    ).toBe('Edited');

    /* update on a built-in is silently ignored */
    const builtin = BUILTIN_ROLES[0];
    store.update(builtin.id, { label: 'Hacked' });
    expect(store.roles().find((r) => r.id === builtin.id)?.label).toBe(
      builtin.label,
    );

    store.remove(added.id);
    expect(store.userRoles().length).toBe(0);

    /* remove on a built-in is silently ignored */
    store.remove(builtin.id);
    expect(store.roles().some((r) => r.id === builtin.id)).toBeTrue();
  });

  it('duplicate clones a built-in into a writable user role', () => {
    const store = freshStore();
    const builtin = BUILTIN_ROLES[0];
    const clone = store.duplicate(builtin.id);
    expect(clone).not.toBeNull();
    expect(clone!.builtin).toBeFalse();
    expect(clone!.label).toBe(`${builtin.label} (copy)`);
    expect(clone!.id).not.toBe(builtin.id);
    expect(clone!.allowedTools).toEqual([...builtin.allowedTools]);
  });

  it('saveCurrentAsRole appends a new user role', () => {
    const store = freshStore();
    const created = store.saveCurrentAsRole({
      label: 'Snapshot',
      prefix: '/x',
      mode: 'acceptEdits',
      allowedTools: ['Read', 'Edit'],
    });
    expect(created.builtin).toBeFalse();
    expect(store.userRoles().some((r) => r.id === created.id)).toBeTrue();
  });

  it('ignores corrupt localStorage payloads on read', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');
    const store = freshStore();
    expect(store.userRoles().length).toBe(0);
    expect(store.roles().length).toBe(BUILTIN_ROLES.length);
  });

  it('drops malformed entries when hydrating', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        { id: 'good', label: 'Good', prefix: '', mode: 'plan', allowedTools: [] },
        { label: 'missing-id' },
      ]),
    );
    const store = freshStore();
    expect(store.userRoles().length).toBe(1);
    expect(store.userRoles()[0].id).toBe('good');
  });
});
