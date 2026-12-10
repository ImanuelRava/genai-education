import type { Express, Request, Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';

type PdfParseFn = (buffer: Buffer) => Promise<{ text: string; numpages: number }>;
let cachedPdfParse: PdfParseFn | null = null;

async function pdfParse(buffer: Buffer): Promise<{ text: string; numpages: number }> {
  if (!cachedPdfParse) {
    const mod = (await import('pdf-parse/lib/pdf-parse.js')) as { default?: PdfParseFn } | PdfParseFn;
    cachedPdfParse = typeof mod === 'function' ? mod : mod.default!;
  }
  return cachedPdfParse(buffer);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const USER_AGENT = 'GenAI-Research-Platform/1.0 (mailto:research@genai-chem.edu)';
const HEADERS = { 'User-Agent': USER_AGENT };
const DOI_GLOBAL_REGEX = /10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi;
const EXPLICIT_DOI_REGEX = /(?:doi\.org\/|doi\s*[:=]\s*)(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)/gi;

interface PaperDetails {
  author: string;
  year: number | null;
  citations: number;
  references: Array<{ DOI?: string }>;
  title: string;
}

interface NetworkNode {
  id: string;
  author: string;
  year: number;
  citations: number;
  is_main?: string;
  title: string;
  type?: string;
  ref_count?: number;
  local_citations?: number;
}

interface NetworkEdge {
  source: string;
  target: string;
}

function encodeDoiPath(doi: string): string {
  return doi
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .trim()
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function cleanDoiCandidate(raw: string): string[] {
  const base = raw
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .trim()
    .replace(/[.;,)\]]+$/, '');
  const variants = [base];
  // Handle pdf-parse occasionally gluing adjacent uppercase words like "Published", "Downloaded", "Cite"
  const gluedSuffix = base.match(
    /^(.+?)(?:Published|Downloaded|Cite|Copyright|Received|Accepted|Article|Supporting|ACS|RSC|Wiley|Elsevier).*$/
  );
  if (gluedSuffix && gluedSuffix[1] && gluedSuffix[1].length > 8) {
    variants.push(gluedSuffix[1].replace(/[.;,)\]]+$/, ''));
  }
  return Array.from(new Set(variants));
}

function extractCandidateDois(text: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const add = (doi: string) => {
    for (const v of cleanDoiCandidate(doi)) {
      const lower = v.toLowerCase();
      if (!seen.has(lower) && v.includes('/')) {
        seen.add(lower);
        candidates.push(v);
      }
    }
  };

  for (const m of text.matchAll(EXPLICIT_DOI_REGEX)) {
    if (m[1]) add(m[1]);
  }
  for (const m of text.matchAll(DOI_GLOBAL_REGEX)) {
    if (m[0]) add(m[0]);
  }
  return candidates;
}

