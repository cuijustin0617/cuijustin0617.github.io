/**
 * Claude models the coach can use. The server function keeps its own copy of this allowlist
 * (it's deployed as a single file); tests/markdown-ai.test.ts checks the two stay in sync.
 * Prices are USD per million input / output tokens.
 */
export const AI_MODELS = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', blurb: 'Best balance of quality and speed', price: '$4 / $20' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', blurb: 'Faster, half the price', price: '$2 / $10' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', blurb: 'Fastest and cheapest', price: '$0.10 / $0.50' },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', blurb: 'Most capable; slower, 2× Opus price', price: '$8 / $40' },
] as const;
export type AiModelId = (typeof AI_MODELS)[number]['id'];
export const DEFAULT_AI_MODEL: AiModelId = 'claude-opus-5-5';
export const isAiModel = (x: unknown): x is AiModelId => AI_MODELS.some(m => m.id === x);
export const aiModelName = (id: string) => AI_MODELS.find(m => m.id === id)?.name ?? id;
