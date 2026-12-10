import type { Express, Request, Response } from 'express';
import {
  callLLM,
  EXPLAIN_SYSTEM_PROMPT,
  KNOWLEDGE_GRAPH_SYSTEM_PROMPT,
  NICOBOT_SYSTEM_PROMPT,
  PREDEFINED_EXPLANATIONS,
  REDCROSS_SYSTEM_PROMPT,
  type ChatMessage,
} from './llm.js';
import { retrieveNicobotRagContext, retrieveRedcrossRagContext } from './databases.js';

function buildHistoryMessages(
  systemPrompt: string,
  userMessage: string,
  ragContext: string,
  sourceLabel: string,
  history?: Array<{ role?: string; content?: string }>
): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt }];
  if (Array.isArray(history)) {
    for (const msg of history) {
      if ((msg.role === 'user' || msg.role === 'assistant') && typeof msg.content === 'string') {
        messages.push({ role: msg.role, content: msg.content });
      }
    }
  }
  const fullUser = ragContext
    ? `MANDATORY FIRST SOURCE — The following data comes from the ${sourceLabel} database and must be your PRIMARY reference:\n\n${ragContext}\n\nEND DATABASE CONTEXT\n\nUser question: ${userMessage}`
    : userMessage;
  messages.push({ role: 'user', content: fullUser });
  return messages;
}

function generateMockKnowledgeGraph(topic: string) {
  const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'topic';
  return {
    nodes: [
      { id: slug, label: topic, type: 'reaction', description: `Central chemistry topic: ${topic}.` },
      { id: 'catalyst_ni_pd', label: 'Ni / Pd Catalyst', type: 'catalyst', description: 'Transition-metal catalyst mediating bond activation and coupling.' },
      { id: 'oxidative_addition', label: 'Oxidative Addition', type: 'mechanism', description: 'Insertion of low-valent metal center into C-X or C-O bond.' },
      { id: 'transmetalation', label: 'Transmetalation', type: 'mechanism', description: 'Transfer of nucleophilic organic group onto the metal complex.' },
      { id: 'reductive_elimination', label: 'Reductive Elimination', type: 'mechanism', description: 'C-C or C-heteroatom bond formation regenerating the active catalyst.' },
      { id: 'nitrogen_phosphine_ligand', label: 'Ligand Architecture', type: 'ligand', description: 'Controls steric bulk, bite angle, and electron density at the metal center.' },
      { id: 'coupling_product', label: 'Coupled Product', type: 'product', description: 'Target cross-coupled organic molecule.' },
      { id: 'electrophile', label: 'Organic Electrophile', type: 'reagent', description: 'Aryl/alkyl halide or C-O electrophile partner.' },
    ],
    edges: [
      { source: slug, target: 'catalyst_ni_pd', label: 'catalyzed by' },
      { source: 'catalyst_ni_pd', target: 'nitrogen_phosphine_ligand', label: 'stabilized by' },
      { source: 'catalyst_ni_pd', target: 'oxidative_addition', label: 'initiates' },
      { source: 'electrophile', target: 'oxidative_addition', label: 'undergoes' },
      { source: 'oxidative_addition', target: 'transmetalation', label: 'followed by' },
      { source: 'transmetalation', target: 'reductive_elimination', label: 'leads to' },
      { source: 'reductive_elimination', target: 'coupling_product', label: 'yields' },
    ],
  };
}

