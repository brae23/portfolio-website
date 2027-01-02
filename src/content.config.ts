import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const blog = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    readTime: z.string(),
    repoUrl: z.url().optional(),
    liveUrl: z.url().optional(),
    status: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog };
