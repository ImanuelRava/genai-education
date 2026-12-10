import type { Express, Request, Response } from 'express';
import multer from 'multer';
import { callGemini, callLLM, LLM_PROVIDER_CONFIG } from './llm.js';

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

const AVAILABLE_MODELS = {
  gemini: [
    { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen (Fast & Capable)' },
    { id: 'gemini-4-neon', name: 'Gemini 4 Neon (Advanced Reasoning)' },
  ],
  deepseek: [
    { id: 'deepseek-chat', name: 'DeepSeek V3 Chat' },
    { id: 'deepseek-reasoner', name: 'DeepSeek R1 Reasoner' },
  ],
  openai: [
    { id: 'gpt-4o-mini', name: 'GPT-4o Mini' },
    { id: 'gpt-4o', name: 'GPT-4o' },
  ],
  anthropic: [
    { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku' },
    { id: 'claude-3-7-sonnet-latest', name: 'Claude 3.7 Sonnet' },
  ],
  groq: [{ id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile' }],
  openrouter: [{ id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B (Free)' }],
  ollama: [{ id: 'llama3', name: 'Llama 3 (Local)' }],
};

const TEXT_EXTRACTION_PROMPT = `You are an expert organic chemistry data extractor.
Extract structured chemical reaction data from the provided text.
Return ONLY valid JSON with this structure:
{
  "reactionType": "string",
  "reactants": ["string"],
  "products": ["string"],
  "catalysts": ["string"],
  "ligands": ["string"],
  "solvents": ["string"],
  "conditions": {
    "temperature": "string",
    "time": "string",
    "atmosphere": "string",
    "base": "string"
  },
  "yields": ["string"],
  "mechanisms": ["string"],
  "selectivity": "string"
}`;

const CHEMEXTRACT_PROMPT = `You are ChemExtract, an AI specialized in extracting chemical reactions, compounds, and tabular data from scientific literature.
Return ONLY valid JSON with this structure:
{
  "reactions": [
    {
      "reactants": [{"name": "string", "smiles": "string", "role": "reactant"}],
      "products": [{"name": "string", "smiles": "string", "role": "product"}],
      "catalyst": "string",
      "ligand": "string",
      "conditions": {"temperature": "string", "time": "string", "solvent": "string", "base": "string"},
      "yield": "string",
      "reaction_type": "string"
    }
  ],
  "compounds": [
    {"name": "string", "smiles": "string", "role": "reactant|product|catalyst|ligand|solvent", "formula": "string"}
  ],
  "tables": [],
  "summary": {"total_reactions": 0, "total_compounds": 0}
}`;

function parseJsonFromLlm(raw: string): Record<string, unknown> {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error('Model response did not contain valid JSON');
  }
  return JSON.parse(match[0]) as Record<string, unknown>;
}

export function registerExtractionRoutes(app: Express): void {
  app.get('/api/extract/models', (_req: Request, res: Response) => {
    res.json({
      success: true,
      models: AVAILABLE_MODELS,
      vision_providers: ['gemini', 'openai', 'anthropic', 'deepseek'],
      reactionlens: {
        name: 'ReactionLens',
        description: 'Paragraph-level screening and structured reaction extraction',
      },
      async_support: true,
    });
  });

  app.post('/api/extract/pdf', upload.single('file'), async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ success: false, error: 'No PDF file uploaded' });
        return;
      }
      const parsed = await pdfParse(req.file.buffer);
      const text = (parsed.text || '').trim();
      if (text.length < 50) {
        res.json({
          success: false,
          error: 'No extractable text found in PDF. The PDF may be image-based (scanned). Try vision extraction.',
          text_length: text.length,
          metadata: { pages: parsed.numpages },
        });
        return;
      }
      res.json({
        success: true,
        text,
        metadata: { pages: parsed.numpages, filename: req.file.originalname },
        text_length: text.length,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'PDF text extraction failed';
      res.status(500).json({ success: false, error: msg });
    }
  });

  const textExtractHandler = async (req: Request, res: Response) => {
    try {
      const { text, provider = 'gemini', api_key, model } = req.body || {};
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ success: false, error: 'Text cannot be empty' });
        return;
      }
      const cleanText = text.trim().slice(0, 15000);
      const result = await callLLM({
        systemPrompt: TEXT_EXTRACTION_PROMPT,
        userMessage: `Extract chemical reaction data from this text:\n\n${cleanText}`,
        provider,
        apiKey: api_key,
        model,
        jsonMode: true,
      });
      const data = parseJsonFromLlm(result.text);
      res.json({
        success: true,
        data,
        model_used: result.model,
        provider_used: result.provider,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Extraction failed';
      res.status(500).json({ success: false, error: msg });
    }
  };
  app.post('/api/extract', textExtractHandler);
  app.post('/api/extract/async', textExtractHandler);

  const chemExtractHandler = async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ success: false, error: 'No PDF file uploaded' });
        return;
      }
      const provider = String(req.body?.provider || 'gemini');
      const apiKey = req.body?.api_key ? String(req.body.api_key) : undefined;
      const model = req.body?.model ? String(req.body.model) : undefined;

      // If Gemini is selected (or fallback to server Gemini key when no BYO key is supplied),
      // send the PDF directly to Gemini for multimodal extraction.
      if (provider === 'gemini' || (!apiKey && process.env.GEMINI_API_KEY)) {
        const base64Pdf = req.file.buffer.toString('base64');
        const raw = await callGemini({
          apiKey,
          model,
          systemPrompt: CHEMEXTRACT_PROMPT,
          inlineParts: [
            { inlineData: { mimeType: 'application/pdf', data: base64Pdf } },
            { text: 'Extract all chemical reactions, conditions, yields, and compounds from this scientific paper PDF as JSON.' },
          ],
          jsonMode: true,
        });
        const data = parseJsonFromLlm(raw);
        const reactions = Array.isArray(data.reactions) ? data.reactions : [];
        const compounds = Array.isArray(data.compounds) ? data.compounds : [];
        res.json({
          success: true,
          data,
          summary: {
            reactions_found: reactions.length,
            compounds_found: compounds.length,
          },
          filename: req.file.originalname,
          model_used: model || 'gemini-4-hydrogen',
          provider_used: 'gemini',
        });
        return;
      }

      const parsed = await pdfParse(req.file.buffer);
      const text = (parsed.text || '').trim().slice(0, 18000);
      if (!text) {
        res.status(400).json({ success: false, error: 'No text found in PDF for non-Gemini extraction.' });
        return;
      }
      const result = await callLLM({
        systemPrompt: CHEMEXTRACT_PROMPT,
        userMessage: `Extract all chemical reactions and compounds from this paper:\n\n${text}`,
        provider,
        apiKey,
        model,
        jsonMode: true,
      });
      const data = parseJsonFromLlm(result.text);
      res.json({
        success: true,
        data,
        filename: req.file.originalname,
        model_used: result.model,
        provider_used: result.provider,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'ChemExtract failed';
      res.status(500).json({ success: false, error: msg });
    }
  };
  app.post('/api/extract/pdf/chemextract', upload.single('file'), chemExtractHandler);
  app.post('/api/extract/pdf/chemextract/async', upload.single('file'), chemExtractHandler);
  app.post('/api/extract/pdf/vision', upload.single('file'), chemExtractHandler);
  app.post('/api/extract/pdf/vision/async', upload.single('file'), chemExtractHandler);

  const reactionLensHandler = (includeText: boolean) => async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        res.status(400).json({ success: false, error: 'No PDF file uploaded' });
        return;
      }
      const provider = String(req.body?.provider || 'gemini');
      const apiKey = req.body?.api_key ? String(req.body.api_key) : undefined;
      const model = req.body?.model ? String(req.body.model) : undefined;
      const minPara = Number.parseInt(String(req.body?.min_paragraph_length || '80'), 10) || 80;

      const parsed = await pdfParse(req.file.buffer);
      const rawText = (parsed.text || '').trim();
      const paragraphs = rawText
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter((p) => p.length >= minPara);

      const screenedText = (paragraphs.length > 0 ? paragraphs.join('\n\n') : rawText).slice(0, 18000);
      const result = await callLLM({
        systemPrompt: CHEMEXTRACT_PROMPT,
        userMessage: `Screen these experimental paragraphs and extract all chemical reactions, reactants, products, catalysts, ligands, conditions, and yields:\n\n${screenedText}`,
        provider,
        apiKey,
        model,
        jsonMode: true,
      });

      const data = parseJsonFromLlm(result.text);
      const reactions = Array.isArray(data.reactions) ? data.reactions : [];
      const compounds = Array.isArray(data.compounds) ? data.compounds : [];
      const stats = {
        total_reactions: reactions.length,
        total_compounds: compounds.length,
        total_paragraphs: paragraphs.length,
        paragraphs_with_reactions: Math.min(paragraphs.length, Math.max(reactions.length, 1)),
      };
      data.extraction_stats = stats;

      res.json({
        success: true,
        data,
        ...(includeText
          ? { text_content: rawText, text_metadata: { pages: parsed.numpages } }
          : {}),
        summary: {
          reactions_found: stats.total_reactions,
          compounds_found: stats.total_compounds,
          paragraphs_scanned: stats.total_paragraphs,
          paragraphs_with_reactions: stats.paragraphs_with_reactions,
          ...(includeText ? { text_length: rawText.length } : {}),
        },
        filename: req.file.originalname,
        model_used: result.model,
        provider_used: result.provider || LLM_PROVIDER_CONFIG.gemini.id,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'ReactionLens extraction failed';
      res.status(500).json({ success: false, error: msg });
    }
  };
  app.post('/api/extract/pdf/reactionlens', upload.single('file'), reactionLensHandler(false));
  app.post('/api/extract/pdf/reactionlens/async', upload.single('file'), reactionLensHandler(false));
  app.post('/api/extract/pdf/reactionlens/text', upload.single('file'), reactionLensHandler(true));

  app.post('/api/extract/format/schemes', (req: Request, res: Response) => {
    const { reactions = [], compounds = [], format = 'smiles' } = req.body || {};
    if (!Array.isArray(reactions) && !Array.isArray(compounds)) {
      res.status(400).json({ success: false, error: 'No reaction or compound data provided' });
      return;
    }

    const extractSmiles = (item: unknown): string => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        return String(obj.smiles || obj.name || obj.compound || '');
      }
      return '';
    };

    const schemes = (Array.isArray(reactions) ? reactions : []).map((r: Record<string, unknown>, idx: number) => {
      const rList = Array.isArray(r.reactants) ? r.reactants.map(extractSmiles).filter(Boolean) : [];
      const pList = Array.isArray(r.products) ? r.products.map(extractSmiles).filter(Boolean) : [];
      return {
        index: idx + 1,
        scheme: `${rList.join('.')}>>${pList.join('.')}`,
        catalyst: r.catalyst || '',
        yield: r.yield || '',
      };
    });

    res.json({
      success: true,
      data: { schemes },
      format,
      reactions_formatted: schemes.length,
    });
  });
}
