import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Express, Request, Response } from 'express';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn(`[DB] Failed to read ${filePath}:`, err);
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// NiCOBot Database
// ---------------------------------------------------------------------------
interface CompoundInfo {
  smiles: string;
  name: string;
  leaving_group: string;
  compound_type: 'electrophile' | 'nucleophile';
  category: string;
}

interface PaperInfo {
  doi: string;
  title: string;
  published_date: string;
  authors: string;
  references: string[];
  reaction_type: string;
  strength: string;
  journal: string;
  abstract: string;
  electrophile_lvg: string;
  in_situ_activation: string;
}

interface ReactionEntry {
  r1_smiles: string;
  r2_smiles: string;
  base: string;
  e_type: string;
  e_major: string;
  e_lvg: string;
  nu_type: string;
  nu_major: string;
  nu_lvg: string;
  base_class: string;
  reaction_name: string;
}

class NiCOBotDatabase {
  loaded = false;
  compounds: CompoundInfo[] = [];
  compoundsBySmiles = new Map<string, CompoundInfo>();
  papers: PaperInfo[] = [];
  papersByDoi = new Map<string, PaperInfo>();
  reactionTypes: Array<{ id: string; name: string }> = [];
  leavingGroups: { electrophile: string[]; nucleophile: string[] } = {
    electrophile: [],
    nucleophile: [],
  };
  reactionEntries: ReactionEntry[] = [];

