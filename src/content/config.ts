import { defineCollection, z } from "astro:content";

const blog = defineCollection({
  type: "content",
  schema: z.object({
    title: z.string(),
    description: z.string(),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    readTime: z.string(),
    repoUrl: z.string().url().optional(),
    liveUrl: z.string().url().optional(),
    status: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog };
