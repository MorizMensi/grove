import {
  applyMode,
  buildExport,
  parseExport,
  previewImport,
  type ChatExportPayload,
} from './import-export';
import type { BlockSource, PromptSpec, Role } from '@shared/types/chat';

const role = (id: string): Role => ({
  id,
  label: id,
  prefix: '',
  mode: 'plan',
  allowedTools: ['Read'],
  builtin: false,
});

const block = (id: string): BlockSource => ({
  id,
  category: 'behavior',
  label: id,
  body: 'body',
  builtin: false,
});

const draft = (cwd: string): PromptSpec => ({
  role: 'plan',
  cwd,
  blocks: [],
});

describe('chat import-export', () => {
  describe('buildExport', () => {
    it('produces a v1 payload with the user records', () => {
      const out = buildExport({
        userRoles: [role('r1')],
        userBlocks: [block('b1')],
        drafts: { '/a': draft('/a') },
      });
      expect(out.version).toBe(1);
      expect(out.roles).toEqual([role('r1')]);
      expect(out.blocks).toEqual([block('b1')]);
      expect(out.drafts).toEqual({ '/a': draft('/a') });
      expect(typeof out.exportedAt).toBe('string');
    });

    it('forces builtin=false on exported records', () => {
      const out = buildExport({
        userRoles: [{ ...role('r1'), builtin: true }],
        userBlocks: [{ ...block('b1'), builtin: true }],
        drafts: {},
      });
      expect(out.roles[0].builtin).toBeFalse();
      expect(out.blocks[0].builtin).toBeFalse();
    });
  });

  describe('parseExport', () => {
    it('round-trips an exported payload', () => {
      const out = buildExport({
        userRoles: [role('r1')],
        userBlocks: [block('b1')],
        drafts: { '/a': draft('/a') },
      });
      const parsed = parseExport(JSON.parse(JSON.stringify(out)));
      expect(parsed.roles[0].id).toBe('r1');
    });

    it('rejects non-object input', () => {
      expect(() => parseExport(null)).toThrowError(/JSON object/);
      expect(() => parseExport(42)).toThrowError(/JSON object/);
      expect(() => parseExport([])).toThrowError(/JSON object/);
    });

    it('rejects unsupported version', () => {
      expect(() =>
        parseExport({ version: 2, roles: [], blocks: [], drafts: {} }),
      ).toThrowError(/Unsupported backup version/);
    });

    it('rejects missing roles array', () => {
      expect(() =>
        parseExport({ version: 1, blocks: [], drafts: {} }),
      ).toThrowError(/missing the `roles`/);
    });

    it('rejects missing blocks array', () => {
      expect(() =>
        parseExport({ version: 1, roles: [], drafts: {} }),
      ).toThrowError(/missing the `blocks`/);
    });

    it('rejects missing drafts object', () => {
      expect(() =>
        parseExport({ version: 1, roles: [], blocks: [] }),
      ).toThrowError(/missing the `drafts`/);
    });
  });

  describe('applyMode', () => {
    const current = {
      userRoles: [role('local')] as readonly Role[],
      userBlocks: [block('local')] as readonly BlockSource[],
      drafts: { '/local': draft('/local') } as Record<string, PromptSpec>,
    };

    const payload: ChatExportPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      roles: [role('local'), role('imported')],
      blocks: [block('local'), block('imported')],
      drafts: {
        '/local': { ...draft('/local'), role: 'imported' },
        '/imported': draft('/imported'),
      },
    };

    it('replace mode overwrites every store', () => {
      const out = applyMode(current, payload, 'replace');
      expect(out.userRoles.map((r) => r.id)).toEqual(['local', 'imported']);
      expect(Object.keys(out.drafts).sort()).toEqual(['/imported', '/local']);
      /* Replace honors the imported draft body verbatim. */
      expect(out.drafts['/local'].role).toBe('imported');
    });

    it('merge mode keeps local records on collision', () => {
      const out = applyMode(current, payload, 'merge');
      expect(out.userRoles.map((r) => r.id).sort()).toEqual([
        'imported',
        'local',
      ]);
      /* Local "/local" draft wins on collision. */
      expect(out.drafts['/local'].role).toBe('plan');
      expect(out.drafts['/imported'].cwd).toBe('/imported');
    });

    it('dry-run mode is identical to merge for the computed shape', () => {
      const merge = applyMode(current, payload, 'merge');
      const dry = applyMode(current, payload, 'dry-run');
      expect(dry).toEqual(merge);
    });
  });

  describe('previewImport', () => {
    it('reports counts of newly imported records', () => {
      const current = { userRoles: [], userBlocks: [], drafts: {} };
      const payload: ChatExportPayload = {
        version: 1,
        exportedAt: '',
        roles: [role('r1'), role('r2')],
        blocks: [block('b1')],
        drafts: { '/a': draft('/a'), '/b': draft('/b') },
      };
      const summary = previewImport(current, payload, 'dry-run');
      expect(summary.rolesImported).toBe(2);
      expect(summary.blocksImported).toBe(1);
      expect(summary.draftsImported).toBe(2);
      expect(summary.dryRun).toBeTrue();
    });
  });
});
