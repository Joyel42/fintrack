import assert from 'node:assert/strict';
import {
  colorForIcon, DEFAULT_ICON_BY_NAME, ICON_CHOICES, isIconChoice, pickUnusedIcon,
  setCategoryIconMap, storedIconFor,
} from '../src/categoryIcons';

// Every choice is a different icon, and every default is one of the choices.
const names = ICON_CHOICES.map((c) => c.icon as string);
assert.equal(new Set(names).size, names.length);
const defaults = Object.values(DEFAULT_ICON_BY_NAME) as string[];
assert.equal(new Set(defaults).size, defaults.length, 'defaults must not share an icon');
for (const d of defaults) assert.ok(isIconChoice(d), d);

// Unused icons are handed out in order, and null when none are left.
assert.equal(pickUnusedIcon(new Set()), ICON_CHOICES[0].icon);
assert.equal(pickUnusedIcon(new Set([ICON_CHOICES[0].icon])), ICON_CHOICES[1].icon);
assert.equal(pickUnusedIcon(new Set(names)), null);

assert.equal(colorForIcon('restaurant'), '#e8590c');
assert.equal(colorForIcon('nope'), '#868e96');

// The name lookup ignores case and spaces.
setCategoryIconMap(new Map([['pets', 'paw']]));
assert.equal(storedIconFor(' Pets '), 'paw');
assert.equal(storedIconFor('Unknown'), undefined);
console.log('ok: category icon tests passed');
