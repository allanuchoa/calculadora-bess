// Teste do motor. Rodar: node tests/engine.test.js
const assert = require('assert');
const BE = require('../engine.js');
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

// ---------- eficiência: produto da cadeia, carga x descarga = total ----------
const M = { energiaPeriodo: 4620, demandaContratada: 470 }, PK = { estrategia: 'peak', picoMedido: 560, limite: 470, duracaoPico: 2 };   // necessidade informada
const p0 = BE.clean(M);
const e = BE.eff(p0);
near(e.rte, 0.95 * 0.985 ** 2 * 0.995 ** 2 * 0.985, 1e-9);
near(e.etaC * e.etaD, e.rte, 1e-12);
near(e.items[e.items.length - 1].depois, e.rte * 100, 1e-9);
near(e.items.reduce((s, i) => s + i.perda, 0), 100 - e.rte * 100, 1e-9);   // a cascata fecha
// cada transformador entra nos dois sentidos
near(BE.eff(BE.clean({ nTrafos: 2 })).rte / e.rte, 0.99 ** 4, 1e-9);

// ---------- fluxo do ciclo: ida até as células, volta até a carga ----------
for (const o of [{}, { nTrafos: 1 }, { nTrafos: 2 }, { planta: { topologia: 'mt' } }]) {
  const R = BE.run(o), F = R.fluxo.estudo, c = R.size.ciclo, todas = F.ida.concat(F.volta);
  todas.forEach((x, i) => near(x.antes, i ? todas[i - 1].depois : F.entrada));
  near(F.entrada, c.cargaRede); near(F.guardado, c.descargaCC); near(F.entregue, c.entregue);
  near(F.perdas.reduce((s, x) => s + x.total, 0), c.perdas); near(F.perdas.reduce((s, x) => s + x.pp, 0), 100 - R.eff.rte * 100);
  near(R.fluxo.cem.entregue, R.eff.rte * 100); near(R.fluxo.cem.perdas[0].pp, F.perdas[0].pp);
  assert.deepStrictEqual(F.ida.map(x => x.id), R.eff.nTr ? ['cabos', 'trafo', 'pcs', 'bateria'] : ['cabos', 'pcs', 'bateria']); assert.strictEqual(F.volta[F.volta.length - 1].id, 'aux');
}
// balanço publicado de um sistema em média tensão, sem auxiliares: 115,84 → 107,34 → 99,50 MWh, 85,9%
const pub = BE.fluxo(BE.eff(BE.clean({ rteBat: 92.16, pcs: 98, trafo: 99, nTrafos: 1, cabos: 99.5, aux: 0 })), 115.84);
near(pub.guardado, 107.34, 0.03); near(pub.entregue, 99.5, 0.03); near(pub.rte, 0.859, 5e-4);
near(BE.fluxo(e, 0).perdas[0].pp, 0);

// ---------- necessidade por ciclo ----------
assert.strictEqual(BE.clean({}).cobertura, 100);   // o padrão atende todo o consumo da ponta
let nd = BE.need(p0);
near(nd.eCiclo, 4620 / 22); near(nd.pReq, 210 / 3); assert.strictEqual(nd.ciclosAno, 264);
nd = BE.need(BE.clean({ estrategia: 'peak', picoMedido: 560, limite: 470, duracaoPico: 2, fatorForma: 0.6 }));
near(nd.pReq, 90); near(nd.eCiclo, 108);
nd = BE.need(BE.clean({ estrategia: 'diesel', potGerador: 300, horasGerador: 3 }));
near(nd.eCiclo, 900); near(nd.pReq, 300);

// ---------- estado de saúde ----------
near(BE.soh(0, 0.5, 365, 30), 100);
near(BE.soh(10, 0.5, 365, 30), 80.0);            // 1 ciclo por dia reproduz a tabela
near(BE.soh(10, 0.25, 365, 30), 80.3);
assert.ok(BE.soh(10, 0.5, 730, 30) < 80 && BE.soh(10, 0.5, 100, 30) > 80);   // mais ciclos, mais desgaste
near(100 - BE.soh(10, 0.5, 0, 30), 20 * 0.3);    // sem ciclos sobra só a parcela de calendário
assert.ok(BE.soh(20, 0.5, 365, 30) < BE.soh(15, 0.5, 365, 30));              // extrapola além da tabela
assert.ok(BE.soh(10, 0.1, 365, 30) > BE.soh(10, 0.25, 365, 30));             // taxa menor desgasta menos

