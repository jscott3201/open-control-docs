import assert from 'node:assert/strict';
import pins from '../pins.json' with { type: 'json' };

// What the engine's guide names besides the engine itself. Review it whenever the engine's pin
// moves, against the README and the migration notes of the new version. The library moves on its
// own, so its bundle never follows from an engine tag.
const reviewed = {
  engine: '0.14.0',
  upgradeFrom: '0.13.0',
  libraryPin: {
    tag: pins.library.tag,
    revision: pins.library.commit,
    content: 'oce:canon1:6178acd87dbc5ff9e5df103dc8b20f95f96630020c857c31c65a3ae3713fd9dc',
  },
};

/** @param {string} version */
export function citedBy(version) {
  assert.equal(version, reviewed.engine, `Review src/cited.mjs for engine ${version}`);
  return reviewed;
}
