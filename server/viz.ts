import type { Express, Request, Response } from 'express';

// Deterministic PRNG seeded like numpy.random.seed(42)
function createRng(seed = 42) {
  let state = seed >>> 0;
  const nextUniform = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const nextGaussian = () => {
    const u1 = Math.max(1e-12, nextUniform());
    const u2 = nextUniform();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  return { nextUniform, nextGaussian };
}

const ELEMENT_COLORS: Record<string, string> = {
  H: '#60a5fa',
  C: '#374151',
  N: '#3b82f6',
  O: '#ef4444',
  S: '#f59e0b',
  P: '#7c3aed',
  F: '#10b981',
  Cl: '#10b981',
  Br: '#a16207',
  I: '#7c3aed',
};

function generateSampleGraph(numNodes = 6) {
  const rng = createRng(42);
  const centerX = 300;
  const centerY = 200;
  const radius = 120;
  const nodes = [];
  for (let i = 0; i < numNodes; i++) {
    const angle = (i / numNodes) * 2 * Math.PI - Math.PI / 2;
    nodes.push({
      id: i,
      x: centerX + radius * Math.cos(angle),
      y: centerY + radius * Math.sin(angle),
      feature: Number(rng.nextUniform().toFixed(3)),
      state: 'default',
    });
  }
  const edges: Array<{ source: number; target: number }> = [];
  for (let i = 0; i < numNodes; i++) {
    edges.push({ source: i, target: (i + 1) % numNodes });
  }
  if (numNodes >= 5) {
    edges.push({ source: 0, target: Math.floor(numNodes / 2) });
  }
  return { nodes, edges };
}

function simulateMessagePassing(
  nodes: Array<{ id: number; feature?: number; [key: string]: unknown }>,
  edges: Array<{ source: number; target: number }>,
  currentStep = 0
) {
  const adjacency = new Map<number, number[]>();
  for (const n of nodes) adjacency.set(n.id, []);
  for (const e of edges) {
    adjacency.get(e.source)?.push(e.target);
    adjacency.get(e.target)?.push(e.source);
  }
  const updated = nodes.map((n) => {
    const neighbors = adjacency.get(n.id) || [];
    const selfVal = Number(n.feature ?? 0.5);
    const neighborVals = neighbors.map((nid) => {
      const found = nodes.find((x) => x.id === nid);
      return Number(found?.feature ?? 0.5);
    });
    const avg =
      neighborVals.length > 0
        ? (selfVal + neighborVals.reduce((a, b) => a + b, 0)) / (neighborVals.length + 1)
        : selfVal;
    return {
      ...n,
      feature: Number(avg.toFixed(3)),
      step: currentStep + 1,
      state: 'updated',
    };
  });
  return { nodes: updated, edges, step: currentStep + 1 };
}

function getMoleculeData(moleculeType: string) {
  const type = moleculeType.toLowerCase();
  if (type === 'ethanol') {
    return {
      name: 'Ethanol',
      formula: 'C₂H₆O',
      atoms: [
        { id: 0, element: 'C', x: 180, y: 200, color: ELEMENT_COLORS.C },
        { id: 1, element: 'C', x: 260, y: 200, color: ELEMENT_COLORS.C },
        { id: 2, element: 'O', x: 340, y: 200, color: ELEMENT_COLORS.O },
        { id: 3, element: 'H', x: 400, y: 200, color: ELEMENT_COLORS.H },
      ],
      bonds: [
        { source: 0, target: 1, type: 'single', color: '#3b82f6' },
        { source: 1, target: 2, type: 'single', color: '#3b82f6' },
        { source: 2, target: 3, type: 'single', color: '#3b82f6' },
      ],
      properties: { molecular_weight: 46.07, logP: -0.31, tpsa: 20.2, hbd: 1, hba: 1 },
    };
  }
  if (type === 'caffeine') {
    const atoms = [
      { id: 0, element: 'N', x: 220, y: 160, color: ELEMENT_COLORS.N },
      { id: 1, element: 'C', x: 270, y: 130, color: ELEMENT_COLORS.C },
      { id: 2, element: 'N', x: 320, y: 160, color: ELEMENT_COLORS.N },
      { id: 3, element: 'C', x: 320, y: 220, color: ELEMENT_COLORS.C },
      { id: 4, element: 'C', x: 270, y: 250, color: ELEMENT_COLORS.C },
      { id: 5, element: 'C', x: 220, y: 220, color: ELEMENT_COLORS.C },
      { id: 6, element: 'N', x: 375, y: 145, color: ELEMENT_COLORS.N },
      { id: 7, element: 'C', x: 405, y: 190, color: ELEMENT_COLORS.C },
      { id: 8, element: 'O', x: 270, y: 80, color: ELEMENT_COLORS.O },
      { id: 9, element: 'O', x: 270, y: 300, color: ELEMENT_COLORS.O },
    ];
    const bonds = [
      { source: 0, target: 1, type: 'single', color: '#3b82f6' },
      { source: 1, target: 2, type: 'single', color: '#3b82f6' },
      { source: 2, target: 3, type: 'single', color: '#3b82f6' },
      { source: 3, target: 4, type: 'double', color: '#ef4444' },
      { source: 4, target: 5, type: 'single', color: '#3b82f6' },
      { source: 5, target: 0, type: 'single', color: '#3b82f6' },
      { source: 2, target: 6, type: 'single', color: '#3b82f6' },
      { source: 6, target: 7, type: 'double', color: '#ef4444' },
      { source: 7, target: 3, type: 'single', color: '#3b82f6' },
      { source: 1, target: 8, type: 'double', color: '#ef4444' },
      { source: 4, target: 9, type: 'double', color: '#ef4444' },
    ];
    return {
      name: 'Caffeine',
      formula: 'C₈H₁₀N₄O₂',
      atoms,
      bonds,
      properties: { molecular_weight: 194.19, logP: -0.07, tpsa: 58.4, hbd: 0, hba: 6 },
    };
  }
  // Default: benzene
  const atoms = [];
  const bonds = [];
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * 2 * Math.PI - Math.PI / 2;
    atoms.push({
      id: i,
      element: 'C',
      x: 300 + 80 * Math.cos(angle),
      y: 200 + 80 * Math.sin(angle),
      color: ELEMENT_COLORS.C,
    });
    bonds.push({
      source: i,
      target: (i + 1) % 6,
      type: i % 2 === 0 ? 'double' : 'single',
      color: i % 2 === 0 ? '#ef4444' : '#3b82f6',
    });
  }
  return {
    name: 'Benzene',
    formula: 'C₆H₆',
    atoms,
    bonds,
    properties: { molecular_weight: 78.11, logP: 2.13, tpsa: 0.0, hbd: 0, hba: 0 },
  };
}

