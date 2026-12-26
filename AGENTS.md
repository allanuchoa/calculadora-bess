# Diretrizes para Agentes de IA - Calculadora BESS

Valem as diretrizes globais do Allan Workbench (HTML, CSS e JS puros; tema escuro; SSO pelo bridge).

## Arquitetura

- `engine.js` é puro (sem DOM) e exporta `BE`. Todo número da tela sai de `BE.run(premissas)`. Não calcule em `app.js`.
- `diagram.js` é puro e exporta `BD`. `BD.draw(planta)` devolve o SVG, as notas e o plano (cabine, transformador, alocação).
- `flow.js` é puro e exporta `BF`. `BF.draw(fluxo)` desenha o caminho da energia da etapa de eficiência; os números vêm prontos de `BE.fluxo`.
- `app.js` guarda só as premissas (`raw`), chama `BE.run` a cada edição e redesenha tudo.
- Entrada salva ou digitada passa sempre por `BE.clean`, que confere tipo e limites.
- Ferramenta neutra: nenhum nome de marca em texto, cálculo ou diagrama. O campo "modelo" é dado do usuário.
- Vocabulário da tela: "modo off-grid" (ou "modo ilhado"), nunca "ilha" ou "modo ilha". Nomes internos como `R.ilha` e `maxIlha` ficam, porque os estudos salvos os usam.

## Convenções do motor

- Unidades: kW, kWh, R$, %. Tudo por ciclo e no ponto de conexão.
- Operação: `day` simula o dia (perfil de `BE.PERFIS` ou 24 h ajustadas pelo usuário, ou medição de 96 pontos). A economia, o gráfico e os avisos saem dessa mesma simulação; não credite economia que ela não mostra.
- Sem injeção: a descarga nunca passa do consumo do instante, porque energia armazenada da rede não pode ser injetada (REN ANEEL 1.191/2026). A geração solar só aparece no diagrama; se entrar no cálculo, a energia dela pode ser injetada.
- Necessidade: `perfil` tira energia e potência da curva; `manual` usa os valores informados. Os perfis são ilustrativos e se ajustam ao pico da instalação (`picoMedido`).
- Verificações: toda condição que o usuário deve conferir entra em `R.checks` (`ok` true, false ou null para não se aplica).
- Backup: `reserva` é energia que a operação diária não usa; a potência das cargas críticas também dimensiona.
- Topologia: `mt` soma um transformador no caminho do BESS; `serie` cobra perda permanente sobre toda a carga (`perdaSerie`).
- Rendimento: um caminho = raiz do rendimento da bateria × conversor × transformadores × cabos. Os auxiliares saem da energia entregue. `rte = etaC × etaD`.
- Fluxo do ciclo (`R.fluxo`): na ida, cabos → transformador → conversor → bateria; na volta, o inverso e, no fim, os auxiliares. A lista de perdas usa essas parcelas. `eff().items` é o acumulado a partir da bateria e serve para comparar pontos de medição.
- Unidades adotadas: `teto(exigido × (1 − déficit aceito))`, e o exigido é o maior entre energia e potência.
- Estado de saúde: tabela de fabricante a 1 ciclo por dia; a parcela de calendário não depende do uso e o resto escala com ciclos por ano ÷ 365.
- Frota: lista de conjuntos `{n, ano}`. Cada conjunto envelhece a partir do ano em que entrou.
- Financeiro: fluxos no fim de cada ano; economia e operação reajustadas; energia do ano é a média entre o início e o fim.

## Diagramas

- Dois temas do mesmo desenho: `tela` usa só os tokens do app; `papel` (padrão, usado em PNG, PDF, SVG e cópia) usa cores claras literais. Nunca escreva cor solta em `draw`: use os papéis de `TEMA`.
- Um só destaque de cor, reservado ao EMS e à comunicação. Os blocos de energia são iguais entre si.
- O EMS é controle, não carga: bloco ao lado do caminho da energia, com borda e ligações pontilhadas.
- `BD.pdf(svg)` converte o SVG em PDF vetorial e só entende os elementos que `BD.draw` emite. Elemento novo no desenho precisa de suporte ali.
- Caso típico (padrão): um transformador, tudo em baixa tensão, gerador em BT entrando pela cabine (K2) e cargas críticas na barra crítica. Chave de transferência em média tensão só com gerador em média tensão.
- As quatro topologias usam a mesma linguagem: faixa única de média tensão em cima, todos os transformadores na linha que separa as faixas, EMS à direita e folha de pelo menos 768 de largura, para a escala não mudar entre elas.
- Em série, a energia desce pelo abaixador, passa pela cabine e sobe pelo elevador. Centralizado, a derivação do BESS sai depois do religador. KT é a chave da cabine nessas duas.
- Distribuição em baixa tensão: unidades repartidas na proporção da potência dos transformadores (maiores restos).
- Sempre com a nota de que proteções, seccionamentos e cabeamento não estão representados.

## Fluxo de energia (eficiência)

- A volta termina na carga, nunca na rede. O transformador só aparece quando há um no caminho.
- `tela` usa só tokens; `papel`, cores literais. O SVG puro é o quadro completo; passos, esmaecimento e movimento são classes que `app.js` aplica.
- O estado da animação (`fx`) fica fora do SVG e não entra no estudo salvo. Toca uma vez ao aparecer e respeita `prefers-reduced-motion`.

## Ao terminar

Rode `node tests/engine.test.js`, `node tests/diagram.test.js` e `node tests/flow.test.js`.
