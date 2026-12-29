/**
 * @project AncestorTree
 * @file src/lib/registration-schema.ts
 * @description Strict Zod schema for public member registration submissions
 * @version 1.0.0
 * @updated 2026-12-29
 */

import { z } from 'zod';

const optionalText = (max: number) => z.string().trim().max(max).optional();

export const registrationSchema = z
  .object({
    full_name: z.string().trim().min(2).max(150),
    gender: z.union([z.literal(1), z.literal(2)]),
    birth_year: z.number().int().min(1000).max(new Date().getFullYear()).optional(),
    birth_place: optionalText(300),
    phone: optionalText(30),
    email: z.union([z.literal(''), z.string().trim().email().max(254)]).optional(),
    parent_name: optionalText(150),
    generation: z.number().int().min(1).max(100).optional(),
    chi: z.number().int().min(1).max(1000).optional(),
    relationship: optionalText(500),
    notes: optionalText(2000),
    honeypot: optionalText(200),
  })
  .strict();

export type RegistrationPayload = z.infer<typeof registrationSchema>;
