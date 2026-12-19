import type { AppSettings } from '../types/assistant';

export interface ToolJsonSchema {
  type: 'object';
  properties: Record<
    string,
    {
      type: 'string' | 'number' | 'boolean';
      description: string;
      enum?: string[];
    }
  >;
  required?: string[];
}

export interface ToolExecutionContext {
  settings: AppSettings;
  signal?: AbortSignal;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: ToolJsonSchema;
  /** Execute the tool and return a JSON-serializable object */
  execute: (
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ) => Promise<Record<string, unknown>>;
}

/**
 * Configuration contract prepared for a future local Node relay
 * (e.g. MCP Google Home / Google Calendar / Home Assistant).
 * Kept disabled in the 100% client-side MVP.
 */
export interface LocalRelayToolConfig {
  enabled: boolean;
  baseUrl: string; // e.g. http://127.0.0.1:8787
  allowedTools: string[]; // strict allowlist enforced client- and server-side
  authToken?: string;
}

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly allowlist: Set<string>;

  constructor(initialAllowlist: string[] = []) {
    this.allowlist = new Set(initialAllowlist);
  }

  register(tool: ToolDefinition, allow = true): void {
    this.tools.set(tool.name, tool);
    if (allow) {
      this.allowlist.add(tool.name);
    }
  }

  allow(name: string): void {
    this.allowlist.add(name);
  }

  disallow(name: string): void {
    this.allowlist.delete(name);
  }

  isAllowed(name: string): boolean {
    return this.allowlist.has(name) && this.tools.has(name);
  }

  listAllowed(): ToolDefinition[] {
    return Array.from(this.tools.values()).filter((tool) =>
      this.allowlist.has(tool.name),
    );
  }

  /** Export allowed tools as OpenAI-compatible tool definitions (Groq / Mistral). */
  toOpenAiTools(): Array<{
    type: 'function';
    function: {
      name: string;
      description: string;
      parameters: ToolJsonSchema;
    };
  }> {
    return this.listAllowed().map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }

  /** Export allowed tools as Gemini functionDeclarations. */
  toGeminiFunctionDeclarations(): Array<{
    name: string;
    description: string;
    parametersJsonSchema: ToolJsonSchema;
  }> {
    return this.listAllowed().map((tool) => ({
      name: tool.name,
      description: tool.description,
      parametersJsonSchema: tool.parameters,
    }));
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
  ): Promise<Record<string, unknown>> {
    if (!this.allowlist.has(name)) {
      return {
        error: `Outil "${name}" refusé par la liste blanche (allowlist).`,
      };
    }

    const tool = this.tools.get(name);
    if (!tool) {
      return { error: `Outil "${name}" introuvable.` };
    }

    try {
      return await tool.execute(args, ctx);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Erreur inconnue de l’outil.';
      return { error: message };
    }
  }
}
