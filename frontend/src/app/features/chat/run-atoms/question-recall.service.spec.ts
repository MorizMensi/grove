import { TestBed } from '@angular/core/testing';

import { QuestionRecallService } from './question-recall.service';

describe('QuestionRecallService', () => {
  let svc: QuestionRecallService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    svc = TestBed.inject(QuestionRecallService);
    svc.clearAll();
  });

  it('returns undefined for a never-answered question', () => {
    expect(svc.recall('s-1', 'How?')).toBeUndefined();
  });

  it('remembers a single-select pick by question text', () => {
    svc.remember('s-1', { 'How?': 'option A' });
    expect(svc.recall('s-1', 'How?')).toBe('option A');
  });

  it('remembers a multi-select array', () => {
    svc.remember('s-1', { 'Pick?': ['A', 'B'] });
    expect(svc.recall('s-1', 'Pick?')).toEqual(['A', 'B']);
  });

  it('isolates per-session memory', () => {
    svc.remember('s-1', { 'go?': 'yes' });
    expect(svc.recall('s-1', 'go?')).toBe('yes');
    expect(svc.recall('s-2', 'go?')).toBeUndefined();
  });

  it('overwrites prior answer for the same question text', () => {
    svc.remember('s-1', { 'go?': 'yes' });
    svc.remember('s-1', { 'go?': 'no' });
    expect(svc.recall('s-1', 'go?')).toBe('no');
  });

  it('returns undefined for empty sessionId', () => {
    svc.remember('s-1', { 'go?': 'yes' });
    expect(svc.recall('', 'go?')).toBeUndefined();
  });

  it('does not record when sessionId is empty', () => {
    svc.remember('', { 'go?': 'yes' });
    expect(svc.recall('', 'go?')).toBeUndefined();
  });

  it('clearAll drops every remembered answer', () => {
    svc.remember('s-1', { 'go?': 'yes' });
    svc.remember('s-2', { 'pick?': ['A'] });
    svc.clearAll();
    expect(svc.recall('s-1', 'go?')).toBeUndefined();
    expect(svc.recall('s-2', 'pick?')).toBeUndefined();
  });
});