// ---------- arredondamento: os exemplos do documento de requisitos ----------
const nFor = exato => { // força um "exato" por energia ajustando a energia do período
  const base = BE.clean({ tolerancia: 4, pUnit: 1e6, necessidade: 'manual' }), ef = BE.eff(base), unit = base.eUnit * base.dod / 100 * ef.etaD;
  return BE.run({ ...base, energiaPeriodo: exato * unit * base.dias }).size;
};
assert.strictEqual(nFor(0.67).n, 1); assert.strictEqual(nFor(1.01).n, 1); assert.strictEqual(nFor(3.1).n, 3); assert.strictEqual(nFor(4.2).n, 5);
near(nFor(3.1).exato, 3.1, 1e-6);
// quem limita pode ser a potência
const sp = BE.run({ estrategia: 'peak', picoMedido: 1000, limite: 500, duracaoPico: 0.5, potCritica: 0, fatorForma: 0.5 }).size;
assert.strictEqual(sp.limitante, 'potência'); assert.strictEqual(sp.n, 4);

// ---------- caso padrão de ponta a ponta ----------
const R = BE.run(M);
assert.strictEqual(R.size.n, 1);
near(R.size.ciclo.cargaRede * R.eff.rte, R.size.ciclo.entregue, 1e-9);        // o que sai é o que entra vezes o rendimento
near(R.size.ciclo.perdas, R.size.ciclo.cargaRede - R.size.ciclo.entregue, 1e-9);
assert.strictEqual(R.warns.length, 0);
// retenção: cobertura cai com o tempo, e nunca se entrega mais que o exigido
assert.ok(R.ret[15].cobertura < R.ret[0].cobertura && R.ret.every(r => r.entregue <= r.exigido + 1e-9));
assert.strictEqual(R.ret.length, 16);
// dia típico: energia conservada e ponta coberta
const d = R.dia, dis = d.bess.filter(v => v > 0).reduce((s, v) => s + v, 0), chg = -d.bess.filter(v => v < 0).reduce((s, v) => s + v, 0);
near(dis, R.size.ciclo.entregue, 1e-6); near(chg, R.size.ciclo.cargaRede, 1e-6);
d.rede.forEach((v, h) => near(v, d.carga[h] - d.bess[h], 1e-9));
assert.ok([18, 19, 20].every(h => d.bess[h] > 0) && d.bess[21] === 0);

// ---------- augmentation ----------
const big = BE.run({ energiaPeriodo: 22 * 2000, pontaDur: 3, picoMedido: 2000 });
const A = big.planos.bol, B = big.planos.aug, tol = 0.96;
assert.ok(A.rows.every(r => r.cobertura >= tol - 1e-9), 'compra única cobre todo o horizonte');
assert.ok(B.rows.every(r => r.cobertura >= tol - 1e-9), 'reposição mantém a cobertura');
assert.ok(B.fleet.length > 1 && B.fleet[0].n < A.fleet[0].n, 'reposição começa menor');
assert.ok(B.fleet.every((c, i) => !i || c.ano > B.fleet[i - 1].ano));
assert.strictEqual(B.unidades, B.fleet.reduce((s, c) => s + c.n, 0));
// com folga larga e horizonte curto não há reposição
assert.strictEqual(BE.run({ energiaPeriodo: 22 * 2000, horizonte: 1, tolerancia: 30, picoMedido: 2000 }).planos.aug.fleet.length, 1);

// ---------- financeiro ----------
const F = big.fin;
near(F.linhas[0].fluxo, -F.capexInicial);
near(F.linhas[F.linhas.length - 1].acumulado, F.linhas.reduce((s, l) => s + l.fluxo, 0), 1e-6);
assert.ok(F.payback > 0 && F.payback < 15 && F.paybackDesc > F.payback);
assert.ok(F.tir > 10 === F.vpl > 0, 'TIR acima da taxa equivale a VPL positivo');
// economia do ano 1, deslocamento: energia x (ponta - fora de ponta / rendimento)
const sh = BE.run({ ...M, horizonte: 2 }), E1 = (sh.plano.rows[0].entregue + sh.plano.rows[1].entregue) / 2 * 264;
near(sh.fin.economiaAno1, E1 * 2.02 - E1 / sh.eff.rte * 0.42, 1e-6);
// tarifa sem diferença entre ponta e fora de ponta não se paga
const bad = BE.run({ ...M, tPonta: 0.42 }).fin;
assert.ok(bad.payback === null && bad.vpl < 0 && bad.tir === null);
// corte de pico: economia vem da demanda; tarifa azul usa a demanda de ponta
const pv = BE.run({ ...PK, modalidade: 'verde', horizonte: 2 }).fin.economiaAno1, pa = BE.run({ ...PK, modalidade: 'azul', horizonte: 2 }).fin.economiaAno1;
assert.ok(pa > pv && pv > 0);