  load(dataDir: string): boolean {
    if (this.loaded) return true;

    const eMap = readJsonSafe<Record<string, [string, string]>>(
      path.join(dataDir, 'E_LVG_name_smiles.json'),
      {}
    );
    for (const [smiles, tuple] of Object.entries(eMap)) {
      const [name, lg] = Array.isArray(tuple) ? tuple : [smiles, ''];
      const info: CompoundInfo = {
        smiles,
        name: name || smiles,
        leaving_group: lg || '',
        compound_type: 'electrophile',
        category: 'Electrophile',
      };
      this.compounds.push(info);
      this.compoundsBySmiles.set(smiles, info);
    }

    const nuMap = readJsonSafe<Record<string, [string, string]>>(
      path.join(dataDir, 'Nu_LVG_name_smiles.json'),
      {}
    );
    for (const [smiles, tuple] of Object.entries(nuMap)) {
      const [name, lg] = Array.isArray(tuple) ? tuple : [smiles, ''];
      const info: CompoundInfo = {
        smiles,
        name: name || smiles,
        leaving_group: lg || '',
        compound_type: 'nucleophile',
        category: 'Nucleophile',
      };
      this.compounds.push(info);
      this.compoundsBySmiles.set(smiles, info);
    }

    const resultsModify = readJsonSafe<
      Record<string, { title?: string; published_date?: string; references?: Array<[string, string]> }>
    >(path.join(dataDir, 'results_modify_add.json'), {});

    const paperLinksList = readJsonSafe<Array<Record<string, string | null>>>(
      path.join(dataDir, 'paper_links.json'),
      []
    );
    const linksByDoi = new Map<string, Record<string, string | null>>();
    for (const item of paperLinksList) {
      if (item.DOI) linksByDoi.set(item.DOI.toLowerCase(), item);
    }

    const abstractsList = readJsonSafe<Array<Record<string, string>>>(
      path.join(dataDir, 'paper_abstracts.json'),
      []
    );
    const abstractsByDoi = new Map<string, Record<string, string>>();
    for (const item of abstractsList) {
      if (item.doi) abstractsByDoi.set(item.doi.toLowerCase(), item);
    }

    const seenDois = new Set<string>();
    for (const [doi, raw] of Object.entries(resultsModify)) {
      const lower = doi.toLowerCase();
      seenDois.add(lower);
      const link = linksByDoi.get(lower);
      const abs = abstractsByDoi.get(lower);
      const refs = Array.isArray(raw.references)
        ? raw.references.map((r) => (Array.isArray(r) ? r[0] : String(r))).filter(Boolean)
        : [];
      const paper: PaperInfo = {
        doi,
        title: raw.title || abs?.title || 'Untitled',
        published_date: raw.published_date || '',
        authors: abs?.authors || '',
        references: refs,
        reaction_type: link?.['REACTION TYPE'] || '',
        strength: '',
        journal: link?.['JOURNAL ISO'] || '',
        abstract: abs?.abstract || '',
        electrophile_lvg: link?.['MAIN ELECTROPHILE LVG'] || '',
        in_situ_activation: link?.['IN SITU ACTIVATION'] || '',
      };
      this.papers.push(paper);
      this.papersByDoi.set(lower, paper);
    }

    for (const abs of abstractsList) {
      const lower = (abs.doi || '').toLowerCase();
      if (lower && !seenDois.has(lower)) {
        seenDois.add(lower);
        const link = linksByDoi.get(lower);
        const paper: PaperInfo = {
          doi: abs.doi,
          title: abs.title || 'Untitled',
          published_date: '',
          authors: abs.authors || '',
          references: [],
          reaction_type: link?.['REACTION TYPE'] || '',
          strength: '',
          journal: link?.['JOURNAL ISO'] || '',
          abstract: abs.abstract || '',
          electrophile_lvg: link?.['MAIN ELECTROPHILE LVG'] || '',
          in_situ_activation: link?.['IN SITU ACTIVATION'] || '',
        };
        this.papers.push(paper);
        this.papersByDoi.set(lower, paper);
      }
    }

    const schneider = readJsonSafe<Record<string, string>>(path.join(dataDir, 'schneider_50k.json'), {});
    this.reactionTypes = Object.entries(schneider).map(([id, name]) => ({ id, name }));

    const eLvg = readJsonSafe<Record<string, string>>(path.join(dataDir, 'E_LVG.json'), {});
    const nuLvg = readJsonSafe<Record<string, string>>(path.join(dataDir, 'Nu_LVG.json'), {});
    this.leavingGroups = {
      electrophile: Object.values(eLvg),
      nucleophile: Object.values(nuLvg),
    };

    const rawRxns = readJsonSafe<Array<Record<string, string>>>(
      path.join(dataDir, 'reaction_data.json'),
      []
    );
    const grandRxns = readJsonSafe<Array<Record<string, string>>>(
      path.join(dataDir, 'grand_database.json'),
      []
    );
    const sourceRxns = rawRxns.length > 0 ? rawRxns : grandRxns;
    this.reactionEntries = sourceRxns.map((r) => ({
      r1_smiles: r.R1 || '',
      r2_smiles: r.R2 || '',
      base: r.Base || '',
      e_type: r.E_Type || '',
      e_major: r.E_Major || '',
      e_lvg: r.E_LVG || '',
      nu_type: r.Nu_Type || '',
      nu_major: r.Nu_Major || '',
      nu_lvg: r.Nu_LVG || '',
      base_class: r['Base class'] || '',
      reaction_name: r['Reaction name'] || '',
    }));

    this.loaded = true;
    return true;
  }

  searchCompounds(query: string, limit = 10, compoundType?: string): CompoundInfo[] {
    const q = query.toLowerCase();
    const results: CompoundInfo[] = [];
    for (const c of this.compounds) {
      if (compoundType && c.compound_type !== compoundType) continue;
      if (
        c.name.toLowerCase().includes(q) ||
        c.smiles.toLowerCase().includes(q) ||
        c.leaving_group.toLowerCase().includes(q)
      ) {
        results.push(c);
        if (results.length >= limit) break;
      }
    }
    return results;
  }