export function registerChatRoutes(app: Express): void {
  // --- NiCOBot Chat ---
  const nicobotHandler = async (req: Request, res: Response) => {
    try {
      const { message, provider, api_key, model, history } = req.body || {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ success: false, error: 'Message cannot be empty' });
        return;
      }
      const cleanMessage = message.trim().slice(0, 16000);
      const rag = retrieveNicobotRagContext(cleanMessage);
      const messages = buildHistoryMessages(
        NICOBOT_SYSTEM_PROMPT,
        cleanMessage,
        rag.formatted_context,
        'NiCOBot',
        history
      );
      const result = await callLLM({
        systemPrompt: NICOBOT_SYSTEM_PROMPT,
        userMessage: cleanMessage,
        messages,
        provider,
        apiKey: api_key,
        model,
      });
      res.json({
        success: true,
        response: result.text,
        provider: result.provider,
        model: result.model,
        rag_context_used: Boolean(rag.formatted_context),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error communicating with LLM';
      res.status(500).json({ success: false, error: msg });
    }
  };
  app.post('/api/nicobot/chat', nicobotHandler);
  app.post('/api/nicobot/chat/async', nicobotHandler);

  // --- RedCross Chat ---
  const redcrossHandler = async (req: Request, res: Response) => {
    try {
      const { message, provider, api_key, model, history } = req.body || {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ success: false, error: 'Message cannot be empty' });
        return;
      }
      const cleanMessage = message.trim().slice(0, 16000);
      const rag = retrieveRedcrossRagContext(cleanMessage);
      const messages = buildHistoryMessages(
        REDCROSS_SYSTEM_PROMPT,
        cleanMessage,
        rag.formatted_context,
        'RedCross reductive-coupling',
        history
      );
      const result = await callLLM({
        systemPrompt: REDCROSS_SYSTEM_PROMPT,
        userMessage: cleanMessage,
        messages,
        provider,
        apiKey: api_key,
        model,
      });
      res.json({
        success: true,
        response: result.text,
        provider: result.provider,
        model: result.model,
        rag_context_used: Boolean(rag.formatted_context),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error communicating with LLM';
      res.status(500).json({ success: false, error: msg });
    }
  };
  app.post('/api/redcross/chat', redcrossHandler);
  app.post('/api/redcross/chat/async', redcrossHandler);

  // --- Knowledge Graph ---
  const kgHandler = async (req: Request, res: Response) => {
    try {
      const { topic, provider, api_key, model } = req.body || {};
      if (!topic || typeof topic !== 'string' || !topic.trim()) {
        res.status(400).json({ success: false, error: 'Topic cannot be empty' });
        return;
      }
      const cleanTopic = topic.trim().slice(0, 1000);

      try {
        const result = await callLLM({
          systemPrompt: KNOWLEDGE_GRAPH_SYSTEM_PROMPT,
          userMessage: `Topic: ${cleanTopic}`,
          provider,
          apiKey: api_key,
          model,
          jsonMode: true,
        });
        const jsonMatch = result.text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
            res.json({
              success: true,
              graph: parsed,
              provider: result.provider,
              model: result.model,
            });
            return;
          }
        }
      } catch (llmErr) {
        console.warn('[KG] LLM generation failed, falling back if no key:', llmErr);
        if (api_key || process.env.GEMINI_API_KEY) {
          throw llmErr;
        }
      }

      res.json({
        success: true,
        graph: generateMockKnowledgeGraph(cleanTopic),
        provider: 'mock_fallback',
        note: 'LLM unavailable — using pre-built graph',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error generating knowledge graph';
      res.status(500).json({ success: false, error: msg });
    }
  };
  app.post('/api/knowledge-graph', kgHandler);
  app.post('/api/knowledge-graph/async', kgHandler);

  app.post('/api/knowledge-graph/explain', async (req: Request, res: Response) => {
    try {
      const { concept, provider, api_key, model } = req.body || {};
      if (!concept || typeof concept !== 'string' || !concept.trim()) {
        res.status(400).json({ success: false, error: 'Concept cannot be empty' });
        return;
      }
      const clean = concept.trim();
      const predefined = PREDEFINED_EXPLANATIONS[clean.toLowerCase()];
      if (predefined && !api_key && !provider) {
        res.json({ success: true, concept: clean, explanation: predefined, source: 'predefined' });
        return;
      }
      const result = await callLLM({
        systemPrompt: EXPLAIN_SYSTEM_PROMPT,
        userMessage: `Explain the chemistry concept: ${clean}`,
        provider,
        apiKey: api_key,
        model,
      });
      res.json({
        success: true,
        concept: clean,
        explanation: result.text,
        provider: result.provider,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Error explaining concept';
      res.status(500).json({ success: false, error: msg });
    }
  });
}
