// Teste do gerador de diagramas. Rodar: node tests/diagram.test.js
const assert = require('assert');
const BD = require('../diagram.js');

assert.deepStrictEqual(BD.distribute(10, [1000, 300, 300]), [6, 2, 2]);
assert.deepStrictEqual(BD.distribute(10, [300, 300, 300, 300, 300, 300, 300, 300]).reduce((s, v) => s + v, 0), 10);
assert.deepStrictEqual(BD.distribute(2, [300, 300, 300]), [1, 1, 0]);
assert.strictEqual(BD.stdKva(1375), 1500); assert.strictEqual(BD.stdKva(300), 300);
assert.strictEqual(BD.ctKw(1250), 1250); assert.strictEqual(BD.ctKw(260), 500); assert.strictEqual(BD.ctKw(10), 250);

const base = { gerador: true, gerTensao: 'mt', kvaGerador: 1000, trafos: [300, 300, 300], n: 10, pUnit: 125 };
for (const t of ['atual', 'mt', 'serie', 'bt']) {
  const d = BD.draw({ ...base, topologia: t }, { titulo: 'T <x>' });
  assert.ok(d.svg.startsWith('<svg') && d.svg.endsWith('</svg>') && d.w > 300 && d.h > 300, t);
  assert.ok(!/NaN|undefined/.test(d.svg), t + ' sem NaN');
  assert.ok(d.svg.includes('T &lt;x&gt;'), 'título escapado');
  assert.strictEqual(d.svg.includes('BESS'), t !== 'atual');
  assert.strictEqual(d.svg.includes('>EMS<'), t !== 'atual');
  assert.strictEqual((d.svg.match(/>TR-\d+</g) || []).length, 3);
}
// 10 BESS de 125 kW em transformadores de 300 kVA: 4 + 3 + 3, e o de 4 estoura
const bt = BD.draw({ ...base, topologia: 'bt' });
assert.deepStrictEqual(bt.plano.alloc, [4, 3, 3]);
assert.ok(bt.notes.some(n => /TR-1.*acima/.test(n)));
// centralizado: transformador dedicado com folga e cabine pelo total
const mt = BD.draw({ ...base, topologia: 'mt' });
assert.strictEqual(mt.plano.trBess, 1500); assert.strictEqual(mt.plano.ct, 1250);
// sem gerador não há chave de transferência; sem BESS vira a situação atual
assert.ok(!BD.draw({ ...base, gerador: false, topologia: 'mt' }).svg.includes('Chave de transferência'));
assert.ok(!BD.draw({ ...base, n: 0, topologia: 'bt' }).svg.includes('BESS'));
assert.ok(!/NaN/.test(BD.draw({ gerador: false, trafos: [500], n: 1, pUnit: 125, topologia: 'serie' }).svg));

