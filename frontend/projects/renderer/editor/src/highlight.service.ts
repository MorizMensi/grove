import { Injectable } from '@angular/core';
import type { HLJSApi, LanguageFn } from 'highlight.js';

/** highlight.js and its grammars, loaded on the first code block that names a language. */
@Injectable({ providedIn: 'root' })
export class HighlightService {
  private readonly registered = new Set<string>();
  private hljs: HLJSApi | null = null;
  private loading: Promise<void> | null = null;

  get loaded(): boolean {
    return this.hljs !== null;
  }

  load(): Promise<void> {
    this.loading ??= Promise.all([
      import('highlight.js/lib/core'),
      import('highlight.js/lib/languages/json'),
      import('highlight.js/lib/languages/typescript'),
      import('highlight.js/lib/languages/javascript'),
      import('highlight.js/lib/languages/xml'),
      import('highlight.js/lib/languages/css'),
      import('highlight.js/lib/languages/bash'),
      import('highlight.js/lib/languages/python'),
      import('highlight.js/lib/languages/java'),
      import('highlight.js/lib/languages/yaml'),
      import('highlight.js/lib/languages/sql'),
    ]).then(([core, json, typescript, javascript, xml, css, bash, python, java, yaml, sql]) => {
      const languages: Record<string, LanguageFn> = {
        json: json.default, typescript: typescript.default, javascript: javascript.default,
        xml: xml.default, css: css.default, bash: bash.default, python: python.default,
        java: java.default, yaml: yaml.default, sql: sql.default,
      };
      const hljs = core.default;
      for (const [name, lang] of Object.entries(languages)) {
        hljs.registerLanguage(name, lang);
        this.registered.add(name);
      }
      // Aliases
      for (const alias of ['html', 'ts', 'js', 'sh', 'shell', 'yml', 'py']) this.registered.add(alias);
      this.hljs = hljs;
    });
    return this.loading;
  }

  /** Highlighted HTML, or null for an unknown language or while highlight.js has not loaded yet. */
  highlight(code: string, language: string): string | null {
    const hljs = this.hljs;
    if (!hljs) return null;
    const resolved = ownString(ALIASES, language) ?? language;
    try {
      if (!this.registered.has(language) && !hljs.getLanguage(resolved)) return null;
      return hljs.highlight(code, { language: resolved }).value;
    } catch {
      // A fence's name is document text; whatever it makes highlight.js do, the block shows plain.
      return null;
    }
  }
}

/** Common aliases to registered names. */
const ALIASES: Readonly<Record<string, string>> = {
  html: 'xml',
  ts: 'typescript',
  js: 'javascript',
  sh: 'bash',
  shell: 'bash',
  yml: 'yaml',
  py: 'python',
};

/** A lookup that ignores Object.prototype: a fence named `constructor` must not find a function. */
export function ownString(table: Readonly<Record<string, string>>, key: string): string | undefined {
  const value = Object.hasOwn(table, key) ? table[key] : undefined;
  return typeof value === 'string' ? value : undefined;
}
