const path = require('path');
const root = path.join(__dirname, '..', '..', 'js');
for (const f of ['core/util', 'io/yaml-lite', 'io/ibt', 'io/lmu', 'io/lmulive', 'io/recorder', 'io/garage61', 'data/car-limits', 'model/setup', 'model/weather', 'model/traffic', 'model/session', 'model/trackmap', 'analysis/handling', 'analysis/pace', 'analysis/feel', 'analysis/tyres', 'analysis/stint', 'analysis/cost', 'analysis/gearing', 'analysis/advisor', 'analysis/steady', 'analysis/coach', 'analysis/technique', 'analysis/line', 'analysis/ground', 'analysis/learning', 'analysis/plan', 'analysis/baseline', 'store/library', 'store/folders']) {
  require(path.join(root, f + '.js'));
}
module.exports = globalThis.STA;