function getGnnEmbeddingDemo() {
  const rng = createRng(42);
  const numNodesPerClass = 10;
  const numClasses = 3;
  const centers: Array<[number, number]> = [
    [0, 2],
    [-1.7, -1],
    [1.7, -1],
  ];

  const makeLayer = (layer: number, name: string, scale: number, noise: number) => {
    const embeddings = [];
    for (let c = 0; c < numClasses; c++) {
      for (let i = 0; i < numNodesPerClass; i++) {
        embeddings.push({
          id: c * numNodesPerClass + i,
          class: c,
          x: (layer === 0 ? 0 : centers[c][0] * scale) + rng.nextGaussian() * noise,
          y: (layer === 0 ? 0 : centers[c][1] * scale) + rng.nextGaussian() * noise,
        });
      }
    }
    return { layer, name, embeddings };
  };

  return {
    layers: [
      makeLayer(0, 'Input Features', 0, 2),
      makeLayer(1, 'After Layer 1', 1, 0.8),
      makeLayer(2, 'After Layer 2', 1.5, 0.4),
      makeLayer(3, 'Final Embeddings', 2, 0.2),
    ],
    class_names: ['Class A (Active)', 'Class B (Moderate)', 'Class C (Inactive)'],
    class_colors: ['#3b82f6', '#10b981', '#ef4444'],
  };
}

