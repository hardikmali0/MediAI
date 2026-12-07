export type AnthropicContentBlock =
  | { type: 'text'; text: string }
  | {
      type: 'image';
      source: {
        type: 'base64';
        media_type: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
        data: string;
      };
    }
  | {
      type: 'document';
      source: {
        type: 'base64';
        media_type: 'application/pdf';
        data: string;
      };
    };

const ANTHROPIC_KEY_ENV_ALIASES = [
  'ANTHROPIC_API_KEY',
  'CLAUDE_API_KEY',
  'BLUESMINDS_API_KEY',
  'ANTHROPIC_KEY',
  'CLAUDE_KEY',
  'VITE_ANTHROPIC_API_KEY',
  'VITE_CLAUDE_API_KEY',
  'NEXT_PUBLIC_ANTHROPIC_API_KEY',
  'NEXT_PUBLIC_CLAUDE_API_KEY',
] as const;

const OFFICIAL_CLAUDE_MODELS = [
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
] as const;

const BLUESMINDS_CLAUDE_MODELS = [
  'claude-5.5-opus-top',
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
] as const;

const BLUESMINDS_BASE_URL = 'https://api.bluesminds.com';
const ANTHROPIC_OFFICIAL_BASE_URL = 'https://api.anthropic.com';

function getNormalizedEnv(): Map<string, string> {
  const normalizedEnv = new Map<string, string>();
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') {
      normalizedEnv.set(k.trim().toUpperCase(), v);
    }
  }
  return normalizedEnv;
}

function cleanSecret(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned) return null;
  if (
    cleaned === 'MY_ANTHROPIC_API_KEY' ||
    cleaned === 'MY_GEMINI_API_KEY' ||
    cleaned.toLowerCase().includes('your_anthropic') ||
    cleaned.toLowerCase().includes('your_claude')
  ) {
    return null;
  }
  return cleaned;
}

export function lookupAnthropicApiKey(): string | null {
  const normalizedEnv = getNormalizedEnv();

  for (const alias of ANTHROPIC_KEY_ENV_ALIASES) {
    const cleaned = cleanSecret(normalizedEnv.get(alias));
    if (cleaned) return cleaned;
  }

  // Detect if user pasted an Anthropic (sk-ant-...) or BluesMinds/New-API (sk-...) key into GEMINI_API_KEY or API_KEY
  for (const fallbackAlias of ['GEMINI_API_KEY', 'API_KEY', 'AI_API_KEY']) {
    const cleaned = cleanSecret(normalizedEnv.get(fallbackAlias));
    if (cleaned && cleaned.startsWith('sk-')) {
      return cleaned;
    }
  }

  return null;
}

export function isAnthropicConfigured(): boolean {
  const key = lookupAnthropicApiKey();
  return Boolean(key && key.length > 10);
}

function normalizeBaseUrl(raw: string): string {
  return raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1\/(?:messages|chat\/completions)$/i, '')
    .replace(/\/v1$/i, '');
}

export function getAnthropicBaseUrl(): string {
  const normalizedEnv = getNormalizedEnv();
  const explicit =
    normalizedEnv.get('ANTHROPIC_BASE_URL') ||
    normalizedEnv.get('CLAUDE_BASE_URL') ||
    normalizedEnv.get('BLUESMINDS_BASE_URL') ||
    normalizedEnv.get('OPENAI_BASE_URL') ||
    normalizedEnv.get('AI_BASE_URL');

  if (explicit && explicit.trim()) {
    return normalizeBaseUrl(explicit);
  }

  const key = lookupAnthropicApiKey();
  // Official Anthropic keys start with sk-ant-; BluesMinds / New-API keys start with sk- (without -ant-)
  if (key && key.startsWith('sk-') && !key.startsWith('sk-ant-')) {
    return BLUESMINDS_BASE_URL;
  }

  return ANTHROPIC_OFFICIAL_BASE_URL;
}

function isCustomGateway(baseUrl: string): boolean {
  return !baseUrl.toLowerCase().includes('api.anthropic.com');
}

export function getPrimaryClaudeModel(): string {
  const normalizedEnv = getNormalizedEnv();
  const configured =
    normalizedEnv.get('ANTHROPIC_MODEL')?.trim() ||
    normalizedEnv.get('CLAUDE_MODEL')?.trim() ||
    normalizedEnv.get('AI_MODEL')?.trim();
  if (configured) {
    return configured.replace(/^["']|["']$/g, '').trim();
  }
  const baseUrl = getAnthropicBaseUrl();
  return isCustomGateway(baseUrl) ? BLUESMINDS_CLAUDE_MODELS[0] : OFFICIAL_CLAUDE_MODELS[0];
}

function getCandidateClaudeModels(baseUrl: string): string[] {
  const primary = getPrimaryClaudeModel();
  const defaults = isCustomGateway(baseUrl) ? BLUESMINDS_CLAUDE_MODELS : OFFICIAL_CLAUDE_MODELS;
  const list: string[] = [primary];

  for (const fallback of defaults) {
    if (!list.includes(fallback)) {
      list.push(fallback);
    }
  }
  return list;
}

export function normalizeImageMimeType(
  mimeType: string
): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' {
  const lower = mimeType.toLowerCase();
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  if (lower === 'image/gif') return 'image/gif';
  return 'image/jpeg';
}

interface AnthropicApiResponse {
  content?: Array<{ type?: string; text?: string }>;
  error?: { type?: string; message?: string };
}

interface OpenAiCompatResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: { message?: string; type?: string };
}

