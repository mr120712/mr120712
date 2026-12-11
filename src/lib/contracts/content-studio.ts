// @polsia:user-owned — contratto condiviso dello Studio contenuti (bozze, non video renderizzati).
import { z } from 'zod';

export const CONTENT_STUDIO_LIMITS = {
  maxMaterials: 3,
  maxMaterialChars: 8_000,
  maxTotalMaterialChars: 16_000,
} as const;
export const CONTENT_STUDIO_REQUEST_BYTES = 128 * 1024;

export const ContentStudioProviderSchema = z.enum(['claude', 'gemini']);
export type ContentStudioProvider = z.infer<typeof ContentStudioProviderSchema>;

export const ContentStudioSourceSchema = z
  .object({
    id: z.string().regex(/^(?:site-[a-z0-9-]+|material-[a-f0-9]{16})$/),
    title: z.string().trim().min(1).max(120),
    location: z.string().trim().min(1).max(250),
    text: z.string().trim().min(1).max(CONTENT_STUDIO_LIMITS.maxMaterialChars),
    kind: z.enum(['site', 'material']),
  })
  .strict();
export type ContentStudioSource = z.infer<typeof ContentStudioSourceSchema>;

const MaterialSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    text: z.string().trim().min(1).max(CONTENT_STUDIO_LIMITS.maxMaterialChars),
  })
  .strict();

export const ContentStudioRequestSchema = z
  .object({
    provider: ContentStudioProviderSchema,
    durationSeconds: z.union([z.literal(21), z.literal(24), z.literal(30)]),
    sourceIds: z.array(z.string().trim().min(1).max(80)).max(8),
    materials: z.array(MaterialSchema).max(CONTENT_STUDIO_LIMITS.maxMaterials).default([]),
    objective: z.string().trim().min(3).max(500),
    creativeDirection: z.string().trim().max(1_200).default(''),
  })
  .strict()
  .superRefine((request, ctx) => {
    if (new Set(request.sourceIds).size !== request.sourceIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sourceIds'],
        message: 'Seleziona ogni fonte una sola volta.',
      });
    }
    if (request.sourceIds.length + request.materials.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sourceIds'],
        message: 'Seleziona almeno una fonte o aggiungi un tuo materiale.',
      });
    }
    if (
      request.materials.reduce((sum, item) => sum + item.text.length, 0) >
      CONTENT_STUDIO_LIMITS.maxTotalMaterialChars
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['materials'],
        message: 'I materiali superano il limite complessivo di caratteri.',
      });
    }
  });
export type ContentStudioRequest = z.infer<typeof ContentStudioRequestSchema>;

const SceneSchema = z
  .object({
    start: z.number().finite().min(0).max(30),
    end: z.number().finite().min(0).max(30),
    visual: z.string().trim().min(1).max(1_000),
    voiceover: z.string().trim().max(700),
    onScreen: z.string().trim().max(300),
    sound: z.string().trim().max(400),
    prompt: z.string().trim().min(1).max(2_200),
  })
  .strict();

export const ContentStudioPlanSchema = z
  .object({
    title: z.string().trim().min(1).max(140),
    logline: z.string().trim().min(1).max(500),
    hook: z.string().trim().min(1).max(250),
    tagline: z.string().trim().min(1).max(180),
    cta: z.string().trim().min(1).max(200),
    caption: z.string().trim().min(1).max(1_200),
    aspectRatio: z.literal('9:16'),
    durationSeconds: z.union([z.literal(21), z.literal(24), z.literal(30)]),
    scenes: z.array(SceneSchema).min(3).max(8),
    claims: z
      .array(
        z
          .object({
            text: z.string().trim().min(1).max(400),
            sourceId: ContentStudioSourceSchema.shape.id,
            quote: z.string().trim().min(8).max(700),
          })
          .strict(),
      )
      .min(1)
      .max(12),
    productionNotes: z.array(z.string().trim().min(1).max(500)).min(1).max(10),
    originalityNote: z.string().trim().min(1).max(700),
  })
  .strict()
  .superRefine((plan, ctx) => {
    let cursor = 0;
    for (const [index, scene] of plan.scenes.entries()) {
      if (Math.abs(scene.start - cursor) > 0.000001 || scene.end <= scene.start) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['scenes', index],
          message: 'Le scene devono essere consecutive, senza vuoti o sovrapposizioni.',
        });
      }
      cursor = scene.end;
    }
    if (Math.abs(cursor - plan.durationSeconds) > 0.000001) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scenes'],
        message: 'La sequenza deve coprire esattamente la durata richiesta.',
      });
    }
  });
export type ContentStudioPlan = z.infer<typeof ContentStudioPlanSchema>;

export const ContentStudioStatusSchema = z
  .object({
    sources: z.array(ContentStudioSourceSchema).max(8),
    providers: z
      .array(
        z
          .object({
            id: ContentStudioProviderSchema,
            label: z.string(),
            configured: z.boolean(),
            model: z.string().max(120),
          })
          .strict(),
      )
      .length(2),
    limits: z
      .object({
        maxMaterials: z.number().int().positive(),
        maxMaterialChars: z.number().int().positive(),
        maxTotalMaterialChars: z.number().int().positive(),
      })
      .strict(),
  })
  .strict();
export type ContentStudioStatus = z.infer<typeof ContentStudioStatusSchema>;

export const ContentStudioResultSchema = z
  .object({
    plan: ContentStudioPlanSchema,
    provider: ContentStudioProviderSchema,
    model: z.string().min(1).max(120),
    sources: z.array(ContentStudioSourceSchema).min(1).max(11),
  })
  .strict();
export type ContentStudioResult = z.infer<typeof ContentStudioResultSchema>;
