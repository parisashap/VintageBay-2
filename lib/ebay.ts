import { Listing, SearchResponse } from "@/types/listing";
import { generateSearchQueries, reRankListings } from "@/lib/claude";

type SearchParams = {
  keyword: string;
  brand?: string;
  gender?: "men" | "women";
  categoryId?: string;
  size?: string;
  color?: string;
  material?: string;
  era?: "70s" | "80s" | "90s" | "y2k" | "2000s" | "2000";
  sortBy?: "best_match" | "price_low" | "price_high" | "newest";
  strictness?: "relaxed" | "balanced" | "strict";
  excludeTerms?: string[];
  minPrice?: number;
  maxPrice?: number;
  condition?: "new" | "used" | "preowned";
  limit?: number;
  offset?: number;
  marketplaceId?: string;
};

type TokenCache = {
  token: string;
  expiresAt: number;
};

type EbayAspect = {
  name?: unknown;
  value?: unknown;
};

type EbayPrice = {
  value?: unknown;
  currency?: unknown;
};

type EbayShippingOption = {
  shippingCost?: {
    value?: unknown;
  };
};

type EbayImage = {
  imageUrl?: unknown;
};

type EbayItemSummary = {
  itemId?: unknown;
  title?: unknown;
  price?: EbayPrice;
  condition?: unknown;
  conditionId?: unknown;
  brand?: unknown;
  localizedAspects?: EbayAspect[] | unknown;
  shippingOptions?: EbayShippingOption[] | unknown;
  image?: EbayImage;
  thumbnailImages?: EbayImage[] | unknown;
  itemWebUrl?: unknown;
  itemCreationDate?: unknown;
  estimatedAvailabilities?: unknown;
};

let tokenCache: TokenCache | null = null;

const EBAY_ENV = process.env.EBAY_ENV === "sandbox" ? "sandbox" : "production";
const EBAY_BASE_URL =
  EBAY_ENV === "sandbox" ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
const EBAY_OAUTH_URL = `${EBAY_BASE_URL}/identity/v1/oauth2/token`;
const EBAY_BROWSE_URL = `${EBAY_BASE_URL}/buy/browse/v1/item_summary/search`;
const EBAY_ITEM_URL = `${EBAY_BASE_URL}/buy/browse/v1/item`;
const EBAY_TAXONOMY_URL = `${EBAY_BASE_URL}/commerce/taxonomy/v1/category_tree/0`;

const CONDITION_MAP: Record<NonNullable<SearchParams["condition"]>, string> = {
  new: "1000",
  used: "3000",
  preowned: "3000",
};

const VINTAGE_POSITIVE_TERMS = [
  "vintage",
  "vtg",
  "pre-owned",
  "80s",
  "90s",
  "70s",
  "2000s",
  "2000",
  "y2k",
  "Y2k",
  "distressed",
  "grunge",
  "faded",
  "babydoll",
  "boho",
  "hippie",
  "lace",
  "00",
  "floral",
  "preppy",
  "fairycore",
  "fairy"
];

const THEME_HIGH_BOOST = new Set(["y2k", "90s", "grunge", "mcbling", "vintage", "retro", "fairy", "gothic", "rock"]);
const THEME_MID_BOOST = new Set(["city", "classic"]);

const VINTAGE_NEGATIVE_TERMS = [
  "reproduction",
  "replica",
  "inspired",
  "style",
  "lookalike",
  "new with tags",
  "nwt",
  "fast fashion",
];

const BLOCKED_BRANDS = new Set(["unbranded", "unknown", "n/a", "na", "none", "no brand"]);
const FAST_FASHION_BRANDS = new Set([
  "shein",
  "romwe",
  "zaful",
  "fashion nova",
  "boohoo",
  "prettylittlething",
  "plt",
  "forever 21",
  "hm",
  "h&m",
  "zara",
  "bershka",
  "pull bear",
  "stradivarius",
  "primark",
  "new look",
  "missguided",
  "cotton on",
  "temu",
  "asos",
  "cider"
]);

function getAuthHeader() {
  const clientId = process.env.EBAY_CLIENT_ID;
  const clientSecret = process.env.EBAY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Missing eBay credentials. Set EBAY_CLIENT_ID and EBAY_CLIENT_SECRET.");
  }
  const encoded = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  return `Basic ${encoded}`;
}