function shouldFallbackClaudeModel(status: number, bodyText: string): boolean {
  const lower = bodyText.toLowerCase();
  return (
    status === 404 ||
    status === 429 ||
    status === 503 ||
    status === 529 ||
    lower.includes('not_found_error') ||
    lower.includes('model_not_found') ||
    lower.includes('no available channel') ||
    lower.includes('does not exist') ||
    lower.includes('overloaded')
  );
}

function buildOpenAiUserContent(
  userContent: string | AnthropicContentBlock[]
): string | Array<Record<string, unknown>> {
  if (typeof userContent === 'string') return userContent;
  return userContent.map((block) => {
    if (block.type === 'text') {
      return { type: 'text', text: block.text };
    }
    if (block.type === 'image') {
      return {
        type: 'image_url',
        image_url: {
          url: `data:${block.source.media_type};base64,${block.source.data}`,
        },
      };
    }
    return {
      type: 'text',
      text: '[Attached PDF document — if unreadable in this compatibility mode, please upload a clear screenshot or image of the report pages.]',
    };
  });
}

async function callOpenAiCompatibleCompletions(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  system: string;
  userContent: string | AnthropicContentBlock[];
  maxTokens: number;
}): Promise<{ ok: boolean; status: number; text: string; errorMessage: string; rawBody: string }> {
  const response = await fetch(`${params.baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.model,
      max_tokens: params.maxTokens,
      messages: [
        { role: 'system', content: params.system },
        { role: 'user', content: buildOpenAiUserContent(params.userContent) },
      ],
    }),
  });

  const rawBody = await response.text();
  let parsed: OpenAiCompatResponse | null = null;
  try {
    parsed = JSON.parse(rawBody) as OpenAiCompatResponse;
  } catch {
    parsed = null;
  }

  if (response.ok) {
    const content = parsed?.choices?.[0]?.message?.content;
    const text =
      typeof content === 'string'
        ? content.trim()
        : Array.isArray(content)
        ? content
            .filter((part) => typeof part.text === 'string')
            .map((part) => part.text as string)
            .join('\n')
            .trim()
        : '';
    return {
      ok: Boolean(text),
      status: response.status,
      text,
      errorMessage: text ? '' : 'AI gateway returned an empty response.',
      rawBody,
    };
  }

  return {
    ok: false,
    status: response.status,
    text: '',
    errorMessage: parsed?.error?.message || rawBody || `Gateway HTTP ${response.status}`,
    rawBody,
  };
}

export async function generateAnthropicJsonText(params: {
  systemInstruction: string;
  userContent: string | AnthropicContentBlock[];
  jsonShapeHint: string;
  maxTokens?: number;
}): Promise<string> {
  const apiKey = lookupAnthropicApiKey();
  if (!apiKey) {
    throw new Error(
      'ANTHROPIC_API_KEY is not configured on the server. Add ANTHROPIC_API_KEY in Vercel → Project Settings → Environment Variables, then Redeploy.'
    );
  }

  const baseUrl = getAnthropicBaseUrl();
  const customGateway = isCustomGateway(baseUrl);
  const models = getCandidateClaudeModels(baseUrl);
  const maxTokens = params.maxTokens ?? 2400;

  const fullSystem = `${params.systemInstruction}

OUTPUT FORMAT REQUIREMENT:
You MUST respond with ONLY a single valid JSON object (no markdown fences, no commentary before or after) matching this exact JSON structure:
${params.jsonShapeHint}`;

  let lastError: Error | null = null;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];

    // 1. Try Anthropic Messages API (/v1/messages)
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    };
    if (customGateway) {
      headers.authorization = `Bearer ${apiKey}`;
    }

    const response = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system: fullSystem,
        messages: [
          {
            role: 'user',
            content: params.userContent,
          },
        ],
      }),
    });

    const rawText = await response.text();
    let parsedBody: AnthropicApiResponse | null = null;
    try {
      parsedBody = JSON.parse(rawText) as AnthropicApiResponse;
    } catch {
      parsedBody = null;
    }

    if (response.ok) {
      const text = (parsedBody?.content ?? [])
        .filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text as string)
        .join('\n')
        .trim();
      if (text) return text;
    }

    // 2. For BluesMinds / New-API gateways, also try OpenAI-compatible /v1/chat/completions
    if (customGateway && !response.ok) {
      const compat = await callOpenAiCompatibleCompletions({
        baseUrl,
        apiKey,
        model,
        system: fullSystem,
        userContent: params.userContent,
        maxTokens,
      });

      if (compat.ok && compat.text) {
        return compat.text;
      }

      if (compat.status === 401 || compat.status === 403) {
        throw new Error(
          `Claude API authentication failed (${compat.status}). Please verify your ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL in Vercel Environment Variables.`
        );
      }

      lastError = new Error(compat.errorMessage);
      if (i < models.length - 1 && shouldFallbackClaudeModel(compat.status, compat.rawBody)) {
        continue;
      }
      throw lastError;
    }

    const errMsg = parsedBody?.error?.message || rawText || `Anthropic HTTP ${response.status}`;

    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Claude API authentication failed (${response.status}). Please verify your ANTHROPIC_API_KEY (and ANTHROPIC_BASE_URL if using BluesMinds) in your hosting Environment Variables.`
      );
    }

    lastError = new Error(errMsg);

    if (i < models.length - 1 && shouldFallbackClaudeModel(response.status, rawText)) {
      continue;
    }

    throw lastError;
  }

  throw lastError ?? new Error('Unable to generate response from Claude API.');
}