// ---------- diesel ----------
const D = BE.run({ estrategia: 'diesel' }).diesel;
near(D.litros, D.energia * 0.30); near(D.kwhDiesel, 0.30 * 6.20 + 0.12); near(D.economia, D.custoDiesel - D.custoBess);
assert.ok(D.co2Diesel > D.co2Bess);

// ---------- entrada suja não derruba ----------
const dirty = BE.clean({ estrategia: 'x', dod: 500, dias: 'abc', energiaPeriodo: '', planta: { trafos: ['a', -1], topologia: 'zzz' }, nome: 5 });
assert.strictEqual(dirty.estrategia, 'shift'); assert.strictEqual(dirty.dod, 100); assert.strictEqual(dirty.dias, 22); assert.strictEqual(dirty.energiaPeriodo, 4620);
assert.deepStrictEqual(dirty.planta.trafos, [750]); assert.strictEqual(dirty.planta.topologia, 'bt');
assert.doesNotThrow(() => BE.run({ energiaPeriodo: 0, eUnit: 0, pUnit: 0 }));

// ---------- sem injeção: a descarga nunca passa do consumo do instante ----------
for (const estrategia of ['shift', 'peak', 'diesel']) for (const perfil in BE.PERFIS) for (const picoMedido of [30, 200, 1000]) BE.run({ estrategia, perfil, picoMedido, limite: picoMedido * 0.8, energiaPeriodo: 22 * 1500 }).dia.rede.forEach(v => assert.ok(v >= -1e-9, estrategia));
const peq = BE.run({ ...M, picoMedido: 60 });
assert.ok(peq.dia.entregue < peq.need.eCiclo && peq.dia.warns.some(w => /1\.191/.test(w)) && peq.fin.economiaAno1 < BE.run(M).fin.economiaAno1);

// ---------- corte de pico: economia e gráfico contam a mesma história ----------
const pk = BE.run({ ...PK, horizonte: 2 });
near(pk.dia.picoAntes, 560); near(pk.dia.picoAntes - pk.dia.picoDepois, pk.dia.corte, 1e-6); near(pk.dia.corte, 90, 1e-6);
const curto = BE.run({ ...PK, limite: 300 });   // 260 kW pedidos, 250 kW instalados
near(curto.dia.corte, 250, 1e-3); near(curto.plano.rows[0].corte, 250, 1e-3);

// ---------- topologia, mercado, backup ----------
near(BE.run({ planta: { topologia: 'mt' } }).eff.rte / BE.run({}).eff.rte, 0.99 ** 2, 1e-9);
assert.ok(BE.run({ planta: { topologia: 'serie' } }).perdaSerie > 0 && BE.run({}).perdaSerie === 0);
near(BE.run({ mercado: 'acl' }).p.tPonta, 1.90); near(BE.run({ mercado: 'acl' }).p.tFora, 0.44);
assert.ok(BE.run({ modalidade: 'azul' }).fin.economiaAno1 > BE.run({}).fin.economiaAno1);
const rs = BE.run({ ...M, autonomia: 4 }); near(rs.need.eExig, 210 + 200); assert.ok(rs.ilha.autonomiaPosCiclo >= 4 * 0.96);
assert.strictEqual(BE.run({ ...M, backup: 'nao', potCritica: 9999 }).size.n, 1);
assert.ok(BE.run({ potCritica: 1500 }).warns.some(w => /paralelo/.test(w)));
assert.strictEqual(BE.clean({ planta: { trafos: [300, 300] } }).planta.gerTensao, 'mt'); assert.strictEqual(BE.clean({}).planta.gerTensao, 'bt');
assert.ok(BE.run({ planta: { trafos: [300] } }).dia.warns.some(w => /kVA/.test(w)));
BE.run({}).sens.forEach(s => assert.ok(isFinite(s.baixo) && isFinite(s.alto)));

