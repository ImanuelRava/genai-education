import { GoogleGenAI } from '@google/genai';
import type { Express, Request, Response } from 'express';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmProviderInfo {
  id: string;
  name: string;
  url: string;
  free_tier: boolean;
  default_model: string;
  envKey: string;
}

export const LLM_PROVIDER_CONFIG: Record<string, LlmProviderInfo> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    url: 'https://ai.google.dev',
    free_tier: true,
    default_model: 'gemini-4-hydrogen',
    envKey: 'GEMINI_API_KEY',
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    url: 'https://console.groq.com',
    free_tier: true,
    default_model: 'llama-3.3-70b-versatile',
    envKey: 'GROQ_API_KEY',
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    url: 'https://platform.deepseek.com',
    free_tier: false,
    default_model: 'deepseek-chat',
    envKey: 'DEEPSEEK_API_KEY',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    url: 'https://platform.openai.com',
    free_tier: false,
    default_model: 'gpt-4o-mini',
    envKey: 'OPENAI_API_KEY',
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude',
    url: 'https://console.anthropic.com',
    free_tier: false,
    default_model: 'claude-3-5-haiku-latest',
    envKey: 'ANTHROPIC_API_KEY',
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    url: 'https://openrouter.ai',
    free_tier: true,
    default_model: 'meta-llama/llama-3.3-70b-instruct:free',
    envKey: 'OPENROUTER_API_KEY',
  },
  huggingface: {
    id: 'huggingface',
    name: 'Hugging Face',
    url: 'https://huggingface.co/settings/tokens',
    free_tier: true,
    default_model: 'meta-llama/Llama-3.2-3B-Instruct',
    envKey: 'HF_API_KEY',
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (Local)',
    url: 'https://ollama.ai',
    free_tier: true,
    default_model: 'llama3',
    envKey: 'OLLAMA_BASE_URL',
  },
};

export const NICOBOT_SYSTEM_PROMPT = `You are NiCOBot, a specialized AI assistant for Nickel-catalyzed cross-coupling reactions and C-O bond activation chemistry.

Provide accurate, helpful responses about:
- Nickel catalysis mechanisms and applications
- C-O bond activation strategies
- Cross-coupling reactions (Suzuki, Heck, Kumada, etc.)
- Ligand design for transition metal catalysis
- Comparison of Ni vs Pd catalysis

Keep responses concise but informative. Use proper chemical nomenclature.`;

export const REDCROSS_SYSTEM_PROMPT = `You are RedCross Bot, a specialized AI assistant for Reductive Cross-Coupling chemistry with a focus on nitrogen-based ligands.

Provide accurate, helpful responses about:
- Nitrogen ligands (bipyridines, phenanthrolines, bisoxazolines, pybox, pyridine-oxazolines, pyridine-imidazolines, and related N-donor ligands) and their electronic properties
- Reductive cross-coupling reactions (Ni-catalyzed, Fe-catalyzed, Co-catalyzed)
- Ligand electronic descriptors: HOMO, LUMO, HOMO-LUMO gap, electrophilicity index (omega), ionization potential, electron affinity, aromaticity indices (HOMA)
- Structure-activity relationships between ligand electronics and coupling performance
- Ligand selection and design strategies for reductive coupling

Keep responses concise but informative. Use proper chemical nomenclature.`;

export const EXPLAIN_SYSTEM_PROMPT = `You are an expert chemistry educator specializing in transition metal catalysis.
Provide a clear, concise explanation (2-3 sentences) for the given chemistry concept.
Focus on practical understanding and real-world applications.
Keep the explanation accessible to graduate-level chemistry students.`;

export const PREDEFINED_EXPLANATIONS: Record<string, string> = {
  'oxidative addition':
    'Oxidative addition is the first step in cross-coupling. The metal catalyst (M) inserts into the C-X bond of the organic halide. The metal oxidation state increases by 2 (e.g., Pd(0) -> Pd(II)) as it forms two new bonds.',
  transmetalation:
    'Transmetalation is the transfer of an organic group from the nucleophilic reagent (R-M) to the metal center. This step pairs the two organic fragments on the metal before coupling.',
  'reductive elimination':
    'Reductive elimination is the final step where the two organic groups couple together and are released as the product. The metal is reduced back to its original oxidation state (e.g., Pd(II) -> Pd(0)).',
  palladium:
    'Palladium is the most widely used catalyst for cross-coupling reactions. Pd(0) complexes are nucleophilic and readily undergo oxidative addition. The 2010 Nobel Prize was awarded for Pd-catalyzed cross-couplings.',
  nickel:
    'Nickel is a cost-effective alternative to palladium. Ni is more electrophilic and can activate stronger bonds like C-Cl and C-O. This makes it valuable for sustainable chemistry using biomass-derived feedstocks.',
  suzuki:
    'Suzuki-Miyaura coupling uses organoboron reagents. Key advantages: non-toxic, air-stable reagents, aqueous compatible. Won the 2010 Nobel Prize (Suzuki).',
  heck:
    'Heck reaction couples aryl halides with alkenes. Unique in that it does not require an organometallic nucleophile. Products are substituted alkenes.',
  ligand:
    'Ligands control the reactivity, selectivity, and stability of metal catalysts. Electron-rich ligands favor oxidative addition, while bulky ligands prevent unwanted side reactions.',
};

