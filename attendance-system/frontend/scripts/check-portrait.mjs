// node scripts/check-portrait.mjs — sanity check for the profile-photo rules
import assert from 'node:assert/strict';
import { portraitProblem } from '../src/utils/face.js';

const good = { score: 0.98, faceFrac: 0.4, facePx: 300, yaw: 0.03, rollDeg: 2, eyeOpen: 0.28, mouthOpen: 0.05, sharpness: 150, bright: 140, bgStd: 10 };
assert.equal(portraitProblem(good), null);
assert.match(portraitProblem({ ...good, faceFrac: 0.08 }), /too small/);
assert.match(portraitProblem({ ...good, yaw: 0.3 }), /straight on/);
assert.match(portraitProblem({ ...good, rollDeg: 20 }), /straight on/);
assert.match(portraitProblem({ ...good, eyeOpen: 0.1 }), /Eyes/);
assert.match(portraitProblem({ ...good, mouthOpen: 0.6 }), /neutral/);
assert.match(portraitProblem({ ...good, sharpness: 10 }), /blurry/);
assert.match(portraitProblem({ ...good, bright: 30 }), /dark or too bright/);
assert.match(portraitProblem({ ...good, bgStd: 60 }), /plain background/);
console.log('portrait rules OK');
