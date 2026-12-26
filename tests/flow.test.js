// Teste do desenho do fluxo de energia. Rodar: node tests/flow.test.js
const assert = require('assert');
const BE = require('../engine.js'), BD = require('../diagram.js'), BF = require('../flow.js');
const cores = s => [...s.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map(m => m[1]).filter(v => v !== 'none');

for (const nTrafos of [0, 1, 3]) for (const energiaPeriodo of [1, 4620, 9e7]) for (const tema of ['tela', 'papel']) {
  const R = BE.run({ nTrafos, energiaPeriodo, necessidade: 'manual' }), F = R.fluxo.estudo, d = BF.draw(F, { tema, titulo: 'T <x>', subtitulo: 'Estudo' }), s = d.svg;
  assert.ok(!/NaN|undefined/.test(s)); assert.ok(s.includes('T &lt;x&gt;'));
  assert.strictEqual(/data-etapa="trafo"/.test(s), nTrafos > 0); assert.strictEqual(s.includes('>3 transformadores<'), nTrafos === 3);
  assert.strictEqual(d.passos, 2 * F.ida.length + 2);
  assert.ok(cores(s).every(v => (tema === 'tela' ? v.startsWith('var(--') : /^#[0-9a-f]{6}$/.test(v))), tema);
  assert.strictEqual((s.match(/role="button"/g) || []).length, tema === 'tela' ? F.ida.length + 1 : 0);
  for (const [, x, z, a, w, t] of s.matchAll(/<text x="([-\d.]+)" y="[^"]+" font-size="([\d.]+)"[^>]*text-anchor="(\w+)" font-weight="(\d+)">([^<]*)</g)) {
    const L = BD.textW(t, +z, +w >= 600) * 1.12, x1 = +x - L * { start: 0, middle: 0.5, end: 1 }[a]; assert.ok(+z >= 12 && x1 >= 0 && x1 + L <= d.w, t);
  }
}
// a volta termina na carga, com os auxiliares por último; a rede só aparece como origem
const F = BE.run({}).fluxo.cem, s = BF.draw(F).svg, volta = s.slice(s.indexOf('data-sentido="volta"'));
assert.ok(volta.indexOf('entregue à carga') > volta.indexOf('data-etapa="aux"')); assert.ok(!/entregue à rede/.test(s)); assert.ok(s.includes('>Carga<') && s.includes('>100,0 kWh<') && s.includes('>89,9 kWh<'));

console.log('flow.test.js: OK');
