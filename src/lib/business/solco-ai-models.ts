// @polsia:user-owned — modelli che Solco AI può usare. Il visitatore sceglie dal catalogo, ma solo
// tra questi: niente modelli di fascia alta (Opus, Fable, Gemini Pro) pagati a domanda.
// SOLCO_AI_ALLOWED_MODELS (id "provider/modello" separati da virgole) sostituisce la regola di base.
const DEFAULT_ALLOWED = [
  /^anthropic\/claude-haiku-/,
  /^anthropic\/claude-sonnet-/,
  /^google\/gemini-[\w.-]*flash/,
];

export function solcoAiModelAllowed(
  model: string,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const configured = env.SOLCO_AI_ALLOWED_MODELS?.split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  if (configured && configured.length > 0) return configured.includes(model);
  return DEFAULT_ALLOWED.some((pattern) => pattern.test(model));
}
