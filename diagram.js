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

  // paleta fixa de papel: o diagrama vai para relatório e slide
  const C = { ink: '#1c1c1a', sub: '#6b6a65', line: '#1c1c1a', frame: '#dedcd4',
    rede: ['#efece4', '#cfcabb', '#3a3934'], bess: ['#dcebfa', '#8fb8e8', '#1d4f8f'], ems: ['#ece6fb', '#b9a8ee', '#4a3aa7'], ger: ['#fbe5df', '#eaa493', '#a33b22'],
    mt: '#f1f0ec', fv: ['#e3f3e6', '#9ccba6', '#1f6b34'], trafo: '#16835d', com: '#8a7fd6' };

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

  function draw(pl, opt) {
    opt = opt || {};
    const t = TOPO[pl.topologia] ? pl.topologia : 'atual', P = plan({ ...pl, topologia: t }), nT = pl.trafos.length, has = P.n > 0 && t !== 'atual';
    // colunas: uma por transformador; com cabine de transferência a coluna é mais larga
    const cols = pl.trafos.map((kva, i) => {
      const k = P.alloc[i], cab = P.cab[i] > 0, slots = ['carga'].concat(k && !cab ? ['bess'] : [], P.fv[i] && !cab ? ['fv'] : []);
      return { kva, i, k, cab, slots, w: cab ? 286 : Math.max(P.gerBt ? 186 : 92, slots.length * 72 + 20), tr: cab ? 95 : 46 };
    });
    let wc = 0; cols.forEach(c => { c.x = wc; wc += c.w; });
    const lado = has && t !== 'bt', c0 = (cols[0].x + cols[0].tr + cols[nT - 1].x + cols[nT - 1].tr) / 2;
    const lo = Math.min(has && t === 'bt' ? -106 : lado ? 0 : -60, c0 - (lado ? 326 : 180)), hi = Math.max(wc, c0 + (P.gerMt ? 255 : 120));
    const W = Math.max(hi - lo + 48, 520), x0 = (W - hi + lo) / 2 - lo, cx = x0 + c0;
    cols.forEach(c => { c.x += x0; c.tr += c.x; });
    const tit = opt.titulo ? wrap(opt.titulo, 15, W - 48, true) : [], sub = opt.titulo && opt.subtitulo ? wrap(opt.subtitulo, 11, W - 48) : [];
    let o = '', y = opt.titulo ? 64 + (tit.length - 1) * 18 + Math.max(0, sub.length - 1) * 14 : 24;
    const L = (x1, y1, x2, y2, extra) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${C.line}" stroke-width="1.6" fill="none"${extra || ''}/>`;
    const poly = (pts, dash) => `<path d="M${pts.map(p => p.join(' ')).join('L')}" stroke="${dash ? C.com : C.line}" stroke-width="${dash ? 1.2 : 1.6}" fill="none"${dash ? ' stroke-dasharray="5 4"' : ''}/>`;
    const tx = (x, yy, s, o2) => { o2 = o2 || {}; return `<text x="${x}" y="${yy}" font-size="${o2.z || 11}" fill="${o2.c || C.ink}" text-anchor="${o2.a || 'middle'}" font-weight="${o2.w || 400}">${esc(s)}</text>`; };
    const box = (x, yy, w, h, a, b, col, dash) => `<rect x="${x - w / 2}" y="${yy}" width="${w}" height="${h}" rx="5" fill="${col[0]}" stroke="${dash ? C.com : col[1]}" stroke-width="1.2"${dash ? ' stroke-dasharray="5 4"' : ''}/>` +
      tx(x, yy + (b ? h / 2 - 2 : h / 2 + 4), a, { w: 600, c: col[2], z: 11 }) + (b ? tx(x, yy + h / 2 + 11, b, { c: col[2], z: 9.5 }) : '');
    const trafo = (x, yy, horiz) => { const d = 6; return horiz
      ? `<circle cx="${x - d}" cy="${yy}" r="10" fill="#fff" stroke="${C.trafo}" stroke-width="1.6"/><circle cx="${x + d}" cy="${yy}" r="10" fill="none" stroke="${C.trafo}" stroke-width="1.6"/>`
      : `<circle cx="${x}" cy="${yy - d}" r="10" fill="#fff" stroke="${C.trafo}" stroke-width="1.6"/><circle cx="${x}" cy="${yy + d}" r="10" fill="none" stroke="${C.trafo}" stroke-width="1.6"/>`; };
    const node = (x, yy) => `<circle cx="${x}" cy="${yy}" r="2.2" fill="#fff" stroke="${C.line}" stroke-width="1.4"/>`;
    // chave aberta na vertical: contato em cima, lâmina inclinada, contato embaixo
    const sw = (x, y1, y2) => L(x, y1, x, y1 + 10) + node(x, y1 + 12) + L(x, y2 - 12, x - 11, y1 + 18) + node(x, y2 - 12) + L(x, y2 - 10, x, y2);
    const arrow = (x, y1, y2) => L(x, y1, x, y2 - 7) + `<path d="M${x - 4.5} ${y2 - 8}L${x + 4.5} ${y2 - 8}L${x} ${y2}Z" fill="${C.line}"/>`;
    const dot = (x, yy) => `<circle cx="${x}" cy="${yy}" r="2.6" fill="${C.line}"/>`;

    tit.forEach((l, i) => { o += tx(24, 30 + i * 18, l, { a: 'start', z: 15, w: 600 }); });
    sub.forEach((l, i) => { o += tx(24, 48 + (tit.length - 1) * 18 + i * 14, l, { a: 'start', z: 11, c: C.sub }); });

    const yTop = y;
    // rede e medição
    o += box(cx, y, 176, 32, 'Rede da concessionária', '', C.rede); o += L(cx, y + 32, cx, y + 56);
    o += box(cx, y + 56, 176, 42, 'Cabine de medição', 'Concessionária', C.rede); y += 98;
    const com = []; let ems = null;   // pontos que o EMS supervisiona

    if (has && t === 'mt') {
      o += sw(cx, y, y + 62) + tx(cx + 16, y + 28, 'Religador', { a: 'start', w: 600 }) + tx(cx + 16, y + 41, 'Ponto de conexão', { a: 'start', z: 9.5, c: C.sub });
      const yj = y + 96, xt = cx - 62, xc = cx - 156, xb = cx - 262;
      o += L(cx, y + 62, cx, yj + 44) + dot(cx, yj) + L(cx, yj, xt + 16, yj) + trafo(xt, yj, true) + L(xt - 16, yj, xc + 42, yj);
      o += tx(xt, yj - 30, 'TR-BESS', { w: 600 }) + tx(xt, yj - 18, f(P.trBess) + ' kVA', { z: 9.5, c: C.sub });
      o += box(xc, yj - 19, 84, 38, P.backup ? 'Transferência' : 'Quadro BT', P.backup ? f(P.ct) + ' kW' : 'do BESS', C.bess) + L(xc - 42, yj, xb + 44, yj) + box(xb, yj - 19, 88, 38, P.n + '× BESS', f(pl.pUnit) + ' kW cada', C.bess);
      ems = [xb + 30, yj - 82]; com.push([[xb, yj - 19], [xb, yj - 44]], [[xc, yj - 19], [xc, yj - 63], [ems[0] + 36, yj - 63]], [[ems[0] + 36, yj - 70], [cx - 14, yj - 70], [cx - 14, y + 30]]);
      y = yj + 44;
    } else if (has && t === 'serie') {
      const k = f(stdKva(Math.max(P.kw, pl.trafos.reduce((s, v) => s + v, 0)) * 1.0)) + ' kVA', y1 = y + 34, y2 = y + 96, y3 = y + 172, xb = cx - 170;
      o += L(cx, y, cx, y1 - 16) + trafo(cx, y1) + tx(cx - 20, y1 - 2, 'Trafo abaixador', { a: 'end', w: 600 }) + tx(cx - 20, y1 + 11, 'MT/BT · ' + k, { a: 'end', z: 9.5, c: C.sub });
      o += L(cx, y1 + 16, cx, y2) + box(cx, y2, 92, 38, P.backup ? 'Transferência' : 'Quadro BT', P.backup ? f(P.ct) + ' kW' : 'do BESS', C.bess) + L(cx - 46, y2 + 19, xb + 44, y2 + 19) + box(xb, y2, 88, 38, P.n + '× BESS', f(pl.pUnit) + ' kW cada', C.bess);
      o += L(cx, y2 + 38, cx, y3 - 16) + trafo(cx, y3) + tx(cx - 20, y3 - 2, 'Trafo elevador', { a: 'end', w: 600 }) + tx(cx - 20, y3 + 11, 'BT/MT · ' + k, { a: 'end', z: 9.5, c: C.sub });
      o += L(cx, y3 + 16, cx, y3 + 40);
      ems = [xb, y2 - 62]; com.push([[xb, y2], [xb, y2 - 26]], [[ems[0] + 36, y2 - 44], [cx + 62, y2 - 44], [cx + 62, y2 + 12], [cx + 46, y2 + 12]]);
      y = y3 + 40;
    }

    // gerador em média tensão: transformador elevador e chave de transferência
    const yq = y + (P.gerMt ? 134 : 0);
    if (P.gerMt) {
      const xg = cx + 164, yg = y + 14;
      o += box(xg, yg - 8, 86, 38, 'Gerador', 'Baixa tensão', C.ger) + L(xg, yg + 30, xg, yg + 40) + trafo(xg, yg + 56) + tx(xg + 16, yg + 54, 'TR-G', { a: 'start', w: 600 }) + tx(xg + 16, yg + 67, f(pl.kvaGerador) + ' kVA', { a: 'start', z: 9.5, c: C.sub });
      o += `<rect x="${cx - 26}" y="${yq - 24}" width="52" height="50" rx="4" fill="none" stroke="${C.sub}" stroke-width="1" stroke-dasharray="3 3"/>`;
      o += poly([[cx, y], [cx, yq - 40], [cx - 12, yq - 40], [cx - 12, yq - 14]]) + poly([[xg, yg + 72], [xg, yq - 34], [cx + 12, yq - 34], [cx + 12, yq - 14]]);
      o += node(cx - 12, yq - 12) + node(cx + 12, yq - 12) + L(cx - 11, yq - 10, cx, yq + 12) + node(cx, yq + 14) + L(cx, yq + 16, cx, yq + 26);
      o += tx(cx - 34, yq + 20, 'Chave de transferência', { a: 'end', w: 600 }) + tx(cx - 34, yq + 33, 'Rede ou gerador', { a: 'end', z: 9.5, c: C.sub });
    }
    // barramento de média tensão (só com mais de um transformador) e colunas de baixa tensão
    const ys = P.gerMt ? yq + 26 : y, yb = ys + (nT > 1 ? 44 : 10), yt = yb + 36, yM = yt + 36;
    o += L(cx, ys, cx, yb);
    if (nT > 1) o += `<path d="M${cols[0].tr - 22} ${yb}L${cols[nT - 1].tr + 22} ${yb}" stroke="${C.line}" stroke-width="3.2"/>` + tx(cols[nT - 1].tr + 22, yb - 8, 'Barramento de média tensão', { a: 'end', z: 9.5, c: C.sub });
    const bus = (a, b, yy) => `<path d="M${a} ${yy}L${b} ${yy}" stroke="${C.line}" stroke-width="2.6"/>`;
    const chave = (x, yy, s) => `<rect x="${x - 13}" y="${yy}" width="26" height="18" rx="3" fill="#fff" stroke="${C.line}" stroke-width="1.4"/>` + tx(x, yy + 13, s, { w: 600, z: 10 });
    const trava = (a, b, yy) => `<path d="M${a} ${yy}L${b} ${yy}" stroke="${C.sub}" stroke-width="1" fill="none" stroke-dasharray="3 3"/>`;
    const gerador = x => box(x, yt + 46, 74, 32, 'Gerador', f(pl.kvaGerador) + ' kVA', C.ger);
    let cb = '', yEnd = 0; const uns = [], cabs = [];   // unidades e cabines que o EMS comanda
    cols.forEach(c => {
      const { x: X, tr: T, k } = c, yQ = yt + (c.cab || !P.gerBt ? 72 : 122);
      cb += L(T, yb, T, yt - 16) + trafo(T, yt) + tx(T + 15, yt - 3, 'TR-' + (c.i + 1), { a: 'start', w: 600, z: 10.5 }) + tx(T + 15, yt + 9, f(c.kva) + ' kVA', { a: 'start', z: 9, c: C.sub }) + L(T, yt + 16, T, yQ);
      if (has && t === 'bt') cb += `<circle cx="${T}" cy="${yM}" r="8" fill="#fff" stroke="${C.line}" stroke-width="1.4"/>` + tx(T, yM + 3.5, 'M', { w: 600, z: 9.5 });
      if (c.cab) {
        const yT = yQ + 24, x1 = X + 125, xg = X + 225, yB = yT + 88, yU = yT + 118;
        cb += `<rect x="${X + 76}" y="${yT}" width="196" height="100" rx="5" fill="${C.bess[0]}" stroke="${C.bess[1]}" stroke-width="1.2"/>` + bus(X + 8, X + 165, yQ) + tx(X + 10, yQ - 7, 'QGBT', { a: 'start', w: 600, z: 10 });
        cb += arrow(X + 32, yQ, yQ + 58) + tx(X + 32, yQ + 72, 'Cargas não', { z: 9.5, c: C.sub }) + tx(X + 32, yQ + 84, 'críticas', { z: 9.5, c: C.sub });
        cb += L(x1, yQ, x1, yB) + chave(x1, yT + 46, 'K1') + tx(X + 175, yT + 14, 'Cabine de', { w: 600, z: 9.5, c: C.bess[2] }) + tx(X + 175, yT + 26, 'transferência', { w: 600, z: 9.5, c: C.bess[2] }) + tx(X + 175, yT + 39, f(P.cab[c.i]) + ' kW', { z: 9.5, c: C.bess[2] });
        if (P.gerBt) cb += gerador(xg) + L(xg, yt + 78, xg, yB) + chave(xg, yT + 46, 'K2') + trava(x1 + 13, xg - 13, yT + 55);
        cb += bus(X + 86, X + 262, yB) + tx(X + 175, yB - 7, 'Barra crítica', { z: 9.5, c: C.bess[2] });
        cb += L(X + 108, yB, X + 108, yU) + box(X + 108, yU, 62, 36, k + '× BESS', f(k * pl.pUnit) + ' kW', C.bess);
        if (P.fv[c.i]) cb += L(X + 170, yB, X + 170, yU) + box(X + 170, yU, 54, 36, 'Solar', f(P.fv[c.i]) + ' kWp', C.fv);
        cb += arrow(X + 240, yB, yB + 48) + tx(X + 240, yB + 62, 'Cargas críticas', { z: 9.5, w: 600 }) + (P.crit[c.i] ? tx(X + 240, yB + 74, f(P.crit[c.i]) + ' kW', { z: 9.5, c: C.sub }) : '');
        uns.push([X + 108, yU + 36]); cabs.push([X, yT + 78]); yEnd = Math.max(yEnd, yB + 74);
      } else {
        if (P.gerBt) { const xg = T + 98; cb += gerador(xg) + L(xg, yt + 78, xg, yQ) + chave(T, yt + 90, 'K1') + chave(xg, yt + 90, 'K2') + trava(T + 13, xg - 13, yt + 99); }
        cb += bus(X + 8, X + c.w - 8, yQ) + (P.gerBt ? tx(T + 49, yQ - 7, 'QGBT', { w: 600, z: 10 }) : tx(X + 10, yQ - 7, 'QGBT', { a: 'start', w: 600, z: 9 }));
        c.slots.forEach((q, j) => { const x = T + 72 * j;
          if (q === 'carga') cb += arrow(x, yQ, yQ + 48) + tx(x, yQ + 62, 'Cargas', { z: 9.5, c: C.sub });
          else cb += L(x, yQ, x, yQ + 28) + (q === 'bess' ? box(x, yQ + 28, 62, 36, k + '× BESS', f(k * pl.pUnit) + ' kW', C.bess) : box(x, yQ + 28, 60, 36, 'Solar', f(P.fv[c.i]) + ' kWp', C.fv));
          if (q === 'bess') uns.push([x, yQ + 64]); });
        yEnd = Math.max(yEnd, yQ + 64);
      }
    });
    if (has && t === 'bt') {   // o EMS é controle, não carga: fica ao lado, fora do caminho da energia
      const ex = x0 - 62, yl = yEnd + 14, ey = (yM + yl) / 2 - 17, at = cols.filter(c => c.k);
      // uma linha pelos medidores e geradores, outra pelos BESS e cabines
      const gx = P.gerBt ? cols.map(c => (c.cab ? c.x + 225 : c.tr + 98)) : [];
      ems = [ex, ey]; com.push([[ex, ey], [ex, yM], [Math.max(cols[nT - 1].tr, ...gx), yM]], [[ex, ey + 34], [ex, yl], [Math.max(...uns.map(u => u[0])), yl]]);
      gx.forEach(x => com.push([[x, yM], [x, yt + 46]])); uns.forEach(([x, yy]) => com.push([[x, yy], [x, yl]])); cabs.forEach(([x, yy]) => com.push([[x + 69, yl], [x + 69, yy], [x + 76, yy]]));
      yEnd = yl;
    }
    // faixa que separa os níveis de tensão, dividida no meio dos transformadores
    if (!lado) o = `<rect x="12" y="${yTop - 10}" width="${W - 24}" height="${yt - yTop + 10}" rx="6" fill="${C.mt}"/>` + tx(24, yTop + 8, 'Média tensão', { a: 'start', z: 10, c: C.sub }) + tx(has && t === 'bt' && P.gerMt ? x0 - 54 : 24, yt + 16, 'Baixa tensão', { a: 'start', z: 10, c: C.sub }) + o;
    if (ems) {
      const [ex, ey] = ems, xl = Math.min(ex - 88, x0 - 20);   // xl: descida à esquerda do bloco dos BESS
      o += box(ex, ey, 72, 34, 'EMS', 'Controle', C.ems, true);
      if (P.gerMt) com.push(t === 'bt' ? [[ex, ey], [ex, yq], [cx - 26, yq]] : [[ex - 36, ey + 17], [xl, ey + 17], [xl, yq], [cx - 26, yq]]);
      com.forEach(c => { o += poly(c, true); });
    }
    o += cb;
    // legenda e nota
    let yl = yEnd + 32; const leg = [has && t === 'bt' ? 'M: medidor do EMS' : '', P.gerBt ? 'K1 e K2: chaves de rede e de gerador, com intertravamento' : P.cab.some(Boolean) ? 'K1: chave de conexão com a rede' : ''].filter(Boolean).join(' · ');
    if (ems) o += `<path d="M24 ${yl - 4}L62 ${yl - 4}" stroke="${C.com}" stroke-width="1.2" stroke-dasharray="5 4"/>` + tx(70, yl, 'Comunicação e medição do EMS', { a: 'start', z: 10, c: C.sub });
    if (leg) wrap(leg, 10, W - 48).forEach((l, i) => { if (i || ems) yl += 15; o += tx(24, yl, l, { a: 'start', z: 10, c: C.sub }); });
    const nota = wrap('Diagrama unifilar simplificado para estudo de arquitetura. Proteções, seccionamentos e cabeamento não representados.', 9.5, W - 48);
    nota.forEach((l, i) => { o += tx(24, yl + 22 + i * 13, l, { a: 'start', z: 9.5, c: C.sub }); });
    const H = yl + 38 + (nota.length - 1) * 13;
    const svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Inter, 'Segoe UI', Arial, sans-serif" role="img" aria-label="${esc(TOPO[t][0])}">` +
      `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="10" fill="#fff" stroke="${C.frame}"/>` + o + '</svg>';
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

  const BD = { TOPO, draw, pdf, wrap, textW, plan, distribute, stdKva, ctKw };
  if (typeof module !== 'undefined' && module.exports) module.exports = BD; else root.BD = BD;
})(typeof window !== 'undefined' ? window : globalThis);