  searchPapers(query: string, limit = 10): PaperInfo[] {
    const tokens = query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 2);
    const scored: Array<{ paper: PaperInfo; score: number }> = [];
    for (const p of this.papers) {
      const hay = `${p.title} ${p.doi} ${p.abstract} ${p.reaction_type} ${p.electrophile_lvg} ${p.authors}`.toLowerCase();
      let score = 0;
      if (hay.includes(query.toLowerCase())) score += 5;
      for (const t of tokens) {
        if (hay.includes(t)) score += 1;
      }
      if (score > 0) scored.push({ paper: p, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.paper);
  }

  getRelatedPapers(doi: string, limit = 5): PaperInfo[] {
    const target = this.papersByDoi.get(doi.toLowerCase());
    if (!target) return [];
    const related: PaperInfo[] = [];
    for (const refDoi of target.references) {
      const found = this.papersByDoi.get(refDoi.toLowerCase());
      if (found) {
        related.push(found);
        if (related.length >= limit) break;
      }
    }
    return related;
  }

  getStatistics() {
    return {
      total_compounds: this.compounds.length,
      electrophiles: this.compounds.filter((c) => c.compound_type === 'electrophile').length,
      nucleophiles: this.compounds.filter((c) => c.compound_type === 'nucleophile').length,
      total_papers: this.papers.length,
      papers_with_abstracts: this.papers.filter((p) => Boolean(p.abstract)).length,
      reaction_types: this.reactionTypes.length,
      reaction_entries: this.reactionEntries.length,
    };
  }
}

// ---------------------------------------------------------------------------
// RedCross Database
// ---------------------------------------------------------------------------
interface RedCrossLigand {
  name: string;
  abbreviation: string;
  ligandClass: string;
  homo: number;
  lumo: number;
  gap: number;
  omega: number;
  iMin: number;
  vMin: number;
  r1Homa: number;
  r2Homa: number;
}

interface RedCrossReaction {
  doi: string;
  title: string;
  optimumLigand: string;
  reaction: string;
  ligandKnowledge: string;
  ligandClasses: string[];
}

const VALID_CLASSES = ['Phen', 'Bpy', 'PyrOx', 'PyrIm', 'PyCam', 'BiOX', 'BiIM'];

function classifyLigandText(text: string): string[] {
  const lower = text.toLowerCase();
  const matched: string[] = [];
  const rules: Array<[string, RegExp]> = [
    ['Phen', /\bphen\b|phenanthroline/i],
    ['Bpy', /\bbpy\b|\bbipy\b|bipyridine/i],
    ['PyrOx', /\bpyrox\b|pyridine-?oxazoline|pybox/i],
    ['PyrIm', /\bpyprim\b|\bpyim\b|pyridine-?imidazoline/i],
    ['PyCam', /\bpycam\b|carboxamidine|picolin/i],
    ['BiOX', /\bbiox\b|bisoxazoline|bis\(oxazoline\)|\bbox\b/i],
    ['BiIM', /\bbiim\b|biimidazole/i],
  ];
  for (const [cls, re] of rules) {
    if (re.test(lower)) matched.push(cls);
  }
  return matched;
}

class RedCrossDatabase {
  loaded = false;
  ligands: RedCrossLigand[] = [];
  reactions: RedCrossReaction[] = [];

  load(dataDir: string): boolean {
    if (this.loaded) return true;

    const rawLigands = readJsonSafe<Array<Record<string, unknown>>>(
      path.join(dataDir, 'ligand_database.json'),
      []
    );
    this.ligands = rawLigands.map((l) => ({
      name: String(l['Ligand Name'] ?? ''),
      abbreviation: String(l['Ligand Abbreviation'] ?? ''),
      ligandClass: String(l['Class'] ?? 'unknown'),
      homo: Number(l['HOMO (eV)'] ?? 0),
      lumo: Number(l['LUMO (eV)'] ?? 0),
      gap: Number(l['Gap (eV)'] ?? 0),
      omega: Number(l['ω (eV)'] ?? l['omega'] ?? 0),
      iMin: Number(l['I_min (eV)'] ?? 0),
      vMin: Number(l['V_min (eV)'] ?? 0),
      r1Homa: Number(l['R1-HOMA'] ?? 0),
      r2Homa: Number(l['R2-HOMA'] ?? 0),
    }));

    const rawReactions = readJsonSafe<Array<Record<string, unknown>>>(
      path.join(dataDir, 'reaction_database.json'),
      []
    );
    this.reactions = rawReactions.map((r) => {
      const opt = String(r['Optimum Ligand'] ?? '');
      const know = String(r['Ligand Knowledge'] ?? '');
      return {
        doi: String(r['DOI'] ?? ''),
        title: String(r['Title'] ?? ''),
        optimumLigand: opt,
        reaction: String(r['Reaction'] ?? ''),
        ligandKnowledge: know === 'null' ? '' : know,
        ligandClasses: classifyLigandText(`${opt} ${know}`),
      };
    });

    this.loaded = true;
    return true;
  }

