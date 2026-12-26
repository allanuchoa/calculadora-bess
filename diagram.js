// Gerador de diagramas unifilares simplificados de implantação do BESS. Puro: devolve SVG como texto.
// Entrada: planta {topologia, gerador, gerTensao, kvaGerador, trafos:[kVA], fv, n, pUnit, backup, potCritica}. Exporta BD (navegador e Node).
// Estudo de arquitetura: proteções, seccionamentos e cabeamento não são representados.
(function (root) {
  'use strict';
  const KVA = [75, 112.5, 150, 225, 300, 500, 750, 1000, 1500, 2000, 2500, 3000, 5000, 7500, 10000];
  const stdKva = x => KVA.find(k => k >= x) || Math.ceil(x / 1000) * 1000;
  const ctKw = kw => Math.max(250, Math.ceil(kw / 250 - 1e-9) * 250);
  const f = v => (+v).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // larguras Helvetica e Helvetica-Bold (AFM, milésimos do corpo), caracteres 32 a 126: posicionam o texto no PDF e estimam as quebras
  const AFM = [
    '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
    '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'
  ].map(l => l.split(' ').map(Number));
  const EXTRA = { '×': 584, '·': 278, '—': 1000, '…': 1000 };
  const textW = (s, z, bold) => [...s.normalize('NFC')].reduce((t, ch) => t + (EXTRA[ch] || AFM[bold ? 1 : 0][ch.normalize('NFD').charCodeAt(0) - 32] || 556), 0) * z / 1000;
  // quebra em linhas que cabem em max; a folga de 12% cobre a Inter e a Segoe UI, mais largas que a Helvetica
  function wrap(s, z, max, bold) {
    const fits = l => textW(l, z, bold) * 1.12 <= max, out = []; let cur = '';
    String(s).split(/\s+/).forEach(w => {
      if (cur && fits(cur + ' ' + w)) { cur += ' ' + w; return; }
      if (cur) out.push(cur); cur = '';
      for (const ch of w) { if (cur && !fits(cur + ch)) { out.push(cur); cur = ''; } cur += ch; }   // palavra maior que a linha
    });
    return cur ? out.concat(cur) : out;
  }

  // Papéis de cor, não cores soltas: na tela usam os tokens do app; nos arquivos, uma versão clara para relatório e impressão.
  // Um só destaque (o EMS e a comunicação), para separar controle de energia.
  const TEMA = {
    tela: { ink: 'var(--color-ink)', sub: 'var(--color-body)', edge: 'var(--dg-edge)', surf: 'var(--color-canvas)', bg: 'var(--color-canvas-soft)', band: 'var(--dg-band)', frame: 'var(--color-hairline)', acc: 'var(--color-primary)', ems: 'var(--dg-ems)' },
    papel: { ink: '#1c1c1a', sub: '#5f5e59', edge: '#9b9a94', surf: '#ffffff', bg: '#ffffff', band: '#f1f0ec', frame: '#dedcd4', acc: '#0a7d55', ems: '#e6f4ee' }
  };

  const TOPO = {
    atual: ['Situação atual', 'Topologia existente, sem armazenamento.'],
    mt: ['Acoplamento centralizado em média tensão', 'Os BESS são agrupados em uma cabine de transferência e conectados por transformador elevador dedicado ao alimentador, entre a medição e o barramento. O religador, logo após a medição, é o ponto de conexão e secciona a instalação em relação à rede.'],
    serie: ['Acoplamento em série com transferência em baixa tensão', 'A alimentação passa por dois transformadores em série, um abaixador e um elevador. No barramento de baixa tensão entre eles fica a cabine de transferência, onde os BESS se conectam.'],
    bt: ['Acoplamento distribuído em baixa tensão', 'O BESS se conecta em baixa tensão, depois do transformador. Com backup, uma cabine de transferência separa as cargas críticas, que continuam ligadas quando falta rede. Sem backup, o BESS entra direto no quadro geral.']
  };

  // reparte n unidades entre os transformadores na proporção da potência (maiores restos)
  function distribute(n, kvas) {
    const tot = kvas.reduce((s, v) => s + v, 0), raw = kvas.map(k => n * k / tot), out = raw.map(Math.floor);
    let left = n - out.reduce((s, v) => s + v, 0);
    raw.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
    return out;
  }

  function plan(pl) {
    const n = Math.max(0, Math.round(pl.n || 0)), pU = pl.pUnit || 0, kw = n * pU, t = pl.topologia, notes = [], kvas = pl.trafos, tot = kvas.reduce((s, v) => s + v, 0);
    const backup = pl.backup !== 'nao', gerMt = !!pl.gerador && pl.gerTensao === 'mt', gerBt = !!pl.gerador && !gerMt;
    const alloc = t === 'bt' && n > 0 ? distribute(n, kvas) : kvas.map(() => 0), fv = kvas.map(k => (pl.fv || 0) * k / tot);
    // a cabine conduz as cargas críticas mais a recarga, ou a exportação do BESS e da geração solar para o quadro geral
    const atend = kvas.reduce((s, k, i) => s + (alloc[i] ? k : 0), 0), crit = kvas.map((k, i) => (alloc[i] && backup ? (pl.potCritica || 0) * k / atend : 0));
    const cab = kvas.map((_, i) => (alloc[i] && backup ? ctKw(alloc[i] * pU + Math.max(crit[i], fv[i])) : 0));
    const out = { n, kw, alloc, fv, crit, cab, backup, gerMt, gerBt, ct: ctKw(t === 'serie' ? Math.max(kw, tot * 0.92) : kw), trBess: stdKva(kw * 1.1), notes };
    if (gerMt) notes.push('Gerador ligado em média tensão, por transformador elevador: faz sentido com geração central e vários transformadores. Com um só transformador, prefira o gerador em baixa tensão.');
    if (gerBt && kvas.length > 1) notes.push('Um gerador em baixa tensão por transformador.');
    if (t === 'atual' || !n) return out;
    if (t === 'bt') {
      alloc.forEach((k, i) => { const load = k * pU; if (k && load > kvas[i]) notes.push(`TR-${i + 1}: ${k} BESS somam ${f(load)} kW, acima dos ${f(kvas[i])} kVA do transformador.`); });
      const sem = alloc.filter(k => !k).length;
      if (sem) notes.push(`${sem} transformador(es) ficam sem BESS: há menos unidades que transformadores.`);
      if (backup) notes.push('A cabine conduz as cargas críticas mais a recarga do BESS, e não só a potência do BESS.', 'Só as cargas ligadas à barra crítica continuam alimentadas sem rede.');
      else notes.push('Sem backup, o BESS desliga quando falta rede.');
      if (backup && kvas.length > 1) notes.push('Exige uma cabine de transferência por transformador atendido e coordenação de todas elas pelo EMS.');
    } else {
      notes.push(`Transformador${t === 'mt' ? ' dedicado de ' + f(out.trBess) + ' kVA para ' + f(kw) + ' kW de BESS (folga de 10%)' : 'es em série dimensionados para toda a instalação'}.`);
      if (backup) notes.push(`Cabine de transferência de ${f(out.ct)} kW.`); else notes.push('Sem backup, o BESS desliga quando falta rede.');
      if (t === 'mt') notes.push(gerMt ? 'Com a chave de transferência na posição gerador, o BESS fica fora do circuito das cargas.' : 'O BESS atua sobre toda a instalação a partir do ponto de conexão.');
      if (t === 'serie') notes.push('Toda a energia da instalação passa pelos dois transformadores em série: há perda permanente, mesmo com o BESS parado.');
    }
    return out;
  }

  // o que o diagrama mostra, em uma frase
  function titulo(pl) {
    const bk = pl.backup !== 'nao', gerMt = pl.gerador && pl.gerTensao === 'mt';
    return { atual: 'Situação atual, sem armazenamento', mt: 'O BESS se conecta em média tensão, por transformador próprio', serie: 'Toda a instalação passa pelo ponto do BESS, entre dois transformadores',
      bt: !bk ? 'O BESS entra em baixa tensão, direto no quadro geral' : gerMt ? 'O BESS transfere em baixa tensão; o gerador, em média tensão' : 'Toda a transferência acontece em baixa tensão, depois do transformador' }[pl.topologia];
  }

  function draw(pl, opt) {
    opt = opt || {};
    const C = TEMA[opt.tema] || TEMA.papel, t = TOPO[pl.topologia] ? pl.topologia : 'atual', P = plan({ ...pl, topologia: t }), nT = pl.trafos.length, has = P.n > 0 && t !== 'atual', bt = has && t === 'bt', lado = has && !bt;
    // com um transformador há espaço para o desenho amplo; com vários, as colunas ficam compactas
    const mt = lado && t === 'mt', serie = lado && t === 'serie', um = nT === 1, wide = bt && um, Z = um ? 13 : 12, z2 = Z - 1.5;
    const G = wide ? { w: 548, tr: 208, bus: [48, 388], nc: 88, k1: 288, k2: 468, cab: [224, 548], bar: [244, 528], bess: 308, wb: 130, fv: 380, cc: 468, gw: 150 }
      : { w: 336, tr: 112, bus: [12, 204], nc: 42, k1: 152, k2: 272, cab: [92, 328], bar: [104, 316], bess: 140, wb: 84, fv: 218, cc: 284, gw: 96 };
    if (um && !bt) { G.tr = 130; G.gw = 110; }
    const XS = 125, XL = 280, S0 = serie ? (um ? 350 : 368) : 0;   // em série: trafo abaixador, trafo elevador e início da planta
    const fvw = wide ? 86 : 66;
    const cols = pl.trafos.map((kva, i) => {
      const k = P.alloc[i], cab = P.cab[i] > 0, slots = ['carga'].concat(k && !cab ? ['bess'] : [], P.fv[i] && !cab ? ['fv'] : []), tr = G.tr, passo = wide ? 140 : 92;
      return { kva, i, k, cab, slots, passo, tr, gx: tr + (wide ? 180 : um ? 150 : 130), w: cab ? G.w : Math.max(tr + 70, tr + (slots.length - 1) * passo + (wide ? 80 : 50), P.gerBt ? tr + (wide ? 270 : um ? 225 : 188) : 0) };
    });
    let wc = S0; cols.forEach(c => { c.x = wc; wc += c.w; });
    const c0 = (cols[0].x + cols[0].tr + cols[nT - 1].x + cols[nT - 1].tr) / 2;
    const bx = Math.max(wc, c0 + (P.gerMt ? 225 : 0));   // fim da planta: dali para a direita ficam o ramal do BESS (centralizado) e o EMS
    const lo = Math.min(0, c0 - (P.gerMt ? 180 : 115)), hi = bt ? Math.max(wc + 180, c0 + (P.gerMt ? 340 : 215)) : mt ? bx + 352 : serie ? bx + 136 : Math.max(wc + 70, c0 + (P.gerMt ? 340 : 215));
    const W = Math.max(hi - lo + 40, 768), x0 = (W - hi + lo) / 2 - lo, cx = x0 + c0;
    cols.forEach(c => { c.x += x0; c.tr += c.x; c.gx += c.x; });
    const tz = 15, tit = opt.titulo ? wrap(opt.titulo, tz, W - 48, true) : [], sub = opt.titulo && opt.subtitulo ? wrap(opt.subtitulo, 11, W - 48) : [];
    let o = '', y = opt.titulo ? 76 + (tit.length - 1) * 19 + Math.max(0, sub.length - 1) * 14 : 30;
    const yTop = y, ln = (x1, y1, x2, y2, w, col, dash) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${col}" stroke-width="${w}" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
    const L = (x1, y1, x2, y2) => ln(x1, y1, x2, y2, 1.5, C.ink), bus = (a, b, yy) => ln(a, yy, b, yy, 4, C.ink);
    const poly = (pts, com) => `<path d="M${pts.map(p => p.join(' ')).join('L')}" stroke="${com ? C.acc : C.ink}" stroke-width="${com ? 1.25 : 1.5}" fill="none"${com ? ' stroke-dasharray="5 4"' : ''}/>`;
    const tx = (x, yy, s, o2) => { o2 = o2 || {}; return `<text x="${x}" y="${yy}" font-size="${o2.z || Z}" fill="${o2.c || C.ink}" text-anchor="${o2.a || 'middle'}" font-weight="${o2.w || 400}">${esc(s)}</text>`; };
    const nota = (x, yy, s, a) => tx(x, yy, s, { a, z: z2, c: C.sub });
    const box = (x, yy, w, h, a, b, ems) => `<rect x="${x - w / 2}" y="${yy}" width="${w}" height="${h}" rx="8" fill="${ems ? C.ems : C.surf}" stroke="${ems ? C.acc : C.edge}" stroke-width="${ems ? 1.5 : 1.25}"${ems ? ' stroke-dasharray="5 4"' : ''}/>` +
      tx(x, yy + (b ? h / 2 - 2 : h / 2 + 4.5), a, { w: 600 }) + (b ? nota(x, yy + h / 2 + 13, b) : '');
    const aro = (x, yy, r, fill) => `<circle cx="${x}" cy="${yy}" r="${r}" fill="${fill || 'none'}" stroke="${C.ink}" stroke-width="1.5"/>`;
    const trafo = (x, yy, horiz) => horiz ? aro(x - 7, yy, 11) + aro(x + 7, yy, 11) : aro(x, yy - 7, 12) + aro(x, yy + 7, 12);   // ocupa ±19 na vertical e ±18 na horizontal
    const node = (x, yy) => aro(x, yy, 2.2, C.surf);
    // chave aberta na vertical: contato em cima, lâmina inclinada, contato embaixo
    const sw = (x, y1, y2) => L(x, y1, x, y1 + 10) + node(x, y1 + 12) + L(x, y2 - 12, x - 11, y1 + 18) + node(x, y2 - 12) + L(x, y2 - 10, x, y2);
    const arrow = (x, y1, y2) => L(x, y1, x, y2 - 7) + `<path d="M${x - 4.5} ${y2 - 8}L${x + 4.5} ${y2 - 8}L${x} ${y2}Z" fill="${C.ink}"/>`;
    const dot = (x, yy) => `<circle cx="${x}" cy="${yy}" r="2.8" fill="${C.ink}"/>`;

    tit.forEach((l, i) => { o += tx(24, 30 + i * 19, l, { a: 'start', z: tz, w: 600 }); });
    sub.forEach((l, i) => { o += tx(24, 49 + (tit.length - 1) * 19 + i * 14, l, { a: 'start', z: 11, c: C.sub }); });

    // rede e medição
    const rx = serie ? x0 + XS : cx, yr = y + 123;   // yr: altura do religador
    o += box(rx, y, 190, 34, 'Rede da distribuidora') + L(rx, y + 34, rx, y + 50) + box(rx, y + 50, 190, 42, 'Cabine de entrada', 'medição e proteção'); y += 92;
    const com = []; let ems = null;   // ligações do EMS

    const yc = y, yj = y + 82;   // yj: derivação do ramal do BESS
    if (mt) { o += sw(cx, y, y + 62) + tx(cx - 24, y + 28, 'Religador', { a: 'end', w: 600 }) + nota(cx - 24, y + 42, 'ponto de conexão', 'end') + L(cx, y + 62, cx, yj + 14); y = yj + 14; }
    if (serie) y += 14;

    // gerador em média tensão: transformador elevador e chave de transferência
    const yq = y + (P.gerMt ? 138 : 0);
    if (P.gerMt) {
      const xg = cx + 164, yg = y + 14;
      o += box(xg, yg - 8, 100, 40, 'Gerador', 'baixa tensão') + L(xg, yg + 32, xg, yg + 41) + trafo(xg, yg + 60) + tx(xg + 20, yg + 59, 'TR-G', { a: 'start', w: 600 }) + nota(xg + 20, yg + 73, f(pl.kvaGerador) + ' kVA', 'start');
      o += `<rect x="${cx - 26}" y="${yq - 24}" width="52" height="50" rx="8" fill="none" stroke="${C.edge}" stroke-width="1.25" stroke-dasharray="3 3"/>`;
      o += poly([[cx, y], [cx, yq - 40], [cx - 12, yq - 40], [cx - 12, yq - 14]]) + poly([[xg, yg + 79], [xg, yq - 34], [cx + 12, yq - 34], [cx + 12, yq - 14]]);
      o += node(cx - 12, yq - 12) + node(cx + 12, yq - 12) + L(cx - 11, yq - 10, cx, yq + 12) + node(cx, yq + 14) + L(cx, yq + 16, cx, yq + 26);
      o += tx(cx - 34, yq + 4, 'Chave de transferência', { a: 'end', w: 600 }) + nota(cx - 34, yq + 18, 'rede ou gerador', 'end');
    }

    // barramento de média tensão (só com mais de um transformador) e colunas de baixa tensão
    const ys = P.gerMt ? yq + 26 : y, yb = ys + (nT > 1 ? 44 : 10) + (um && !bt && !P.gerMt ? 12 : 0), yt = yb + 28, yM = yt + 38, yL = yM - 13;
    o += L(cx, ys, cx, yb);
    if (nT > 1) o += bus(cols[0].tr - 22, cols[nT - 1].tr + 22, yb) + nota(cols[nT - 1].tr + 22, yb - 9, 'barramento de média tensão', 'end');
    const chave = (x, yy, s) => `<rect x="${x - 16}" y="${yy}" width="32" height="24" rx="4" fill="${C.surf}" stroke="${C.ink}" stroke-width="1.25"/>` + tx(x, yy + 16.5, s, { w: 600 });
    const trava = (a, b, yy) => ln(a, yy, b, yy, 1.25, C.edge, '2 3') + nota((a + b) / 2, yy - 6, 'intertravamento');
    const gerador = x => box(x, yt + 42, G.gw, 40, 'Gerador', f(pl.kvaGerador) + ' kVA');
    let cb = '', yEnd = 0; const uns = [], cabs = [], xE = x0 + (bt ? wc + 114 : mt ? bx + 286 : bx + 70);   // unidades e cabines que o EMS comanda
    cols.forEach(c => {
      const { x: X, tr: T, k } = c, yQ = yt + (c.cab || !P.gerBt ? 90 : 152);
      cb += L(T, yb, T, yt - 19) + trafo(T, yt) + tx(T - 22, yt - 3, 'TR-' + (c.i + 1), { a: 'end', w: 600 }) + nota(T - 22, yt + 13, f(c.kva) + ' kVA', 'end') + L(T, yt + 19, T, yQ);
      if (bt) cb += aro(T, yM, 9, C.surf) + tx(T, yM + 4, 'M', { z: z2 }) + nota(T - 18, yM + 4, 'medidor do EMS', 'end');
      cb += `<rect x="${T - 7}" y="${yM + 18}" width="14" height="14" rx="0" fill="${C.surf}" stroke="${C.ink}" stroke-width="1.25"/>` + nota(T - 18, yM + 29, 'disjuntor geral', 'end');
      if (c.cab) {
        const yT = yQ + 32, yB = yT + 112, yU = yB + 62, x1 = X + G.k1, xg = X + G.k2, xm = (x1 + xg) / 2, xcc = X + G.cc + (wide && P.fv[c.i] ? 24 : 0), xbs = X + G.bess - (wide && P.fv[c.i] ? 32 : 0), wb = wide && P.fv[c.i] ? 104 : G.wb;
        cb += `<rect x="${X + G.cab[0]}" y="${yT}" width="${G.cab[1] - G.cab[0]}" height="142" rx="8" fill="none" stroke="${C.edge}" stroke-width="1.25" stroke-dasharray="3 3"/>`;
        cb += bus(X + G.bus[0], X + G.bus[1], yQ) + tx(X + G.nc + 12, yQ + 20, 'QGBT', { a: 'start', w: 600 }) + arrow(X + G.nc, yQ, yQ + 90);
        if (wide) cb += tx(X + G.nc, yQ + 110, 'Cargas não críticas') + nota(X + G.nc, yQ + 126, 'desligam sem rede');
        else cb += tx(X + G.nc, yQ + 108, 'Cargas não') + tx(X + G.nc, yQ + 123, 'críticas') + nota(X + G.nc, yQ + 138, 'desligam') + nota(X + G.nc, yQ + 151, 'sem rede');
        const nome = wide ? ['Cabine de transferência'] : ['Cabine de', 'transferência'];
        nome.forEach((l, j) => { cb += tx(xm, yT + 17 + j * 14, l, { w: 600 }); }); cb += nota(xm, yT + 32 + (nome.length - 1) * 12, f(P.cab[c.i]) + ' kW');
        cb += L(x1, yQ, x1, yB) + (P.gerBt ? gerador(xg) + L(xg, yt + 82, xg, yB) + trava(x1 + 16, xg - 16, yT + 68) + chave(xg, yT + 56, 'K2') : '') + chave(x1, yT + 56, 'K1');
        cb += bus(X + G.bar[0], X + G.bar[1], yB) + nota(xm, yB - 11, 'barra crítica') + L(xbs, yB, xbs, yU) + box(xbs, yU, wb, 42, 'BESS', k + ' × ' + f(pl.pUnit) + ' kW');
        if (P.fv[c.i]) cb += L(X + G.fv, yB, X + G.fv, yU) + box(X + G.fv, yU, fvw, 42, 'Solar', f(P.fv[c.i]) + ' kWp');
        cb += arrow(xcc, yB, yB + 72);
        const kw = P.crit[c.i] ? f(P.crit[c.i]) + ' kW' : '';
        if (wide) cb += tx(xcc, yB + 90, 'Cargas críticas') + nota(xcc, yB + 106, 'mantidas pelo BESS') + (kw ? nota(xcc, yB + 120, kw) : '');
        else cb += tx(xcc, yB + 86, 'Cargas') + tx(xcc, yB + 100, 'críticas') + (kw ? nota(xcc, yB + 114, kw) : '');
        uns.push([xbs, yU + 42]); cabs.push(c); c.yC = yT + 66; yEnd = Math.max(yEnd, yB + 122);
      } else {
        if (P.gerBt) cb += gerador(c.gx) + L(c.gx, yt + 82, c.gx, yQ) + trava(T + 16, c.gx - 16, yt + 124) + chave(T, yt + 112, 'K1') + chave(c.gx, yt + 112, 'K2');
        cb += bus(T - 40, X + c.w - 20, yQ) + (P.gerBt ? tx(T - 48, yQ + 4, 'QGBT', { a: 'end', w: 600 }) : tx(T + 12, yQ + 20, 'QGBT', { a: 'start', w: 600 }));
        c.slots.forEach((q, j) => { const x = T + c.passo * j;
          if (q === 'carga') cb += arrow(x, yQ, yQ + 60) + tx(x, yQ + 78, 'Cargas');
          else cb += L(x, yQ, x, yQ + 36) + (q === 'bess' ? box(x, yQ + 36, wide ? 124 : 84, 42, 'BESS', k + ' × ' + f(pl.pUnit) + ' kW') : box(x, yQ + 36, wide ? 100 : 76, 42, 'Solar', f(P.fv[c.i]) + ' kWp'));
          if (q === 'bess') uns.push([x, yQ + 78]); });
        yEnd = Math.max(yEnd, yQ + 82);
      }
    });
    if (bt) {   // o EMS é controle, não carga: fica ao lado, fora do caminho da energia
      const u = cabs[cabs.length - 1], yl = yEnd + 14, ey = u ? u.yC - 22 : (yM + yl) / 2 - 22;
      ems = [xE, ey]; com.push([[xE, ey], [xE, yL], [cols[0].tr + 22, yL]], [[xE, ey + 44], [xE, yl], [Math.min(...uns.map(q => q[0]), ...cabs.filter(c => c !== u || c.i !== nT - 1).map(c => c.x + G.cab[0] - 6)), yl]]);
      cols.forEach(c => { com.push([[c.tr + 22, yL], [c.tr + 22, yM], [c.tr + 9, yM]]);
        if (P.gerBt) { const g = c.cab ? c.x + G.k2 : c.gx; com.push(c.i === nT - 1 ? [[xE, yt + 62], [g + G.gw / 2, yt + 62]] : [[g, yL], [g, yt + 42]]); } });
      uns.forEach(([x, yy]) => com.push([[x, yy], [x, yl]]));
      cabs.forEach(c => com.push(c === u && c.i === nT - 1 ? [[xE - 58, c.yC], [c.x + G.cab[1], c.yC]] : [[c.x + G.cab[0] - 6, yl], [c.x + G.cab[0] - 6, c.yC + 50], [c.x + G.cab[0], c.yC + 50]]));
      yEnd = yl;
    }
    if (lado) {   // cabine do BESS, com a mesma forma da cabine em baixa tensão, e o EMS à direita
      const yT = yt + 58, yB = yT + 112, yU = yB + 62, xa = serie ? x0 + XS : x0 + bx + 70, xz = serie ? x0 + XL : xa + 96, xm = serie ? (xa + xz) / 2 : xa + 68, xu = (xa + xz) / 2, e0 = xa - 32, e1 = serie ? xz + 32 : xa + 128;
      if (serie) {
        const k = f(stdKva(Math.max(P.kw, pl.trafos.reduce((s, v) => s + v, 0)))) + ' kVA';
        cb += L(xa, yc, xa, yt - 19) + trafo(xa, yt) + tx(xa - 22, yt - 3, 'Trafo abaixador', { a: 'end', w: 600 }) + nota(xa - 22, yt + 13, 'MT/BT · ' + k, 'end');
        cb += poly([[cx, y], [xz, y], [xz, yt - 19]]) + trafo(xz, yt) + tx(xz + 22, yt - 3, 'Trafo elevador', { a: 'start', w: 600 }) + nota(xz + 22, yt + 13, 'BT/MT · ' + k, 'start') + L(xz, yt + 19, xz, yB);
      } else cb += dot(cx, yj) + poly([[cx, yj], [xa, yj], [xa, yt - 19]]) + trafo(xa, yt) + tx(xa - 22, yt - 3, 'TR-BESS', { a: 'end', w: 600 }) + nota(xa - 22, yt + 13, f(P.trBess) + ' kVA', 'end');
      cb += L(xa, yt + 19, xa, yB) + bus(xa - 20, serie ? xz + 20 : xz + 16, yB) + L(xu, yB, xu, yU) + box(xu, yU, 116, 42, 'BESS', P.n + ' × ' + f(pl.pUnit) + ' kW');
      if (P.backup) {
        cb += `<rect x="${e0}" y="${yT}" width="${e1 - e0}" height="142" rx="8" fill="none" stroke="${C.edge}" stroke-width="1.25" stroke-dasharray="3 3"/>` + chave(xa, yT + 56, 'KT') + tx(xm, yT + 19, 'Cabine de', { w: 600 }) + tx(xm, yT + 34, 'transferência', { w: 600 }) + nota(xm, yT + 49, f(P.ct) + ' kW') + nota(xm, yB - 11, 'barra do BESS');
      } else cb += nota(xm, yB - 25, 'Quadro BT') + nota(xm, yB - 11, 'do BESS');
      const yl = Math.max(yEnd, yU + 42) + 14, ey = yT + 44, yk = yT + 124;
      ems = [xE, ey]; com.push([[xu, yU + 42], [xu, yl], [xE, yl], [xE, ey + 44]]);
      if (P.backup) com.push(mt ? [[e1, ey + 22], [xE - 58, ey + 22]] : [[e0 - 6, yl], [e0 - 6, yk], [e0, yk]], ...(mt ? [] : [[[e0 - 6, yl], [xu, yl]]]));
      if (mt) com.push([[xE, ey], [xE, yr], [cx + 8, yr]]);
      if (P.gerMt) com.push((mt ? [] : [[xE, ey]]).concat([[xE, yq], [cx + 26, yq]]));
      yEnd = yl;
    }
    // faixa que separa os níveis de tensão, dividida no meio dos transformadores
    o = `<rect x="16" y="${yTop - 14}" width="${W - 32}" height="${yt - yTop + 14}" rx="8" fill="${C.band}"/>` + nota(W - 32, yTop + 8, 'Média tensão', 'end') + nota(mt || (has && P.gerMt) ? xE - 10 : W - 32, yt + 16, 'Baixa tensão', 'end') + o;
    if (ems) {
      const [ex, ey] = ems;
      if (P.gerMt && bt) com.push([[ex, yL], [ex, yq], [cx + 26, yq]]);
      com.forEach(c => { o += poly(c, true); });
      o += box(ex, ey, 116, 44, 'EMS', 'controle', true);
    }
    o += cb;
    // legenda e nota
    let yl = yEnd + 34; const leg = [P.gerBt ? 'K1: chave da rede · K2: chave do gerador' : P.cab.some(Boolean) ? 'K1: chave da rede' : '', lado && P.backup ? 'KT: chave da cabine' : ''].filter(Boolean).join(' · ');
    const lg = (x, s) => tx(x, yl, s, { a: 'start', z: 11, c: C.sub });
    o += ln(24, yl - 4, 56, yl - 4, 1.5, C.ink) + lg(64, 'energia') + (ems ? ln(128, yl - 4, 160, yl - 4, 1.25, C.acc, '5 4') + lg(168, 'comunicação e medição do EMS') : '');
    if (leg && W > 640) o += lg(ems ? 356 : 128, leg); else if (leg) { yl += 16; o += lg(24, leg); }
    const rod = wrap('Diagrama unifilar simplificado para estudo de arquitetura. Proteções, seccionamentos e cabeamento não representados.', 10, W - 48);
    rod.forEach((l, i) => { o += tx(24, yl + 24 + i * 13, l, { a: 'start', z: 10, c: C.sub }); });
    const H = yl + 42 + (rod.length - 1) * 13;
    const svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Inter, 'Segoe UI', Arial, sans-serif" role="img" aria-label="${esc(titulo({ ...pl, topologia: has ? t : 'atual' }))}">` +
      `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="8" fill="${C.bg}" stroke="${C.frame}"/>` + o + '</svg>';
    return { svg, w: W, h: H, titulo: TOPO[t][0], descricao: TOPO[t][1], notes: P.notes, plano: P };
  }

  // PDF de uma página, vetorial, a partir do SVG de draw(). Devolve os bytes.
  // ponytail: só entende o que draw() emite (rect, circle, text e path com M, L e Z) e texto em WinAnsi; svg2pdf com fonte embutida se precisar de mais
  const WIN = { '€': 128, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151 };
  function pdf(svg) {
    const [W, H] = svg.match(/viewBox="0 0 (\S+) ([^"]+)"/).slice(1).map(Number), n = v => String(+(+v).toFixed(3));
    const rgb = h => { h = h.length === 4 ? h.replace(/\w/g, '$&$&') : h; return [1, 3, 5].map(i => n(parseInt(h.slice(i, i + 2), 16) / 255)).join(' '); };
    const str = s => [...s.normalize('NFC')].map(ch => { const k = ch.codePointAt(0), c = WIN[ch] || ((k > 31 && k < 127) || (k > 159 && k < 256) ? k : 63); return (c === 40 || c === 41 || c === 92 ? '\\' : '') + String.fromCharCode(c); }).join('');
    // retângulo de cantos arredondados; o círculo é o caso em que o raio é metade do lado
    const round = (x, y, w, h, r) => {
      const k = r * 0.4477, X = x + w, Y = y + h, p = (...v) => v.map(n).join(' ');
      return [p(x + r, y), 'm', p(X - r, y), 'l', p(X - k, y, X, y + k, X, y + r), 'c', p(X, Y - r), 'l', p(X, Y - k, X - k, Y, X - r, Y), 'c',
        p(x + r, Y), 'l', p(x + k, Y, x, Y - k, x, Y - r), 'c', p(x, y + r), 'l', p(x, y + k, x + k, y, x + r, y), 'c h'].join(' ');
    };
    let c = `1 0 0 -1 0 ${n(H)} cm\n`;
    for (const [, tag, attrs, inner] of svg.matchAll(/<(rect|circle|path|text) ([^>]*?)\/?>(?:([^<]*)<\/text>)?/g)) {
      const a = {}; attrs.replace(/([\w-]+)="([^"]*)"/g, (_, k, v) => { a[k] = v; });
      const g = k => +a[k] || 0, fill = a.fill && a.fill !== 'none';
      if (tag === 'text') {
        const s = inner.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'), z = g('font-size'), bold = g('font-weight') >= 600;
        const x = g('x') - textW(s, z, bold) * ({ middle: 0.5, end: 1 }[a['text-anchor']] || 0);
        c += `BT ${rgb(a.fill)} rg /F${bold ? 2 : 1} ${n(z)} Tf 1 0 0 -1 ${n(x)} ${n(g('y'))} Tm (${str(s)}) Tj ET\n`; continue;
      }
      const d = tag === 'rect' ? round(g('x'), g('y'), g('width'), g('height'), g('rx')) : tag === 'circle' ? round(g('cx') - g('r'), g('cy') - g('r'), 2 * g('r'), 2 * g('r'), g('r'))
        : a.d.replace(/([ML])(\S+) ([^MLZ]+)/g, (_, op, x, y) => `${n(x)} ${n(y)} ${op.toLowerCase()} `).replace('Z', 'h');
      c += `q ${fill ? rgb(a.fill) + ' rg ' : ''}${a.stroke ? rgb(a.stroke) + ' RG ' + n(a['stroke-width'] || 1) + ' w ' : ''}${a['stroke-dasharray'] ? '[' + a['stroke-dasharray'] + '] 0 d ' : ''}${d} ${fill ? (a.stroke ? 'B' : 'f') : 'S'} Q\n`;
    }
    const font = b => `<</Type/Font/Subtype/Type1/BaseFont/${b}/Encoding/WinAnsiEncoding>>`;
    let out = '%PDF-1.4\n'; const off = [];
    ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${n(W)} ${n(H)}]/Contents 4 0 R/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>>>`,
      `<</Length ${c.length}>>\nstream\n${c}\nendstream`, font('Helvetica'), font('Helvetica-Bold')
    ].forEach((b, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
    const xr = out.length;
    out += 'xref\n0 7\n0000000000 65535 f \n' + off.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size 7/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`;
    return Uint8Array.from(out, ch => ch.charCodeAt(0));
  }

  const BD = { TOPO, titulo, draw, pdf, wrap, textW, plan, distribute, stdKva, ctKw };
  if (typeof module !== 'undefined' && module.exports) module.exports = BD; else root.BD = BD;
})(typeof window !== 'undefined' ? window : globalThis);