function generate2dData(dataType: string, nSamples = 60) {
  const rng = createRng(42);
  const normalizedType = dataType === 'clustered' ? 'clusters' : dataType;

  const X: number[] = [];
  const Y: number[] = [];
  const labels: number[] = [];

  if (normalizedType === 'clusters') {
    const nPerCluster = Math.floor(nSamples / 2);
    for (let i = 0; i < nPerCluster; i++) {
      X.push(rng.nextGaussian() * 1.5 - 3);
      Y.push(rng.nextGaussian() * 1.5 + 2);
      labels.push(0);
    }
    for (let i = 0; i < nPerCluster; i++) {
      X.push(rng.nextGaussian() * 1.5 + 3);
      Y.push(rng.nextGaussian() * 1.5 - 2);
      labels.push(1);
    }
  } else if (normalizedType === 'linear') {
    for (let i = 0; i < nSamples; i++) {
      const t = -4 + (8 * i) / Math.max(1, nSamples - 1);
      X.push(t + rng.nextGaussian() * 0.5);
      Y.push(t * 0.7 + rng.nextGaussian() * 0.8);
      labels.push(0);
    }
  } else if (normalizedType === 'circular') {
    for (let i = 0; i < nSamples; i++) {
      const angle = (2 * Math.PI * i) / nSamples;
      const r = 3.0 + rng.nextGaussian() * 0.3;
      X.push(r * Math.cos(angle));
      Y.push(r * Math.sin(angle));
      labels.push(0);
    }
  } else {
    for (let i = 0; i < nSamples; i++) {
      X.push(rng.nextGaussian() * 2);
      Y.push(rng.nextGaussian() * 2);
      labels.push(0);
    }
  }

  const n = X.length;
  const meanX = X.reduce((a, b) => a + b, 0) / n;
  const meanY = Y.reduce((a, b) => a + b, 0) / n;
  const xC = X.map((v) => v - meanX);
  const yC = Y.map((v) => v - meanY);

  const covXX = xC.reduce((s, v) => s + v * v, 0) / n;
  const covYY = yC.reduce((s, v) => s + v * v, 0) / n;
  const covXY = xC.reduce((s, v, i) => s + v * yC[i], 0) / n;

  const trace = covXX + covYY;
  const det = covXX * covYY - covXY * covXY;
  const disc = Math.max(0, (trace * trace) / 4 - det);
  const lambda1 = trace / 2 + Math.sqrt(disc);
  const lambda2 = trace / 2 - Math.sqrt(disc);

  let pc1X = 1;
  let pc1Y = 0;
  if (Math.abs(covXY) > 1e-10) {
    pc1X = lambda1 - covYY;
    pc1Y = covXY;
  } else if (covYY > covXX) {
    pc1X = 0;
    pc1Y = 1;
  }
  const norm = Math.hypot(pc1X, pc1Y) || 1;
  pc1X /= norm;
  pc1Y /= norm;
  const pc2X = -pc1Y;
  const pc2Y = pc1X;

  const totalVar = Math.max(1e-10, lambda1 + lambda2);
  const variancePc1 = (lambda1 / totalVar) * 100;
  const variancePc2 = (lambda2 / totalVar) * 100;

  const scale = 50;
  const centerX = 300;
  const centerY = 200;

  const dataPoints = X.map((x, i) => ({
    x: centerX + x * scale,
    y: centerY - Y[i] * scale,
    label: labels[i],
  }));

  const projectedPoints = xC.map((xc, i) => {
    const proj = xc * pc1X + yC[i] * pc1Y;
    const px = proj * pc1X + meanX;
    const py = proj * pc1Y + meanY;
    return {
      x: centerX + (px - meanX) * scale + meanX * scale,
      y: centerY - (py - meanY) * scale - meanY * scale,
    };
  });

  return {
    data_points: dataPoints,
    projected_points: projectedPoints,
    pc1: { x: pc1X, y: pc1Y, variance: Number(variancePc1.toFixed(1)) },
    pc2: { x: pc2X, y: pc2Y, variance: Number(variancePc2.toFixed(1)) },
    total_variance: Number((variancePc1 + variancePc2).toFixed(1)),
    center: { x: centerX, y: centerY },
    scale,
  };
}