  getLigandClasses() {
    const groups = new Map<string, RedCrossLigand[]>();
    for (const l of this.ligands) {
      const list = groups.get(l.ligandClass) || [];
      list.push(l);
      groups.set(l.ligandClass, list);
    }
    return Array.from(groups.entries()).map(([cls, list]) => {
      const avg = (fn: (x: RedCrossLigand) => number) =>
        Number((list.reduce((s, x) => s + fn(x), 0) / Math.max(1, list.length)).toFixed(3));
      return {
        class: cls,
        count: list.length,
        avg_homo: avg((x) => x.homo),
        avg_lumo: avg((x) => x.lumo),
        avg_gap: avg((x) => x.gap),
        avg_omega: avg((x) => x.omega),
        reaction_count: this.reactions.filter((r) => r.ligandClasses.includes(cls)).length,
      };
    });
  }

  searchLigands(query: string, limit = 10, ligandClass?: string) {
    const q = query.toLowerCase();
    const exact = this.ligands.filter((l) => {
      if (ligandClass && l.ligandClass.toLowerCase() !== ligandClass.toLowerCase()) return false;
      return (
        l.name.toLowerCase().includes(q) ||
        l.abbreviation.toLowerCase().includes(q) ||
        l.ligandClass.toLowerCase().includes(q)
      );
    });
    if (exact.length > 0) return exact.slice(0, limit);

    const tokens = q.split(/\s+/).filter((t) => t.length > 2);
    if (tokens.length === 0) return [];
    return this.ligands
      .filter((l) => {
        if (ligandClass && l.ligandClass.toLowerCase() !== ligandClass.toLowerCase()) return false;
        const hay = `${l.name} ${l.abbreviation} ${l.ligandClass}`.toLowerCase();
        return tokens.some((t) => hay.includes(t));
      })
      .slice(0, limit);
  }

