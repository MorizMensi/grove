import { TestBed } from '@angular/core/testing';
import type { Command } from './command';
import { CommandRegistryService } from './command-registry.service';

function cmd(partial: Partial<Command> & Pick<Command, 'id'>): Command {
  return {
    title: partial.id,
    category: 'View',
    scopes: ['global'],
    defaultBinding: null,
    run: () => undefined,
    ...partial,
  };
}

describe('CommandRegistryService', () => {
  let registry: CommandRegistryService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [CommandRegistryService] });
    registry = TestBed.inject(CommandRegistryService);
  });

  it('starts empty', () => {
    expect(registry.all().length).toBe(0);
  });

  it('registers commands and looks them up by id', () => {
    registry.register([cmd({ id: 'a' }), cmd({ id: 'b' })]);
    expect(registry.all().map((c) => c.id)).toEqual(['a', 'b']);
    expect(registry.byId('a')?.id).toBe('a');
    expect(registry.byId('missing')).toBeUndefined();
  });

  it('replaces a command when re-registered with the same id', () => {
    registry.register([cmd({ id: 'a', title: 'first' })]);
    registry.register([cmd({ id: 'a', title: 'second' })]);
    expect(registry.byId('a')?.title).toBe('second');
    expect(registry.all().length).toBe(1);
  });

  it('available() filters by scope', () => {
    registry.register([
      cmd({ id: 'g', scopes: ['global'] }),
      cmd({ id: 's', scopes: ['sidebar'] }),
      cmd({ id: 'e', scopes: ['editor'] }),
    ]);
    const ids = registry.available(['global', 'sidebar']).map((c) => c.id);
    expect(ids.sort()).toEqual(['g', 's']);
  });

  it('available() respects the when() predicate', () => {
    let ready = false;
    registry.register([
      cmd({ id: 'gated', scopes: ['global'], when: () => ready }),
      cmd({ id: 'open', scopes: ['global'] }),
    ]);
    expect(registry.available(['global']).map((c) => c.id)).toEqual(['open']);
    ready = true;
    expect(
      registry.available(['global']).map((c) => c.id).sort()
    ).toEqual(['gated', 'open']);
  });

  it('treats commands with no declared scopes as always-active', () => {
    registry.register([cmd({ id: 'any', scopes: [] })]);
    expect(registry.available(['editor']).map((c) => c.id)).toEqual(['any']);
  });
});
