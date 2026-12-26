// Motor puro (sem DOM): dimensionamento, eficiência, vida útil, augmentation, diesel, financeiro e operação diária.
// Exporta BE (navegador e Node). Unidades: kW, kWh, R$, %. "Ponto de conexão" = onde a energia é medida para a carga.
(function (root) {
  'use strict';
  const sum = a => a.reduce((s, v) => s + v, 0), clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Estado de saúde de referência, ano 0 a 15, a 1 ciclo por dia (tabela de fabricante usada na versão anterior)
  const SOH = {
    0.5: [100, 95.0, 92.8, 90.9, 89.1, 87.5, 85.9, 84.4, 82.9, 81.4, 80.0, 78.6, 77.3, 76.0, 74.7, 73.4],
    0.25: [100, 95.3, 93.1, 91.2, 89.4, 87.8, 86.2, 84.7, 83.2, 81.7, 80.3, 78.9, 77.6, 76.3, 75.0, 73.7]
  };
  const KVA = [75, 112.5, 150, 225, 300, 500, 750, 1000, 1500, 2000, 2500, 3000, 5000];
  const FP = 0.92;   // fator de potência de referência para converter kW em kVA
  // Formas típicas do dia, normalizadas pelo pico (ilustrativas, não são medições). As mesmas do app Curvas de Carga e Descarga, mais a industrial de dia cheio.
  const PERFIS = {
    industrial: { label: 'Indústria, dia cheio', nota: 'Forte das 7h às 21h', shape: [.55, .52, .5, .5, .52, .6, .75, .9, .97, 1, .98, .92, .9, .96, 1, .99, .95, .9, .85, .8, .75, .7, .62, .58] },
    ind1: { label: 'Indústria, 1 turno', nota: 'Quase desliga à noite', shape: [.15, .15, .15, .15, .15, .2, .5, .9, 1, 1, 1, .75, .8, 1, 1, 1, .95, .6, .3, .2, .15, .15, .15, .15] },
    ind3: { label: 'Indústria, 3 turnos', nota: 'Quase constante o dia todo', shape: [.85, .85, .85, .85, .85, .82, .8, .9, .95, 1, 1, .95, .9, .95, 1, 1, .95, .9, .9, .92, .9, .88, .86, .85] },
    comercial: { label: 'Comércio e escritório', nota: 'Horário comercial', shape: [.2, .2, .2, .2, .2, .22, .3, .5, .8, .95, 1, 1, .95, .98, 1, 1, .97, .9, .7, .45, .3, .25, .22, .2] },
    mercado: { label: 'Supermercado', nota: 'Refrigeração à noite, pico às 18h', shape: [.45, .43, .42, .42, .43, .48, .6, .75, .85, .9, .95, .97, 1, 1, .98, .97, .97, 1, 1, .95, .85, .7, .55, .48] },
    hospital: { label: 'Hospital', nota: 'Base alta, sem parar', shape: [.6, .58, .57, .57, .58, .62, .72, .85, .95, 1, 1, .98, .97, .98, 1, .98, .95, .9, .85, .8, .75, .7, .65, .62] },
    residencial: { label: 'Condomínio residencial', nota: 'Pico à noite', shape: [.35, .3, .28, .27, .28, .35, .5, .6, .55, .5, .48, .5, .55, .5, .47, .48, .55, .7, .9, 1, .95, .85, .65, .45] },
    rural: { label: 'Irrigação noturna', nota: 'Das 21h às 6h', shape: [1, 1, 1, 1, 1, .95, .5, .25, .2, .2, .2, .2, .2, .2, .2, .2, .2, .2, .2, .2, .25, .7, 1, 1] },
    plano: { label: 'Constante', nota: 'Mesma carga o dia todo', shape: new Array(24).fill(1) }
  };
  // quantas vezes a potência nominal um motor pede na partida (ordem de grandeza; confirmar com o motor e a chave de partida)
  const PARTIDA = { nao: 1, inversor: 1, suave: 3, direta: 7 };

  const DEF = {
    nome: '', aplicacao: '', concessionaria: '', grupo: 'A4', modalidade: 'verde', estrategia: 'shift',
    demandaContratada: 560,
    perfil: 'industrial', horas: null,                                     // um dos PERFIS, 'manual' (24 kW em horas) ou 'medida' (curva importada)
    necessidade: 'perfil', cobertura: 100,                                 // 'perfil': energia e potência saem da curva; 'manual': valores informados
    energiaPeriodo: 4620, dias: 22, ciclosDia: 1,                          // deslocamento de carga
    picoMedido: 560, limite: 530, duracaoPico: 2, fatorForma: 0.6, eventosMes: 22,   // corte de pico
    potGerador: 300, horasGerador: 3, diasGerador: 22, consumoEspecifico: 0.30, precoDiesel: 6.20, omGerador: 0.12,
    emissaoDiesel: 2.68, emissaoRede: 0.04,                                // kgCO2 por litro e por kWh
    pontaIni: 18, pontaDur: 3, recargaIni: 23, recargaDur: 7,
    tPonta: 2.02, tFora: 0.42, tDemanda: 32, tDemandaPonta: 55,
    mercado: 'acr', precoLivre: 0.30, tusdPonta: 1.60, tusdFora: 0.14,      // mercado livre: energia única + uso da rede por posto
    backup: 'sim', potCritica: 50, autonomia: 0, maxIlha: 10, criticas: [],              // autonomia = horas de reserva que a operação diária não usa
    modelo: '', eUnit: 261, pUnit: 125, dod: 90, eol: 70, ciclosGarantidos: 8000,
    rteBat: 95, pcs: 98.5, trafo: 99, nTrafos: 0, cabos: 99.5, aux: 1.5,
    horizonte: 15, parcelaCalendario: 30, tolerancia: 4, anoProjeto: 0,
    plano: 'aug', quedaPreco: 3,
    capexKwh: 2200, capexFixo: 60000, opexPct: 1.5, taxa: 10, reajuste: 5,
    curva: null,                                                           // {tip:[96 kW], max:[96 kW], dias, nome}: dia útil médio e dia de maior pico
    planta: { gerador: true, gerTensao: 'bt', kvaGerador: 250, trafos: [750], topologia: 'bt', fv: 0 }
  };
  const LIM = { duracaoPico: [0.25, 24], horasGerador: [0.5, 24], autonomia: [0, 72], cobertura: [1, 100], maxIlha: [1, 100], dias: [1, 31], ciclosDia: [0.1, 4], pontaIni: [0, 23], pontaDur: [1, 8], recargaIni: [0, 23], recargaDur: [1, 12], dod: [10, 100], eol: [40, 95],
    rteBat: [50, 100], pcs: [80, 100], trafo: [90, 100], nTrafos: [0, 4], cabos: [90, 100], aux: [0, 20], horizonte: [1, 30], parcelaCalendario: [0, 100],
    tolerancia: [0, 30], anoProjeto: [0, 30], fatorForma: [0.1, 1], quedaPreco: [0, 20], taxa: [0, 50], reajuste: [0, 30], opexPct: [0, 20] };

  // entrada salva ou vinda de fora é conferida campo a campo
  function clean(p) {
    const o = JSON.parse(JSON.stringify(DEF)); p = p && typeof p === 'object' ? p : {};
    for (const k in DEF) {
      if (k === 'planta' || k === 'curva' || k === 'horas' || k === 'criticas') continue;
      if (typeof DEF[k] === 'number') { const v = +p[k]; if (p[k] !== '' && p[k] != null && isFinite(v)) o[k] = LIM[k] ? clamp(v, LIM[k][0], LIM[k][1]) : Math.max(v, 0); }
      else if (typeof p[k] === 'string') o[k] = p[k].slice(0, 120);
    }
    if (!['shift', 'peak', 'diesel'].includes(o.estrategia)) o.estrategia = 'shift';
    if (!['verde', 'azul'].includes(o.modalidade)) o.modalidade = 'verde';
    if (!['aug', 'bol'].includes(o.plano)) o.plano = 'aug';
    if (!['acr', 'acl'].includes(o.mercado)) o.mercado = 'acr';
    if (!['sim', 'nao'].includes(o.backup)) o.backup = 'sim';
    const cv = p.curva, dia96 = a => Array.isArray(a) && a.length === 96 && a.every(v => typeof v === 'number' && isFinite(v) && v >= 0);
    if (cv && typeof cv === 'object' && dia96(cv.tip) && dia96(cv.max)) o.curva = { tip: cv.tip.slice(), max: cv.max.slice(), dias: Math.max(0, +cv.dias || 0), nome: String(cv.nome || '').slice(0, 120) };
    if (Array.isArray(p.horas) && p.horas.length === 24) o.horas = p.horas.map(v => (isFinite(+v) && +v > 0 ? +v : 0));
    const tem = k => PERFIS.hasOwnProperty(k) || (k === 'manual' && o.horas) || (k === 'medida' && o.curva);
    if (p.perfil == null && o.curva) o.perfil = 'medida';
    if (!tem(o.perfil)) o.perfil = DEF.perfil;
    if (o.perfil === 'manual') o.picoMedido = Math.max(...o.horas); else if (o.perfil === 'medida') o.picoMedido = Math.max(...o.curva.max);
    // estudo salvo antes dos perfis: vale o que o usuário informou
    if (!['perfil', 'manual'].includes(p.necessidade)) o.necessidade = p.energiaPeriodo != null || p.duracaoPico != null ? 'manual' : 'perfil';
    if (Array.isArray(p.criticas)) o.criticas = p.criticas.filter(c => c && typeof c === 'object').slice(0, 20).map(c => ({ nome: String(c.nome || '').slice(0, 60), kw: isFinite(+c.kw) ? Math.max(+c.kw, 0) : 0, partida: PARTIDA.hasOwnProperty(c.partida) ? c.partida : 'nao' }));
    if (o.criticas.length) o.potCritica = sum(o.criticas.map(c => c.kw));
    const pl = p.planta && typeof p.planta === 'object' ? p.planta : {};
    o.planta.gerador = pl.gerador == null ? DEF.planta.gerador : !!pl.gerador;
    if (isFinite(+pl.kvaGerador) && +pl.kvaGerador > 0) o.planta.kvaGerador = +pl.kvaGerador;
    if (Array.isArray(pl.trafos) && pl.trafos.length) o.planta.trafos = pl.trafos.map(Number).filter(v => isFinite(v) && v > 0).slice(0, 12);
    if (!o.planta.trafos.length) o.planta.trafos = DEF.planta.trafos.slice();
    // sem escolha do usuário: um transformador pede gerador em baixa tensão; vários, geração central em média tensão
    o.planta.gerTensao = ['bt', 'mt'].includes(pl.gerTensao) ? pl.gerTensao : o.planta.trafos.length > 1 ? 'mt' : 'bt';
    if (isFinite(+pl.fv) && +pl.fv > 0) o.planta.fv = +pl.fv;
    if (['atual', 'mt', 'serie', 'bt'].includes(pl.topologia)) o.planta.topologia = pl.topologia;
    return o;
  }

  // ---------- eficiência: cadeia de perdas entre a bateria e o ponto de conexão ----------
  function eff(p) {
    const nTr = p.nTrafos + (p.planta.topologia === 'mt' ? 1 : 0);   // em média tensão o BESS tem transformador próprio
    const bat = p.rteBat / 100, pcs = p.pcs / 100, tr = Math.pow(p.trafo / 100, nTr), cab = p.cabos / 100, aux = 1 - p.aux / 100;
    const path = Math.sqrt(bat) * pcs * tr * cab;      // um sentido, sem auxiliares
    const steps = [['Bateria (ida e volta em CC)', bat], ['Conversor (carga e descarga)', pcs * pcs], ['Transformadores (' + nTr + ', dois sentidos)', tr * tr],
      ['Cabos e conexões (dois sentidos)', cab * cab], ['Auxiliares (climatização, controle)', aux]];
    let acc = 100; const items = steps.map(([label, f]) => { const before = acc; acc *= f; return { label, fator: f, antes: before, depois: acc, perda: before - acc }; });
    // as mesmas etapas na ordem em que a energia passa na recarga, da rede até as células; eta vale para um sentido
    const etapas = [{ id: 'cabos', campo: 'cabos', label: 'Cabos e conexões', eta: cab }].concat(nTr ? { id: 'trafo', campo: 'trafo', label: nTr > 1 ? nTr + ' transformadores' : 'Transformador', eta: tr } : [],
      { id: 'pcs', campo: 'pcs', label: 'Conversor', eta: pcs }, { id: 'bateria', campo: 'rteBat', label: 'Bateria', eta: Math.sqrt(bat) });
    return { etaC: path, etaD: path * aux, rte: path * path * aux, items, nTr, etapas, aux: { id: 'aux', campo: 'aux', label: 'Auxiliares', eta: aux } };
  }
  // energia antes e depois de cada etapa quando `entrada` kWh saem da rede: ida até as células e volta até a carga, com os auxiliares no fim
  function fluxo(e, entrada) {
    let v = entrada; const passa = x => { const antes = v; v *= x.eta; return { ...x, antes, depois: v, perda: antes - v }; };
    const ida = e.etapas.map(passa), guardado = v, volta = e.etapas.slice().reverse().concat(e.aux).map(passa);
    const perdas = e.etapas.slice().reverse().concat(e.aux).map(({ id, campo, label }) => {
      const de = l => (l.find(x => x.id === id) || { perda: 0 }).perda, i = de(ida), d = de(volta); return { id, campo, label, ida: i, volta: d, total: i + d, pp: entrada > 0 ? (i + d) / entrada * 100 : 0 }; });
    return { entrada, guardado, entregue: v, ida, volta, perdas, total: { ida: entrada - guardado, volta: guardado - v, total: entrada - v, pp: 100 - e.rte * 100 }, etaIda: e.etaC, etaVolta: e.etaD, rte: e.rte, rteSemAux: e.etaC * e.etaC };
  }

  // ---------- o que o sistema precisa entregar por ciclo, no ponto de conexão ----------
  function need(p) {
    // reserva: energia guardada para o backup; pDim: potência que dimensiona (a do ciclo ou a das cargas críticas)
    const crit = p.backup === 'sim' ? p.potCritica : 0, reserva = crit * p.autonomia;
    const fim = o => ({ ...o, reserva, eExig: o.eCiclo + reserva, pDim: Math.max(o.pReq, crit) });
    const b = baseLoad(p), auto = p.necessidade === 'perfil', dur = p.estrategia === 'diesel' ? p.horasGerador : p.pontaDur;
    const naPonta = b.tip.filter((_, i) => inWin(i * b.dt, p.pontaIni, dur)), kwh = a => sum(a) * b.dt;
    if (p.estrategia === 'peak') {
      if (auto) { const ex = b.max.map(v => Math.max(v - p.limite, 0)); return fim({ eCiclo: kwh(ex), pReq: Math.max(...ex), ciclosAno: p.eventosMes * 12, horas: ex.filter(v => v > 1e-9).length * b.dt }); }
      const pw = Math.max(p.picoMedido - p.limite, 0); return fim({ eCiclo: pw * p.duracaoPico * p.fatorForma, pReq: pw, ciclosAno: p.eventosMes * 12, horas: p.duracaoPico });
    }
    if (p.estrategia === 'diesel') {
      const at = naPonta.map(v => Math.min(v, p.potGerador));
      return fim({ eCiclo: auto ? kwh(at) : p.potGerador * p.horasGerador, pReq: auto ? Math.max(...at) : p.potGerador, ciclosAno: p.diasGerador * 12, horas: p.horasGerador });
    }
    const ciclosAno = p.dias * 12 * p.ciclosDia;
    if (auto) { const e = kwh(naPonta) * p.cobertura / 100 / p.ciclosDia; return fim({ eCiclo: e, pReq: nivel(c => kwh(naPonta.map(v => Math.min(v, c))), e, Math.max(...naPonta)), ciclosAno, horas: p.pontaDur }); }
    const e = p.energiaPeriodo / p.dias / p.ciclosDia;
    return fim({ eCiclo: e, pReq: e / p.pontaDur, ciclosAno, horas: p.pontaDur });
  }

  // ---------- dia de operação ----------
  const inWin = (h, ini, dur) => ((h - ini) % 24 + 24) % 24 < dur;
  // carga da instalação em passos de dt horas: tip = dia típico, max = dia de maior pico
  function baseLoad(p) {
    if (p.perfil === 'medida') return { dt: 0.25, tip: p.curva.tip.slice(), max: p.curva.max.slice() };
    const a = p.perfil === 'manual' ? p.horas.slice() : PERFIS[p.perfil].shape.map(v => v * p.picoMedido);
    return { dt: 1, tip: a, max: a.slice() };
  }
  const porHora = (a, dt) => dt === 1 ? a.slice() : Array.from({ length: 24 }, (_, h) => sum(a.slice(h / dt, (h + 1) / dt)) * dt);
  function loadDay(p, nd) {
    const b = baseLoad(p);
    if (p.estrategia !== 'peak') return { dt: b.dt, carga: b.tip };
    if (p.necessidade === 'perfil') return { dt: b.dt, carga: b.max };
    // pico informado: o excesso (potência, duração e fator de forma) sobre uma base que não passa do limite
    const h24 = porHora(b.max, b.dt), topo = Math.max(...h24) || 1, carga = h24.map(v => v / topo * Math.min(p.limite, p.picoMedido)), k = Math.ceil(p.duracaoPico), ini = p.modalidade === 'azul' ? p.pontaIni : 14, um = Math.min(nd.pReq, nd.eCiclo);
    if (nd.pReq > 0) for (let i = 0; i < k; i++) carga[(ini + i) % 24] = p.limite + (i ? (nd.eCiclo - um) / (k - 1) : um);
    return { dt: 1, carga };
  }
  // leitura da curva para a tela
  function resumoCarga(p) {
    const b = baseLoad(p), kwhDia = sum(b.tip) * b.dt, pico = Math.max(...b.max), ponta = sum(b.tip.filter((_, i) => inWin(i * b.dt, p.pontaIni, p.pontaDur))) * b.dt;
    return { ...b, horas: porHora(b.tip, b.dt), kwhDia, pico, fator: pico > 0 ? kwhDia / 24 / pico : 0, ponta, pontaPct: kwhDia > 0 ? ponta / kwhDia : 0 };
  }
  // nível c tal que a soma de fn(c) chega ao alvo; fn cresce com c
  const nivel = (fn, alvo, hi) => { let lo = 0; if (fn(hi) <= alvo) return hi; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (fn(m) > alvo) hi = m; else lo = m; } return lo; };
  // A descarga nunca passa do consumo do instante: energia armazenada da rede não pode ser injetada (REN ANEEL 1.191/2026).
  function day(p, nd, e, ld, disponivel, P) {
    const { dt, carga } = ld, n = carga.length, T = i => i * dt, peak = p.estrategia === 'peak', dur = p.estrategia === 'diesel' ? p.horasGerador : p.pontaDur, max0 = Math.max(...carga);
    let bess;
    if (peak) {
      const alvo = Math.min(Math.max(max0 - p.limite, 0), P), corte = nivel(c => sum(carga.map(l => Math.max(l - (max0 - c), 0))) * dt, disponivel + 1e-9, alvo);   // maior corte que a bateria sustenta
      bess = carga.map(l => Math.max(l - (max0 - corte), 0));
    } else {
      const cap = carga.map((l, i) => inWin(T(i), p.pontaIni, dur) ? Math.min(l, P, p.estrategia === 'diesel' ? p.potGerador : Infinity) : 0), E = Math.min(disponivel, nd.eCiclo);
      const c = nivel(v => sum(cap.map(x => Math.min(x, v))) * dt, E, Math.max(...cap)); bess = cap.map(x => Math.min(x, c));
    }
    const entregue = sum(bess) * dt, rec = [...Array(n).keys()].filter(i => inWin(T(i), p.recargaIni, p.recargaDur) && bess[i] === 0);
    const pRec = rec.length ? entregue / e.rte / (rec.length * dt) : 0;
    rec.forEach(i => { bess[i] = -Math.min(pRec, P); });
    const rede = carga.map((l, i) => l - bess[i]), posto = (a, ponta) => Math.max(0, ...a.filter((_, i) => inWin(T(i), p.pontaIni, p.pontaDur) === ponta));
    const exc = max0 - p.limite, esc = peak && exc > 0 ? nd.pReq / exc : 1;   // o perfil horário achata picos curtos: volta à escala do pico informado
    const red = (a, b) => Math.max(a - b, 0) * esc;
    return { dt, carga, bess, rede, entregue, pRec, rec, corte: red(max0, Math.max(...rede)), cortePonta: red(posto(carga, true), posto(rede, true)), corteFora: red(posto(carga, false), posto(rede, false)) };
  }

  // ---------- estado de saúde (%) depois de `ano` anos ----------
  // A tabela vale para 1 ciclo por dia. Uma parcela do desgaste é de calendário (não depende do uso); o resto escala com os ciclos por ano.
  function soh(ano, cRate, ciclosAno, parcelaCal) {
    const at = (t, y) => { const i = Math.floor(y); return i >= 15 ? t[15] + (t[15] - t[14]) * (y - 15) : t[i] + (t[i + 1] - t[i]) * (y - i); };
    const f5 = 100 - at(SOH[0.5], ano), f25 = 100 - at(SOH[0.25], ano), c = clamp(cRate || 0.25, 0.1, 0.5);
    const ref = c >= 0.25 ? f25 + (f5 - f25) * (c - 0.25) / 0.25 : f25 * (0.85 + 0.15 * (c - 0.1) / 0.15);   // abaixo de 0,25C: até 15% menos desgaste
    const cal = clamp(parcelaCal, 0, 100) / 100;
    return Math.max(100 - ref * (cal + (1 - cal) * ciclosAno / 365), 0);
  }

  // frota = conjuntos de unidades instaladas em anos diferentes: [{n, ano}]
  function fleetRow(p, fleet, ano, nd, e, cRate) {
    let util = 0, n = 0;
    for (const c of fleet) if (c.ano <= ano) { n += c.n; util += c.n * p.eUnit * p.dod / 100 * soh(ano - c.ano, cRate, nd.ciclosAno, p.parcelaCalendario) / 100; }
    const entregavel = util * e.etaD, first = fleet[0] ? soh(ano - fleet[0].ano, cRate, nd.ciclosAno, p.parcelaCalendario) : 100;
    return { ano, n, soh: first, util, entregavel, exigido: nd.eExig, cobertura: nd.eExig > 0 ? entregavel / nd.eExig : 1, ciclosAcum: ano * nd.ciclosAno, potencia: n * p.pUnit };
  }
  const rows = (p, fleet, nd, e, cRate, ld) => Array.from({ length: Math.round(p.horizonte) + 1 }, (_, a) => {
    const r = fleetRow(p, fleet, a, nd, e, cRate), { entregue, corte, cortePonta, corteFora } = day(p, nd, e, ld, Math.max(r.entregavel - nd.reserva, 0), r.potencia);
    return { ...r, entregue, corte, cortePonta, corteFora };
  });

  // ---------- dimensionamento ----------
  function size(p, nd, e, ld) {
    const cRate0 = clamp(nd.pReq / Math.max(nd.eCiclo / (p.dod / 100 * e.etaD), 1e-9), 0.1, 0.5);   // estimativa para ler a tabela
    const unit = y => p.eUnit * p.dod / 100 * soh(y, cRate0, nd.ciclosAno, p.parcelaCalendario) / 100 * e.etaD;   // kWh entregáveis por unidade
    const nE = unit(p.anoProjeto) > 0 ? nd.eExig / unit(p.anoProjeto) : 0, nP = p.pUnit > 0 ? nd.pDim / p.pUnit : 0, exato = Math.max(nE, nP);
    // arredondamento: aceita ficar abaixo do exigido até a tolerância; passou disso, sobe uma unidade
    const n = Math.max(1, Math.ceil(exato * (1 - p.tolerancia / 100) - 1e-9));
    const cRate = clamp(Math.min(nd.pReq, n * p.pUnit) / (n * p.eUnit), 0.1, 0.5);
    const entregue = day(p, nd, e, ld, Math.max(n * unit(0) - nd.reserva, 0), n * p.pUnit).entregue, dc = e.etaD > 0 ? entregue / e.etaD : 0, carga = e.etaC > 0 ? dc / e.etaC : 0;
    return { nE, nP, exato, n, limitante: nP > nE ? 'potência' : 'energia', cRate, eNom: n * p.eUnit, pNom: n * p.pUnit,
      eNomExigida: exato * p.eUnit, entregavel: n * unit(0), coberturaBol: nd.eExig > 0 ? n * unit(0) / nd.eExig : 1, coberturaPot: nd.pDim > 0 ? n * p.pUnit / nd.pDim : 1,
      opcoes: [Math.max(1, Math.floor(exato)), Math.max(1, Math.ceil(exato))].filter((v, i, a) => a.indexOf(v) === i).map(k => ({ n: k, cobertura: nd.eExig > 0 ? Math.min(k * unit(p.anoProjeto) / nd.eExig, k * p.pUnit / Math.max(nd.pDim, 1e-9)) : 1 })),
      ciclo: { entregue, descargaCC: dc, cargaRede: carga, perdas: carga - entregue, horasDescarga: n * p.pUnit > 0 ? entregue / Math.min(n * p.pUnit, Math.max(nd.pReq, 1e-9)) : 0 } };
  }

  // ---------- augmentation: sobredimensionar no início ou acrescentar ao longo dos anos ----------
  function plans(p, nd, e, sz, ld) {
    const tol = 1 - p.tolerancia / 100, H = Math.round(p.horizonte), nMin = Math.max(1, Math.ceil(sz.nP * tol - 1e-9));
    const cost = fleet => sum(fleet.map(c => c.n * p.eUnit * p.capexKwh * Math.pow(1 - p.quedaPreco / 100, c.ano) / Math.pow(1 + p.taxa / 100, c.ano)));
    const pack = fleet => ({ fleet, unidades: sum(fleet.map(c => c.n)), vpCapex: cost(fleet) + p.capexFixo, rows: rows(p, fleet, nd, e, sz.cRate, ld) });
    // A: uma compra só, grande o bastante para o último ano
    let n0 = Math.max(nMin, 1);
    while (n0 < 5000 && fleetRow(p, [{ n: n0, ano: 0 }], H, nd, e, sz.cRate).cobertura < tol) n0++;
    // B: começa com o necessário no ano 0 e repõe quando a cobertura cai abaixo da tolerância
    let b0 = Math.max(nMin, 1);
    while (b0 < 5000 && fleetRow(p, [{ n: b0, ano: 0 }], 0, nd, e, sz.cRate).cobertura < tol) b0++;
    const fleet = [{ n: b0, ano: 0 }];
    for (let a = 1; a <= H; a++) {
      const r = fleetRow(p, fleet, a, nd, e, sz.cRate);
      if (r.cobertura < tol) { const per = p.eUnit * p.dod / 100 * e.etaD; fleet.push({ n: Math.max(1, Math.ceil((nd.eExig - r.entregavel) / per - 1e-9)), ano: a }); }
    }
    return { bol: pack([{ n: n0, ano: 0 }]), aug: pack(fleet) };
  }

  // ---------- economia anual e fluxo de caixa ----------
  // topologia em série: toda a carga atravessa dois transformadores a mais, com ou sem BESS (R$ por ano)
  function perdaSerie(p, ld) {
    if (p.planta.topologia !== 'serie') return 0;
    const custo = sum(ld.carga.map((l, i) => l * ld.dt * (inWin(i * ld.dt, p.pontaIni, p.pontaDur) ? p.tPonta : p.tFora)));
    return custo * (1 / Math.pow(p.trafo / 100, 2) - 1) * p.dias * 12;
  }
  function saving(p, nd, e, a) {   // R$ por ano, a preços do ano 0; a = {entregue, corte, cortePonta, corteFora}
    const E = a.entregue * nd.ciclosAno, recarga = e.rte > 0 ? E / e.rte * p.tFora : 0, azul = p.modalidade === 'azul';
    if (p.estrategia === 'peak') return (azul ? a.cortePonta * p.tDemandaPonta + a.corteFora * p.tDemanda : a.corte * p.tDemanda) * 12 - (recarga - E * p.tFora);
    if (p.estrategia === 'diesel') return E * (p.consumoEspecifico * p.precoDiesel + p.omGerador) - recarga;
    return E * p.tPonta - recarga + (azul ? a.cortePonta * p.tDemandaPonta * 12 : 0);
  }
  function irr(flow) {
    const npv = r => sum(flow.map((v, i) => v / Math.pow(1 + r, i)));
    if (npv(0) <= 0 || flow[0] >= 0) return null;
    let lo = 0, hi = 10; if (npv(hi) > 0) return null;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (npv(m) > 0) lo = m; else hi = m; }
    return (lo + hi) / 2 * 100;
  }
  function finance(p, nd, e, plan, ld) {
    const H = Math.round(p.horizonte), r = p.taxa / 100, g = p.reajuste / 100, capexAno = new Array(H + 1).fill(0), serie = perdaSerie(p, ld);
    plan.fleet.forEach(c => { capexAno[c.ano] += c.n * p.eUnit * p.capexKwh * Math.pow(1 - p.quedaPreco / 100, c.ano); });
    capexAno[0] += p.capexFixo;
    const flow = [-capexAno[0]], linhas = [{ ano: 0, economia: 0, opex: 0, capex: capexAno[0], fluxo: -capexAno[0], acumulado: -capexAno[0] }];
    let acum = -capexAno[0], acumDesc = -capexAno[0], investido = capexAno[0], pb = null, pbDesc = null, vpEnergia = 0, vpCusto = capexAno[0];
    for (let a = 1; a <= H; a++) {
      const r0 = plan.rows[a - 1], r1 = plan.rows[a], m = k => (r0[k] + r1[k]) / 2, ent = m('entregue');   // média do ano
      const eco = (saving(p, nd, e, { entregue: ent, corte: m('corte'), cortePonta: m('cortePonta'), corteFora: m('corteFora') }) - serie) * Math.pow(1 + g, a - 1), opex = investido * p.opexPct / 100 * Math.pow(1 + g, a - 1);
      const cap = a < H ? capexAno[a] : 0, f = eco - opex - cap, d = Math.pow(1 + r, a);
      if (pb == null && acum + f >= 0 && f > 0) pb = a - 1 + (-acum) / f;
      if (pbDesc == null && acumDesc + f / d >= 0 && f > 0) pbDesc = a - 1 + (-acumDesc) / (f / d);
      acum += f; acumDesc += f / d; investido += cap; flow.push(f);
      vpEnergia += ent * nd.ciclosAno / d; vpCusto += (opex + cap + (e.rte > 0 ? ent * nd.ciclosAno / e.rte * p.tFora * Math.pow(1 + g, a - 1) : 0)) / d;
      linhas.push({ ano: a, economia: eco, opex, capex: cap, fluxo: f, acumulado: acum });
    }
    return { linhas, capexInicial: capexAno[0], capexTotal: sum(capexAno.slice(0, H)), economiaAno1: linhas[1] ? linhas[1].economia : 0,
      payback: pb, paybackDesc: pbDesc, vpl: acumDesc, tir: irr(flow), lcos: vpEnergia > 0 ? vpCusto / vpEnergia : null };
  }

  // ---------- gerador a diesel contra BESS (por ano, início de vida) ----------
  function diesel(p, nd, e, sz) {
    const E = sz.ciclo.entregue * nd.ciclosAno, litros = E * p.consumoEspecifico, custoDiesel = litros * p.precoDiesel + E * p.omGerador, custoBess = e.rte > 0 ? E / e.rte * p.tFora : 0;
    return { energia: E, litros, custoDiesel, custoBess, economia: custoDiesel - custoBess, kwhDiesel: p.consumoEspecifico * p.precoDiesel + p.omGerador, kwhBess: e.rte > 0 ? p.tFora / e.rte : 0,
      co2Diesel: litros * p.emissaoDiesel, co2Bess: e.rte > 0 ? E / e.rte * p.emissaoRede : 0 };
  }

  // ---------- dia típico: o que a tela mostra e os avisos de operação ----------
  function profile(p, nd, e, sz, ld) {
    const d = day(p, nd, e, ld, Math.max(sz.entregavel - nd.reserva, 0), sz.pNom), { carga, rede, rec, pRec, dt } = d, warns = [], R0 = Math.round;
    const falta = Math.min(sz.entregavel - nd.reserva, nd.eCiclo) - d.entregue;
    if (p.estrategia !== 'peak' && falta > 1) warns.push('Sobram ' + R0(falta) + ' kWh por ciclo sem uso: a descarga é limitada pela carga e pela potência do BESS no horário, e a energia armazenada da rede não pode ser injetada (REN ANEEL 1.191/2026). A economia já desconta essa sobra.');
    if (p.estrategia === 'peak' && nd.pReq - d.corte > 1) warns.push('O corte sustentado é de ' + R0(d.corte) + ' kW, abaixo dos ' + R0(nd.pReq) + ' kW desejados. A economia usa o corte sustentado.');
    const antes = p.estrategia === 'diesel' ? carga.map((l, i) => inWin(i * dt, p.pontaIni, p.horasGerador) ? Math.max(l - p.potGerador, 0) : l) : carga;
    if (pRec > sz.pNom + 1e-6) warns.push('A janela de recarga é curta: seriam precisos ' + R0(pRec) + ' kW e o sistema tem ' + R0(sz.pNom) + ' kW.');
    if (!rec.length && d.entregue > 0) warns.push('Não há janela de recarga livre: ajuste o início ou a duração da recarga.');
    const pico = Math.max(...rec.map(h => rede[h]), 0);
    if (rec.length && pico > p.demandaContratada + 0.5) warns.push('Na recarga a rede chega a ' + R0(pico) + ' kW, acima da demanda contratada de ' + R0(p.demandaContratada) + ' kW.');
    // ponytail: compara o total com a soma dos transformadores, sem repartir a carga entre eles; pedir carga por transformador se o desequilíbrio importar
    const kva = sum(p.planta.trafos), noTrafo = p.planta.topologia === 'bt' ? Math.max(...rede) : Math.max(...carga), usoTrafo = noTrafo / FP / kva;
    if (usoTrafo > 1.001) warns.push('Os transformadores somam ' + R0(kva) + ' kVA e o dia chega a ' + R0(noTrafo / FP) + ' kVA' + (noTrafo > Math.max(...carga) ? ', por causa da recarga' : '') + ' (fator de potência ' + String(FP).replace('.', ',') + ').');
    return { ...d, antes, warns, usoTrafo, picoAntes: Math.max(...antes), picoDepois: Math.max(...rede) };
  }

  // ---------- modo off-grid ----------
  function ilha(p, nd, e, sz, plan, dia) {
    const kva = p.planta.trafos, n0 = plan.fleet[0].n, porCabine = p.planta.topologia === 'bt' ? Math.ceil(n0 * Math.max(...kva) / sum(kva) - 1e-9) : n0;
    const cheia = plan.rows[0].entregavel, h = v => p.potCritica > 0 ? Math.max(v, 0) / p.potCritica : null, warns = [];
    if (p.backup !== 'sim' || p.planta.topologia === 'atual') return { ativo: false, warns };
    if (porCabine > p.maxIlha) warns.push('No modo off-grid seriam ' + porCabine + ' unidades em paralelo na mesma cabine, acima do limite informado de ' + p.maxIlha + '.');
    if (p.planta.topologia !== 'bt' && p.potCritica < Math.max(...dia.carga) - 0.5) warns.push('Nesta topologia o modo off-grid alimenta a planta inteira: a potência crítica deve cobrir a carga total, de até ' + Math.round(Math.max(...dia.carga)) + ' kW.');
    const motor = p.criticas.reduce((a, c) => (c.kw * PARTIDA[c.partida] - c.kw > a.extra ? { extra: c.kw * PARTIDA[c.partida] - c.kw, nome: c.nome } : a), { extra: 0, nome: '' }), partida = p.potCritica + motor.extra, pBess = n0 * p.pUnit;
    if (motor.extra && partida > pBess) warns.push('No modo off-grid, a partida de "' + (motor.nome || 'motor') + '" pode pedir cerca de ' + Math.round(partida) + ' kW, e o BESS tem ' + Math.round(pBess) + ' kW. Use partida suave ou inversor, ou mais unidades.');
    return { ativo: true, partida, motor: motor.extra > 0, pBess, porCabine, autonomiaCheia: h(cheia), autonomiaPosCiclo: h(cheia - dia.entregue), warns };
  }

  function core(p) {
    const e = eff(p), nd = need(p), ld = loadDay(p, nd), sz = size(p, nd, e, ld), pl = plans(p, nd, e, sz, ld), plan = pl[p.plano];
    return { e, nd, ld, sz, pl, plan, fin: finance(p, nd, e, plan, ld) };
  }
  // valor presente líquido com uma premissa por vez para baixo e para cima
  function sens(p) {
    const v = o => core({ ...p, ...o }).fin.vpl, x = (label, k) => ({ label, baixo: v({ [k]: p[k] * 0.8 }), alto: v({ [k]: p[k] * 1.2 }), faixa: '±20%' }), out = [x('Preço do BESS', 'capexKwh')];
    if (p.estrategia === 'shift') out.push(x('Energia na ponta', 'tPonta'));
    if (p.estrategia === 'diesel') out.push(x('Preço do diesel', 'precoDiesel'));
    if (p.estrategia === 'peak' && p.modalidade === 'verde') out.push(x('Demanda', 'tDemanda'));
    if (p.estrategia !== 'diesel' && p.modalidade === 'azul') out.push(x('Demanda na ponta', 'tDemandaPonta'));
    out.push(x('Energia fora de ponta', 'tFora'), { label: 'Reajuste anual', baixo: v({ reajuste: Math.max(p.reajuste - 2, 0) }), alto: v({ reajuste: p.reajuste + 2 }), faixa: '±2 pontos' });
    return out.sort((a, b) => Math.abs(b.alto - b.baixo) - Math.abs(a.alto - a.baixo));
  }

  // ---------- curva de carga medida ----------
  // Texto CSV com data, hora e kW (ou kWh por intervalo). Devolve o dia útil médio e o dia de maior pico, em 96 passos de 15 min.
  function parseCurve(txt, nome) {
    const linhas = String(txt).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim()), sep = [';', '\t', ','].find(c => linhas.slice(0, 20).some(l => l.split(c).length > 1)) || ';';
    const num = s => { s = String(s || '').trim().replace(/\s/g, ''); if (sep !== ',' && s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(s) ? +s : null; };
    const quando = l => { const m = l.match(/(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\/(\d{1,2})\/(\d{4})/), t = l.match(/(\d{1,2}):(\d{2})/); if (!m || !t) return null;
      const d = m[1] ? Date.UTC(+m[1], m[2] - 1, +m[3]) : Date.UTC(+m[6], m[5] - 1, +m[4]); return d + (+t[1] * 60 + +t[2]) * 60000; };
    const cab = linhas.slice(0, 20).find(l => !quando(l) && /kw|demanda|pot[êe]ncia|ativa/i.test(l)), cols = cab ? cab.split(sep) : [];
    let col = cols.findIndex(c => /kwh?|demanda|pot[êe]ncia|ativa/i.test(c) && !/kvar|reativ/i.test(c));
    const pts = [];
    linhas.forEach(l => { const t = quando(l); if (t == null) return; const c = l.split(sep);
      if (col < 0) col = c.findIndex(x => num(x) != null && !/[:\/]/.test(x)); const v = num(c[col]); if (v != null && v >= 0) pts.push([t, v]); });
    if (pts.length < 24) throw new Error('Não encontrei data, hora e potência suficientes no arquivo.');
    pts.sort((a, b) => a[0] - b[0]);
    const passos = pts.slice(1).map((x, i) => (x[0] - pts[i][0]) / 60000).filter(v => v > 0).sort((a, b) => a - b), passo = passos[Math.floor(passos.length / 2)];
    if (![5, 10, 15, 30, 60].includes(passo)) throw new Error('O intervalo entre medições precisa ser de 5, 10, 15, 30 ou 60 minutos.');
    const k = /kwh/i.test(cols[col] || '') ? 60 / passo : 1, dias = new Map();
    pts.forEach(([t, v]) => { const d = Math.floor(t / 864e5); if (!dias.has(d)) dias.set(d, Array.from({ length: 96 }, () => [])); const s = dias.get(d), i = Math.floor(t % 864e5 / 9e5); for (let j = 0; j < Math.max(1, passo / 15) && i + j < 96; j++) s[i + j].push(v * k); });
    const cheios = [...dias].filter(([, s]) => s.filter(x => x.length).length >= 90).map(([d, s]) => { let u = 0; return { sem: (d + 4) % 7, v: s.map(x => (u = x.length ? sum(x) / x.length : u)) }; });
    if (!cheios.length) throw new Error('O arquivo não tem nenhum dia completo.');
    const uteis = cheios.filter(d => d.sem > 0 && d.sem < 6), base = uteis.length ? uteis : cheios, r1 = v => Math.round(v * 10) / 10;
    const pior = cheios.reduce((a, b) => (Math.max(...b.v) > Math.max(...a.v) ? b : a));
    return { tip: Array.from({ length: 96 }, (_, i) => r1(sum(base.map(d => d.v[i])) / base.length)), max: pior.v.map(r1), dias: cheios.length, nome: String(nome || '').slice(0, 120) };
  }
  // o que o estudo confere, com o número que sustenta cada resposta; ok = null quando não se aplica
  function verificar(p, nd, sz, dia, il) {
    const R0 = v => Math.round(v).toLocaleString('pt-BR'), pico = Math.max(...dia.rec.map(h => dia.rede[h]), 0), out = [];
    const add = (nome, ok, valor) => out.push({ nome, ok, valor });
    add('O BESS entrega a potência exigida', sz.pNom >= nd.pDim * (1 - p.tolerancia / 100) - 0.5, R0(sz.pNom) + ' kW instalados, ' + R0(nd.pDim) + ' kW exigidos');
    add('A energia exigida cabe na bateria', sz.coberturaBol >= 1 - p.tolerancia / 100 - 1e-9, R0(sz.entregavel) + ' kWh entregáveis, ' + R0(nd.eExig) + ' kWh exigidos (déficit aceito: ' + p.tolerancia + '%)');
    add('Nada é injetado na rede', Math.min(...dia.rede) >= -1e-6, 'mínimo da rede no dia: ' + R0(Math.max(Math.min(...dia.rede), 0)) + ' kW');
    add('A energia do ciclo é toda aproveitada', dia.entregue >= Math.min(sz.entregavel - nd.reserva, nd.eCiclo) - 1 || p.estrategia === 'peak', R0(dia.entregue) + ' kWh usados por ciclo');
    if (p.estrategia === 'peak') add('O pico fica no limite desejado', dia.corte >= nd.pReq - 1, 'corte de ' + R0(dia.corte) + ' kW, desejado ' + R0(nd.pReq) + ' kW');
    add('A recarga cabe na demanda contratada', !dia.rec.length ? dia.entregue <= 0 : pico <= p.demandaContratada + 0.5 && dia.pRec <= sz.pNom + 1e-6, 'até ' + R0(pico) + ' kW de ' + R0(p.demandaContratada) + ' kW');
    add('Os transformadores suportam o dia com BESS', dia.usoTrafo <= 1.001, Math.round(dia.usoTrafo * 100) + ' % de ' + R0(sum(p.planta.trafos)) + ' kVA');
    if (!il.ativo) { add('Backup das cargas críticas', null, 'sem backup neste estudo'); return out; }
    add('O BESS sustenta as cargas críticas no modo off-grid', il.pBess >= p.potCritica - 0.5, R0(p.potCritica) + ' kW críticos, ' + R0(il.pBess) + ' kW de BESS');
    add('A partida dos motores cabe na potência off-grid', il.motor ? il.partida <= il.pBess : null, il.motor ? 'até ' + R0(il.partida) + ' kW na partida' : 'nenhum motor com partida pesada informado');
    add('Unidades em paralelo dentro do limite', il.porCabine <= p.maxIlha, il.porCabine + ' por cabine, máximo ' + p.maxIlha);
    return out;
  }

  function run(input) {
    const p = clean(input);
    if (p.mercado === 'acl') { p.tPonta = p.precoLivre + p.tusdPonta; p.tFora = p.precoLivre + p.tusdFora; }
    const { e, nd, ld, sz, pl, plan, fin } = core(p);
    const ret = rows(p, [{ n: sz.n, ano: 0 }], nd, e, sz.cRate, ld);   // retenção da compra inicial, sem reposição
    const anoEol = ret.find(r => r.soh <= p.eol), anoDeficit = ret.find(r => r.cobertura < 1 - p.tolerancia / 100);
    const warns = [];
    if (nd.eCiclo <= 0) warns.push('A energia exigida por ciclo é zero: confira as premissas da estratégia.');
    if (sz.coberturaPot < 1 - 1e-9 && sz.n * p.pUnit < nd.pDim) warns.push('A potência instalada (' + Math.round(sz.pNom) + ' kW) fica abaixo da exigida (' + Math.round(nd.pDim) + ' kW).');
    if (sz.coberturaBol < 1 - p.tolerancia / 100 - 1e-9) warns.push('Com ' + sz.n + ' unidade(s) o sistema entrega ' + Math.round(sz.coberturaBol * 100) + '% da energia exigida já no início de vida.');
    const dia = profile(p, nd, e, sz, ld), il = ilha(p, nd, e, sz, plan, dia);
    return { p, eff: e, fluxo: { estudo: fluxo(e, sz.ciclo.cargaRede), cem: fluxo(e, 100) }, need: nd, size: sz, ret, planos: pl, plano: plan, fin, finAlt: finance(p, nd, e, pl[p.plano === 'aug' ? 'bol' : 'aug'], ld), sens: sens(p), ilha: il, perdaSerie: perdaSerie(p, ld),
      diesel: diesel(p, nd, e, sz), dia, carga: resumoCarga(p), checks: verificar(p, nd, { ...sz, n: plan.fleet[0].n, pNom: plan.fleet[0].n * p.pUnit, entregavel: plan.rows[0].entregavel, coberturaBol: plan.rows[0].cobertura }, dia, il), warns: warns.concat(il.warns),
      vida: { anoEol: anoEol ? anoEol.ano : null, anoGarantia: nd.ciclosAno > 0 ? p.ciclosGarantidos / nd.ciclosAno : null, anoDeficit: anoDeficit ? anoDeficit.ano : null } };
  }

  const BE = { DEF, KVA, clean, eff, fluxo, need, soh, size, plans, finance, diesel, run, inWin, parseCurve, PERFIS, PARTIDA };
  if (typeof module !== 'undefined' && module.exports) module.exports = BE; else root.BE = BE;
})(typeof window !== 'undefined' ? window : globalThis);