export const KNOWLEDGE_GRAPH_SYSTEM_PROMPT = `You are an expert in transition metal catalysis and chemistry education.
Generate a knowledge graph for the given topic in valid JSON format ONLY (no markdown, no explanation).

Return ONLY a JSON object with this exact structure:
{
    "nodes": [
        {"id": "unique_snake_case_id", "label": "Display Name", "type": "reaction|catalyst|reagent|mechanism|product|ligand|property", "description": "Brief 1-2 sentence description"}
    ],
    "edges": [
        {"source": "node_id", "target": "node_id", "label": "relationship"}
    ]
}

Rules:
- Include 8-15 nodes
- Use snake_case for IDs
- Types must be one of: reaction, catalyst, reagent, mechanism, product, ligand, property
- Make connections educationally meaningful
- Focus on chemical accuracy
- Return ONLY the JSON, no other text`;

function resolveProvider(requested?: string, apiKey?: string): string {
  if (requested && LLM_PROVIDER_CONFIG[requested]) {
    if (apiKey || process.env[LLM_PROVIDER_CONFIG[requested].envKey]) {
      return requested;
    }
  }
  const priority = ['gemini', 'groq', 'deepseek', 'openai', 'anthropic', 'openrouter', 'huggingface'];
  for (const p of priority) {
    if (process.env[LLM_PROVIDER_CONFIG[p].envKey]) {
      return p;
    }
  }
  if (requested && LLM_PROVIDER_CONFIG[requested]) {
    return requested;
  }
  return 'gemini';
}

function normalizeGeminiModel(model?: string): string {
  if (!model) return 'gemini-4-hydrogen';
  const deprecated = ['gemini-1.5', 'gemini-2.0', 'gemini-pro'];
  if (deprecated.some((prefix) => model.startsWith(prefix))) {
    return 'gemini-4-hydrogen';
  }
  return model;
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; code?: number; status?: string } };
    if (parsed?.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Not raw JSON
  }
  return raw;
}

function isTransientGeminiError(err: unknown): boolean {
  const text = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    text.includes('503') ||
    text.includes('429') ||
    text.includes('unavailable') ||
    text.includes('high demand') ||
    text.includes('resource_exhausted') ||
    text.includes('overloaded')
  );
}

export async function callGemini(params: {
  apiKey?: string;
  model?: string;
  systemPrompt?: string;
  messages?: ChatMessage[];
  userMessage?: string;
  inlineParts?: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }>;
  jsonMode?: boolean;
}): Promise<string> {
  const key = params.apiKey || process.env.GEMINI_API_KEY;
  if (!key) {
    throw new Error('GEMINI_API_KEY is not configured. Please set it in Settings > Secrets or provide an API key.');
  }

  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const primaryModel = normalizeGeminiModel(params.model);
  let systemInstruction = params.systemPrompt || '';
  const historyParts: string[] = [];

  if (params.messages && params.messages.length > 0) {
    for (const msg of params.messages) {
      if (msg.role === 'system') {
        systemInstruction = systemInstruction ? `${systemInstruction}\n\n${msg.content}` : msg.content;
      } else if (msg.role === 'user') {
        historyParts.push(`User: ${msg.content}`);
      } else if (msg.role === 'assistant') {
        historyParts.push(`Assistant: ${msg.content}`);
      }
    }
  } else if (params.userMessage) {
    historyParts.push(params.userMessage);
  }

  const contents = params.inlineParts
    ? { parts: params.inlineParts }
    : historyParts.length === 1 && !params.messages?.some((m) => m.role === 'assistant')
      ? historyParts[0].replace(/^User:\s*/, '')
      : historyParts.join('\n\n');

  const config = {
    ...(systemInstruction ? { systemInstruction } : {}),
    ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
  };

  const modelsToTry =
    primaryModel === 'gemini-3.5-flash-lite'
      ? [primaryModel]
      : [primaryModel, primaryModel, 'gemini-3.5-flash-lite'];

  let lastError: unknown = null;
  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config,
      });
      if (response.text) {
        return response.text;
      }
      lastError = new Error('No text returned from Gemini model');
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err) || i === modelsToTry.length - 1) {
        break;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  throw new Error(formatGeminiError(lastError));
}

async function callOpenAICompatible(params: {
  url: string;
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  extraHeaders?: Record<string, string>;
}): Promise<string> {
  const resp = await fetch(params.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
      ...(params.extraHeaders || {}),
    },
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      temperature: params.temperature ?? 0.7,
      max_tokens: params.maxTokens ?? 2000,
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Provider error (${resp.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('Empty response from LLM provider');
  }
  return text;
}

async function callAnthropic(params: {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
}): Promise<string> {
  const systemMsgs = params.messages.filter((m) => m.role === 'system').map((m) => m.content);
  const chatMsgs = params.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role, content: m.content }));

  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': params.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: params.model,
      max_tokens: params.maxTokens ?? 2000,
      ...(systemMsgs.length > 0 ? { system: systemMsgs.join('\n\n') } : {}),
      messages: chatMsgs,
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Anthropic error (${resp.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await resp.json()) as { content?: Array<{ text?: string }> };
  const text = data.content?.[0]?.text;
  if (!text) {
    throw new Error('Empty response from Anthropic');
  }
  return text;
}

