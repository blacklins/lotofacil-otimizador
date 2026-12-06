# Lotofácil — Otimizador de 10 jogos

Site estático para GitHub Pages. O histórico é colado manualmente e processado inteiramente no navegador. Não há banco de dados, API, armazenamento local, cookies, telemetria ou upload do histórico.

## Arquivos

- `index.html`: interface do site.
- `app.js`: parser, modelo estatístico, otimização da carteira e validação exaustiva.

## Como publicar no GitHub Pages

1. Crie um repositório no GitHub (pode ser público).
2. Envie `index.html` e `app.js` para a raiz do repositório.
3. Abra **Settings → Pages**.
4. Em **Build and deployment**, selecione **Deploy from a branch**.
5. Escolha a branch `main` e a pasta `/ (root)`; salve.
6. Depois que o GitHub Pages publicar, abra o endereço informado pelo GitHub.

Não abra o `index.html` diretamente por `file://` para testar o processamento: navegadores podem bloquear o Web Worker ou `importScripts` em arquivos locais. Teste com GitHub Pages ou um servidor local, por exemplo `python -m http.server 8000` dentro da pasta.

## Formato do histórico

Um concurso por linha, no formato:

```text
Concurso: 8 | Data: 17/11/2003 | Números: 01 05 06 08 09 10 13 15 16 17 18 19 20 22 25
Concurso: 3769 | Data: 23/08/2026 | Números: 01 02 03 04 05 09 10 11 15 16 17 21 23 24 25
```

O parser espera os três campos em cada linha: `Concurso:`, `Data:` e `Números:`, no padrão mostrado acima. O número do concurso pode ter qualquer quantidade de dígitos (inclusive `8`); a data é validada no formato `DD/MM/AAAA`; e as 15 dezenas devem estar no formato de dois dígitos (`01` a `25`), separadas por espaços. Cada linha precisa conter exatamente 15 dezenas distintas. Identificadores de concurso repetidos são rejeitados. A data e o identificador servem apenas para identificação/validação e nunca entram no cálculo estatístico.

## Modelo matemático

Para cada sorteio histórico `D_t`, estima-se um vetor de parâmetros `theta` para uma distribuição de subconjuntos de tamanho 15:

`P(D | theta) = exp(sum(theta_i para i em D)) / Z(theta)`

`Z(theta)` é a soma do numerador sobre todas as combinações de 15 números entre 25. Os parâmetros são ajustados por máxima verossimilhança penalizada:

`L(theta) = sum_t sum_(i em D_t) theta_i - N log Z(theta) - (lambda/2) sum_i theta_i^2`

com `lambda = 1`. A penalização reduz estimativas extremas. As probabilidades marginais são obtidas pela mesma distribuição e somam 15.

A função objetivo da carteira é:

`E[max_j |G_j ∩ D|] = sum_D P(D | H) * max_j |G_j ∩ D|`

A busca usa uma heurística gulosa determinística em um conjunto de até 600 candidatos, com 12.000 cenários ponderados determinísticos derivados da distribuição ajustada. Isso é uma aproximação para localizar a carteira, não uma prova de ótimo global. Depois, a pontuação e as probabilidades de atingir pelo menos 11, 12, 13, 14 e 15 pontos são recalculadas por enumeração exaustiva das 3.268.760 combinações.

## Limitações estatísticas importantes

- O modelo pressupõe que os concursos são observações independentes de uma distribuição estacionária de subconjuntos ponderados. Ele não modela tendência temporal, dependência serial ou associação específica entre dezenas.
- Em sorteios perfeitamente aleatórios e uniformes, os pesos verdadeiros são iguais. Frequências históricas podem oscilar por acaso; estimar pesos não demonstra que haja vantagem preditiva.
- A carteira gulosa é otimizada dentro do conjunto de candidatos, não entre todas as carteiras possíveis de 10 jogos.
- Antes de confiar no método, faça backtesting cronológico: em cada concurso, treine apenas com resultados anteriores e avalie a carteira no concurso seguinte. Compare com carteira aleatória e frequência simples, usando muitos concursos fora da amostra.

## Testes automatizados de lógica (executar localmente)

Com Node.js instalado, dentro da pasta do projeto:

```bash
node test.js
```