async function getAccessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: "https://api.ebay.com/oauth/api_scope",
  });

  const res = await fetch(EBAY_OAUTH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: getAuthHeader(),
    },
    body,
    cache: "no-store",
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`eBay OAuth error: ${res.status} ${errorText}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return tokenCache.token;
}

function buildFilter(params: SearchParams): string | undefined {
  const filters: string[] = [];

  if (typeof params.minPrice === "number" || typeof params.maxPrice === "number") {
    const min = params.minPrice ?? 0;
    const max = params.maxPrice ?? "";
    filters.push(`price:[${min}..${max}]`);
    filters.push("priceCurrency:USD");
  }

  if (params.condition) {
    filters.push(`conditionIds:{${CONDITION_MAP[params.condition]}}`);
  }

  return filters.length ? filters.join(",") : undefined;
}

function readBrand(item: EbayItemSummary): string | undefined {
  const directBrand = item.brand;
  if (typeof directBrand === "string" && directBrand.trim()) {
    return directBrand.trim();
  }

  const aspects = Array.isArray(item.localizedAspects) ? item.localizedAspects : [];
  for (const aspect of aspects) {
    if (typeof aspect?.name === "string" && aspect.name.toLowerCase() === "brand") {
      const values = Array.isArray(aspect.value) ? aspect.value : [];
      const first = values.find((value: unknown) => typeof value === "string" && value.trim());
      if (first) return first.trim();
    }
  }

  return undefined;
}

function normalizeBrand(brand: string): string {
  return brand.trim().toLowerCase().replace(/[.\-_/]/g, "").replace(/\s+/g, " ");
}

function isFastFashionBrand(brand?: string): boolean {
  if (!brand?.trim()) return false;
  return FAST_FASHION_BRANDS.has(normalizeBrand(brand));
}

function buildListingHaystack(item: Listing): string {
  return [item.title, item.brand, item.size, item.color, item.material, item.condition, ...(item.themes ?? [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function readAspectValues(item: EbayItemSummary, aspectNames: string[]): string[] {
  const lowerNames = new Set(aspectNames.map((name) => name.toLowerCase()));
  const aspects = Array.isArray(item.localizedAspects) ? item.localizedAspects : [];
  const values: string[] = [];

  for (const aspect of aspects) {
    if (typeof aspect?.name !== "string") continue;
    if (!lowerNames.has(aspect.name.toLowerCase())) continue;
    const aspectValues = Array.isArray(aspect.value) ? aspect.value : [];
    for (const value of aspectValues) {
      if (typeof value === "string" && value.trim()) values.push(value.trim());
    }
  }

  return values;
}

function firstAspectValue(item: EbayItemSummary, aspectNames: string[]): string | undefined {
  const values = readAspectValues(item, aspectNames);
  return values[0];
}

function parseSizeFromTitle(title: string): string | undefined {
  const t = title.trim();
  const norm: Record<string, string> = { small: "S", medium: "M", large: "L", xlarge: "XL", "x-large": "XL" };

  // "Size S", "Size M", "Sz XL", "Size 12", etc.
  const explicit = t.match(/\b(?:size|sz)[\s.]*([0-9]{1,2}|3XL|2XL|XXL|S\/M|M\/L|L\/XL|XS\/S|XL|XS|[SML]P?)\b/i);
  if (explicit) return norm[explicit[1].toLowerCase()] ?? explicit[1].toUpperCase();

  // "Small", "Medium", "Large" anywhere in title
  const word = t.match(/\b(Small|Medium|Large|XLarge|X-Large)\b/i);
  if (word) return norm[word[1].toLowerCase()] ?? word[1].toUpperCase();

  // Bare S/M/L/XL/XS at end of title (e.g. "...Graphic Tank S" or "...Crop Top M")
  const atEnd = t.match(/\b(3XL|2XL|XXL|S\/M|M\/L|L\/XL|XL|XS|[SML])\s*[\)]?$/i);
  if (atEnd) return atEnd[1].toUpperCase();

  return undefined;
}

function readAvailableQuantity(item: EbayItemSummary): number | undefined {
  const availabilities = Array.isArray(item.estimatedAvailabilities) ? item.estimatedAvailabilities : [];
  for (const availability of availabilities) {
    if (typeof availability !== "object" || availability === null) continue;
    const raw = (availability as { estimatedAvailableQuantity?: unknown }).estimatedAvailableQuantity;
    const quantity = Number(raw);
    if (Number.isFinite(quantity) && quantity >= 0) return quantity;
  }
  return undefined;
}

function hasMultiSizeOffer(item: EbayItemSummary, title: string): boolean {
  const sizeValues = readAspectValues(item, ["size", "size type"])
    .map((value) => value.toLowerCase())
    .filter(Boolean);
  const distinctSizes = new Set(sizeValues);
  if (distinctSizes.size > 1) return true;

  const t = title.toLowerCase();
  return (
    /\bchoose (your )?size\b/.test(t) ||
    /\bselect (your )?size\b/.test(t) ||
    /\bsize(s)? available\b/.test(t) ||
    /\bxs[-/ ]?xl\b/.test(t) ||
    /\bone size does not fit all\b/.test(t) ||
    /\bmultiple sizes\b/.test(t) ||
    /\bavailable in sizes?\b/.test(t) ||
    /\byour choice\b/.test(t) ||
    /\bs\s*\/\s*m\s*\/\s*l\b/.test(t) ||
    /\bxs\s*\/\s*s\s*\/\s*m\s*\/\s*l\b/.test(t) ||
    /\b[sml]\s*[-–]\s*[xl]{1,2}\b/.test(t) ||
    /\bxs\s*[-–]\s*[xl]{1,2}\b/.test(t)
  );
}

function isPreOwnedCondition(condition: string): boolean {
  const c = condition.toLowerCase();
  return c.includes("pre-owned") || c.includes("pre owned") || c.includes("preowned");
}

function isUsedCondition(condition: string): boolean {
  const c = condition.toLowerCase();
  return c.includes("used") || isPreOwnedCondition(c);
}

const NEW_CONDITION_IDS = new Set(["1000", "1500"]);

function isNewWithTags(condition: string, conditionId?: string): boolean {
  if (conditionId && NEW_CONDITION_IDS.has(conditionId)) return true;
  const c = condition.toLowerCase();
  return c.includes("new with tags") || c.includes("new without tags") || c === "nwt" || c.includes("(nwt)");
}

function rankVintageConfidence(item: { title: string; brand?: string; condition: string; themes?: string[] }, keyword: string) {
  const haystack = `${item.title} ${item.brand ?? ""}`.toLowerCase();
  const keywordTokens = keyword
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2);

  let score = 50;

  if (item.brand?.trim()) score += 12;
  if (isPreOwnedCondition(item.condition)) score += 18;
  else if (isUsedCondition(item.condition)) score += 10;

  for (const token of keywordTokens) {
    score += haystack.includes(token) ? 8 : -6;
  }

  const fullKeyword = keyword.trim().toLowerCase();
  if (fullKeyword && haystack.includes(fullKeyword)) score += 12;

  let positiveHits = 0;
  for (const term of VINTAGE_POSITIVE_TERMS) {
    if (haystack.includes(term)) positiveHits += 1;
  }
  score += Math.min(positiveHits, 3) * 6;

  let negativeHits = 0;
  for (const term of VINTAGE_NEGATIVE_TERMS) {
    if (haystack.includes(term)) negativeHits += 1;
  }
  score -= negativeHits * 12;

  for (const theme of item.themes ?? []) {
    const t = theme.toLowerCase();
    if (THEME_HIGH_BOOST.has(t)) { score += 15; break; }
    if (THEME_MID_BOOST.has(t)) { score += 6; break; }
  }

  return Math.max(0, Math.min(100, score));
}

function normalizeItem(item: EbayItemSummary, keyword: string): Listing {
  const priceValue = Number(item.price?.value ?? 0);
  const shippingOptions = Array.isArray(item.shippingOptions) ? item.shippingOptions : [];
  const shippingCost = shippingOptions[0]?.shippingCost?.value;
  const condition = typeof item.condition === "string" ? item.condition : "Unknown";
  const title = typeof item.title === "string" ? item.title : "";
  const brand = readBrand(item);
  const size = firstAspectValue(item, ["size", "size type"]) ?? parseSizeFromTitle(title);
  const color = firstAspectValue(item, ["color"]);
  const material = firstAspectValue(item, ["material"]);
  const availableQuantity = readAvailableQuantity(item);
  const multiSizeOffer = hasMultiSizeOffer(item, title);
  const themes = readAspectValues(item, ["theme", "style"]).map((t) => t.toLowerCase());
  const vintageConfidence = rankVintageConfidence({ title, brand, condition, themes }, keyword);

  return {
    id: typeof item.itemId === "string" ? item.itemId : "",
    title,
    price: Number.isFinite(priceValue) ? priceValue : 0,
    currency: typeof item.price?.currency === "string" ? item.price.currency : "USD",
    condition,
    conditionId: typeof item.conditionId === "string" ? item.conditionId : undefined,
    brand,
    size,
    color,
    material,
    createdAt: typeof item.itemCreationDate === "string" ? item.itemCreationDate : undefined,
    vintageConfidence,
    themes: themes.length ? themes : undefined,
    availableQuantity,
    hasMultiSizeOffer: multiSizeOffer,
    shipping: typeof shippingCost === "string" || typeof shippingCost === "number" ? `$${shippingCost} shipping` : undefined,
    image:
      typeof item.image?.imageUrl === "string"
        ? item.image.imageUrl
        : Array.isArray(item.thumbnailImages) && typeof item.thumbnailImages[0]?.imageUrl === "string"
          ? item.thumbnailImages[0].imageUrl
          : undefined,
    url: typeof item.itemWebUrl === "string" ? item.itemWebUrl : "",
  };
}

async function enrichMissingBrands(
  items: Listing[],
  token: string,
  marketplaceId: string,
): Promise<Listing[]> {
  const MAX_LOOKUPS = 24;
  const output = [...items];
  const toEnrich = output.slice(0, MAX_LOOKUPS).map((_, i) => i);

  await Promise.all(
    toEnrich.map(async (index) => {
      const item = output[index];
      try {
        const res = await fetch(`${EBAY_ITEM_URL}/${encodeURIComponent(item.id)}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            "X-EBAY-C-MARKETPLACE-ID": marketplaceId,
          },
          cache: "no-store",
        });
        if (!res.ok) return;
        const detail = await res.json();
        const brand = readBrand(detail);
        const size = firstAspectValue(detail, ["size", "size type"]) ?? parseSizeFromTitle(item.title);
        const color = firstAspectValue(detail, ["color"]);
        const material = firstAspectValue(detail, ["material"]);
        const isVariationListing = !!detail.itemGroupSummary || !!detail.itemGroupType;
        output[index] = {
          ...item,
          ...(brand?.trim() ? { brand: brand.trim() } : {}),
          ...(size ? { size } : {}),
          ...(color ? { color } : {}),
          ...(material ? { material } : {}),
          ...(isVariationListing ? { hasMultiSizeOffer: true } : {}),
        };
      } catch {
        // Best-effort enrichment only.
      }
    }),
  );

  return output;
}