function generateScreeData(numFeatures: number, dataType: string) {
  let base: number[];
  if (dataType === 'structured') {
    base = [5.0, 3.0, 1.5, 0.8, 0.5, 0.3, 0.2, 0.15, 0.1, 0.05];
  } else if (dataType === 'moderate') {
    base = [3.0, 2.5, 2.0, 1.5, 1.2, 0.9, 0.7, 0.5, 0.4, 0.3];
  } else if (dataType === 'linear') {
    base = [1.3, 1.25, 1.2, 1.15, 1.1, 1.05, 1.0, 0.95, 0.9, 0.85];
  } else {
    base = [1.3, 1.2, 1.1, 1.05, 1.0, 0.95, 0.9, 0.85, 0.8, 0.75];
  }
  const eigenvalues = [...base.slice(0, numFeatures)];
  for (let i = base.length; i < numFeatures; i++) {
    eigenvalues.push(Math.max(0.02, 0.05 - ((i - 10) * 0.03) / Math.max(1, numFeatures - 10)));
  }
  const total = eigenvalues.reduce((a, b) => a + b, 0) || 1;
  const explained = eigenvalues.map((v) => Number(((v / total) * 100).toFixed(2)));
  const cumulative: number[] = [];
  let acc = 0;
  for (const v of explained) {
    acc += v;
    cumulative.push(Number(acc.toFixed(2)));
  }
  return {
    eigenvalues: eigenvalues.map((v) => Number(v.toFixed(3))),
    explained_variance: explained,
    cumulative_variance: cumulative,
    components: eigenvalues.map((_, idx) => `PC${idx + 1}`),
  };
}

// Symmetric 3x3 Jacobi eigensolver returning eigenvalues/vectors sorted descending
function eigenSymmetric3x3(mat: number[][]) {
  const A = mat.map((r) => [...r]);
  const V = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];

  for (let iter = 0; iter < 30; iter++) {
    let p = 0;
    let q = 1;
    let maxVal = Math.abs(A[0][1]);
    if (Math.abs(A[0][2]) > maxVal) {
      p = 0;
      q = 2;
      maxVal = Math.abs(A[0][2]);
    }
    if (Math.abs(A[1][2]) > maxVal) {
      p = 1;
      q = 2;
      maxVal = Math.abs(A[1][2]);
    }
    if (maxVal < 1e-10) break;

    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    A[p][p] = app - t * apq;
    A[q][q] = aqq + t * apq;
    A[p][q] = 0;
    A[q][p] = 0;

    for (let r = 0; r < 3; r++) {
      if (r !== p && r !== q) {
        const arp = A[r][p];
        const arq = A[r][q];
        A[r][p] = c * arp - s * arq;
        A[p][r] = A[r][p];
        A[r][q] = s * arp + c * arq;
        A[q][r] = A[r][q];
      }
      const vrp = V[r][p];
      const vrq = V[r][q];
      V[r][p] = c * vrp - s * vrq;
      V[r][q] = s * vrp + c * vrq;
    }
  }

  const pairs = [0, 1, 2].map((i) => ({
    val: A[i][i],
    vec: [V[0][i], V[1][i], V[2][i]],
  }));
  pairs.sort((a, b) => b.val - a.val);
  return pairs;
}

