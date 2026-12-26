// Interface da Calculadora BESS. Todo cálculo vem de BE.run (engine.js); o diagrama, de BD.draw (diagram.js); o fluxo de energia, de BF.draw (flow.js).
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const LS = 'bess.v2', sb = typeof getSupabaseClient === 'function' && window.supabase ? getSupabaseClient() : null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const f = (v, d = 0) => (v == null || !isFinite(v) ? '—' : (+v).toLocaleString('pt-BR', { maximumFractionDigits: d }));
  const brl = v => (v == null || !isFinite(v) ? '—' : (v < 0 ? '−' : '') + 'R$ ' + Math.abs(Math.round(v)).toLocaleString('pt-BR'));
  const pct = (v, d = 1) => (v == null || !isFinite(v) ? '—' : f(v * 100, d) + ' %');
  const anos = v => (v == null ? 'não se paga no horizonte' : f(v, 1) + ' anos');

  let raw, R, papel, user = null, sims = [];
  function load() { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } }
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(raw)); } catch (e) { /* sem armazenamento: segue sem lembrar */ } };
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3200); }

  // cargas críticas mais comuns: [nome, kW, partida]. Potências ilustrativas
  const TIPICAS = [['Servidores e rede', 5, 'nao'], ['Iluminação de emergência', 3, 'nao'], ['Câmeras e segurança', 2, 'nao'], ['Computadores e caixas', 6, 'nao'], ['Câmara fria', 15, 'suave'], ['Bomba de água', 11, 'direta'], ['Bomba de incêndio', 30, 'direta'], ['Elevador', 12, 'inversor'], ['Ar-condicionado de sala técnica', 8, 'inversor'], ['Equipamentos médicos', 20, 'nao']];
  const PART = { nao: 'Sem motor', inversor: 'Motor com inversor', suave: 'Motor com partida suave', direta: 'Motor com partida direta' };

  const HINT = {
    shift: 'Carrega fora de ponta e atende a carga no horário de ponta, quando a energia é mais cara.',
    peak: 'Descarrega só quando a carga passa do limite, para reduzir a demanda registrada.',
    diesel: 'Substitui o gerador a diesel que hoje atende a carga no horário de ponta.'
  };

  // ---------- gráfico de linhas e barras em SVG (um eixo, cores por classe) ----------
  function chart(el, cfg) {
    const W = cfg.w || 720, H = cfg.h || 300, ml = 58, mr = 14, mt = 34, mb = 30, n = cfg.labels.length, sw = (W - ml - mr) / n, cx = i => ml + sw * (i + 0.5);
    const vals = [0].concat(...cfg.series.map(s => s.data.filter(v => v != null && isFinite(v))));
    let lo = Math.min(...vals), hi = Math.max(...vals); if (hi === lo) hi = lo + 1;
    const rawStep = (hi - lo) / 5, p10 = Math.pow(10, Math.floor(Math.log10(rawStep))), q = rawStep / p10, step = (q < 1.5 ? 1 : q < 3 ? 2 : q < 7 ? 5 : 10) * p10;
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const y = v => H - mb - (v - lo) / (hi - lo) * (H - mt - mb);
    let o = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.title || 'Gráfico')}">`;
    if (cfg.band) cfg.labels.forEach((_, i) => { if (cfg.band(i)) o += `<rect x="${ml + sw * i}" y="${mt}" width="${sw}" height="${H - mt - mb}" class="band"/>`; });
    for (let v = lo; v <= hi + step / 2; v += step) o += `<line x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}" class="${Math.abs(v) < step / 1e6 ? 'axis' : 'grid'}"/><text x="${ml - 8}" y="${y(v) + 4}" class="tick" text-anchor="end">${f(v, 1)}</text>`;
    const every = Math.ceil(n / 16);
    cfg.labels.forEach((l, i) => { if (i % every === 0) o += `<text x="${cx(i)}" y="${H - mb + 16}" class="tick" text-anchor="middle">${esc(l)}</text>`; });
    o += `<text x="12" y="${mt - 14}" class="tick">${esc(cfg.unit || '')}</text>`;
    let lx = ml + 60;
    cfg.series.forEach(s => {
      const pts = s.data.map((v, i) => (v == null ? null : [cx(i), y(v)]));
      if (s.kind === 'bar') s.data.forEach((v, i) => { if (v) o += `<rect x="${cx(i) - sw * 0.3}" y="${Math.min(y(v), y(0))}" width="${sw * 0.6}" height="${Math.max(Math.abs(y(v) - y(0)), 1)}" rx="2" class="${s.cls}${s.sign && v < 0 ? ' neg' : ''}"/>`; });
      else o += `<path d="${pts.map((p, i) => (p ? (i && pts[i - 1] ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1) : '')).join('')}" class="ln ${s.cls}${s.kind === 'dash' ? ' dash' : ''}"/>`;
      o += (s.kind === 'bar' ? `<rect x="${lx}" y="${mt - 24}" width="14" height="10" rx="2" class="${s.cls}"/>` : `<line x1="${lx}" x2="${lx + 18}" y1="${mt - 19}" y2="${mt - 19}" class="ln ${s.cls}${s.kind === 'dash' ? ' dash' : ''}"/>`) +
        `<text x="${lx + 24}" y="${mt - 15}" class="leg">${esc(s.name)}</text>`;
      lx += 34 + s.name.length * 6.6;
    });
    o += `<line id="xh" x1="0" x2="0" y1="${mt}" y2="${H - mb}" class="xh" visibility="hidden"/></svg><div class="tip" hidden></div>`;
    el.innerHTML = o;
    const svg = $('svg', el), tip = $('.tip', el), xh = $('#xh', el);
    el.onpointermove = e => {
      const rc = svg.getBoundingClientRect(), i = Math.floor(((e.clientX - rc.left) / rc.width * W - ml) / sw);
      if (i < 0 || i >= n) { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); return; }
      xh.setAttribute('x1', cx(i)); xh.setAttribute('x2', cx(i)); xh.setAttribute('visibility', 'visible');
      tip.innerHTML = '<b>' + esc((cfg.tipLabel || (l => l))(cfg.labels[i])) + '</b>' + cfg.series.map(s => '<div><span>' + esc(s.name) + '</span><span>' + (cfg.fmt || (v => f(v, 1)))(s.data[i]) + '</span></div>').join('');
      tip.hidden = false; const px = e.clientX - rc.left; tip.style.left = (px > rc.width / 2 ? px - tip.offsetWidth - 14 : px + 14) + 'px';
    };
    el.onpointerleave = () => { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); };
  }
  // barras horizontais em HTML: [{label, value, text, cls, id}]
  function bars(el, rows) {
    const max = Math.max(...rows.map(r => Math.abs(r.value)), 1e-9);
    el.innerHTML = rows.map(r => '<div class="bar-row"' + (r.id ? ' data-etapa="' + r.id + '"' : '') + '><span>' + esc(r.label) + '</span><div class="track"><i class="' + (r.cls || 'c-bess') + '" style="width:' + (Math.abs(r.value) / max * 100).toFixed(1) + '%"></i></div><b>' + esc(r.text) + '</b></div>').join('');
  }
  const table = (el, rows, head) => { el.innerHTML = (head ? '<thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead>' : '') + '<tbody>' + rows.map(r => '<tr' + (r.cls ? ' class="' + r.cls + '"' : '') + '>' + (r.cells || r).map((c, i) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody>'; };

  // etapa do perfil de carga: galeria, curva do dia e leitura
  function carga(p) {
    const c = R.carga, peak = p.estrategia === 'peak', pts = a => { const m = Math.max(...a) || 1; return a.map((v, i) => (i * 96 / (a.length - 1)).toFixed(1) + ',' + (40 - v / m * 36).toFixed(1)).join(' '); };
    const itens = Object.entries(BE.PERFIS).map(([k, x]) => [k, x.label, x.nota, x.shape]);
    if (p.horas) itens.push(['manual', 'Ajustado por você', 'Hora a hora', p.horas]);
    if (p.curva) itens.push(['medida', 'Medição importada', p.curva.nome || 'Memória de massa', p.curva.tip]);
    const foco = document.activeElement && document.activeElement.dataset.p;
    $('#perfis').innerHTML = itens.map(([k, l, n, a]) => '<button type="button" data-p="' + k + '" aria-pressed="' + (k === p.perfil) + '"><svg viewBox="0 0 96 42" preserveAspectRatio="none" aria-hidden="true"><rect x="' + p.pontaIni * 4 + '" y="0" width="' + Math.min(p.pontaDur, 24 - p.pontaIni) * 4 + '" height="42" class="band"/><polyline points="' + pts(a) + '"/></svg><b>' + esc(l) + '</b><span>' + esc(n) + '</span></button>').join('');
    if (foco) { const b = $('#perfis [data-p="' + foco + '"]'); if (b) b.focus(); }
    const fixo = p.perfil === 'manual' || p.perfil === 'medida', ip = $('[data-k=picoMedido]'); ip.disabled = fixo; if (fixo) ip.value = Math.round(p.picoMedido * 10) / 10;
    $('#pico-hint').textContent = p.perfil === 'medida' ? 'Lido da medição importada.' : p.perfil === 'manual' ? 'Vem dos valores que você ajustou hora a hora.' : 'Está na fatura como demanda medida ou registrada. O perfil é ilustrativo e se ajusta a esse pico.';
    $('#carga-facts').innerHTML = [['Consumo no dia', f(c.kwhDia) + ' kWh'], ['Consumo na ponta', f(c.ponta) + ' kWh (' + pct(c.pontaPct, 0) + ')'], ['Fator de carga', pct(c.fator, 0)]].map(([l, v]) => '<div><small>' + l + '</small><strong>' + v + '</strong></div>').join('');
    const a = peak ? c.max : c.tip, lb = a.map((_, i) => hm(i * c.dt)), series = [{ name: p.perfil === 'medida' ? (peak ? 'Dia de maior pico' : 'Dia útil médio') : 'Carga', data: a, kind: 'line', cls: 'c-carga' }];
    if (peak) series.push({ name: 'Limite desejado', data: a.map(() => p.limite), kind: 'dash', cls: 'c-alt' });
    chart($('#ch-carga'), { title: 'Curva de carga do dia', unit: 'kW', h: 260, labels: lb, tipLabel: l => l, fmt: v => f(v) + ' kW', band: i => BE.inWin(i * c.dt, p.pontaIni, p.pontaDur), series });
    $$('#horas input').forEach((el, h) => { if (el !== document.activeElement) el.value = Math.round(c.horas[h] * 10) / 10; });
  }
  const hm = t => Math.floor(t) + 'h' + (t % 1 ? String(Math.round(t % 1 * 60)).padStart(2, '0') : '');
  // lista de cargas críticas: redesenhada só quando linhas entram ou saem, para não perder o foco
  function criticas() {
    const l = BE.clean(raw).criticas, el = $('#crit-lista'), ip = $('#pot-critica'); ip.disabled = l.length > 0; if (l.length) ip.value = BE.clean(raw).potCritica;
    if (el.dataset.n === String(l.length) && el.contains(document.activeElement)) return;
    el.dataset.n = l.length;
    el.innerHTML = l.length ? '<table class="tbl crit"><thead><tr><th>Carga</th><th>Potência (kW)</th><th>Partida</th><th></th></tr></thead><tbody>' + l.map((c, i) => '<tr data-i="' + i + '"><td><input class="inp" data-c="nome" maxlength="60" aria-label="Nome da carga" value="' + esc(c.nome) + '"></td><td><input class="inp" type="number" min="0" step="0.5" data-c="kw" aria-label="Potência em kW" value="' + c.kw + '"></td><td><select class="inp" data-c="partida" aria-label="Tipo de partida">' + Object.entries(PART).map(([k, t]) => '<option value="' + k + '"' + (k === c.partida ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></td><td><button type="button" class="x no-print" data-rm="' + i + '" aria-label="Remover ' + esc(c.nome) + '">×</button></td></tr>').join('') + '</tbody></table>' : '<p class="hint">Lista vazia: vale o total informado ao lado.</p>';
  }

  // ---------- fluxo de energia: desenho, conta e animação ----------
  // passo null = quadro completo. O estado fica fora do SVG porque cada edição redesenha tudo.
  const fx = { base: 'estudo', modo: 'ciclo', passo: null, tocando: false, foco: null, timer: 0 }, FX_MS = 1300;
  const fluxoAtual = () => R.fluxo[R.fluxo.estudo.entrada > 0 ? fx.base : 'cem'];
  function fluxo() {
    const e = R.eff, F = fluxoAtual(), N = F.ida.length, vazio = !(R.fluxo.estudo.entrada > 0), casas = F.entrada < 10 ? 2 : 1, k = v => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }), p2 = v => f(v * 100, 2) + ' %';
    bars($('#rte'), F.perdas.map(x => ({ id: x.id, label: x.label, value: x.total, text: '−' + x.pp.toFixed(2).replace('.', ',') + ' p.p. · ' + k(x.total) + ' kWh', cls: 'c-neg' })).concat([{ label: 'Rendimento total', value: 0, text: pct(F.rte), cls: 'c-bess' }]));
    $('#fx-nota').textContent = vazio ? 'O ciclo deste estudo está sem energia. Os valores abaixo são para cada 100 kWh da rede.' : F === R.fluxo.cem ? 'Para cada 100 kWh retirados da rede, com os rendimentos deste estudo.' : 'Um ciclo do sistema dimensionado, no início da vida útil.';
    $('#fx-base [data-v=estudo]').disabled = vazio;
    $('#fx-facts').innerHTML = [['Retirado da rede', k(F.entrada) + ' kWh', 0], ['Guardado nas células', k(F.guardado) + ' kWh', N], ['Entregue à carga', k(F.entregue) + ' kWh', 2 * N + 1], ['Rendimento de ida e volta', pct(F.rte), 2 * N + 2]].map(([l, v, n]) => '<div><small>' + l + '</small><strong data-passo="' + n + '">' + v + '</strong></div>').join('');
    $('#fluxo').innerHTML = BF.draw(F, { tema: 'tela' }).svg;
    const linha = (nome, l, total, n) => '<div data-passo="' + n + '"><b>' + nome + '</b><span class="fatores">' + l.map(x => '<span data-etapa="' + x.id + '">' + p2(x.eta) + '<small>' + esc(x.label) + '</small></span>').join('<i>×</i>') + '<i>=</i></span><strong>' + p2(total) + '</strong></div>';
    $('#fx-conta').innerHTML = linha('Ida', F.ida, F.etaIda, N) + linha('Volta', F.volta, F.etaVolta, 2 * N + 1) +
      '<div class="total" data-passo="' + (2 * N + 2) + '"><b>Ida × volta</b><span class="fatores"><span>' + p2(F.etaIda) + '<small>Ida</small></span><i>×</i><span>' + p2(F.etaVolta) + '<small>Volta</small></span><i>=</i></span><strong>' + pct(F.rte) + '<small>sem auxiliares: ' + pct(F.rteSemAux) + '</small></strong></div>';
    table($('#fx-tbl'), F.perdas.map(x => [esc(x.label), x.id === 'aux' ? '—' : k(x.ida), k(x.volta), k(x.total), f(x.pp, 2)]).concat([{ cls: 'hl', cells: ['Total', k(F.total.ida), k(F.total.volta), k(F.total.total), f(F.total.pp, 2)] }]), ['Etapa', 'Ida (kWh)', 'Volta (kWh)', 'Total (kWh)', '% do que saiu da rede']);
    const it = e.items; table($('#fx-front'), [['Só a bateria, em corrente contínua', it[0]], ['Com o conversor', it[1]], ['No ponto de conexão, sem auxiliares', it[3]], ['No ponto de conexão, com auxiliares', it[4]]].map(([l, x]) => [l, f(x.depois, 1) + ' %']), ['Onde se mede', 'Rendimento']);
    fluxoEstado();
  }
  // mostra o passo atual: o que ainda não aconteceu fica oculto e o outro sentido, esmaecido
  function fluxoEstado() {
    const el = $('#fluxo-bloco'), N = fluxoAtual().ida.length, s = fx.passo, fim = 2 * N + 2, sentido = s == null ? (fx.modo === 'ciclo' ? null : fx.modo) : s <= N ? 'ida' : s < fim ? 'volta' : null;
    $$('[data-passo]', el).forEach(x => x.classList.toggle('off', s != null && +x.dataset.passo > s));
    $$('[data-sentido]', el).forEach(x => x.classList.toggle('dim', sentido != null && x.dataset.sentido !== sentido));
    $$('[data-pontos]', el).forEach(x => { x.classList.toggle('on', x.dataset.pontos === sentido); x.classList.toggle('corre', s != null); });
    el.classList.toggle('pausado', !fx.tocando);
    const nv = s == null ? (fx.modo === 'volta' ? 0.06 : 1) : s <= N ? Math.max(s / N, 0.06) : Math.max(1 - (s - N) / N, 0.06); $('.nivel', el).style.transform = 'scaleY(' + nv + ')';
    $('#fx-play').textContent = fx.tocando ? '❚❚ Pausar' : s == null ? '▶ Reproduzir' : '▶ Continuar';
    $$('#fx-modo button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === fx.modo)); $$('#fx-base button').forEach(b => b.setAttribute('aria-pressed', R.fluxo[b.dataset.v] === fluxoAtual()));
    fluxoFoco(fx.foco);
  }
  function fluxoFoco(id) { fx.foco = id; $$('#s-rte [data-etapa], #s-rte label').forEach(x => x.classList.toggle('foco', !!id && etapaDe(x) === id)); }
  const CAMPO_ETAPA = { rteBat: 'bateria', pcs: 'pcs', trafo: 'trafo', nTrafos: 'trafo', cabos: 'cabos', aux: 'aux' };
  function etapaDe(el) {   // etapa de um equipamento, de uma linha da lista ou de um campo
    const x = el && el.closest && el.closest('#s-rte [data-etapa], #s-rte label'); if (!x) return null;
    return x.dataset.etapa || CAMPO_ETAPA[($('[data-k]', x) || { dataset: {} }).dataset.k] || null;
  }
  function fluxoAnda() {
    clearTimeout(fx.timer); if (!fx.tocando || document.hidden) return;
    fx.timer = setTimeout(() => { if (++fx.passo > 2 * fluxoAtual().ida.length + 2) { fx.passo = null; fx.tocando = false; } fluxoEstado(); fluxoAnda(); }, FX_MS);
  }
  function fluxoToca(sim) { fx.visto = true; fx.tocando = sim; if (sim && fx.passo == null) { fx.passo = 0; fx.modo = 'ciclo'; } fluxoEstado(); fluxoAnda(); }
  function fluxoInit() {
    const sec = $('#s-rte'), calmo = matchMedia('(prefers-reduced-motion: reduce)');
    $('#fx-play').addEventListener('click', () => fluxoToca(!fx.tocando));
    $('#fx-modo').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; fx.modo = b.dataset.v; fx.passo = null; fluxoToca(false); });
    $('#fx-base').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { fx.base = b.dataset.v; fluxo(); } });
    $('#fx-png').addEventListener('click', () => png(BF.draw(fluxoAtual(), { titulo: 'O caminho da energia em um ciclo: rendimento de ida e volta de ' + pct(R.eff.rte), subtitulo: [R.p.nome, 'sem auxiliares: ' + pct(fluxoAtual().rteSemAux)].filter(Boolean).join(' · ') })).then(b => dl(b, 'png', 'fluxo-de-energia-bess')).catch(() => toast('Não consegui gerar a imagem.')));
    document.addEventListener('visibilitychange', fluxoAnda);
    // campo, linha da lista e equipamento se destacam juntos; ao sair do mouse, volta o destaque de quem tem o foco
    const doFoco = () => (sec.contains(document.activeElement) ? etapaDe(document.activeElement) : null);
    sec.addEventListener('pointerover', e => fluxoFoco(etapaDe(e.target) || doFoco())); sec.addEventListener('pointerleave', () => fluxoFoco(doFoco()));
    sec.addEventListener('focusin', e => fluxoFoco(etapaDe(e.target))); sec.addEventListener('focusout', () => fluxoFoco(null));
    const vai = e => { const q = e.target.closest('[data-campo]'); if (!q) return; e.preventDefault(); const c = $('#s-rte [data-k=' + q.dataset.campo + ']'); c.focus({ preventScroll: true }); c.scrollIntoView({ block: 'center', behavior: calmo.matches ? 'auto' : 'smooth' }); };
    $('#fluxo').addEventListener('click', vai); $('#fluxo').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') vai(e); });
    if (calmo.matches) return;
    const io = new IntersectionObserver(es => { if (!es.some(x => x.isIntersecting)) return; io.disconnect(); if (!fx.visto) fluxoToca(true); }, { threshold: 0.6 }); io.observe($('#fluxo'));   // toca uma vez, ao aparecer
  }

  // ---------- desenho ----------
  function render() {
    R = BE.run(raw); const p = R.p, sz = R.size, nd = R.need, e = R.eff, plano = R.plano, fin = R.fin, n0 = plano.fleet[0].n;
    $$('#est button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === p.estrategia));
    $$('#plano button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === p.plano));
    $$('#topo button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === p.planta.topologia));
    $$('[data-est]').forEach(el => { el.hidden = el.dataset.est !== p.estrategia; });
    $$('[data-mod]').forEach(el => { el.hidden = el.dataset.mod !== p.modalidade; });
    $('#est-hint').textContent = HINT[p.estrategia];
    $$('[data-mer]').forEach(el => { el.hidden = el.dataset.mer !== p.mercado; });
    $$('[data-nec]').forEach(el => { el.hidden = el.dataset.nec !== p.necessidade; });
    $$('#nec button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === p.necessidade));
    $$('.bk button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === p.backup));
    $$('[data-backup]').forEach(el => { el.hidden = p.backup !== 'sim'; });
    $('#nec-hint').textContent = (p.necessidade === 'perfil' ? 'Pela curva de carga: ' : 'Pelos valores informados: ') + f(nd.eCiclo) + ' kWh por ciclo, até ' + f(nd.pReq) + ' kW.';
    carga(p);
    $('#pl-ger-wrap').hidden = !p.planta.gerador; $('#pl-gert').value = p.planta.gerTensao; $('#pl-kva-rot').textContent = p.planta.gerTensao === 'mt' ? 'Transformador do gerador (kVA)' : 'Potência do gerador (kVA)';
    $('#curva-del').hidden = !p.curva;
    $('#curva-info').textContent = p.curva ? '✓ ' + (p.curva.nome || 'Medição importada') + ': ' + f(p.curva.dias) + ' dia(s) completo(s), pico de ' + f(Math.max(...p.curva.max)) + ' kW.' + (p.perfil === 'medida' ? '' : ' Está guardada, mas o estudo usa outro perfil.') : 'Nenhuma medição importada.';

    $('#kpis').innerHTML = [
      ['Unidades', f(n0) + (plano.unidades > n0 ? ' + ' + f(plano.unidades - n0) : ''), plano.unidades > n0 ? 'no início e em reposições' : f(p.eUnit) + ' kWh · ' + f(p.pUnit) + ' kW cada'],
      ['Potência instalada', f(n0 * p.pUnit) + ' kW', 'exigida: ' + f(nd.pReq, 1) + ' kW'],
      ['Energia nominal', f(n0 * p.eUnit) + ' kWh', 'por ciclo: ' + f(nd.eCiclo, 1) + ' kWh'],
      ['Rendimento de ida e volta', pct(e.rte), 'no ponto de conexão'],
      ['Economia no 1º ano', brl(fin.economiaAno1), f(nd.ciclosAno) + ' ciclos por ano'],
      ['Retorno simples', fin.payback == null ? 'não se paga' : f(fin.payback, 1) + ' anos', 'investimento: ' + brl(fin.capexInicial)],
      ['Valor presente líquido', brl(fin.vpl), fin.tir == null ? 'sem taxa interna de retorno' : 'taxa interna: ' + f(fin.tir, 1) + ' % ao ano']
    ].map(([l, v, s]) => '<div class="kpi"><small>' + l + '</small><strong>' + v + '</strong><em>' + s + '</em></div>').join('');
    $('#warns').innerHTML = R.warns.concat(R.dia.warns).map(w => '<div class="warn">⚠ ' + esc(w) + '</div>').join('');

    // 2. dimensionamento
    const auto = p.necessidade === 'perfil', first = p.estrategia === 'peak'
      ? auto ? [['Potência exigida', 'maior pico da curva − limite', f(nd.pReq, 1) + ' kW'], ['Energia por ciclo', 'área da curva acima do limite', f(nd.eCiclo, 1) + ' kWh']] : [['Potência exigida', 'pico − limite', f(nd.pReq, 1) + ' kW'], ['Energia por ciclo', 'potência × duração × fator de forma', f(nd.eCiclo, 1) + ' kWh']]
      : p.estrategia === 'diesel'
        ? [['Energia por ciclo', auto ? 'carga da curva atendida pelo gerador' : 'potência do gerador × horas', f(nd.eCiclo, 1) + ' kWh'], ['Potência exigida', 'potência atendida pelo gerador', f(nd.pReq, 1) + ' kW']]
        : [['Energia por ciclo', auto ? f(p.cobertura) + ' % do consumo da curva na ponta' : 'energia do período ÷ dias ÷ ciclos por dia', f(nd.eCiclo, 1) + ' kWh'], ['Potência exigida', auto ? 'maior descarga para entregar essa energia na ponta' : 'energia por ciclo ÷ duração da ponta', f(nd.pReq, 1) + ' kW']];
    if (p.backup === 'sim') first.push(['Reserva para backup', 'cargas críticas × horas de reserva', f(nd.reserva, 1) + ' kWh']);
    const unit = sz.nE > 0 ? nd.eExig / sz.nE : 0;
    table($('#memoria'), first.concat([
      ['Rendimento na descarga', 'bateria, conversor, transformadores, cabos e auxiliares', pct(e.etaD)],
      ['Energia entregável por unidade', 'energia × profundidade × saúde' + (p.anoProjeto ? ' no ano ' + f(p.anoProjeto) : '') + ' × rendimento', f(unit, 1) + ' kWh'],
      ['Unidades pela energia', (nd.reserva ? '(energia por ciclo + reserva)' : 'energia por ciclo') + ' ÷ entregável por unidade', f(sz.nE, 2)],
      ['Unidades pela potência', (nd.pDim > nd.pReq ? 'cargas críticas' : 'potência exigida') + ' ÷ potência da unidade', f(sz.nP, 2)],
      { cls: 'hl', cells: ['Unidades adotadas', 'o maior dos dois, com déficit aceito de ' + f(p.tolerancia, 1) + ' %; limita a ' + sz.limitante, '<strong>' + f(sz.n) + '</strong>'] },
      ['Capacidade instalada', 'unidades × valores nominais', f(sz.eNom) + ' kWh · ' + f(sz.pNom) + ' kW'],
      ['Taxa de uso', 'potência usada ÷ energia nominal', f(sz.cRate, 2) + ' C']
    ]), ['Grandeza', 'Como se calcula', 'Valor']);
    table($('#opcoes'), sz.opcoes.map(o => ({ cls: o.n === sz.n ? 'hl' : '', cells: [f(o.n) + (o.n === sz.n ? ' (adotado)' : ''), pct(Math.min(o.cobertura, 9.99), 0), o.cobertura >= 1 ? 'atende com folga de ' + pct(o.cobertura - 1, 0) : 'faltam ' + pct(1 - o.cobertura, 0)] })), ['Unidades', 'Cobertura', 'Leitura']);
    const c = sz.ciclo;
    bars($('#ciclo'), [{ label: 'Recarga pela rede', value: c.cargaRede, text: f(c.cargaRede, 1) + ' kWh', cls: 'c-rede' }, { label: 'Entregue à carga', value: c.entregue, text: f(c.entregue, 1) + ' kWh', cls: 'c-bess' }, { label: 'Perdas no ciclo', value: c.perdas, text: f(c.perdas, 1) + ' kWh', cls: 'c-neg' }]);

    // 3. operação
    const d = R.dia, hrs = d.carga.map((_, i) => hm(i * d.dt));
    $('#dia-hint').textContent = (p.perfil === 'medida' ? (p.estrategia === 'peak' ? 'Dia de maior pico da medição.' : 'Dia útil médio da medição.') : 'Dia típico: ' + (p.perfil === 'manual' ? 'curva ajustada por você' : BE.PERFIS[p.perfil].label.toLowerCase()) + ', pico de ' + f(p.picoMedido) + ' kW.') + ' A descarga nunca passa do consumo do instante: energia armazenada da rede não pode ser injetada (REN ANEEL 1.191/2026).';
    chart($('#ch-dia'), { title: 'Dia típico', unit: 'kW', w: 1180, h: 320, labels: hrs, tipLabel: l => l + ' às ' + hm((hrs.indexOf(l) + 1) * d.dt), fmt: v => f(v, 0) + ' kW',
      band: p.estrategia === 'peak' ? null : i => BE.inWin(i * d.dt, p.pontaIni, p.pontaDur),
      series: [{ name: 'BESS (+ descarga, − recarga)', data: d.bess, kind: 'bar', cls: 'c-bess' }, { name: 'Carga', data: d.carga, kind: 'dash', cls: 'c-carga' }, { name: 'Rede com BESS', data: d.rede, kind: 'line', cls: 'c-rede' }] });
    const rec = Math.max(...d.bess.map(v => -v), 0);
    $('#dia-facts').innerHTML = [['Pico da rede', f(d.picoAntes) + ' → ' + f(d.picoDepois) + ' kW'], ['Maior descarga', f(Math.max(...d.bess), 0) + ' kW'], ['Potência de recarga', f(rec) + ' kW'], ['Uso dos transformadores', pct(d.usoTrafo, 0)],
      ['Duração da descarga', f(c.horasDescarga, 1) + ' h']].map(([l, v]) => '<div><small>' + l + '</small><strong>' + v + '</strong></div>').join('');

    table($('#checks'), R.checks.map(x => ['<span class="st ' + (x.ok == null ? 'na' : x.ok ? 'ok' : 'no') + '">' + (x.ok == null ? 'Não se aplica' : x.ok ? '✓ Atende' : '! Rever') + '</span>', esc(x.nome), esc(x.valor)]), ['Situação', 'O que foi conferido', 'Valor']);
    const il = R.ilha, hr = x => (x == null ? '—' : f(x, 1) + ' h');
    $('#bk-hint').textContent = p.backup === 'sim' ? (p.planta.topologia === 'atual' ? 'A topologia escolhida no diagrama é a situação atual, sem BESS: não há backup nela.' : 'O diagrama ganha uma cabine de transferência e uma barra crítica: só o que estiver ligado nela continua funcionando.' + (p.autonomia ? '' : ' Com 0 horas garantidas, uma falta logo depois da descarga diária encontra a bateria vazia.')) : 'O BESS entra direto no quadro geral e desliga quando falta rede. O diagrama fica sem cabine de transferência.';
    $('#ilha-facts').innerHTML = !il.ativo ? '' : [['Autonomia com a bateria cheia', hr(il.autonomiaCheia)], ['Autonomia logo após a descarga diária', hr(il.autonomiaPosCiclo)], ['Potência disponível sem rede', f(il.pBess) + ' kW']]
      .map(([l, v]) => '<div><small>' + l + '</small><strong>' + v + '</strong></div>').join('');

    // 4. eficiência
    fluxo();

    // 5. vida útil
    const v = R.vida, ys = R.ret.map(r => String(r.ano));
    $('#vida-facts').innerHTML = [
      ['Fim de vida pelo estado de saúde', v.anoEol == null ? 'depois do horizonte' : 'no ano ' + f(v.anoEol)],
      ['Ciclos garantidos atingidos', v.anoGarantia == null ? '—' : 'no ano ' + f(v.anoGarantia, 1)],
      ['Entrega abaixo do exigido, sem reposição', v.anoDeficit == null ? 'não ocorre no horizonte' : 'a partir do ano ' + f(v.anoDeficit)]
    ].map(([l, x]) => '<div><small>' + l + '</small><strong>' + x + '</strong></div>').join('');
    chart($('#ch-vida'), { title: 'Energia entregável por ciclo ao longo dos anos', unit: 'kWh por ciclo', labels: ys, tipLabel: l => 'Ano ' + l, fmt: x => f(x, 0) + ' kWh',
      series: [{ name: 'Entregável, sem reposição', data: R.ret.map(r => r.entregavel), kind: 'line', cls: 'c-bess' }, { name: 'Exigido', data: R.ret.map(r => r.exigido), kind: 'dash', cls: 'c-carga' }] });
    table($('#vida-tbl'), R.ret.map(r => [f(r.ano), f(r.ciclosAcum), pct(r.soh / 100), f(r.util, 0), f(r.entregavel, 0), pct(r.cobertura, 0)]), ['Ano', 'Ciclos acumulados', 'Estado de saúde', 'Energia útil (kWh)', 'Entregável (kWh)', 'Cobertura']);

    // 6. reposição
    const A = R.planos.aug, B = R.planos.bol, fa = p.plano === 'aug' ? fin : R.finAlt, fb = p.plano === 'bol' ? fin : R.finAlt;
    table($('#aug-cmp'), [
      ['Unidades no início', f(A.fleet[0].n), f(B.fleet[0].n)], ['Unidades no total', f(A.unidades), f(B.unidades)],
      ['Investimento, valor presente', brl(A.vpCapex), brl(B.vpCapex)], ['Valor presente líquido', brl(fa.vpl), brl(fb.vpl)], ['Retorno simples', anos(fa.payback), anos(fb.payback)]
    ], ['', 'Acrescentar ao longo dos anos', 'Comprar a mais no início']);
    $('#aug-sched').innerHTML = '<h3>Cronograma do plano escolhido</h3><ul class="notes">' + plano.fleet.map(k => '<li>Ano ' + f(k.ano) + ': ' + (k.ano ? '+' : '') + f(k.n) + ' unidade(s), ' + f(k.n * p.eUnit) + ' kWh</li>').join('') + '</ul>';
    chart($('#ch-aug'), { title: 'Entregável com o plano escolhido', unit: 'kWh por ciclo', labels: ys, tipLabel: l => 'Ano ' + l, fmt: x => f(x, 0) + ' kWh',
      series: [{ name: 'Com o plano escolhido', data: plano.rows.map(r => r.entregavel), kind: 'line', cls: 'c-rede' }, { name: 'Sem reposição', data: R.ret.map(r => r.entregavel), kind: 'line', cls: 'c-bess' }, { name: 'Exigido', data: plano.rows.map(r => r.exigido), kind: 'dash', cls: 'c-carga' }] });

    // 7. diesel
    const dz = R.diesel;
    table($('#diesel-tbl'), [['Energia atendida por ano', f(dz.energia) + ' kWh'], ['Diesel consumido', f(dz.litros) + ' L'], ['Custo por kWh com gerador', 'R$ ' + f(dz.kwhDiesel, 2)], ['Custo por kWh com BESS', 'R$ ' + f(dz.kwhBess, 2)],
      { cls: 'hl', cells: ['Economia por ano', '<strong>' + brl(dz.economia) + '</strong>'] }, ['Emissão evitada por ano', f((dz.co2Diesel - dz.co2Bess) / 1000, 1) + ' t CO₂']]);
    bars($('#diesel-bars'), [{ label: 'Gerador a diesel', value: dz.custoDiesel, text: brl(dz.custoDiesel), cls: 'c-alt' }, { label: 'BESS (recarga)', value: dz.custoBess, text: brl(dz.custoBess), cls: 'c-bess' }]);
    bars($('#diesel-co2'), [{ label: 'Gerador a diesel', value: dz.co2Diesel, text: f(dz.co2Diesel / 1000, 1) + ' t CO₂', cls: 'c-alt' }, { label: 'BESS (rede)', value: dz.co2Bess, text: f(dz.co2Bess / 1000, 1) + ' t CO₂', cls: 'c-bess' }]);

    // 8. financeiro
    table($('#fin-tbl'), [['Investimento inicial', brl(fin.capexInicial)], ['Investimento total, com reposições', brl(fin.capexTotal)], ['Economia no 1º ano', brl(fin.economiaAno1)],
      ['Retorno simples', anos(fin.payback)], ['Retorno descontado', anos(fin.paybackDesc)], { cls: 'hl', cells: ['Valor presente líquido', '<strong>' + brl(fin.vpl) + '</strong>'] },
      ['Taxa interna de retorno', fin.tir == null ? 'não existe' : f(fin.tir, 1) + ' % ao ano'], ['Custo nivelado da energia entregue', fin.lcos == null ? '—' : 'R$ ' + f(fin.lcos, 2) + ' por kWh']]);
    if (R.perdaSerie) $('#fin-tbl').insertAdjacentHTML('beforeend', '<tr><td>Perda permanente nos transformadores em série, já descontada</td><td>' + brl(R.perdaSerie) + ' por ano</td></tr>');
    table($('#sens'), R.sens.map(x => [x.label + ' (' + x.faixa + ')', brl(x.baixo), brl(x.alto)]), ['Premissa', 'Para baixo', 'Para cima']);
    chart($('#ch-fin'), { title: 'Fluxo de caixa acumulado', unit: 'R$ mil, acumulado', labels: fin.linhas.map(l => String(l.ano)), tipLabel: l => 'Ano ' + l, fmt: x => brl(x * 1000),
      series: [{ name: 'Saldo acumulado', data: fin.linhas.map(l => l.acumulado / 1000), kind: 'bar', cls: 'c-bess', sign: true }] });
    table($('#fin-flow'), fin.linhas.map(l => [f(l.ano), brl(l.economia), brl(-l.opex), brl(-l.capex), brl(l.fluxo), brl(l.acumulado)]), ['Ano', 'Economia', 'Operação', 'Investimento', 'Fluxo', 'Acumulado']);

    // 9. diagrama
    const alvo = { ...p.planta, n: n0, pUnit: p.pUnit, backup: p.backup, potCritica: p.potCritica }, op = { titulo: BD.titulo(alvo),
      subtitulo: [p.nome || 'Estudo', p.planta.topologia === 'atual' ? '' : f(n0) + ' BESS de ' + f(p.pUnit) + ' kW / ' + f(p.eUnit) + ' kWh', p.modelo].filter(Boolean).join(' · ') };
    const dg = BD.draw(alvo, { ...op, tema: 'tela' }); papel = () => BD.draw(alvo, op);
    $('#diagram').style.setProperty('--dg-w', Math.round(dg.w * 0.8) + 'px');
    $('#diagram').innerHTML = dg.svg; $('#diag-desc').textContent = dg.descricao;
    $('#diag-notes').innerHTML = dg.notes.map(x => '<li>' + esc(x) + '</li>').join('');
  }

  // ---------- entradas ----------
  function fill() {   // escreve o estado nos campos (na carga, ao recomeçar e ao abrir um estudo)
    const p = BE.clean(raw);
    $$('[data-k]').forEach(el => { el.value = p[el.dataset.k]; });
    $('#pl-trafos').value = p.planta.trafos.join(', '); $('#pl-ger').checked = p.planta.gerador; $('#pl-kva').value = p.planta.kvaGerador; $('#pl-fv').value = p.planta.fv || 0; $('#curva').value = ''; $('#crit-lista').dataset.n = ''; criticas();
  }
  const planta = () => (raw.planta = raw.planta && typeof raw.planta === 'object' ? raw.planta : {});
  let timer;
  const changed = () => { save(); clearTimeout(timer); timer = setTimeout(render, 60); };

  // ---------- diagrama: exportação ----------
  // os arquivos saem na versão clara, para relatório, slide e impressão
  const svgText = (d = papel()) => d.svg.replace('<svg ', '<svg width="' + d.w * 2 + '" height="' + d.h * 2 + '" ');
  function png(d) {
    return new Promise((ok, no) => {
      const img = new Image(), url = URL.createObjectURL(new Blob([svgText(d)], { type: 'image/svg+xml' }));
      img.onload = () => { const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0); URL.revokeObjectURL(url); cv.toBlob(ok, 'image/png'); };
      img.onerror = no; img.src = url;
    });
  }
  function dl(blob, ext, nome) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = nome ? nome + '.' + ext : ((raw.nome || 'diagrama-bess') + '-' + BE.clean(raw).planta.topologia).replace(/[\\/:*?"<>|]+/g, '').trim() + '.' + ext; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- estudos salvos (Supabase, tabela bes_simulations) ----------
  async function loadSims() {
    const { data, error } = await sb.from('bes_simulations').select('id, name, inputs').order('updated_at', { ascending: false });
    sims = error ? [] : data || [];
    $('#sim').innerHTML = '<option value="">(não salvo)</option>' + sims.map(s => '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>').join('');
  }
  async function saveSim() {
    const name = (prompt('Nome do estudo', raw.nome || 'Estudo 1') || '').trim(); if (!name) return;
    const old = sims.find(s => s.name === name), row = { user_id: user.id, name, inputs: BE.clean(raw), outputs: { unidades: R.plano.unidades, potencia_kw: R.size.pNom, energia_kwh: R.size.eNom, vpl: R.fin.vpl } };
    const q = old ? sb.from('bes_simulations').update(row).eq('id', old.id) : sb.from('bes_simulations').insert(row);
    const { error } = await q; if (error) return toast('Não consegui salvar: ' + error.message);
    await loadSims(); const now = sims.find(s => s.name === name); if (now) $('#sim').value = now.id; toast('Estudo salvo.');
  }

  async function init() {
    $('#horas').innerHTML = Array.from({ length: 24 }, (_, h) => '<label>' + h + 'h<input class="inp" type="number" min="0" step="any" data-h="' + h + '"></label>').join('');
    $('#crit-add').innerHTML = TIPICAS.map((t, i) => '<button type="button" data-t="' + i + '">+ ' + t[0] + '</button>').join('') + '<button type="button" data-t="-1">+ Outra carga</button>';
    raw = load(); fill(); render(); fluxoInit();
    document.addEventListener('input', e => {
      const el = e.target;
      if (el.dataset.k) { raw.necessidade = R.p.necessidade; raw[el.dataset.k] = el.type === 'number' ? (el.value === '' ? null : +el.value) : el.value; changed(); }
      else if (el.dataset.h) { if (el.value !== '') { const h = R.carga.horas.slice(); h[+el.dataset.h] = Math.max(+el.value || 0, 0); raw.horas = h; raw.perfil = 'manual'; changed(); } }
      else if (el.dataset.c) { const l = BE.clean(raw).criticas, i = +el.closest('[data-i]').dataset.i; l[i][el.dataset.c] = el.dataset.c === 'kw' ? +el.value : el.value; raw.criticas = l; criticas(); changed(); }
      else if (el.id === 'pl-trafos') { planta().trafos = el.value.split(/[;,\s]+/).map(s => parseFloat(s.replace(',', '.'))).filter(v => v > 0); changed(); }
      else if (el.id === 'pl-ger') { planta().gerador = el.checked; changed(); }
      else if (el.id === 'pl-gert') { planta().gerTensao = el.value; changed(); }
      else if (el.id === 'pl-fv') { planta().fv = +el.value; changed(); }
      else if (el.id === 'pl-kva') { planta().kvaGerador = +el.value; changed(); }
    });
    $('#perfis').addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (!b) return; if (!BE.PERFIS[b.dataset.p]) raw.perfil = b.dataset.p; else { raw.picoMedido = Math.round(R.p.picoMedido); raw.perfil = b.dataset.p; } save(); fill(); render(); });
    $('#horas').addEventListener('paste', e => {
      const v = e.clipboardData.getData('text').trim().split(/[\r\n\t;]+/).map(t => parseFloat(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)); if (v.length < 2) return;
      e.preventDefault(); const h = R.carga.horas.slice(), i0 = +e.target.dataset.h || 0; v.forEach((x, i) => { if (isFinite(x) && i0 + i < 24) h[i0 + i] = Math.max(x, 0); });
      e.target.blur(); raw.horas = h; raw.perfil = 'manual'; save(); fill(); render();
    });
    $('#crit-add').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; const t = TIPICAS[+b.dataset.t] || ['Nova carga', 0, 'nao'], l = BE.clean(raw).criticas; if (l.length >= 20) return toast('A lista aceita até 20 cargas.'); raw.criticas = l.concat({ nome: t[0], kw: t[1], partida: t[2] }); save(); criticas(); render(); });
    $('#crit-lista').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; raw.criticas = BE.clean(raw).criticas.filter((_, i) => i !== +b.dataset.rm); save(); criticas(); render(); });
    $('#curva-modelo').addEventListener('click', () => {   // uma semana do perfil atual, no formato que o importador lê
      const h = R.carga.horas, z = v => String(v).padStart(2, '0'); let t = '\uFEFFData;Hora;Demanda (kW)\r\n';
      for (let d = 1; d <= 7; d++) for (let q = 0; q < 96; q++) t += z(d) + '/11/2026;' + z(q >> 2) + ':' + z(q % 4 * 15) + ';' + h[q >> 2].toFixed(1).replace('.', ',') + '\r\n';
      dl(new Blob([t], { type: 'text/csv' }), 'csv', 'modelo-curva-de-carga');
    });
    $$('.bk').forEach(el => el.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { raw.backup = b.dataset.v; changed(); } }));
    [['#est', 'estrategia'], ['#nec', 'necessidade'], ['#plano', 'plano']].forEach(([sel, k]) => $(sel).addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return;
      if (b.dataset.v === 'manual' && R.p.necessidade !== 'manual') {   // começa pelos valores que a curva calculou
        const p = R.p, nd = R.need, h = nd.pReq > 0 ? nd.eCiclo / nd.pReq : 0;
        if (p.estrategia === 'shift') raw.energiaPeriodo = Math.round(nd.eCiclo * p.dias * p.ciclosDia);
        if (p.estrategia === 'peak' && h) { raw.duracaoPico = Math.max(Math.round(h * 4) / 4, 0.25); raw.fatorForma = 1; }
        raw[k] = 'manual'; save(); fill(); render(); return;
      }
      raw[k] = b.dataset.v; changed(); }));
    $('#topo').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { planta().topologia = b.dataset.v; changed(); } });
    $('#curva').addEventListener('change', async e => {
      const arq = e.target.files[0]; if (!arq) return;
      try { raw.curva = BE.parseCurve(await arq.text(), arq.name); raw.perfil = 'medida'; raw.necessidade = 'perfil'; save(); fill(); render(); toast('Medição importada. O estudo já usa essa curva.'); }
      catch (err) { e.target.value = ''; toast(err.message); }
    });
    $('#curva-del').addEventListener('click', () => { delete raw.curva; if (raw.perfil === 'medida') delete raw.perfil; save(); fill(); render(); });
    $('#reset').addEventListener('click', () => { if (confirm('Descartar as premissas atuais e voltar ao exemplo inicial?')) { raw = {}; save(); fill(); render(); } });
    $('#print').addEventListener('click', () => { $$('details').forEach(d => { d.open = true; }); window.print(); });
    $('#dg-png').addEventListener('click', () => png().then(b => dl(b, 'png')).catch(() => toast('Não consegui gerar a imagem.')));
    $('#dg-pdf').addEventListener('click', () => { try { dl(new Blob([BD.pdf(svgText())], { type: 'application/pdf' }), 'pdf'); } catch (e) { toast('Não consegui gerar o PDF.'); } });
    $('#dg-svg').addEventListener('click', () => dl(new Blob([svgText()], { type: 'image/svg+xml' }), 'svg'));
    $('#dg-copy').addEventListener('click', () => png().then(b => navigator.clipboard.write([new ClipboardItem({ 'image/png': b })])).then(() => toast('Diagrama copiado.')).catch(() => toast('O navegador não deixou copiar. Use Baixar PNG.')));
    // menu lateral: marca a etapa visível
    const links = $$('.nav a'), io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) links.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + x.target.id)); }), { rootMargin: '-30% 0px -60% 0px' });
    $$('.content section').forEach(s => io.observe(s));

    if (!sb) return;
    sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') window.location.href = CONFIG.PORTAL_URL; });
    const { data } = await sb.auth.getSession(); user = data.session && data.session.user;
    if (!user) return;
    ['#sim-wrap', '#sim-save', '#sim-del'].forEach(s => { $(s).hidden = false; });
    await loadSims();
    $('#sim').addEventListener('change', e => { const s = sims.find(x => x.id === e.target.value); if (s) { raw = s.inputs || {}; save(); fill(); render(); } });
    $('#sim-save').addEventListener('click', saveSim);
    $('#sim-del').addEventListener('click', async () => {
      const s = sims.find(x => x.id === $('#sim').value); if (!s) return toast('Escolha um estudo salvo para excluir.');
      if (!confirm('Excluir o estudo "' + s.name + '"? Isso não pode ser desfeito.')) return;
      const { error } = await sb.from('bes_simulations').delete().eq('id', s.id);
      if (error) return toast('Não consegui excluir: ' + error.message); await loadSims(); toast('Estudo excluído.');
    });
  }
  init();
})();
