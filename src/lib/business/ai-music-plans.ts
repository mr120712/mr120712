// @polsia:user-owned — creazioni con l'AI incluse ogni mese in ciascun piano a pagamento. Condiviso
// dalla pagina /piani e dalla quota sul server (ai-music-quota.server.ts): un solo numero per piano.
export const AI_MUSIC_MONTHLY_CREATIONS = {
  premium: 10,
  'premium-plus': 30,
  family: 60,
} as const;
export type AiMusicPlanId = keyof typeof AI_MUSIC_MONTHLY_CREATIONS;

export function aiMusicPlanId(value: string | null | undefined): AiMusicPlanId | null {
  return value && value in AI_MUSIC_MONTHLY_CREATIONS ? (value as AiMusicPlanId) : null;
}

/** The benefit line shown on /piani for a plan. */
export function aiMusicBenefit(planId: AiMusicPlanId) {
  return `Crea musica con l’AI: canzoni con voce, strumentali, beat, jingle, colonne sonore, loop ed effetti sonori in tutti i generi — ${AI_MUSIC_MONTHLY_CREATIONS[planId]} creazioni al mese`;
}