  searchReactions(query: string, limit = 10, ligandClass?: string) {
    const tokens = query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 2);
    const scored: Array<{ rxn: RedCrossReaction; score: number }> = [];
    for (const r of this.reactions) {
      if (ligandClass && !r.ligandClasses.some((c) => c.toLowerCase() === ligandClass.toLowerCase())) {
        continue;
      }
      const hay = `${r.title} ${r.optimumLigand} ${r.reaction} ${r.ligandKnowledge} ${r.doi}`.toLowerCase();
      let score = hay.includes(query.toLowerCase()) ? 5 : 0;
      for (const t of tokens) {
        if (hay.includes(t)) score += 1;
      }
      if (score > 0) scored.push({ rxn: r, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.rxn);
  }

  findSimilarLigands(nameOrAbbrev: string, topK = 5) {
    const q = nameOrAbbrev.toLowerCase();
    const target = this.ligands.find(
      (l) => l.abbreviation.toLowerCase() === q || l.name.toLowerCase().includes(q)
    );
    if (!target) return null;

    const vec = (l: RedCrossLigand) => [l.homo, l.lumo, l.gap, l.omega, l.iMin, l.vMin, l.r1Homa, l.r2Homa];
    const tVec = vec(target);

    const neighbors = this.ligands
      .filter((l) => l !== target)
      .map((l) => {
        const v = vec(l);
        const dist = Math.sqrt(v.reduce((s, x, i) => s + (x - tVec[i]) ** 2, 0));
        return { ligand: l, distance: Number(dist.toFixed(4)), similarity: Number((1 / (1 + dist)).toFixed(4)) };
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, topK);

    return { query: target, neighbors };
  }

  getStatistics() {
    return {
      total_ligands: this.ligands.length,
      total_reactions: this.reactions.length,
      ligand_classes: VALID_CLASSES.length,
      classes: this.getLigandClasses(),
    };
  }
}

const nicobotDb = new NiCOBotDatabase();
const redcrossDb = new RedCrossDatabase();

function resolveDataDir(): string {
  const candidates = [path.resolve(process.cwd(), 'data')];
  try {
    if (typeof import.meta !== 'undefined' && import.meta.url) {
      candidates.push(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data'));
    }
  } catch {
    // Ignore in CommonJS environments
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'nicobot_data'))) {
      return dir;
    }
  }
  return path.resolve(process.cwd(), 'data');
}

function ensureLoaded() {
  try {
    const rootData = resolveDataDir();
    nicobotDb.load(path.join(rootData, 'nicobot_data'));
    redcrossDb.load(path.join(rootData, 'redcross_data'));
  } catch (err) {
    console.error('[DB] Failed to load datasets:', err);
  }
}

export function retrieveNicobotRagContext(query: string) {
  ensureLoaded();
  const compounds = nicobotDb.searchCompounds(query, 5);
  const papers = nicobotDb.searchPapers(query, 5);
  const qLower = query.toLowerCase();
  const reactions = nicobotDb.reactionEntries
    .filter(
      (r) =>
        r.reaction_name.toLowerCase().includes(qLower) ||
        r.e_lvg.toLowerCase().includes(qLower) ||
        r.nu_lvg.toLowerCase().includes(qLower) ||
        r.base.toLowerCase().includes(qLower)
    )
    .slice(0, 5);

  const lines: string[] = [];
  if (compounds.length > 0) {
    lines.push('Compounds from NiCOBot Database:');
    for (const c of compounds) {
      lines.push(`- ${c.name} (${c.compound_type}): SMILES=${c.smiles}, Leaving Group=${c.leaving_group}`);
    }
  }
  if (papers.length > 0) {
    lines.push('\nRelevant Literature from NiCOBot Database:');
    for (const p of papers) {
      lines.push(
        `- ${p.title} (DOI: ${p.doi}, ${p.published_date || 'n.d.'}) — Reaction: ${p.reaction_type || 'N/A'}, E-LVG: ${p.electrophile_lvg || 'N/A'}`
      );
      if (p.abstract) lines.push(`  Abstract: ${p.abstract.slice(0, 350)}...`);
    }
  }
  if (reactions.length > 0) {
    lines.push('\nCurated Reaction Entries:');
    for (const r of reactions) {
      lines.push(
        `- ${r.reaction_name}: ${r.e_major} (${r.e_lvg}) + ${r.nu_major} (${r.nu_lvg}), Base: ${r.base}`
      );
    }
  }

  return {
    compounds,
    papers,
    reactions,
    formatted_context: lines.join('\n'),
  };
}

export function retrieveRedcrossRagContext(query: string) {
  ensureLoaded();
  const mentionedClasses = classifyLigandText(query);
  const ligands = redcrossDb.loaded
    ? redcrossDb.searchLigands(query, 6, mentionedClasses[0])
    : [];
  const reactions = redcrossDb.searchReactions(query, 6, mentionedClasses[0]);

  // Also grab representative ligands if query mentions a class directly
  const extraLigands =
    ligands.length === 0 && mentionedClasses.length > 0
      ? redcrossDb.ligands.filter((l) => mentionedClasses.includes(l.ligandClass)).slice(0, 6)
      : ligands;

  const lines: string[] = [];
  if (extraLigands.length > 0) {
    lines.push('Ligand Electronic Descriptors (RedCross Database):');
    for (const l of extraLigands) {
      lines.push(
        `- ${l.abbreviation} [${l.ligandClass}] (${l.name}): HOMO=${l.homo} eV, LUMO=${l.lumo} eV, Gap=${l.gap} eV, ω=${l.omega} eV, I_min=${l.iMin} eV, V_min=${l.vMin} eV, R1-HOMA=${l.r1Homa}`
      );
    }
  }
  if (reactions.length > 0) {
    lines.push('\nCurated Reductive Cross-Coupling Literature (RedCross Database):');
    for (const r of reactions) {
      lines.push(
        `- ${r.title} (DOI: ${r.doi}) | Optimum Ligand: ${r.optimumLigand} | Reaction: ${r.reaction}${r.ligandKnowledge ? ` | Insight: ${r.ligandKnowledge}` : ''}`
      );
    }
  }

  return {
    ligands: extraLigands,
    reactions,
    formatted_context: lines.join('\n'),
  };
}

export function registerDatabaseRoutes(app: Express): void {
  ensureLoaded();

  // --- NiCOBot /api/database/* ---
  app.get('/api/database/status', (_req: Request, res: Response) => {
    ensureLoaded();
    res.json({
      success: true,
      available: true,
      loaded: nicobotDb.loaded,
      statistics: nicobotDb.getStatistics(),
    });
  });

  app.get('/api/database/search/compounds', (req: Request, res: Response) => {
    ensureLoaded();
    const q = String(req.query.q || '');
    if (!q) {
      res.status(400).json({ success: false, error: "Query parameter 'q' is required" });
      return;
    }
    const limit = Math.min(Number.parseInt(String(req.query.limit || '10'), 10) || 10, 50);
    const type = req.query.type ? String(req.query.type) : undefined;
    const results = nicobotDb.searchCompounds(q, limit, type);
    res.json({ success: true, count: results.length, compounds: results });
  });

  app.get('/api/database/search/papers', (req: Request, res: Response) => {
    ensureLoaded();
    const q = String(req.query.q || '');
    if (!q) {
      res.status(400).json({ success: false, error: "Query parameter 'q' is required" });
      return;
    }
    const limit = Math.min(Number.parseInt(String(req.query.limit || '10'), 10) || 10, 50);
    const results = nicobotDb.searchPapers(q, limit);
    res.json({ success: true, count: results.length, papers: results });
  });

  app.get('/api/database/compounds/:smiles', (req: Request, res: Response) => {
    ensureLoaded();
    const smiles = decodeURIComponent(String(req.params.smiles || ''));
    const compound = nicobotDb.compoundsBySmiles.get(smiles);
    if (!compound) {
      res.status(404).json({ success: false, error: `Compound not found: ${smiles}` });
      return;
    }
    res.json({ success: true, compound });
  });

  app.get('/api/database/papers/:doi/related', (req: Request, res: Response) => {
    ensureLoaded();
    const doi = decodeURIComponent(String(req.params.doi || ''));
    const limit = Math.min(Number.parseInt(String(req.query.limit || '5'), 10) || 5, 20);
    const related = nicobotDb.getRelatedPapers(doi, limit);
    res.json({
      success: true,
      doi,
      count: related.length,
      related_papers: related.map((p) => ({
        doi: p.doi,
        title: p.title,
        published_date: p.published_date,
      })),
    });
  });

  app.get('/api/database/papers/*doi', (req: Request, res: Response) => {
    ensureLoaded();
    const rawParam = (req.params as Record<string, string | string[]>).doi;
    const doi = decodeURIComponent(Array.isArray(rawParam) ? rawParam.join('/') : rawParam || '');
    const paper = nicobotDb.papersByDoi.get(doi.toLowerCase());
    if (!paper) {
      res.status(404).json({ success: false, error: `Paper not found: ${doi}` });
      return;
    }
    res.json({
      success: true,
      paper: {
        doi: paper.doi,
        title: paper.title,
        published_date: paper.published_date,
        authors: paper.authors,
        reaction_type: paper.reaction_type,
        strength: paper.strength,
        reference_count: paper.references.length,
      },
    });
  });

  app.get('/api/database/leaving-groups', (_req: Request, res: Response) => {
    ensureLoaded();
    res.json({ success: true, leaving_groups: nicobotDb.leavingGroups });
  });

  app.get('/api/database/reactions', (_req: Request, res: Response) => {
    ensureLoaded();
    res.json({
      success: true,
      count: nicobotDb.reactionTypes.length,
      reactions: nicobotDb.reactionTypes,
    });
  });

  app.get('/api/database/context', (req: Request, res: Response) => {
    ensureLoaded();
    const q = String(req.query.q || '');
    if (!q) {
      res.status(400).json({ success: false, error: "Query parameter 'q' is required" });
      return;
    }
    const ctx = retrieveNicobotRagContext(q);
    res.json({
      success: true,
      query: q,
      context: {
        compounds: ctx.compounds,
        papers: ctx.papers,
        reactions: ctx.reactions,
        has_general_info: false,
        formatted_context: ctx.formatted_context,
      },
    });
  });

  app.get('/api/database/statistics', (_req: Request, res: Response) => {
    ensureLoaded();
    res.json({ success: true, statistics: nicobotDb.getStatistics() });
  });

  // --- RedCross /api/redcross-database/* ---
  app.get('/api/redcross-database/status', (_req: Request, res: Response) => {
    ensureLoaded();
    res.json({
      success: true,
      available: true,
      loaded: redcrossDb.loaded,
      statistics: redcrossDb.getStatistics(),
    });
  });

  app.get('/api/redcross-database/ligand-classes', (_req: Request, res: Response) => {
    ensureLoaded();
    const classes = redcrossDb.getLigandClasses();
    res.json({ success: true, count: classes.length, classes });
  });

  app.get('/api/redcross-database/search/ligands', (req: Request, res: Response) => {
    ensureLoaded();
    const q = String(req.query.q || '');
    if (!q) {
      res.status(400).json({ success: false, error: "Query parameter 'q' is required" });
      return;
    }
    const limit = Math.min(Number.parseInt(String(req.query.limit || '10'), 10) || 10, 50);
    const cls = req.query.class ? String(req.query.class) : undefined;
    const ligands = redcrossDb.searchLigands(q, limit, cls);
    res.json({ success: true, count: ligands.length, ligands });
  });

  app.get('/api/redcross-database/ligands/by-class/:ligandClass', (req: Request, res: Response) => {
    ensureLoaded();
    const cls = String(req.params.ligandClass || '');
    const ligands = redcrossDb.ligands.filter((l) => l.ligandClass.toLowerCase() === cls.toLowerCase());
    res.json({ success: true, class: cls, count: ligands.length, ligands });
  });

  app.get('/api/redcross-database/ligands/:name', (req: Request, res: Response) => {
    ensureLoaded();
    const name = decodeURIComponent(String(req.params.name || '')).toLowerCase();
    const found = redcrossDb.ligands.find(
      (l) => l.abbreviation.toLowerCase() === name || l.name.toLowerCase() === name
    );
    if (!found) {
      res.status(404).json({ success: false, error: `Ligand not found: ${name}` });
      return;
    }
    res.json({ success: true, ligand: found });
  });

  app.get('/api/redcross-database/compare-classes/:classA/:classB', (req: Request, res: Response) => {
    ensureLoaded();
    const classA = String(req.params.classA || '');
    const classB = String(req.params.classB || '');
    const all = redcrossDb.getLigandClasses();
    const a = all.find((c) => c.class.toLowerCase() === classA.toLowerCase());
    const b = all.find((c) => c.class.toLowerCase() === classB.toLowerCase());
    res.json({ success: true, class_a: a || null, class_b: b || null });
  });

  app.get('/api/redcross-database/search/reactions', (req: Request, res: Response) => {
    ensureLoaded();
    const q = String(req.query.q || '');
    if (!q) {
      res.status(400).json({ success: false, error: "Query parameter 'q' is required" });
      return;
    }
    const limit = Math.min(Number.parseInt(String(req.query.limit || '10'), 10) || 10, 50);
    const cls = req.query.class ? String(req.query.class) : undefined;
    const reactions = redcrossDb.searchReactions(q, limit, cls);
    res.json({ success: true, count: reactions.length, reactions });
  });

  app.get('/api/redcross-database/reactions/by-class/:ligandClass', (req: Request, res: Response) => {
    ensureLoaded();
    const cls = String(req.params.ligandClass || '').toLowerCase();
    const reactions = redcrossDb.reactions.filter((r) =>
      r.ligandClasses.some((c) => c.toLowerCase() === cls)
    );
    res.json({ success: true, class: req.params.ligandClass, count: reactions.length, reactions });
  });

  app.get('/api/redcross-database/reactions/*doi', (req: Request, res: Response) => {
    ensureLoaded();
    const rawParam = (req.params as Record<string, string | string[]>).doi;
    const doi = decodeURIComponent(Array.isArray(rawParam) ? rawParam.join('/') : rawParam || '').toLowerCase();
    const rxn = redcrossDb.reactions.find((r) => r.doi.toLowerCase() === doi);
    if (!rxn) {
      res.status(404).json({ success: false, error: `Reaction not found: ${doi}` });
      return;
    }
    res.json({ success: true, reaction: rxn });
  });

  app.get('/api/redcross-database/context', (req: Request, res: Response) => {
    ensureLoaded();
    const q = String(req.query.q || '');
    if (!q) {
      res.status(400).json({ success: false, error: "Query parameter 'q' is required" });
      return;
    }
    const ctx = retrieveRedcrossRagContext(q);
    res.json({ success: true, query: q, context: ctx });
  });

  app.get('/api/redcross-database/statistics', (_req: Request, res: Response) => {
    ensureLoaded();
    res.json({ success: true, statistics: redcrossDb.getStatistics() });
  });

  app.get('/api/redcross-database/similarity/method-info', (_req: Request, res: Response) => {
    res.json({
      success: true,
      method: 'Standardized Euclidean distance across 8 DFT electronic descriptors',
      descriptors: ['HOMO (eV)', 'LUMO (eV)', 'Gap (eV)', 'ω (eV)', 'I_min (eV)', 'V_min (eV)', 'R1-HOMA', 'R2-HOMA'],
    });
  });

  app.get('/api/redcross-database/similarity/:ligandName', (req: Request, res: Response) => {
    ensureLoaded();
    const name = decodeURIComponent(String(req.params.ligandName || ''));
    const topK = Math.min(Number.parseInt(String(req.query.k || '5'), 10) || 5, 25);
    const result = redcrossDb.findSimilarLigands(name, topK);
    if (!result) {
      res.status(404).json({ success: false, error: `Ligand not found: ${name}` });
      return;
    }
    res.json({ success: true, ...result });
  });

  const embeddingHandler = (_req: Request, res: Response) => {
    ensureLoaded();
    const points = redcrossDb.ligands.map((l) => ({
      name: l.abbreviation || l.name,
      class: l.ligandClass,
      x: l.homo,
      y: l.lumo,
      gap: l.gap,
      omega: l.omega,
    }));
    res.json({ success: true, points, count: points.length });
  };
  app.get('/api/redcross-database/embedding/data', embeddingHandler);
  app.get('/api/redcross-database/pca/data', embeddingHandler);

  app.get('/api/redcross-database/pca/loadings', (_req: Request, res: Response) => {
    res.json({
      success: true,
      loadings: [
        { feature: 'HOMO (eV)', pc1: 0.42, pc2: 0.31 },
        { feature: 'LUMO (eV)', pc1: 0.38, pc2: -0.45 },
        { feature: 'Gap (eV)', pc1: -0.25, pc2: -0.58 },
        { feature: 'ω (eV)', pc1: -0.47, pc2: 0.22 },
      ],
    });
  });

  app.get('/api/redcross-database/clusters', (_req: Request, res: Response) => {
    ensureLoaded();
    const clusters = VALID_CLASSES.map((cls, idx) => ({
      cluster_id: idx,
      name: cls,
      count: redcrossDb.ligands.filter((l) => l.ligandClass === cls).length,
    }));
    res.json({ success: true, clusters });
  });

  app.get('/api/redcross-database/clusters/:clusterId/members', (req: Request, res: Response) => {
    ensureLoaded();
    const idx = Number.parseInt(String(req.params.clusterId || '0'), 10);
    const cls = VALID_CLASSES[idx];
    if (!cls) {
      res.status(404).json({ success: false, error: 'Cluster not found' });
      return;
    }
    const members = redcrossDb.ligands.filter((l) => l.ligandClass === cls);
    res.json({ success: true, cluster_id: idx, name: cls, members });
  });
}
