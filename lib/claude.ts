import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

const QUERY_EXPANSION_SYSTEM = `You are an expert at finding vintage and secondhand clothing on eBay. Given a clothing search request, generate exactly 2 diverse eBay search query strings that will surface authentic vintage pieces.

Rules:
- Each query must include "vintage" or a decade signal (90s, 80s, y2k, 2000s, vtg)
- Use different terminology in each query to maximize result diversity
- Keep queries concise: 3-6 words, eBay-style (not full sentences)
- Target 18-25 year olds who love Y2K, 90s, and early 2000s fashion
- If gender is specified, include it in the queries

Return only a JSON object with no markdown:
{"queries": ["query1", "query2"]}`;

const QueryExpansionSchema = z.object({
  queries: z.array(z.string().min(1)).min(1).max(6),
});

export async function generateSearchQueries(
  keyword: string,
  opts?: { gender?: string },
): Promise<string[]> {
  const client = new Anthropic();
  const genderHint = opts?.gender ? ` for ${opts.gender}` : "";

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 256,
    system: [{ type: "text", text: QUERY_EXPANSION_SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Search: ${keyword}${genderHint}` }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const parsed = QueryExpansionSchema.parse(JSON.parse(text));
  return parsed.queries;
}

const PARSE_SEARCH_SYSTEM = `You are a vintage fashion search assistant for an app targeting 18-25 year olds who love Y2K, 90s, and early 2000s fashion.

The user will describe what they are looking for in natural language. Your job is to convert their description into the best possible eBay vintage search keyword.

Rules:
- Output a concise eBay-style keyword (3-6 words) — not a sentence
- Always include "vintage" or a decade signal (90s, 80s, y2k, 2000s) unless the user specifies otherwise
- If the user mentions a budget, extract it as a number string (e.g. "50")
- If the user mentions a condition preference, map it to one of: "preowned", "used", "new", or "" for any
- If the user mentions a size, extract it as-is

Return only a JSON object with no markdown:
{"keyword": "...", "maxPrice": "", "condition": "preowned", "size": ""}`;

const ParseSearchSchema = z.object({
  keyword: z.string().min(1),
  maxPrice: z.string().default(""),
  condition: z.enum(["preowned", "used", "new", ""]).default("preowned"),
  size: z.string().default(""),
});

export type ParseSearchResult = z.infer<typeof ParseSearchSchema>;

export async function parseSearchDescription(description: string): Promise<ParseSearchResult> {
  const client = new Anthropic();

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 256,
    system: [{ type: "text", text: PARSE_SEARCH_SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: description }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  return ParseSearchSchema.parse(JSON.parse(text));
}

const RERANK_SYSTEM = `You are a vintage fashion curator for an app targeting 18-25 year olds who love Y2K, 90s, and early 2000s aesthetics — think low-rise jeans, baby tees, cargos, flared denim, chunky sneakers, slip dresses.

Given a list of eBay vintage listings, rank them from coolest to least cool for this audience. Prioritize:
- Authentic era-specific pieces (not just anything labeled "vintage")
- Interesting or desirable brands for the era (Levi's, Tommy, Calvin Klein, DKNY, Gap, Dickies, Nike, etc.)
- Distinctive silhouettes or styles that are actually trending
- Good value for money (not overpriced basic pieces)
- Unique or rare finds over generic listings

Deprioritize: generic unbranded basics, overpriced common items, anything that reads as a basic resell flip.

Return only a JSON object, no markdown:
{"rankedIds": ["id1", "id2", ...]}

Include ALL item IDs in your ranking. Do not omit any.`;

type RerankItem = { id: string; title: string; brand?: string; price: number; condition: string; themes?: string[]; vintageConfidence: number };

export async function reRankListings(items: RerankItem[], keyword: string): Promise<string[]> {
  if (items.length <= 3) return items.map((item) => item.id);

  const client = new Anthropic();
  const payload = items.map((item) => ({
    id: item.id,
    title: item.title,
    brand: item.brand ?? null,
    price: `$${item.price}`,
    condition: item.condition,
    themes: item.themes ?? [],
    score: item.vintageConfidence,
  }));

  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 1024,
    system: [{ type: "text", text: RERANK_SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `Keyword: "${keyword}"\n\nListings:\n${JSON.stringify(payload)}` }],
  });

  const text = response.content[0].type === "text" ? response.content[0].text : "";
  const parsed = JSON.parse(text) as { rankedIds: string[] };
  return parsed.rankedIds;
}
