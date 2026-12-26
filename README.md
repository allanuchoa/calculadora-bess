# Calculadora BESS

Ferramenta estática do **Allan Workbench**: estudo de pré-dimensionamento de um sistema de armazenamento
de energia em baterias. Neutra quanto a marca e modelo; o nome do equipamento é um campo opcional.

## Etapas do estudo

| Etapa | O que responde |
|---|---|
| Projeto e tarifas | Identificação, mercado cativo ou livre, tarifas, horário de ponta e equipamento |
| Perfil de carga | Nove perfis prontos (indústria, comércio, hospital, irrigação e outros), ajuste hora a hora ou medição em CSV, com modelo para baixar |
| Estratégia | Deslocar a ponta, cortar o pico ou substituir diesel; necessidade calculada pela curva ou informada |
| Backup | Se há backup, quais são as cargas críticas (lista com tipo de partida ou total), horas garantidas e autonomia |
| Dimensionamento | Quantas unidades, limitadas por energia ou por potência, com memória de cálculo |
| Operação e verificações | O que a rede enxerga em um dia típico e um quadro com o que o estudo atende ou precisa rever |
| Eficiência | Cadeia de perdas da bateria ao ponto de conexão |
| Vida útil | Capacidade ano a ano, fim de vida e quando a entrega cai abaixo do exigido |
| Reposição de capacidade | Comprar a mais no início ou acrescentar unidades ao longo dos anos |
| Diesel × BESS | Custo e emissão do gerador contra o BESS |
| Retorno financeiro | Retorno simples e descontado, valor presente líquido, taxa interna, custo nivelado e sensibilidade às premissas |
| Diagrama de implantação | Unifilar simplificado gerado a partir da planta, em quatro topologias. O padrão é a conexão em baixa tensão com cabine de transferência e barra crítica |

Relatório em PDF pela impressão do navegador. Estudos salvos por usuário em `bes_simulations`.

## Estrutura

```
index.html      interface
styles.css      tokens do Workbench + estilos locais (inclui o estilo de impressão)
engine.js       motor puro: BE.run(premissas) devolve tudo o que a tela mostra
diagram.js      gerador puro de diagramas: BD.draw(planta) devolve SVG
flow.js         gerador puro do fluxo de energia: BF.draw(fluxo) devolve SVG
app.js          interface: campos, gráficos em SVG, tabelas, exportação, estudos salvos
tests/          node tests/engine.test.js, node tests/diagram.test.js e node tests/flow.test.js
```

Sem bibliotecas de terceiros além do SDK do Supabase.

## Rodar localmente

```bash
python -m http.server 8000
```

Abra `http://localhost:8000/?dev`. O `?dev` só funciona em localhost e pula o login do portal.