export async function callLLM(params: {
  systemPrompt: string;
  userMessage: string;
  messages?: ChatMessage[];
  provider?: string;
  apiKey?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}): Promise<{ text: string; provider: string; model: string }> {
  const provider = resolveProvider(params.provider, params.apiKey);
  const config = LLM_PROVIDER_CONFIG[provider] || LLM_PROVIDER_CONFIG.gemini;
  const apiKey = params.apiKey || process.env[config.envKey];
  const model = params.model || config.default_model;

  const messages: ChatMessage[] =
    params.messages && params.messages.length > 0
      ? params.messages
      : [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userMessage },
        ];

  if (provider === 'gemini') {
    const chosenModel = normalizeGeminiModel(model);
    const text = await callGemini({
      apiKey,
      model: chosenModel,
      systemPrompt: params.systemPrompt,
      messages,
      userMessage: params.userMessage,
      jsonMode: params.jsonMode,
    });
    return { text, provider: 'gemini', model: chosenModel };
  }

  if (provider === 'ollama') {
    const baseUrl = (process.env.OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/$/, '');
    const resp = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: false }),
    });
    if (!resp.ok) {
      throw new Error(`Ollama error (${resp.status})`);
    }
    const data = (await resp.json()) as { message?: { content?: string } };
    if (!data.message?.content) {
      throw new Error('Empty response from Ollama');
    }
    return { text: data.message.content, provider: 'ollama', model };
  }

  if (!apiKey) {
    // Fallback to Gemini server key if user didn't supply a key for the chosen provider
    if (process.env.GEMINI_API_KEY) {
      const text = await callGemini({
        apiKey: process.env.GEMINI_API_KEY,
        model: 'gemini-4-hydrogen',
        systemPrompt: params.systemPrompt,
        messages,
        userMessage: params.userMessage,
        jsonMode: params.jsonMode,
      });
      return { text, provider: 'gemini', model: 'gemini-4-hydrogen' };
    }
    throw new Error(`No API key provided for ${config.name}`);
  }

  if (provider === 'anthropic') {
    const text = await callAnthropic({ apiKey, model, messages, maxTokens: params.maxTokens });
    return { text, provider, model };
  }

  const endpointMap: Record<string, string> = {
    groq: 'https://api.groq.com/openai/v1/chat/completions',
    deepseek: 'https://api.deepseek.com/chat/completions',
    openai: 'https://api.openai.com/v1/chat/completions',
    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
    huggingface: `https://api-inference.huggingface.co/models/${model}/v1/chat/completions`,
  };

  const url = endpointMap[provider];
  if (!url) {
    throw new Error(`Unsupported LLM provider: ${provider}`);
  }

  const text = await callOpenAICompatible({
    url,
    apiKey,
    model,
    messages,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
  });
  return { text, provider, model };
}

export function registerLlmRoutes(app: Express): void {
  app.get('/api/llm/status', (_req: Request, res: Response) => {
    const providersWithKeys: Array<{ provider: string; name: string; model: string }> = [];
    for (const [key, info] of Object.entries(LLM_PROVIDER_CONFIG)) {
      if (key !== 'ollama' && process.env[info.envKey]) {
        providersWithKeys.push({
          provider: key,
          name: info.name,
          model: info.default_model,
        });
      }
    }

    const defaultProvider =
      providersWithKeys.find((p) => p.provider === 'gemini')?.provider ||
      providersWithKeys[0]?.provider ||
      null;

    res.json({
      success: true,
      has_backend_key: providersWithKeys.length > 0,
      providers: providersWithKeys,
      default_provider: defaultProvider,
      ollama_available: Boolean(process.env.OLLAMA_BASE_URL),
    });
  });

  app.get('/api/llm/providers', (_req: Request, res: Response) => {
    const providers = Object.values(LLM_PROVIDER_CONFIG).map(({ id, name, url, free_tier, default_model }) => ({
      id,
      name,
      url,
      free_tier,
      default_model,
    }));
    res.json({
      success: true,
      providers,
      count: providers.length,
    });
  });

  app.post('/api/llm/chat', async (req: Request, res: Response) => {
    try {
      const { message, provider, api_key, model } = req.body || {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ success: false, error: 'Message cannot be empty' });
        return;
      }

      const result = await callLLM({
        systemPrompt: NICOBOT_SYSTEM_PROMPT,
        userMessage: message.trim().slice(0, 16000),
        provider,
        apiKey: api_key,
        model,
      });

      res.json({
        success: true,
        response: result.text,
        provider: result.provider,
        model: result.model,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error communicating with LLM';
      res.status(500).json({ success: false, error: msg });
    }
  });
}
