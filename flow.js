// Desenho do fluxo de energia em um ciclo: recarga em cima, descarga embaixo, equipamentos no meio. Puro: devolve SVG como texto.
// Entrada: o fluxo de BE.fluxo (engine.js). Nenhum rendimento é calculado aqui. Exporta BF (navegador e Node).
// Passos da animação, com N etapas: 0 = sai da rede; 1..N = etapas da ida; N+1..2N = etapas da volta; 2N+1 = auxiliares; 2N+2 = conta.
(function (root) {
  'use strict';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // papéis de cor: na tela, os tokens do app; no arquivo, uma versão clara
  const TEMA = {
    tela: { ink: 'var(--color-ink)', sub: 'var(--color-body)', edge: 'var(--dg-edge)', surf: 'var(--color-canvas)', bg: 'var(--color-canvas-soft)', frame: 'var(--color-hairline)', ida: 'var(--c-rede)', volta: 'var(--c-bess)', perda: 'var(--c-neg)' },
    papel: { ink: '#1c1c1a', sub: '#5f5e59', edge: '#9b9a94', surf: '#ffffff', bg: '#ffffff', frame: '#dedcd4', ida: '#2a6fc4', volta: '#157f59', perda: '#c23232' }
  };
  const passos = F => 2 * F.ida.length + 2;

  function draw(F, opt) {
    opt = opt || {};
    const C = TEMA[opt.tema] || TEMA.papel, tela = opt.tema === 'tela', W = 1180, N = F.ida.length, casas = F.entrada < 10 ? 2 : 1;
    const f = (v, d) => (+v).toLocaleString('pt-BR', { minimumFractionDigits: d == null ? casas : 0, maximumFractionDigits: d == null ? casas : d }), kwh = v => f(v) + ' kWh';
    const XR = 84, XJ = 172, XA = 285, X = F.ida.map((_, i) => XA + (i + 1) * (1080 - XA) / N), XB = X[N - 1], Y = 206, YI = 62, YV = 394, YC = 318;   // YC: altura da carga
    const tx = (x, y, s, o) => { o = o || {}; return `<text x="${x}" y="${y}" font-size="${o.z || 13}" fill="${o.c || C.ink}" text-anchor="${o.a || 'middle'}" font-weight="${o.w || 400}">${esc(s)}</text>`; };
    const path = (d, col, w, more) => `<path d="${d}" stroke="${col}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"${more || ''}/>`;
    const rect = (x, y, w, h, r, fill, col, sw) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${col ? ` stroke="${col}" stroke-width="${sw || 1.5}"` : ''}/>`;
    const circ = (x, y, r, fill, col) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${col || C.ink}" stroke-width="1.75"/>`;
    const passo = (n, s) => `<g data-passo="${n}">${s}</g>`, etapa = (id, s) => `<g data-etapa="${id}">${s}</g>`;
    const seta = (x1, x2, y, col) => { const s = x2 > x1 ? 1 : -1; return path(`M${x1} ${y}L${x2 - 9 * s} ${y}`, col, 2.5) + `<path d="M${x2} ${y}L${x2 - 11 * s} ${y - 6}L${x2 - 11 * s} ${y + 6}Z" fill="${col}"/>`; };
    const perda = (x, y, e) => etapa(e.id, rect(x - 62, y, 124, 40, 6, C.surf, C.perda, 1.25) + tx(x, y + 17, '−' + kwh(e.perda), { z: 14, w: 600 }) + tx(x, y + 33, 'rendimento ' + f(e.eta * 100, 1) + ' %', { z: 12, c: C.sub }));

    const EQ = {
      cabos: x => rect(x - 46, Y - 34, 92, 68, 8, C.surf, C.edge) + [-18, 0, 18].map(d => path(`M${x - 30} ${Y + d}L${x + 30} ${Y + d}`, C.ink, 2) + circ(x - 32, Y + d, 4, C.surf) + circ(x + 32, Y + d, 4, C.surf)).join(''),
      trafo: x => circ(x - 17, Y, 30, C.surf) + circ(x + 17, Y, 30, C.surf) + circ(x - 17, Y, 30, 'none'),
      pcs: x => rect(x - 48, Y - 42, 96, 84, 8, C.surf, C.edge) + path(`M${x - 42} ${Y + 36}L${x + 42} ${Y - 36}`, C.edge, 1.25) + path(`M${x - 34} ${Y - 18}Q${x - 25} ${Y - 34} ${x - 17} ${Y - 18}T${x} ${Y - 18}`, C.ink, 2) + path(`M${x + 4} ${Y + 16}L${x + 34} ${Y + 16}M${x + 4} ${Y + 25}L${x + 34} ${Y + 25}`, C.ink, 2),
      bateria: x => rect(x - 24, Y - 53, 14, 9, 2, C.edge) + rect(x + 10, Y - 53, 14, 9, 2, C.edge) + rect(x - 60, Y - 45, 120, 90, 8, C.surf, C.edge) + `<rect class="nivel" x="${x - 54}" y="${Y - 39}" width="108" height="78" rx="4" fill="${C.volta}" fill-opacity="0.55"/>` + [-27, 0, 27].map(d => path(`M${x + d} ${Y - 39}L${x + d} ${Y + 39}`, C.edge, 1.25)).join(''),
      aux: x => path(`M${x} ${Y}L${x} ${Y + 22}`, C.ink, 1.75) + circ(x, Y + 40, 18, C.surf) + [0, 120, 240].map(a => `<g transform="rotate(${a} ${x} ${Y + 40})">` + path(`M${x} ${Y + 40}Q${x + 9} ${Y + 34} ${x + 3} ${Y + 27}`, C.ink, 2) + '</g>').join('') + circ(x, Y, 3, C.ink)
    };
    const SUB = { cabos: 'trechos até o conversor', trafo: 'muda a tensão', pcs: 'alternada ⇄ contínua', bateria: 'células', aux: 'climatização e controle' };
    // equipamento: na tela é um botão que leva ao campo do rendimento
    const equip = (e, x) => `<g data-etapa="${e.id}" class="eq"${tela ? ` data-campo="${e.campo}" tabindex="0" role="button" aria-label="${esc(e.label + ': rendimento de ' + f(e.eta * 100, 1) + ' % por passagem. Ir para o campo')}"` : ''}>` +
      `<rect class="alvo" x="${x - 74}" y="${Y - 62}" width="148" height="161" rx="8" fill="none" pointer-events="all"/>` + EQ[e.id](x) + tx(x, Y + 74, e.label, { z: 14, w: 600 }) + tx(x, Y + 90, SUB[e.id], { z: 12, c: C.sub }) + '</g>';

    // rede e carga são pontos diferentes: a energia guardada volta para a carga, nunca para a rede
    const yr = 128, torre = path(`M${XR - 15} ${yr + 32}L${XR - 4} ${yr - 30}L${XR + 4} ${yr - 30}L${XR + 15} ${yr + 32}M${XR - 24} ${yr - 16}L${XR + 24} ${yr - 16}M${XR - 19} ${yr - 3}L${XR + 19} ${yr - 3}M${XR - 8} ${yr - 3}L${XR + 15} ${yr + 32}M${XR + 8} ${yr - 3}L${XR - 15} ${yr + 32}`, C.ink, 1.75);
    const casa = `<path d="M${XR - 30} ${YC + 24}L${XR - 30} ${YC - 8}L${XR - 12} ${YC - 20}L${XR - 12} ${YC - 8}L${XR + 6} ${YC - 20}L${XR + 6} ${YC - 8}L${XR + 14} ${YC - 8}L${XR + 14} ${YC - 28}L${XR + 24} ${YC - 28}L${XR + 24} ${YC - 8}L${XR + 30} ${YC - 8}L${XR + 30} ${YC + 24}Z" fill="${C.surf}" stroke="${C.ink}" stroke-width="1.75" stroke-linejoin="round"/>` + path(`M${XR - 18} ${YC + 8}L${XR - 8} ${YC + 8}M${XR - 2} ${YC + 8}L${XR + 8} ${YC + 8}`, C.ink, 2);
    const cIda = `M${XR + 34} ${yr}L${XJ} ${yr}L${XJ} ${Y}L${XB} ${Y}`, cVolta = `M${XB} ${Y}L${XJ} ${Y}L${XJ} ${YC}L${XR + 38} ${YC}`;
    const pontos = (d, col, s) => `<path class="pontos" data-pontos="${s}" d="${d}" stroke="${col}" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="0 28" opacity="0"/>`;

    let o = path(cIda, C.edge, 3) + path(cVolta, C.edge, 3) + pontos(cIda, C.ida, 'ida') + pontos(cVolta, C.volta, 'volta') + circ(XJ, Y, 5, C.surf) + tx(XJ + 12, Y - 26, 'ponto de', { a: 'start', z: 12, c: C.sub }) + tx(XJ + 12, Y - 12, 'conexão', { a: 'start', z: 12, c: C.sub });
    o += torre + tx(XR, yr + 52, 'Rede', { z: 14, w: 600 }) + casa + tx(XR, YC + 44, 'Carga', { z: 14, w: 600 }) + tx(XR, YC + 60, 'da instalação', { z: 12, c: C.sub });

    // ida
    let g = tx(24, 26, 'IDA: recarga', { a: 'start', z: 14, w: 600 });
    F.ida.forEach((e, i) => { const a = i ? X[i - 1] + 12 : XR + 34, b = i === N - 1 ? XB - 66 : X[i] - 12;
      g += seta(a, b, YI, C.ida) + passo(i, tx((a + b) / 2, YI - 12, kwh(e.antes), { z: 15, w: 600 })) + passo(i + 1, path(`M${X[i]} ${YI + 58}L${X[i]} ${Y - 58}`, C.perda, 1.25, ' stroke-dasharray="2 4"') + perda(X[i], YI + 18, e)); });
    g += passo(N, tx(XB, YI - 12, 'guardado nas células', { z: 12, c: C.sub }) + tx(XB, YI + 6, kwh(F.guardado), { z: 15, w: 600 }));
    o += `<g data-sentido="ida">${g}</g>`;
    // volta: as etapas ao contrário e, no fim, os auxiliares
    g = tx(24, YV + 42, 'VOLTA: descarga', { a: 'start', z: 14, w: 600 }) + passo(N, tx(XB, YV + 5, kwh(F.guardado), { z: 15, w: 600 }) + tx(XB, YV + 22, 'disponível', { z: 12, c: C.sub }));
    const xs = X.slice().reverse().concat(XA);
    F.volta.forEach((e, i) => { const fim = i === N, a = i ? xs[i] - 12 : XB - 66, b = fim ? XR + 62 : xs[i + 1] + 12;
      g += seta(a, b, YV, C.volta) + passo(N + 1 + i, perda(xs[i], YC - 8, e) + tx((a + b) / 2, YV + 20, kwh(e.depois), { z: 15, w: 600 }) + (fim ? tx((a + b) / 2, YV + 36, 'entregue à carga', { z: 12, c: C.sub }) : '')); });
    o += `<g data-sentido="volta">${g}</g>` + equip(F.volta[N], XA) + F.ida.map((e, i) => equip(e, X[i])).join('');

    const topo = opt.titulo ? (opt.subtitulo ? 62 : 44) : 0, H = 452 + topo;
    const cab = opt.titulo ? tx(24, 32, opt.titulo, { a: 'start', z: 17, w: 600 }) + (opt.subtitulo ? tx(24, 52, opt.subtitulo, { a: 'start', c: C.sub }) : '') : '';
    const desc = `Fluxo de energia em um ciclo: ${kwh(F.entrada)} saem da rede, ${kwh(F.guardado)} ficam guardados e ${kwh(F.entregue)} chegam à carga. Rendimento de ${f(F.rte * 100, 1)} %.`;
    const svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="Inter, 'Segoe UI', Arial, sans-serif" role="${tela ? 'group' : 'img'}" aria-label="${esc(desc)}">` +
      `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="8" fill="${C.bg}" stroke="${C.frame}"/>` + cab + (topo ? `<g transform="translate(0 ${topo})">${o}</g>` : o) + '</svg>';
    return { svg, w: W, h: H, passos: passos(F) };
  }

  const BF = { draw, passos };
  if (typeof module !== 'undefined' && module.exports) module.exports = BF; else root.BF = BF;
})(typeof window !== 'undefined' ? window : globalThis);