// ---------- curva medida ----------
const csv = (passo, val, cab) => { let o = cab + '\n'; for (let d = 2; d <= 8; d++) for (let m = 0; m < 1440; m += passo) o += `${String(d).padStart(2, '0')}/11/2026;${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')};${val(d, m)}\n`; return o; };
const cv = BE.parseCurve(csv(15, (d, m) => (d === 4 && m >= 840 && m < 900 ? '1.250,5' : '400,0'), 'Data;Hora;Demanda ativa (kW)'), 'x.csv');
assert.strictEqual(cv.dias, 7); near(Math.max(...cv.max), 1250.5); near(cv.tip[0], 400); assert.deepStrictEqual(cv.max.map((v, i) => (v > 400 ? i : -1)).filter(i => i >= 0), [56, 57, 58, 59]);

near(BE.parseCurve(csv(15, () => '100', 'Data;Hora;Consumo kWh')).tip[0], 400);     // kWh por intervalo vira kW
near(BE.parseCurve(csv(60, () => '100', 'Data;Hora;kW')).tip[95], 100);
const rc = BE.run({ estrategia: 'peak', limite: 1150, curva: cv }); near(rc.need.pReq, 100.5); near(rc.need.eCiclo, 100.5); near(rc.dia.picoDepois, 1150, 1e-3);
assert.throws(() => BE.parseCurve('a;b\n1;2')); assert.strictEqual(BE.clean({ curva: { tip: [1], max: 'x' } }).curva, null);

// ---------- perfis de carga ----------
Object.entries(BE.PERFIS).forEach(([k, x]) => { assert.strictEqual(x.shape.length, 24, k); near(Math.max(...x.shape), 1); assert.ok(x.shape.every(v => v > 0 && v <= 1), k); });
const ds = BE.run({ perfil: 'comercial', picoMedido: 1000, cobertura: 100 });   // ponta das 18h às 21h: 700 + 450 + 300
near(ds.need.eCiclo, 1450); near(ds.need.pReq, 700, 1e-6); near(ds.carga.ponta, 1450);
const mt5 = BE.run({ perfil: 'comercial', picoMedido: 1000, cobertura: 50 }); near(mt5.dia.entregue, Math.min(725, mt5.size.entregavel), 1e-6);
const pf = BE.run({ estrategia: 'peak', perfil: 'plano', picoMedido: 100, limite: 90 }); near(pf.need.eCiclo, 240); near(pf.need.pReq, 10);
near(BE.run({ estrategia: 'diesel', perfil: 'comercial', picoMedido: 100, potGerador: 300 }).need.eCiclo, 145);   // o gerador só atende a carga que existe
const hs = BE.clean({ perfil: 'manual', horas: Array.from({ length: 24 }, (_, h) => h * 10) }); assert.strictEqual(hs.picoMedido, 230);
assert.strictEqual(BE.clean({ perfil: 'manual' }).perfil, 'industrial'); assert.strictEqual(BE.clean({ perfil: 'medida' }).perfil, 'industrial'); assert.strictEqual(BE.clean({ perfil: 'constructor' }).perfil, 'industrial');
assert.strictEqual(BE.clean({}).necessidade, 'perfil'); assert.strictEqual(BE.clean(BE.clean({})).necessidade, 'perfil'); assert.strictEqual(BE.clean({ energiaPeriodo: 100 }).necessidade, 'manual');

// ---------- cargas críticas e verificações ----------
const cc = BE.run({ cobertura: 50, criticas: [{ nome: 'Bomba', kw: 60, partida: 'direta' }, { nome: 'TI', kw: '10', partida: 'xyz' }] });
near(cc.p.potCritica, 70); near(cc.ilha.partida, 60 * 7 + 10); assert.ok(cc.checks.some(c => /partida/.test(c.nome) && c.ok === false) && cc.warns.some(w => /Bomba/.test(w)));
assert.ok(BE.run({ cobertura: 50, criticas: [{ nome: 'Bomba', kw: 60, partida: 'inversor' }] }).checks.every(c => c.ok !== false));
assert.ok(BE.run({ backup: 'nao' }).checks.some(c => c.ok === null)); assert.ok(BE.run({}).checks.every(c => c.ok !== false), 'exemplo inicial sem pendência');

console.log('engine.test.js: OK');