function getChemistryPcaData(dataset: string) {
  let molecules: Array<{ name: string; class: string; mw: number; logp: number; tpsa: number }>;
  let classColors: Record<string, string>;

  if (dataset === 'drugs' || dataset === 'drug_molecules') {
    molecules = [
      { name: 'Aspirin', class: 'NSAID', mw: 180, logp: 1.2, tpsa: 63 },
      { name: 'Ibuprofen', class: 'NSAID', mw: 206, logp: 3.5, tpsa: 37 },
      { name: 'Naproxen', class: 'NSAID', mw: 230, logp: 3.2, tpsa: 47 },
      { name: 'Acetaminophen', class: 'Analgesic', mw: 151, logp: 0.5, tpsa: 49 },
      { name: 'Morphine', class: 'Opioid', mw: 285, logp: 0.9, tpsa: 53 },
      { name: 'Codeine', class: 'Opioid', mw: 299, logp: 1.2, tpsa: 41 },
      { name: 'Fentanyl', class: 'Opioid', mw: 336, logp: 4.1, tpsa: 23 },
      { name: 'Caffeine', class: 'Stimulant', mw: 194, logp: -0.1, tpsa: 58 },
      { name: 'Nicotine', class: 'Stimulant', mw: 162, logp: 1.2, tpsa: 25 },
      { name: 'Atorvastatin', class: 'Statin', mw: 558, logp: 4.3, tpsa: 111 },
      { name: 'Simvastatin', class: 'Statin', mw: 418, logp: 4.7, tpsa: 72 },
      { name: 'Metformin', class: 'Antidiabetic', mw: 129, logp: -1.4, tpsa: 91 },
      { name: 'Glipizide', class: 'Antidiabetic', mw: 445, logp: 2.0, tpsa: 109 },
      { name: 'Amoxicillin', class: 'Antibiotic', mw: 365, logp: 0.0, tpsa: 132 },
      { name: 'Penicillin G', class: 'Antibiotic', mw: 334, logp: 1.5, tpsa: 97 },
    ];
    classColors = {
      NSAID: '#3b82f6',
      Analgesic: '#10b981',
      Opioid: '#7c3aed',
      Stimulant: '#f59e0b',
      Statin: '#ef4444',
      Antidiabetic: '#06b6d4',
      Antibiotic: '#ec4899',
    };
  } else if (dataset === 'solvents') {
    molecules = [
      { name: 'Water', class: 'Protic', mw: 18, logp: -0.8, tpsa: 25 },
      { name: 'Methanol', class: 'Protic', mw: 32, logp: -0.7, tpsa: 20 },
      { name: 'Ethanol', class: 'Protic', mw: 46, logp: -0.3, tpsa: 20 },
      { name: 'Isopropanol', class: 'Protic', mw: 60, logp: 0.3, tpsa: 20 },
      { name: 'Acetic Acid', class: 'Protic', mw: 60, logp: -0.2, tpsa: 37 },
      { name: 'DMSO', class: 'Aprotic', mw: 78, logp: -1.4, tpsa: 37 },
      { name: 'DMF', class: 'Aprotic', mw: 73, logp: -1.0, tpsa: 20 },
      { name: 'Acetone', class: 'Aprotic', mw: 58, logp: -0.2, tpsa: 17 },
      { name: 'THF', class: 'Aprotic', mw: 72, logp: 0.5, tpsa: 12 },
      { name: 'Dichloromethane', class: 'Halogenated', mw: 85, logp: 1.3, tpsa: 0 },
      { name: 'Chloroform', class: 'Halogenated', mw: 119, logp: 1.9, tpsa: 0 },
      { name: 'Toluene', class: 'Aromatic', mw: 92, logp: 2.7, tpsa: 0 },
      { name: 'Benzene', class: 'Aromatic', mw: 78, logp: 2.1, tpsa: 0 },
      { name: 'Hexane', class: 'Alkane', mw: 86, logp: 3.6, tpsa: 0 },
      { name: 'Cyclohexane', class: 'Alkane', mw: 84, logp: 3.0, tpsa: 0 },
    ];
    classColors = {
      Protic: '#3b82f6',
      Aprotic: '#10b981',
      Halogenated: '#f59e0b',
      Aromatic: '#7c3aed',
      Alkane: '#ef4444',
    };
  } else {
    molecules = [
      { name: 'H', class: 'Nonmetal', mw: 1, logp: 0, tpsa: 0 },
      { name: 'C', class: 'Nonmetal', mw: 12, logp: 0, tpsa: 0 },
      { name: 'N', class: 'Nonmetal', mw: 14, logp: 0, tpsa: 0 },
      { name: 'O', class: 'Nonmetal', mw: 16, logp: 0, tpsa: 0 },
      { name: 'F', class: 'Halogen', mw: 19, logp: 0, tpsa: 0 },
      { name: 'Cl', class: 'Halogen', mw: 35, logp: 0, tpsa: 0 },
      { name: 'Br', class: 'Halogen', mw: 80, logp: 0, tpsa: 0 },
      { name: 'I', class: 'Halogen', mw: 127, logp: 0, tpsa: 0 },
      { name: 'Na', class: 'Metal', mw: 23, logp: 0, tpsa: 0 },
      { name: 'K', class: 'Metal', mw: 39, logp: 0, tpsa: 0 },
      { name: 'Mg', class: 'Metal', mw: 24, logp: 0, tpsa: 0 },
      { name: 'Ca', class: 'Metal', mw: 40, logp: 0, tpsa: 0 },
      { name: 'Fe', class: 'Transition', mw: 56, logp: 0, tpsa: 0 },
      { name: 'Cu', class: 'Transition', mw: 64, logp: 0, tpsa: 0 },
      { name: 'Zn', class: 'Transition', mw: 65, logp: 0, tpsa: 0 },
      { name: 'Pd', class: 'Transition', mw: 106, logp: 0, tpsa: 0 },
      { name: 'Pt', class: 'Transition', mw: 195, logp: 0, tpsa: 0 },
      { name: 'Au', class: 'Transition', mw: 197, logp: 0, tpsa: 0 },
    ];
    classColors = {
      Nonmetal: '#3b82f6',
      Halogen: '#10b981',
      Metal: '#f59e0b',
      Transition: '#7c3aed',
    };
  }

  const raw = molecules.map((m) => [m.mw, m.logp, m.tpsa]);
  const n = raw.length;
  const mean = [0, 1, 2].map((j) => raw.reduce((s, r) => s + r[j], 0) / n);
  const std = [0, 1, 2].map((j) => {
    const v = Math.sqrt(raw.reduce((s, r) => s + (r[j] - mean[j]) ** 2, 0) / n);
    return v === 0 ? 1 : v;
  });
  const featStd = raw.map((r) => [0, 1, 2].map((j) => (r[j] - mean[j]) / std[j]));

  const cov = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      cov[i][j] = featStd.reduce((s, r) => s + r[i] * r[j], 0) / Math.max(1, n - 1);
    }
  }

  const eigen = eigenSymmetric3x3(cov);
  const pc1 = eigen[0].vec;
  const pc2 = eigen[1].vec;
  const projected = featStd.map((r) => [
    r[0] * pc1[0] + r[1] * pc1[1] + r[2] * pc1[2],
    r[0] * pc2[0] + r[1] * pc2[1] + r[2] * pc2[2],
  ]);

  const pMeans = [0, 1].map((j) => projected.reduce((s, r) => s + r[j], 0) / n);
  const pMin = [0, 1].map((j) => Math.min(...projected.map((r) => r[j])));
  const pMax = [0, 1].map((j) => Math.max(...projected.map((r) => r[j])));

  const scale = 40;
  const centerX = 300;
  const centerY = 200;
  const classesFound = new Set<string>();

  const points = molecules.map((mol, i) => {
    classesFound.add(mol.class);
    const nx = (projected[i][0] - pMeans[0]) / (pMax[0] - pMin[0] + 0.1);
    const ny = (projected[i][1] - pMeans[1]) / (pMax[1] - pMin[1] + 0.1);
    return {
      name: mol.name,
      class: mol.class,
      x: centerX + nx * scale * 3,
      y: centerY - ny * scale * 3,
      color: classColors[mol.class] || '#6b7280',
    };
  });

  const totalVar = Math.max(1e-9, eigen.reduce((s, e) => s + Math.max(0, e.val), 0));
  const variancePc1 = (Math.max(0, eigen[0].val) / totalVar) * 100;
  const variancePc2 = (Math.max(0, eigen[1].val) / totalVar) * 100;

  const legend = Object.entries(classColors)
    .filter(([cls]) => classesFound.has(cls))
    .map(([cls, color]) => ({ class: cls, color }));

  return {
    name: `${dataset.charAt(0).toUpperCase() + dataset.slice(1)} Dataset`,
    points,
    legend,
    pc1_variance: Number(variancePc1.toFixed(1)),
    pc2_variance: Number(variancePc2.toFixed(1)),
    total_variance: Number((variancePc1 + variancePc2).toFixed(1)),
    features_used: ['Molecular Weight', 'LogP', 'TPSA'],
  };
}

