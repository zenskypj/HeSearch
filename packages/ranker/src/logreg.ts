// 軽量ロジスティック回帰 (LTR / スパム分類に利用)。外部依存なし。

export interface TrainSample {
  x: number[];
  y: number; // 0 or 1
  weight?: number;
}

export interface LogRegModel {
  weights: number[];
  bias: number;
}

export interface LogRegOptions {
  epochs?: number;
  lr?: number;
  l2?: number;
}

function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

export function trainLogistic(samples: TrainSample[], dim: number, opts: LogRegOptions = {}): LogRegModel {
  const epochs = opts.epochs ?? 300;
  const lr = opts.lr ?? 0.1;
  const l2 = opts.l2 ?? 1e-4;
  const weights = new Array<number>(dim).fill(0);
  let bias = 0;
  if (samples.length === 0) return { weights, bias };

  let totalWeight = 0;
  for (const s of samples) totalWeight += s.weight ?? 1;
  if (totalWeight <= 0) totalWeight = samples.length;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const grad = new Array<number>(dim).fill(0);
    let gradBias = 0;
    for (const s of samples) {
      const w = s.weight ?? 1;
      let z = bias;
      for (let i = 0; i < dim; i++) z += (weights[i] ?? 0) * (s.x[i] ?? 0);
      const err = (sigmoid(z) - s.y) * w;
      for (let i = 0; i < dim; i++) grad[i] = (grad[i] ?? 0) + err * (s.x[i] ?? 0);
      gradBias += err;
    }
    for (let i = 0; i < dim; i++) {
      weights[i] = (weights[i] ?? 0) - lr * ((grad[i] ?? 0) / totalWeight + l2 * (weights[i] ?? 0));
    }
    bias -= lr * (gradBias / totalWeight);
  }
  return { weights, bias };
}

export function predictLogistic(model: LogRegModel, x: number[]): number {
  let z = model.bias;
  for (let i = 0; i < model.weights.length; i++) z += (model.weights[i] ?? 0) * (x[i] ?? 0);
  return sigmoid(z);
}

/** AUC (モデル評価用)。 */
export function auc(samples: TrainSample[], model: LogRegModel): number {
  const scored = samples.map((s) => ({ p: predictLogistic(model, s.x), y: s.y }));
  scored.sort((a, b) => b.p - a.p);
  let positives = scored.filter((s) => s.y === 1).length;
  let negatives = scored.length - positives;
  if (positives === 0 || negatives === 0) return 0.5;
  let rankSum = 0;
  scored.forEach((s, idx) => {
    if (s.y === 1) rankSum += scored.length - idx;
  });
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}