function hasY2KToken(text: string): boolean {
  const t = text.toLowerCase();
  return /\by2k\b/.test(t) || /\b2000s\b/.test(t) || /\bearly\s*2000s?\b/.test(t) || /\b00s\b/.test(t);
}

function ensureVintageKeyword(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) return trimmed;
  if (/\bvintage\b/i.test(trimmed)) return trimmed;
  return `${trimmed} vintage`;
}

function ensureGenderKeyword(query: string, gender?: SearchParams["gender"]): string {
  if (!gender) return query;

  const trimmed = query.trim();
  if (!trimmed) return trimmed;

  if (gender === "men") {
    if (/\bmen('?s)?\b|\bmale\b/i.test(trimmed)) return trimmed;
    return `${trimmed} mens`;
  }

  if (/\bwomen('?s)?\b|\bfemale\b|\blad(?:y|ies)\b/i.test(trimmed)) return trimmed;
  return `${trimmed} womens`;
}

function buildQueryVariants(params: SearchParams): string[] {
  const baseKeyword = params.brand?.trim()
    ? `${params.keyword} ${params.brand.trim()}`.trim()
    : params.keyword.trim();
  const vintageBase = ensureVintageKeyword(baseKeyword);
  const base = ensureGenderKeyword(vintageBase, params.gender);

  // Only do the two-search strategy for Y2K/2000 era selections.
  if (params.era !== "y2k" && params.era !== "2000s" && params.era !== "2000") return [base];

  // If they already typed y2k/2000s, still run both variants for coverage
  const variants = new Set<string>();

  // Keep “base + y2k” and “base + 2000s” as two separate searches
  if (hasY2KToken(base)) {
    // If base already includes one token, still add the other token variant
    variants.add(base.includes("y2k") ? base : `${base} y2k`.trim());
    variants.add(base.includes("2000") || base.includes("2000s") || base.includes("00s") ? base : `${base} 2000s`.trim());
  } else {
    variants.add(`${base} y2k`.trim());
    variants.add(`${base} 2000s`.trim());
  }

  return Array.from(variants);
}

async function fetchBrowseSearch(
  token: string,
  marketplaceId: string,
  params: SearchParams,
  q: string,
  browseLimit: number,
  browseOffset: number,
): Promise<EbayItemSummary[]> {
  const query = new URLSearchParams({
    q,
    limit: String(browseLimit),
    offset: String(browseOffset),
  });

  const categoryId = params.categoryId ?? "11450";
  query.set("category_ids", categoryId);

  const aspectParts: string[] = [`categoryId:${categoryId}`];

  if (params.brand?.trim()) {
    const escapedBrand = params.brand.trim().replace(/'/g, "\\'");
    aspectParts.push(`Brand:{${escapedBrand}}`);
  }

  const eraToDecade: Partial<Record<NonNullable<SearchParams["era"]>, string>> = {
    "70s": "1970s",
    "80s": "1980s",
    "90s": "1990s",
    "y2k": "2000s",
    "2000s": "2000s",
    "2000": "2000s",
  };
  const decade = params.era ? eraToDecade[params.era] : undefined;
  if (decade) aspectParts.push(`Decade:{${decade}}`);

  if (aspectParts.length > 1) query.set("aspect_filter", aspectParts.join(","));

  const filter = buildFilter(params);
  if (filter) query.set("filter", filter);

  const res = await fetch(`${EBAY_BROWSE_URL}?${query.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-EBAY-C-MARKETPLACE-ID": marketplaceId,
    },
    cache: "no-store",
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`eBay Browse error (${q}): ${res.status} ${errorText}`);
  }

  const data = (await res.json()) as { itemSummaries?: unknown };
  return Array.isArray(data.itemSummaries) ? (data.itemSummaries as EbayItemSummary[]) : [];
}

type CategoryNode = {
  category?: { categoryId?: unknown; categoryName?: unknown };
  childCategoryTreeNodes?: CategoryNode[];
};

export type TaxonomyCategory = { id: string; name: string };

export async function getTaxonomyChildren(parentId: string): Promise<TaxonomyCategory[]> {
  const token = await getAccessToken();
  const res = await fetch(`${EBAY_TAXONOMY_URL}/get_category_subtree?category_id=${parentId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_US",
    },
    next: { revalidate: 3600 },
  });

  if (!res.ok) return [];

  const data = (await res.json()) as { categorySubtreeNode?: CategoryNode };
  const children = data.categorySubtreeNode?.childCategoryTreeNodes ?? [];
  return children
    .map((node) => ({
      id: typeof node.category?.categoryId === "string" ? node.category.categoryId : String(node.category?.categoryId ?? ""),
      name: typeof node.category?.categoryName === "string" ? node.category.categoryName : "",
    }))
    .filter((cat) => cat.id && cat.name);
}

async function runConcurrent<T>(
  tasks: (() => Promise<T>)[],
  limit: number,
): Promise<PromiseSettledResult<T>[]> {
  const results: PromiseSettledResult<T>[] = new Array(tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await tasks[i]() };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

export async function searchEbay(params: SearchParams): Promise<SearchResponse> {
  if (!params.keyword.trim()) {
    return { total: 0, offset: params.offset ?? 0, limit: params.limit ?? 24, hasMore: false, items: [] };
  }

  const marketplaceId = params.marketplaceId || process.env.EBAY_MARKETPLACE_ID || "EBAY_US";

  const requestedLimit = params.limit ?? 24;
  const browseLimit = requestedLimit;
  const baseOffset = params.offset ?? 0;
  const CANDIDATE_PAGES = 4;
  const CONCURRENCY = 4;

  // Token fetch and Claude query expansion are independent — run in parallel to save ~200–400ms.
  const [token, queryVariants] = await Promise.all([
    getAccessToken(),
    generateSearchQueries(params.keyword, { gender: params.gender })
      .catch(() => buildQueryVariants(params)),
  ]);

  const fetchTasks: (() => Promise<EbayItemSummary[]>)[] = [];
  for (const qv of queryVariants) {
    for (let page = 0; page < CANDIDATE_PAGES; page += 1) {
      const browseOffset = baseOffset + page * browseLimit;
      fetchTasks.push(() => fetchBrowseSearch(token, marketplaceId, params, qv, browseLimit, browseOffset));
    }
  }

  const fetchResults = await runConcurrent(fetchTasks, CONCURRENCY);
  const rawResultsArrays = fetchResults
    .filter((result): result is PromiseFulfilledResult<EbayItemSummary[]> => result.status === "fulfilled")
    .map((result) => result.value);

  if (!rawResultsArrays.length) {
    const firstFailure = fetchResults.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    throw new Error(firstFailure?.reason instanceof Error ? firstFailure.reason.message : "Search failed");
  }

  // Dedupe by itemId across both searches
  const mergedMap = new Map<string, EbayItemSummary>();
  for (const arr of rawResultsArrays) {
    for (const item of arr) {
      const id = item?.itemId;
      if (typeof id === "string" && id) mergedMap.set(id, item);
    }
  }
  const mergedRaw = Array.from(mergedMap.values());

  // Normalize using the base keyword (not the variant) so scoring stays consistent
  const normalizedItems: Listing[] = mergedRaw.map((item) => normalizeItem(item, params.keyword));
  const enrichedItems = await enrichMissingBrands(normalizedItems, token, marketplaceId);

  const strictness = params.strictness ?? "balanced";
  const minConfidence = strictness === "strict" ? 65 : strictness === "balanced" ? 45 : 0;
  const excludeTerms = (params.excludeTerms ?? []).map((term) => term.toLowerCase());

  const matchesText = (haystack: string, needle?: string) =>
    !needle || haystack.includes(needle.toLowerCase());

  const matchesSize = (item: { size?: string; title: string }, needle?: string) => {
    if (!needle) return true;
    const needles = needle.split(",").map(n => n.trim().toLowerCase()).filter(Boolean);
    if (!needles.length) return true;
    return needles.some(n => {
      if (/^\d+x\d+$/.test(n)) {
        return item.title.toLowerCase().includes(n) || (item.size ?? "").toLowerCase().includes(n);
      }
      const itemSize = (item.size ?? "").toLowerCase().trim();
      return itemSize === n || itemSize === n.replace("x", "extra ");
    });
  };

  const matchesEra = (haystack: string) => {
    if (!params.era) return true;
    if (params.era === "70s") return /70s|70's|1970|seventies/.test(haystack);
    if (params.era === "80s") return /80s|80's|1980|eighties/.test(haystack);
    if (params.era === "90s") return /90s|90's|1990|nineties/.test(haystack);
    if (params.era === "2000") return /\b2000\b|y2k|2000s|00s/.test(haystack);
    return /y2k|2000|00s|2000s/.test(haystack);
  };

  const matchesGender = (haystack: string) => {
    if (!params.gender) return true;
    if (params.gender === "men") return /\bmen('?s)?\b|\bmale\b/.test(haystack);
    return /\bwomen('?s)?\b|\bfemale\b|\blad(?:y|ies)\b/.test(haystack);
  };

  const sortListings = (items: Listing[]) =>
    [...items].sort((a, b) => {
      const aFastFashion = isFastFashionBrand(a.brand);
      const bFastFashion = isFastFashionBrand(b.brand);
      if (aFastFashion !== bFastFashion) return aFastFashion ? 1 : -1;

      const sortBy = params.sortBy ?? "best_match";
      if (sortBy === "price_low") return a.price - b.price || b.vintageConfidence - a.vintageConfidence;
      if (sortBy === "price_high") return b.price - a.price || b.vintageConfidence - a.vintageConfidence;
      if (sortBy === "newest") {
        const aTs = a.createdAt ? Date.parse(a.createdAt) : 0;
        const bTs = b.createdAt ? Date.parse(b.createdAt) : 0;
        return bTs - aTs || b.vintageConfidence - a.vintageConfidence;
      }
      return b.vintageConfidence - a.vintageConfidence || a.price - b.price;
    });

  type FilterStage = {
    minConfidence: number;
    requireUsed: boolean;
    enforceEra: boolean;
    enforceGender: boolean;
  };

  const TITLE_VINTAGE_SIGNALS = /\bvintage\b|\bvtg\b|\by2k\b|\b90s\b|\b80s\b|\b70s\b|\b2000s\b|\b00s\b|\bearly 2000s\b/i;

  const filterByStage = (stage: FilterStage): Listing[] =>
    enrichedItems.filter((item) => {
      if (!TITLE_VINTAGE_SIGNALS.test(item.title)) return false;

      // Block explicit garbage brand values only — missing brand is fine, scored lower by confidence
      const brandNorm = normalizeBrand(item.brand ?? "");
      if (brandNorm && BLOCKED_BRANDS.has(brandNorm)) return false;
      if (typeof item.availableQuantity === "number" && item.availableQuantity > 1) return false;
      if (item.hasMultiSizeOffer) return false;
      if (isNewWithTags(item.condition, item.conditionId)) return false;

      const haystack = buildListingHaystack(item);
      if (haystack.includes("new with tags") || /\bnwt\b/.test(haystack)) return false;
      if (!matchesText(haystack, params.brand)) return false;
      if (!matchesSize(item, params.size)) return false;
      if (!matchesText(haystack, params.color)) return false;
      if (!matchesText(haystack, params.material)) return false;
      if (excludeTerms.some((term) => haystack.includes(term))) return false;

      if (stage.enforceEra && !matchesEra(haystack)) return false;
      if (stage.enforceGender && !matchesGender(haystack)) return false;

      // Pre-owned filter: trust eBay's tag, accept at normal threshold
      // Used filter: accept any non-new condition but apply +10 confidence penalty
      if (params.condition === "preowned" && !isPreOwnedCondition(item.condition)) return false;
      const usedPenalty = params.condition === "used" && !isPreOwnedCondition(item.condition) ? 10 : 0;
      if (stage.minConfidence > 0 && item.vintageConfidence < stage.minConfidence + usedPenalty) return false;

      if (stage.requireUsed && !isUsedCondition(item.condition)) return false;

      return true;
    });

  const primaryStage: FilterStage = {
    minConfidence,
    requireUsed: strictness === "strict",
    enforceEra: true,
    enforceGender: true,
  };
  const fallbackStage: FilterStage = {
    minConfidence: strictness === "strict" ? 55 : strictness === "balanced" ? 35 : 0,
    requireUsed: false,
    enforceEra: false,
    enforceGender: false,
  };
  const backupStage: FilterStage = {
    minConfidence: 0,
    requireUsed: false,
    enforceEra: false,
    enforceGender: false,
  };

  const primaryItems = filterByStage(primaryStage);
  const filteredItems =
    primaryItems.length > 0
      ? primaryItems
      : (() => {
          const fallbackItems = filterByStage(fallbackStage);
          if (fallbackItems.length > 0) return fallbackItems;
          return filterByStage(backupStage);
        })();
  const scoredItems = sortListings(filteredItems);

  let rankedItems = scoredItems;
  if (scoredItems.length > 3) {
    try {
      const rerankInput = scoredItems.map((item) => ({
        id: item.id,
        title: item.title,
        brand: item.brand,
        price: item.price,
        condition: item.condition,
        themes: item.themes,
        vintageConfidence: item.vintageConfidence,
      }));
      const rankedIds = await reRankListings(rerankInput, params.keyword);
      const idIndex = new Map(rankedIds.map((id, i) => [id, i]));
      rankedItems = [...scoredItems].sort((a, b) => {
        const ai = idIndex.get(a.id) ?? scoredItems.length;
        const bi = idIndex.get(b.id) ?? scoredItems.length;
        return ai - bi;
      });
    } catch {
      // Fall back to score-based order
    }
  }

  return {
    total: rankedItems.length,
    offset: 0,
    limit: rankedItems.length,
    hasMore: false,
    items: rankedItems,
  };
}