async function fetchWithRetry(url: string, timeoutMs = 15000, retries = 2): Promise<globalThis.Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.status === 429 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return resp;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function getPaperDetails(doi: string): Promise<PaperDetails> {
  const cleanDoi = doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim();
  const doiPath = encodeDoiPath(cleanDoi);

  // 1. Try Crossref
  try {
    const resp = await fetchWithRetry(`https://api.crossref.org/works/${doiPath}`, 15000, 2);
    if (resp.ok) {
      const json = (await resp.json()) as { message?: Record<string, unknown> };
      const msg = json.message || {};
      const dateInfo = (msg['published-print'] || msg['published-online'] || msg['published'] || {}) as {
        'date-parts'?: number[][];
      };
      const year = dateInfo['date-parts']?.[0]?.[0] ?? null;
      const authors = (msg.author as Array<{ family?: string; name?: string }>) || [];
      const lastAuthor = authors[authors.length - 1];
      const author = lastAuthor?.family || lastAuthor?.name || 'Unknown';
      const titleList = (msg.title as string[]) || [];
      const title = titleList[0] || 'No Title';
      const citations = Number(msg['is-referenced-by-count'] ?? 0);
      const references = (msg.reference as Array<{ DOI?: string }>) || [];
      return { author, year, citations, references, title };
    }
  } catch {
    // Fall through to OpenAlex / Semantic Scholar
  }

  // 2. Fallback: OpenAlex
  try {
    const oaResp = await fetchWithRetry(
      `https://api.openalex.org/works/https://doi.org/${doiPath}?mailto=research@genai-chem.edu`,
      15000,
      1
    );
    if (oaResp.ok) {
      const item = (await oaResp.json()) as Record<string, unknown>;
      const authorships = (item.authorships as Array<{ author?: { display_name?: string } }>) || [];
      const author = authorships[authorships.length - 1]?.author?.display_name || 'Unknown';
      return {
        author,
        year: typeof item.publication_year === 'number' ? item.publication_year : null,
        citations: Number(item.cited_by_count ?? 0),
        references: [],
        title: String(item.display_name || item.title || 'No Title'),
      };
    }
  } catch {
    // Fall through to Semantic Scholar
  }

  // 3. Fallback: Semantic Scholar
  const s2Resp = await fetchWithRetry(
    `https://api.semanticscholar.org/graph/v1/paper/DOI:${doiPath}?fields=title,year,citationCount,authors,references.externalIds`,
    15000,
    1
  );
  if (s2Resp.ok) {
    const item = (await s2Resp.json()) as Record<string, unknown>;
    const authors = (item.authors as Array<{ name?: string }>) || [];
    const refs = (item.references as Array<{ externalIds?: { DOI?: string } }>) || [];
    return {
      author: authors[authors.length - 1]?.name || 'Unknown',
      year: typeof item.year === 'number' ? item.year : null,
      citations: Number(item.citationCount ?? 0),
      references: refs
        .map((r) => (r.externalIds?.DOI ? { DOI: r.externalIds.DOI } : null))
        .filter((r): r is { DOI: string } => Boolean(r)),
      title: String(item.title || 'No Title'),
    };
  }

  throw new Error(`DOI not found: ${cleanDoi}`);
}

interface CitingPaperRecord {
  id: string;
  doi: string | null;
  title: string;
  citations: number;
  year: number | null;
  author: string;
  referenced_ids: string[];
}

