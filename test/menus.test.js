/** The top bar (CL-124): three words, publish, and the file, view and help menus */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { COMMAND_PATHS } from '../src/ui/icons.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const nav = html.slice(html.indexOf('<nav class="topbar-links"'), html.indexOf('</nav>'));
const out = nav.slice(0, nav.indexOf('class="topbar-menu"'));
const menu = (name) => nav.split('id="menu-')[['file', 'view', 'help'].indexOf(name) + 1].split('</div>')[0];
const actions = (part) => [...part.matchAll(/data-action="(\w+)"|href="\.\/(docs)\/"/g)].map((m) => m[1] ?? m[2]);

describe('the top bar', () => {
  it('keeps play, save, share and publish out', () => {
    expect(actions(out)).toEqual(['play', 'save', 'share', 'publish']);
  });
  it('puts the rest in file, view and help, losing nothing', () => {
    expect(actions(menu('file'))).toEqual(['open', 'starters', 'loop']);
    expect(actions(menu('view'))).toEqual(['spread', 'night', 'prefs']);
    expect(actions(menu('help'))).toEqual(['commands', 'docs', 'claude', 'help']);
  });
  it('draws each with its own icon from icons.js', () => {
    for (const line of nav.split('\n').filter((l) => l.includes('class="label"'))) {
      const [action] = actions(line);
      expect(line).toContain(`d="${COMMAND_PATHS[action]}"`);
    }
  });
});
