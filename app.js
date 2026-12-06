/*
 * Lotofácil — carteira de 10 jogos por máxima cobertura esperada
 * Aplicação estática: todo o processamento ocorre no navegador.
 * Não usa localStorage, cookies, API ou servidor para receber o histórico.
 */
(function (root) {
  'use strict';

  const N_NUMBERS = 25;
  const PICK = 15;
  const TOTAL_DRAWS = 3268760;
  const RIDGE_LAMBDA = 1.0;
  const SCENARIO_COUNT = 12000;
  const CANDIDATE_LIMIT = 600;
  const TARGET_GAMES = 10;

  function popcountTable() {
    const table = new Uint8Array(1 << 15);
    for (let i = 1; i < table.length; i++) table[i] = table[i >>> 1] + (i & 1);
    return table;
  }
  const POP = popcountTable();

  function popcount25(x) {
    return POP[x & 0x7fff] + POP[(x >>> 15) & 0x03ff];
  }

  function bitIndex(bit) {
    return 31 - Math.clz32(bit);
  }

  function forEachCombination(callback) {
    // Gosper's hack: enumera, sem reposição, todas as máscaras de 15 entre 25.
    let x = (1 << PICK) - 1;
    const limit = 1 << N_NUMBERS;
    let count = 0;
    while (x < limit) {
      callback(x);
      count++;
      const c = x & -x;
      const r = x + c;
      x = (((r ^ x) >>> 2) / c | 0) | r;
    }
    return count;
  }

  function isValidBrazilianDate(value) {
    const match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) return false;
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    if (year < 1 || month < 1 || month > 12 || day < 1) return false;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return day <= daysInMonth;
  }

  function parseHistory(raw) {
    const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!lines.length) throw new Error('Cole ao menos um concurso no campo de histórico.');

    const draws = [];
    const ids = new Set();
    const errors = [];

    lines.forEach((line, index) => {
      // Formato esperado: Concurso: 8 | Data: 17/11/2003 | Números: 01 05 ... 25
      // Os campos são reconhecidos pelos rótulos, tolerando espaços ao redor de "|".
      const fields = { contestId: null, date: null, numberText: null };
      const parts = line.split('|').map(part => part.trim());

      for (const part of parts) {
        let match = part.match(/^concurso\s*:\s*(\d+)$/i);
        if (match) {
          if (fields.contestId !== null) {
            errors.push(`Linha ${index + 1}: o campo "Concurso:" aparece mais de uma vez.`);
            return;
          }
          const numericId = Number(match[1]);
          if (!Number.isSafeInteger(numericId) || numericId < 1) {
            errors.push(`Linha ${index + 1}: número de concurso inválido.`);
            return;
          }
          fields.contestId = String(numericId);
          continue;
        }

        match = part.match(/^data\s*:\s*(\d{2}\/\d{2}\/\d{4})$/i);
        if (match) {
          if (fields.date !== null) {
            errors.push(`Linha ${index + 1}: o campo "Data:" aparece mais de uma vez.`);
            return;
          }
          fields.date = match[1];
          continue;
        }

        if (/^data\s*:/i.test(part)) {
          errors.push(`Linha ${index + 1}: data inválida. Use o formato DD/MM/AAAA, por exemplo 17/11/2003.`);
          return;
        }

        match = part.match(/^n[uú]meros\s*:\s*(.*)$/i);
        if (match) {
          if (fields.numberText !== null) {
            errors.push(`Linha ${index + 1}: o campo "Números:" aparece mais de uma vez.`);
            return;
          }
          fields.numberText = match[1].trim();
          continue;
        }

        errors.push(`Linha ${index + 1}: campo não reconhecido ("${part}"). Use Concurso: ... | Data: DD/MM/AAAA | Números: ...`);
        return;
      }

      if (fields.contestId === null) {
        errors.push(`Linha ${index + 1}: não encontrei o campo "Concurso:".`);
        return;
      }
      if (fields.date === null) {
        errors.push(`Linha ${index + 1}: não encontrei o campo "Data:". Use o formato DD/MM/AAAA.`);
        return;
      }
      if (fields.numberText === null) {
        errors.push(`Linha ${index + 1}: não encontrei o campo "Números:".`);
        return;
      }
      if (!isValidBrazilianDate(fields.date)) {
        errors.push(`Linha ${index + 1}: a data ${fields.date} não existe no calendário.`);
        return;
      }

      const contestId = fields.contestId;
      if (ids.has(contestId)) {
        errors.push(`Linha ${index + 1}: o concurso ${contestId} está duplicado.`);
        return;
      }

      // O padrão do histórico usa dezenas com dois dígitos (01 a 25), separadas por espaços.
      const tokens = fields.numberText ? fields.numberText.split(/\s+/).filter(Boolean) : [];
      if (tokens.some(token => !/^\d{2}$/.test(token))) {
        errors.push(`Linha ${index + 1}: use dezenas com dois dígitos (01 a 25), separadas por espaços.`);
        return;
      }
      const nums = tokens.map(Number);
      if (nums.length !== PICK) {
        errors.push(`Linha ${index + 1}: encontrei ${nums.length} números; cada concurso precisa ter exatamente 15.`);
        return;
      }
      const unique = new Set(nums);
      if (unique.size !== PICK) {
        errors.push(`Linha ${index + 1}: há números repetidos dentro do mesmo concurso.`);
        return;
      }
      const invalid = nums.find(n => !Number.isInteger(n) || n < 1 || n > N_NUMBERS);
      if (invalid !== undefined) {
        errors.push(`Linha ${index + 1}: o número ${String(invalid).padStart(2, '0')} está fora do intervalo de 01 a 25.`);
        return;
      }

      ids.add(contestId);
      let mask = 0;
      nums.forEach(n => { mask |= (1 << (n - 1)); });
      draws.push({ id: contestId, date: fields.date, mask, nums: nums.slice().sort((a, b) => a - b) });
    });

    if (errors.length) throw new Error(errors.slice(0, 8).join('\n') + (errors.length > 8 ? `\n... e mais ${errors.length - 8} erro(s).` : ''));
    if (!draws.length) throw new Error('Nenhum concurso válido foi encontrado.');
    return draws;
  }

  function elementarySymmetric(weights, maxK) {
    const e = new Float64Array(maxK + 1);
    e[0] = 1;
    let seen = 0;
    for (let i = 0; i < weights.length; i++) {
      seen++;
      for (let k = Math.min(maxK, seen); k >= 1; k--) e[k] += weights[i] * e[k - 1];
    }
    return e;
  }

  function solveLinearSystem(matrix, vector) {
    const n = vector.length;
    const a = matrix.map((row, i) => Float64Array.from([...row, vector[i]]));
    for (let col = 0; col < n; col++) {
      let pivot = col;
      for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
      if (Math.abs(a[pivot][col]) < 1e-14) throw new Error('A matriz do ajuste estatístico ficou singular.');
      if (pivot !== col) [a[pivot], a[col]] = [a[col], a[pivot]];
      const div = a[col][col];
      for (let c = col; c <= n; c++) a[col][c] /= div;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const factor = a[r][col];
        if (factor === 0) continue;
        for (let c = col; c <= n; c++) a[r][c] -= factor * a[col][c];
      }
    }
    return Float64Array.from(a, row => row[n]);
  }

  function likelihoodAndDerivatives(theta, counts, drawCount, lambda) {
    const weights = Float64Array.from(theta, t => Math.exp(t));
    const e = elementarySymmetric(weights, PICK);
    const z = e[PICK];
    const logZ = Math.log(z);
    let logLikelihood = -drawCount * logZ;
    let penalty = 0;
    for (let i = 0; i < N_NUMBERS; i++) {
      logLikelihood += counts[i] * theta[i];
      penalty += theta[i] * theta[i];
    }
    const objective = logLikelihood - 0.5 * lambda * penalty;

    const p = new Float64Array(N_NUMBERS);
    const grad = new Float64Array(N_NUMBERS);
    const exclOne = Array.from({ length: N_NUMBERS }, () => new Float64Array(PICK));
    for (let i = 0; i < N_NUMBERS; i++) {
      const wi = weights[i];
      const ex = exclOne[i];
      ex[0] = 1;
      for (let k = 1; k < PICK; k++) ex[k] = e[k] - wi * ex[k - 1];
      p[i] = (wi * ex[PICK - 1]) / z;
      grad[i] = counts[i] - drawCount * p[i] - lambda * theta[i];
    }

    const hessian = Array.from({ length: N_NUMBERS }, () => new Float64Array(N_NUMBERS));
    for (let i = 0; i < N_NUMBERS; i++) {
      hessian[i][i] = drawCount * p[i] * (1 - p[i]) + lambda;
      for (let j = i + 1; j < N_NUMBERS; j++) {
        const wij = weights[j];
        const exI = exclOne[i];
        let prev = 1;
        let e13WithoutIJ = 0;
        for (let k = 1; k <= PICK - 2; k++) {
          const current = exI[k] - wij * prev;
          if (k === PICK - 2) e13WithoutIJ = current;
          prev = current;
        }
        const pBoth = (weights[i] * weights[j] * e13WithoutIJ) / z;
        const cov = pBoth - p[i] * p[j];
        hessian[i][j] = drawCount * cov;
        hessian[j][i] = hessian[i][j];
      }
    }

    return { objective, logZ, weights, marginal: p, gradient: grad, hessian };
  }

  function fitWeightedSubsetModel(draws) {
    const counts = new Float64Array(N_NUMBERS);
    for (const draw of draws) {
      let m = draw.mask;
      while (m) {
        const bit = m & -m;
        counts[bitIndex(bit)]++;
        m ^= bit;
      }
    }

    const theta = new Float64Array(N_NUMBERS);
    let state = likelihoodAndDerivatives(theta, counts, draws.length, RIDGE_LAMBDA);
    let iterations = 0;
    for (; iterations < 50; iterations++) {
      let maxGrad = 0;
      for (let i = 0; i < N_NUMBERS; i++) maxGrad = Math.max(maxGrad, Math.abs(state.gradient[i]));
      if (maxGrad < 1e-8) break;

      let direction;
      try {
        direction = solveLinearSystem(state.hessian, state.gradient);
      } catch (_) {
        direction = Float64Array.from(state.gradient, g => g / Math.max(1, draws.length * 0.25 + RIDGE_LAMBDA));
      }
      let directionalGain = 0;
      for (let i = 0; i < N_NUMBERS; i++) directionalGain += state.gradient[i] * direction[i];
      if (!(directionalGain > 0) || !Number.isFinite(directionalGain)) {
        direction = Float64Array.from(state.gradient, g => g / Math.max(1, draws.length * 0.25 + RIDGE_LAMBDA));
      }

      let step = 1;
      let accepted = false;
      while (step >= 1e-8) {
        const candidate = Float64Array.from(theta, (v, i) => v + step * direction[i]);
        const next = likelihoodAndDerivatives(candidate, counts, draws.length, RIDGE_LAMBDA);
        if (Number.isFinite(next.objective) && next.objective > state.objective + 1e-12) {
          theta.set(candidate);
          state = next;
          accepted = true;
          break;
        }
        step *= 0.5;
      }
      if (!accepted) break;
    }

    // Normaliza apenas para apresentação: multiplicar todos os pesos pela mesma
    // constante não altera a distribuição das combinações.
    const mean = theta.reduce((a, b) => a + b, 0) / N_NUMBERS;
    for (let i = 0; i < N_NUMBERS; i++) theta[i] -= mean;
    state = likelihoodAndDerivatives(theta, counts, draws.length, RIDGE_LAMBDA);

    return {
      theta,
      weights: state.weights,
      marginal: state.marginal,
      logZ: state.logZ,
      counts,
      iterations,
      converged: iterations < 50
    };
  }

  function makeWeightedScenarios(model, scenarioCount) {
    const scenarios = new Uint32Array(scenarioCount);
    const targets = new Float64Array(scenarioCount);
    for (let i = 0; i < scenarioCount; i++) targets[i] = (i + 0.5) / scenarioCount;

    let cumulative = 0;
    let targetIndex = 0;
    forEachCombination(mask => {
      let logWeight = 0;
      let m = mask;
      while (m) {
        const bit = m & -m;
        logWeight += model.theta[bitIndex(bit)];
        m ^= bit;
      }
      cumulative += Math.exp(logWeight - model.logZ);
      while (targetIndex < scenarioCount && cumulative >= targets[targetIndex]) {
        scenarios[targetIndex++] = mask;
      }
    });
    if (targetIndex < scenarioCount) {
      const last = scenarios[targetIndex - 1] || ((1 << PICK) - 1);
      while (targetIndex < scenarioCount) scenarios[targetIndex++] = last;
    }
    return scenarios;
  }

  function maskFromRankPositions(order, positions) {
    let mask = 0;
    for (const p of positions) mask |= (1 << order[p]);
    return mask;
  }

  function generateCandidatePool(order) {
    const pool = [];
    const seen = new Set();
    function add(mask) {
      if (pool.length >= CANDIDATE_LIMIT || seen.has(mask)) return;
      seen.add(mask);
      pool.push(mask >>> 0);
    }

    const base = maskFromRankPositions(order, Array.from({ length: PICK }, (_, i) => i));
    add(base);

    // Todas as trocas simples em torno dos 15 números de maior probabilidade marginal.
    for (let a = 0; a < PICK; a++) {
      for (let b = PICK; b < N_NUMBERS; b++) {
        const mask = (base & ~(1 << order[a])) | (1 << order[b]);
        add(mask);
      }
    }

    // Janelas cíclicas no ranking: geram jogos estruturalmente distintos.
    for (let start = 0; start < N_NUMBERS; start++) {
      const positions = Array.from({ length: PICK }, (_, j) => (start + j) % N_NUMBERS);
      add(maskFromRankPositions(order, positions));
    }

    // Amostra sistemática e determinística de trocas duplas (sem aleatoriedade).
    const insidePairs = [];
    const outsidePairs = [];
    for (let a = 0; a < PICK; a++) for (let b = a + 1; b < PICK; b++) insidePairs.push([a, b]);
    for (let a = PICK; a < N_NUMBERS; a++) for (let b = a + 1; b < N_NUMBERS; b++) outsidePairs.push([a, b]);
    const totalPairs = insidePairs.length * outsidePairs.length;
    const remaining = CANDIDATE_LIMIT - pool.length;
    const take = Math.min(remaining, totalPairs);
    for (let s = 0; s < take; s++) {
      const idx = Math.floor((s + 0.5) * totalPairs / take);
      const inPair = insidePairs[Math.floor(idx / outsidePairs.length)];
      const outPair = outsidePairs[idx % outsidePairs.length];
      let mask = base;
      mask &= ~(1 << order[inPair[0]]);
      mask &= ~(1 << order[inPair[1]]);
      mask |= (1 << order[outPair[0]]);
      mask |= (1 << order[outPair[1]]);
      add(mask);
    }
    return pool;
  }

  function optimizePortfolio(model, scenarios) {
    const order = Array.from({ length: N_NUMBERS }, (_, i) => i)
      .sort((a, b) => model.marginal[b] - model.marginal[a] || a - b);
    const candidates = generateCandidatePool(order);
    const bestHits = new Uint8Array(scenarios.length);
    const selected = [];
    const selectedSet = new Set();
    const greedyScores = [];

    for (let slot = 0; slot < TARGET_GAMES; slot++) {
      let bestMask = null;
      let bestScore = -Infinity;
      let bestDiversity = -Infinity;
      for (const candidate of candidates) {
        if (selectedSet.has(candidate)) continue;
        let total = 0;
        let minOverlap = PICK;
        for (const old of selected) minOverlap = Math.min(minOverlap, popcount25(candidate & old));
        for (let s = 0; s < scenarios.length; s++) {
          const hit = popcount25(candidate & scenarios[s]);
          total += hit > bestHits[s] ? hit : bestHits[s];
        }
        const score = total / scenarios.length;
        if (score > bestScore + 1e-12 || (Math.abs(score - bestScore) <= 1e-12 && minOverlap < bestDiversity)) {
          bestScore = score;
          bestMask = candidate;
          bestDiversity = minOverlap;
        }
      }
      if (bestMask === null) throw new Error('Não foi possível encontrar 10 jogos distintos no conjunto de candidatos.');
      selected.push(bestMask);
      selectedSet.add(bestMask);
      greedyScores.push(bestScore);
      for (let s = 0; s < scenarios.length; s++) {
        const hit = popcount25(bestMask & scenarios[s]);
        if (hit > bestHits[s]) bestHits[s] = hit;
      }
    }

    return { games: selected, candidateCount: candidates.length, scenariosUsed: scenarios.length, greedyScores };
  }

  function evaluatePortfolioExact(games, model) {
    let modelExpectedBest = 0;
    let uniformExpectedBest = 0;
    let probabilityMass = 0;
    let totalCount = 0;
    const modelThresholds = Array(16).fill(0);
    const uniformThresholdCounts = Array(16).fill(0);

    forEachCombination(mask => {
      let best = 0;
      for (let j = 0; j < games.length; j++) {
        const hits = popcount25(mask & games[j]);
        if (hits > best) best = hits;
        if (best === PICK) break;
      }
      let logWeight = 0;
      let m = mask;
      while (m) {
        const bit = m & -m;
        logWeight += model.theta[bitIndex(bit)];
        m ^= bit;
      }
      const p = Math.exp(logWeight - model.logZ);
      probabilityMass += p;
      modelExpectedBest += p * best;
      uniformExpectedBest += best;
      for (let k = 0; k <= PICK; k++) {
        if (best >= k) {
          modelThresholds[k] += p;
          uniformThresholdCounts[k]++;
        }
      }
      totalCount++;
    });

    const uniformThresholds = uniformThresholdCounts.map(v => v / totalCount);
    return {
      totalOutcomes: totalCount,
      probabilityMass,
      modelExpectedBest: modelExpectedBest / probabilityMass,
      uniformExpectedBest: uniformExpectedBest / totalCount,
      modelThresholds: modelThresholds.map(v => v / probabilityMass),
      uniformThresholds
    };
  }

  function formatNumber(n) { return String(n).padStart(2, '0'); }
  function maskToNumbers(mask) {
    const out = [];
    for (let i = 0; i < N_NUMBERS; i++) if (mask & (1 << i)) out.push(i + 1);
    return out;
  }

  function generate(rawHistory, progress) {
    const notify = typeof progress === 'function' ? progress : () => {};
    notify({ stage: 'parse', message: 'Validando o histórico...' });
    const draws = parseHistory(rawHistory);
    notify({ stage: 'fit', message: `Estimando os 25 pesos com ${draws.length} concursos...` });
    const model = fitWeightedSubsetModel(draws);
    const weightSum = model.marginal.reduce((a, b) => a + b, 0);
    if (Math.abs(weightSum - PICK) > 1e-6) throw new Error(`Falha de consistência no modelo: soma das probabilidades marginais = ${weightSum}.`);

    notify({ stage: 'scenarios', message: 'Construindo cenários probabilísticos determinísticos...' });
    const scenarios = makeWeightedScenarios(model, SCENARIO_COUNT);
    notify({ stage: 'optimize', message: 'Otimizando a carteira de 10 jogos pela cobertura esperada...' });
    const portfolio = optimizePortfolio(model, scenarios);
    notify({ stage: 'validate', message: 'Validando a carteira contra todas as 3.268.760 combinações possíveis...' });
    const evaluation = evaluatePortfolioExact(portfolio.games, model);

    const ranked = Array.from({ length: N_NUMBERS }, (_, i) => ({
      number: i + 1,
      observed: model.counts[i],
      observedRate: model.counts[i] / draws.length,
      estimatedProbability: model.marginal[i]
    })).sort((a, b) => b.estimatedProbability - a.estimatedProbability || a.number - b.number);

    return {
      drawCount: draws.length,
      games: portfolio.games.map((mask, i) => ({ index: i + 1, mask, numbers: maskToNumbers(mask) })),
      ranked,
      evaluation,
      model: {
        lambda: RIDGE_LAMBDA,
        iterations: model.iterations,
        converged: model.converged,
        scenarioCount: portfolio.scenariosUsed,
        candidateCount: portfolio.candidateCount,
        marginalSum: weightSum
      }
    };
  }

  root.LotoCore = {
    parseHistory,
    generate,
    fitWeightedSubsetModel,
    forEachCombination,
    popcount25,
    constants: { N_NUMBERS, PICK, TOTAL_DRAWS, RIDGE_LAMBDA, SCENARIO_COUNT, CANDIDATE_LIMIT }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