async function getForwardCitationsOpenAlex(doi: string, maxPapers = 120): Promise<CitingPaperRecord[]> {
  const doiPath = encodeDoiPath(doi);
  const workResp = await fetchWithRetry(
    `https://api.openalex.org/works/https://doi.org/${doiPath}?mailto=research@genai-chem.edu`,
    15000,
    1
  );
  if (!workResp.ok) {
    throw new Error(`OpenAlex work lookup returned HTTP ${workResp.status}`);
  }
  const workData = (await workResp.json()) as { id?: string };
  if (!workData.id) return [];

  const openAlexShortId = workData.id.replace('https://openalex.org/', '');
  const allResults: CitingPaperRecord[] = [];
  let page = 1;
  const perPage = 100;

  while (allResults.length < maxPapers) {
    const url =
      `https://api.openalex.org/works?filter=cites:${encodeURIComponent(openAlexShortId)}` +
      `&per_page=${perPage}&page=${page}` +
      `&select=id,doi,display_name,publication_year,cited_by_count,authorships,referenced_works` +
      `&mailto=research@genai-chem.edu`;
    const resp = await fetchWithRetry(url, 20000, 1);
    if (!resp.ok) {
      if (allResults.length > 0) break;
      throw new Error(`OpenAlex citations returned HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as { results?: Array<Record<string, unknown>> };
    const items = data.results || [];
    if (items.length === 0) break;

    for (const item of items) {
      const authorships = (item.authorships as Array<{ author?: { display_name?: string } }>) || [];
      const author = authorships[0]?.author?.display_name || 'Unknown';
      allResults.push({
        id: String(item.id || ''),
        doi: item.doi ? String(item.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '') : null,
        title: String(item.display_name || 'No Title'),
        citations: Number(item.cited_by_count ?? 0),
        year: typeof item.publication_year === 'number' ? item.publication_year : null,
        author,
        referenced_ids: Array.isArray(item.referenced_works) ? (item.referenced_works as string[]) : [],
      });
    }
    if (items.length < perPage) break;
    page += 1;
  }
  return allResults;
}

async function getForwardCitationsSemanticScholar(doi: string, maxPapers = 100): Promise<CitingPaperRecord[]> {
  const doiPath = encodeDoiPath(doi);
  const url =
    `https://api.semanticscholar.org/graph/v1/paper/DOI:${doiPath}/citations` +
    `?fields=paperId,externalIds,title,year,citationCount,authors&limit=${Math.min(maxPapers, 100)}`;
  const resp = await fetchWithRetry(url, 20000, 1);
  if (!resp.ok) {
    throw new Error(`Semantic Scholar citations returned HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    data?: Array<{
      citingPaper?: {
        paperId?: string;
        externalIds?: { DOI?: string };
        title?: string;
        year?: number;
        citationCount?: number;
        authors?: Array<{ name?: string }>;
      };
    }>;
  };
  const items = data.data || [];
  return items
    .map((entry) => entry.citingPaper)
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({
      id: p.paperId || '',
      doi: p.externalIds?.DOI || null,
      title: p.title || 'No Title',
      citations: Number(p.citationCount ?? 0),
      year: typeof p.year === 'number' ? p.year : null,
      author: p.authors?.[0]?.name || 'Unknown',
      referenced_ids: [],
    }));
}

async function getForwardCitations(doi: string, maxPapers = 120): Promise<CitingPaperRecord[]> {
  try {
    const oaResults = await getForwardCitationsOpenAlex(doi, maxPapers);
    if (oaResults.length > 0) return oaResults;
  } catch (err) {
    console.warn('[Network] OpenAlex forward citations failed, trying Semantic Scholar:', err);
  }
  try {
    return await getForwardCitationsSemanticScholar(doi, maxPapers);
  } catch (err) {
    console.warn('[Network] Semantic Scholar forward citations failed:', err);
    return [];
  }
}

async function resolveMainDoiFromPdf(buffer: Buffer): Promise<{ mainDoi: string; main: PaperDetails }> {
  let text = '';
  try {
    const parsed = await pdfParse(buffer);
    text = parsed.text || '';
  } catch (err) {
    console.warn('[Network] pdf-parse failed, falling back to raw PDF scan:', err);
  }
  let candidates = extractCandidateDois(text);
  if (candidates.length === 0) {
    candidates = extractCandidateDois(buffer.toString('latin1'));
  }
  if (candidates.length === 0) {
    throw new Error('No DOI found in the uploaded PDF.');
  }

  for (const candidate of candidates.slice(0, 6)) {
    try {
      const main = await getPaperDetails(candidate);
      return { mainDoi: candidate, main };
    } catch {
      // Try next candidate DOI
    }
  }
  throw new Error(`Could not resolve any extracted DOI from the PDF (tried: ${candidates.slice(0, 3).join(', ')})`);
}

async function buildForwardNetwork(buffer: Buffer) {
  const { mainDoi, main } = await resolveMainDoiFromPdf(buffer);

  const nodesMap = new Map<string, NetworkNode>();
  nodesMap.set(mainDoi, {
    id: mainDoi,
    author: main.author,
    year: main.year || 0,
    citations: main.citations,
    is_main: 'True',
    title: main.title,
    type: 'main',
  });

  const citing = await getForwardCitations(mainDoi, 120);
  if (citing.length === 0) {
    throw new Error(
      `Found paper "${main.title}" (${mainDoi}), but no forward citing papers were returned by OpenAlex or Semantic Scholar.`
    );
  }

  const edges: NetworkEdge[] = [];
  const idMap = new Map<string, string>();

  for (let i = 0; i < citing.length; i++) {
    const p = citing[i];
    const nodeId = p.doi || `ref_${i}`;
    if (p.id) idMap.set(p.id, nodeId);
    if (!nodesMap.has(nodeId)) {
      nodesMap.set(nodeId, {
        id: nodeId,
        author: p.author,
        year: p.year || 0,
        citations: p.citations,
        is_main: 'False',
        title: p.title,
        type: 'citing',
      });
    }
    edges.push({ source: nodeId, target: mainDoi });
  }

  for (const p of citing.slice(0, 100)) {
    const sourceNode = idMap.get(p.id);
    if (!sourceNode) continue;
    for (const refId of p.referenced_ids) {
      const targetNode = idMap.get(refId);
      if (targetNode && sourceNode !== targetNode) {
        edges.push({ source: sourceNode, target: targetNode });
      }
    }
  }

  const inDegree = new Map<string, number>();
  for (const e of edges) {
    inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
  }

  const allPapers = Array.from(nodesMap.values()).map((n, idx) => ({
    Number: idx + 1,
    DOI: n.id,
    Title: n.title,
    'Publication Year': n.year,
    'Corresponding Author': n.author,
    'Global Citation Count': n.citations,
    'Local Citation Count': inDegree.get(n.id) || 0,
  }));

  const sortedIds = [...allPapers]
    .sort((a, b) => b['Global Citation Count'] - a['Global Citation Count'])
    .slice(0, 30)
    .map((p) => p.DOI);
  if (!sortedIds.includes(mainDoi)) {
    sortedIds.pop();
    sortedIds.unshift(mainDoi);
  }
  const topSet = new Set(sortedIds);

  const vizNodes = sortedIds.map((id) => nodesMap.get(id)!).filter(Boolean);
  const vizEdges = edges.filter((e) => topSet.has(e.source) && topSet.has(e.target));

  const currentYear = new Date().getFullYear();
  const suggestions = citing
    .filter((p) => p.year && p.year >= currentYear - 5)
    .sort((a, b) => b.citations - a.citations)
    .slice(0, 5)
    .map((p) => ({
      doi: p.doi,
      title: p.title,
      citations: p.citations,
      year: p.year,
      author: p.author,
      source: 'Recent High Impact Citing Paper',
    }));

  return { nodes: vizNodes, edges: vizEdges, suggestions, allPapers };
}

async function buildBackwardNetwork(buffer: Buffer) {
  const { mainDoi, main } = await resolveMainDoiFromPdf(buffer);

  const nodesMap = new Map<string, NetworkNode>();
  nodesMap.set(mainDoi, {
    id: mainDoi,
    author: main.author,
    year: main.year || 0,
    citations: main.citations,
    is_main: 'True',
    title: main.title,
  });

  let refDois = main.references
    .map((r) => r?.DOI)
    .filter((d): d is string => Boolean(d))
    .slice(0, 30);

  const edges: NetworkEdge[] = [];
  const fetchedRefs: Array<{ doi: string; refs: string[] }> = [];

  if (refDois.length > 0) {
    await mapWithConcurrency(refDois, 4, async (doi) => {
      try {
        const d = await getPaperDetails(doi);
        nodesMap.set(doi, {
          id: doi,
          author: d.author,
          year: d.year || 0,
          citations: d.citations,
          is_main: 'False',
          title: d.title,
        });
        edges.push({ source: mainDoi, target: doi });
        fetchedRefs.push({
          doi,
          refs: d.references.map((r) => r?.DOI).filter((x): x is string => Boolean(x)),
        });
      } catch {
        // Skip unresolvable reference DOIs
      }
    });
  }

  // Fallback to Semantic Scholar /references if Crossref had no resolvable reference DOIs
  if (nodesMap.size < 2) {
    try {
      const doiPath = encodeDoiPath(mainDoi);
      const s2Resp = await fetchWithRetry(
        `https://api.semanticscholar.org/graph/v1/paper/DOI:${doiPath}/references?fields=paperId,externalIds,title,year,citationCount,authors&limit=30`,
        20000,
        1
      );
      if (s2Resp.ok) {
        const s2Data = (await s2Resp.json()) as {
          data?: Array<{
            citedPaper?: {
              paperId?: string;
              externalIds?: { DOI?: string };
              title?: string;
              year?: number;
              citationCount?: number;
              authors?: Array<{ name?: string }>;
            };
          }>;
        };
        for (const item of s2Data.data || []) {
          const p = item.citedPaper;
          if (!p || !p.title) continue;
          const nodeId = p.externalIds?.DOI || p.paperId || '';
          if (!nodeId || nodesMap.has(nodeId)) continue;
          nodesMap.set(nodeId, {
            id: nodeId,
            author: p.authors?.[p.authors.length - 1]?.name || 'Unknown',
            year: typeof p.year === 'number' ? p.year : 0,
            citations: Number(p.citationCount ?? 0),
            is_main: 'False',
            title: p.title,
          });
          edges.push({ source: mainDoi, target: nodeId });
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  const validSet = new Set(nodesMap.keys());
  for (const r of fetchedRefs) {
    for (const cited of r.refs) {
      if (cited !== r.doi && validSet.has(cited)) {
        edges.push({ source: r.doi, target: cited });
      }
    }
  }

  if (nodesMap.size < 2) {
    throw new Error(`Found paper "${main.title}" (${mainDoi}), but could not resolve cited reference DOIs.`);
  }

  const inDegree = new Map<string, number>();
  for (const e of edges) {
    inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
  }

  const allPapers = Array.from(nodesMap.values()).map((n, idx) => ({
    Number: idx + 1,
    DOI: n.id,
    Title: n.title,
    'Publication Year': n.year,
    'Corresponding Author': n.author,
    'Global Citation Count': n.citations,
    'Local Citation Count': inDegree.get(n.id) || 0,
  }));

  const suggestions = allPapers
    .filter((p) => p.DOI !== mainDoi)
    .sort((a, b) => b['Global Citation Count'] - a['Global Citation Count'])
    .slice(0, 5)
    .map((p) => ({
      doi: p.DOI,
      title: p.Title,
      citations: p['Global Citation Count'],
      year: p['Publication Year'],
      author: p['Corresponding Author'],
      source: 'Top Global Impact Reference',
    }));

  return {
    nodes: Array.from(nodesMap.values()),
    edges,
    suggestions,
    allPapers,
  };
}

async function buildCrossNetwork(buffer: Buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
  const dois: string[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      if (typeof cell !== 'string') continue;
      const m = cell.match(/10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i);
      if (m) {
        const clean = m[0].trim().replace(/[.;,)\]]+$/, '');
        if (!seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          dois.push(clean);
        }
        break;
      }
    }
  }

  if (dois.length === 0) {
    throw new Error('No DOIs found in the uploaded spreadsheet.');
  }

  const nodesMap = new Map<string, NetworkNode>();
  const refSets = new Map<string, Set<string>>();

  await mapWithConcurrency(dois.slice(0, 40), 4, async (doi) => {
    try {
      const d = await getPaperDetails(doi);
      const refs = new Set(
        d.references.map((r) => r?.DOI?.toLowerCase()).filter((x): x is string => Boolean(x))
      );
      refSets.set(doi, refs);
      nodesMap.set(doi, {
        id: doi,
        author: d.author,
        year: d.year || 0,
        citations: d.citations,
        ref_count: refs.size,
        title: d.title,
      });
    } catch {
      // Skip invalid DOIs
    }
  });

  const validDois = Array.from(nodesMap.keys());
  if (validDois.length < 2) {
    throw new Error('Fewer than 2 DOIs from the spreadsheet could be resolved via Crossref/OpenAlex.');
  }

  const edges: NetworkEdge[] = [];
  for (const src of validDois) {
    const refs = refSets.get(src);
    if (!refs) continue;
    for (const dst of validDois) {
      if (src !== dst && refs.has(dst.toLowerCase())) {
        edges.push({ source: src, target: dst });
      }
    }
  }

  const inDegree = new Map<string, number>();
  for (const e of edges) {
    inDegree.set(e.target, (inDegree.get(e.target) || 0) + 1);
  }

  for (const n of nodesMap.values()) {
    n.local_citations = inDegree.get(n.id) || 0;
  }

  const allPapers = Array.from(nodesMap.values()).map((n, idx) => ({
    Number: idx + 1,
    DOI: n.id,
    Title: n.title,
    'Publication Year': n.year,
    'Corresponding Author': n.author,
    'Global Citation Count': n.citations,
    'Local Citation Count': n.local_citations || 0,
  }));

  return {
    nodes: Array.from(nodesMap.values()),
    edges,
    suggestions: [],
    allPapers,
  };
}

export function registerNetworkRoutes(app: Express): void {
  app.post('/api/network', upload.single('file'), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ success: false, error: 'No file provided' });
        return;
      }

      const analysisType = String(req.body?.type || 'forward').toLowerCase();
      const validTypes = ['forward', 'backward', 'cross'];
      if (!validTypes.includes(analysisType)) {
        res.status(400).json({ success: false, error: `Invalid analysis type: ${analysisType}` });
        return;
      }

      let result;
      if (analysisType === 'forward') {
        result = await buildForwardNetwork(req.file.buffer);
      } else if (analysisType === 'backward') {
        result = await buildBackwardNetwork(req.file.buffer);
      } else {
        result = await buildCrossNetwork(req.file.buffer);
      }

      if (result.nodes.length < 2) {
        res.status(400).json({
          success: false,
          error: 'Could not build network from the provided file. Make sure it contains valid DOIs and APIs are reachable.',
        });
        return;
      }

      res.json({
        success: true,
        elements: {
          nodes: result.nodes,
          edges: result.edges,
        },
        suggestions: result.suggestions,
        all_papers: result.allPapers,
        stats: {
          nodes: result.nodes.length,
          edges: result.edges.length,
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error building citation network';
      res.status(400).json({ success: false, error: msg });
    }
  });
}
