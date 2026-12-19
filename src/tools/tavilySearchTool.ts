import type { ToolDefinition } from './toolRegistry';

interface TavilyResult {
  title: string;
  url: string;
  content: string;
  score?: number;
}

interface TavilyResponse {
  answer?: string;
  results?: TavilyResult[];
}

export const TAVILY_SEARCH_TOOL_NAME = 'web_search';

export const tavilySearchTool: ToolDefinition = {
  name: TAVILY_SEARCH_TOOL_NAME,
  description:
    'Recherche des informations récentes sur le web via Tavily. Utilise cet outil pour la météo, l’actualité, des faits récents ou toute info que tu ne connais pas avec certitude.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Requête de recherche concise et précise.',
      },
    },
    required: ['query'],
  },
  async execute(args, ctx) {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (!query) {
      return { error: 'Requête de recherche vide.' };
    }

    const apiKey = ctx.settings.tavilyApiKey.trim();
    if (!apiKey) {
      return {
        error:
          'Clé API Tavily manquante. Configure-la dans Paramètres → Fallback & Outils.',
      };
    }

    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: ctx.signal,
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        include_answer: true,
        max_results: 3,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `Erreur Tavily (${response.status})${detail ? `: ${detail.slice(0, 160)}` : ''}`,
      );
    }

    const data = (await response.json()) as TavilyResponse;
    const results = (data.results ?? []).slice(0, 3).map((item) => ({
      title: item.title,
      snippet: item.content.slice(0, 260),
      url: item.url,
    }));

    return {
      query,
      summary: data.answer ?? '',
      results,
    };
  },
};