// EMS é controle: borda pontilhada em todas as topologias e, no distribuído, à esquerda do barramento e acima das pontas das cargas
for (const gerador of [true, false]) for (const t of ['mt', 'serie', 'bt']) {
  const m = BD.draw({ ...base, gerador, topologia: t }).svg.match(/<rect x="([\d.]+)"[^>]*stroke-dasharray="5 4"\/><text[^>]*>EMS</);
  assert.ok(m, t + ' EMS pontilhado'); if (t === 'bt') assert.ok(+m[1] > Math.max(...[...BD.draw({ ...base, gerador, topologia: t }).svg.matchAll(/<text x="([\d.]+)"[^>]*>QGBT</g)].map(q => +q[1])), 'EMS ao lado');
}
// caso típico: um transformador, gerador em baixa tensão, backup das cargas críticas. Nada de chave ou barramento em média tensão
const um = { gerador: true, gerTensao: 'bt', kvaGerador: 250, trafos: [750], n: 2, pUnit: 125, topologia: 'bt', potCritica: 50 }, tip = BD.draw(um).svg;
['barra crítica', 'Cabine de transferência', 'QGBT', 'K1', 'K2', 'Cargas críticas', 'mantidas pelo BESS', 'desligam sem rede', 'medidor do EMS', 'disjuntor geral', 'intertravamento', 'Média tensão'].forEach(x => assert.ok(tip.includes('>' + x + '<'), x));
['TR-G', 'Chave de transferência', 'barramento de média tensão', 'Transf.', 'Solar'].forEach(x => assert.ok(!tip.includes(x), x));
assert.strictEqual(BD.draw(um).plano.cab[0], 500);   // 250 kW de recarga + 50 kW críticos, em passos de 250
const nb = BD.draw({ ...um, backup: 'nao', fv: 100 }).svg; assert.ok(!/barra crítica|transferência/.test(nb) && nb.includes('BESS') && nb.includes('100 kWp'));
// na tela só tokens do app; no arquivo só cores literais, que o PDF sabe ler
const cores = s => [...s.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map(m => m[1]).filter(v => v !== 'none');
assert.ok(cores(BD.draw(um, { tema: 'tela' }).svg).every(v => v.startsWith('var(--'))); assert.ok(cores(tip).every(v => /^#[0-9a-f]{6}$/.test(v)));
assert.ok(['atual', 'mt', 'serie', 'bt'].every(topologia => BD.titulo({ ...um, topologia }).length > 10));
// nenhum texto sai da folha
for (const topologia of ['atual', 'mt', 'serie', 'bt']) for (const gerTensao of ['bt', 'mt']) for (const trafos of [[750], [300, 300, 300]]) for (const backup of ['sim', 'nao']) {
  const d = BD.draw({ ...um, topologia, gerTensao, trafos, backup, fv: 90 }, { titulo: 'Estudo' });
  for (const [, q] of d.svg.matchAll(/ d="([^"]+)"/g)) q.match(/[ML]([\d.-]+)/g).forEach(v => assert.ok(+v.slice(1) >= 10 && +v.slice(1) <= d.w - 10, [topologia, gerTensao, trafos, q].join(' ')));
  for (const [, x, z, a, w, s] of d.svg.matchAll(/<text x="([-\d.]+)" y="[^"]+" font-size="([\d.]+)"[^>]*text-anchor="(\w+)" font-weight="(\d+)">([^<]*)</g)) {
    const L = BD.textW(s, +z, +w >= 600) * 1.12, x1 = +x - L * { start: 0, middle: 0.5, end: 1 }[a]; assert.ok(x1 >= 0 && x1 + L <= d.w, [topologia, gerTensao, trafos, s].join(' '));
  }
}
// as quatro topologias têm a mesma linguagem: faixas de tensão, mesma escala e EMS à direita de toda a energia
for (const gerTensao of ['bt', 'mt']) for (const backup of ['sim', 'nao']) for (const topologia of ['atual', 'mt', 'serie', 'bt']) {
  const d = BD.draw({ ...um, topologia, gerTensao, backup }); assert.ok(d.w >= 768 && d.w <= 960, topologia + ' ' + d.w);
  assert.ok(d.svg.includes('>Média tensão<') && d.svg.includes('>Baixa tensão<'));
  if (topologia === 'atual') continue;
  const x = t => Math.max(...[...d.svg.matchAll(new RegExp('<text x="([\\d.]+)"[^>]*>' + t + '<', 'g'))].map(m => +m[1])); assert.ok(x('EMS') > Math.max(x('BESS'), x('QGBT'), x('Gerador')), topologia);
  if (topologia !== 'bt') assert.strictEqual(d.svg.includes('>KT<'), backup === 'sim');
}
// textos longos quebram, sem perder palavra
const longo = 'Estudo de armazenamento da unidade industrial de nome muito comprido '.repeat(3).trim(), linhas = BD.wrap(longo, 11, 400);
assert.ok(linhas.length > 1); assert.strictEqual(linhas.join(' '), longo);
assert.strictEqual(BD.wrap('W'.repeat(200), 11, 400).join(''), 'W'.repeat(200));
assert.ok(BD.draw({ ...base, gerador: false, topologia: 'atual' }).svg.includes('representados.</text>'));
// PDF vetorial: sem imagem, com todos os textos e com a tabela de objetos apontando para os lugares certos
const svg = BD.draw({ ...base, topologia: 'bt' }, { titulo: 'Ação (1) \\ <x>' }).svg, pdf = Buffer.from(BD.pdf(svg)).toString('latin1');
assert.ok(!/NaN|undefined|\/Image/.test(pdf)); assert.ok(pdf.includes('(Ação \\(1\\) \\\\ <x>) Tj'));
assert.strictEqual((pdf.match(/ Tj ET/g) || []).length, (svg.match(/<text/g) || []).length);
assert.strictEqual((pdf.match(/ Q\n/g) || []).length, (svg.match(/<(rect|circle|path)/g) || []).length);
[...pdf.matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => assert.ok(pdf.slice(+m[1]).startsWith((i + 1) + ' 0 obj')));
assert.ok(pdf.slice(+pdf.match(/startxref\n(\d+)/)[1]).startsWith('xref'));

console.log('diagram.test.js: OK');
