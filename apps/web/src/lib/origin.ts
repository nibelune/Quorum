import { env } from "$env/dynamic/public";
import { z } from "zod";

// L'origine encodée dans les QR codes (voir CLAUDE.md), validée comme toute donnée externe.
const { PUBLIC_ORIGIN } = z.object({ PUBLIC_ORIGIN: z.url().optional() }).parse(env);

export const publicUrl = (path: string) => new URL(path, PUBLIC_ORIGIN ?? location.origin);