export function registerVizRoutes(app: Express): void {
  app.get('/api/gnn/graph', (req: Request, res: Response) => {
    const raw = Number.parseInt(String(req.query.nodes ?? '6'), 10);
    const numNodes = Number.isFinite(raw) ? Math.max(2, Math.min(raw, 50)) : 6;
    res.json({ success: true, data: generateSampleGraph(numNodes) });
  });

  app.post('/api/gnn/message-passing', (req: Request, res: Response) => {
    const { nodes = [], edges = [], currentStep = 0 } = req.body || {};
    res.json({ success: true, data: simulateMessagePassing(nodes, edges, currentStep) });
  });

  app.get('/api/gnn/molecule/:moleculeType', (req: Request, res: Response) => {
    res.json({ success: true, data: getMoleculeData(String(req.params.moleculeType || 'benzene')) });
  });

  app.get('/api/gnn/embeddings', (_req: Request, res: Response) => {
    res.json({ success: true, data: getGnnEmbeddingDemo() });
  });

  app.get('/api/pca/data/:dataType', (req: Request, res: Response) => {
    const rawSamples = Number.parseInt(String(req.query.samples ?? '60'), 10);
    const nSamples = Number.isFinite(rawSamples) ? Math.max(10, Math.min(rawSamples, 500)) : 60;
    const valid = ['clusters', 'clustered', 'linear', 'circular', 'structured'];
    const dataType = valid.includes(String(req.params.dataType)) ? String(req.params.dataType) : 'structured';
    res.json({ success: true, data: generate2dData(dataType, nSamples) });
  });

  app.get('/api/pca/scree', (req: Request, res: Response) => {
    const rawFeatures = Number.parseInt(String(req.query.features ?? '10'), 10);
    const numFeatures = Number.isFinite(rawFeatures) ? Math.max(2, Math.min(rawFeatures, 100)) : 10;
    const rawType = String(req.query.type ?? 'structured');
    const valid = ['structured', 'moderate', 'linear', 'random'];
    const dataType = valid.includes(rawType) ? rawType : 'structured';
    res.json({ success: true, data: generateScreeData(numFeatures, dataType) });
  });

  app.get('/api/pca/chemistry/:dataset', (req: Request, res: Response) => {
    res.json({ success: true, data: getChemistryPcaData(String(req.params.dataset || 'drugs')) });
  });
}
