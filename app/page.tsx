"use client";

import { useState, useEffect, useRef } from "react";
import ListingGrid from "@/components/ListingGrid";
import SearchForm, { SearchFormValues } from "@/components/SearchForm";
import { Listing } from "@/types/listing";

const PAGE_SIZE = 24;
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";
const SEARCH_PATH = API_BASE ? "/search" : "/api/search";

const SECTION_CATEGORY: Record<string, string> = {
  women: "15724",
  men: "1059",
  kids: "171146",
};

const defaultValues: SearchFormValues = {
  keyword: "",
  maxPrice: "",
  condition: "preowned",
  size: "",
  sortBy: "best_match",
  categoryId: "",
  excludeTerms: "",
  section: "",
};

function SkeletonGrid() {
  return (
    <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i} className="flex flex-col gap-2 animate-pulse">
          <div className="aspect-[4/5] rounded-lg bg-stone-200" />
          <div className="flex flex-col gap-1.5 px-0.5">
            <div className="h-3 rounded bg-stone-200 w-full" />
            <div className="h-3 rounded bg-stone-200 w-2/3" />
            <div className="h-4 rounded bg-stone-200 w-1/3 mt-1" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function HomePage() {
  const [values, setValues] = useState<SearchFormValues>(defaultValues);
  const [allItems, setAllItems] = useState<Listing[]>([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const pageItems = allItems.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.ceil(allItems.length / PAGE_SIZE);
  const hasNext = page < totalPages - 1;
  const hasPrev = page > 0;

  const didPageChange = useRef(false);

  useEffect(() => {
    if (didPageChange.current) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      didPageChange.current = false;
    }
  }, [page]);

  const goToPage = (next: number) => {
    didPageChange.current = true;
    setPage(next);
  };

  const buildQuery = (v: SearchFormValues) => {
    const params = new URLSearchParams({ keyword: v.keyword });
    if (v.maxPrice) params.set("maxPrice", v.maxPrice);
    if (v.condition) params.set("condition", v.condition);
    if (v.size.trim()) params.set("size", v.size.trim());
    const categoryId = v.section ? SECTION_CATEGORY[v.section] : v.categoryId;
    if (categoryId) params.set("categoryId", categoryId);
    if (v.excludeTerms.trim()) params.set("excludeTerms", v.excludeTerms.trim());
    if (v.section === "men") params.set("gender", "men");
    if (v.section === "women") params.set("gender", "women");
    params.set("sortBy", v.sortBy);
    return params.toString();
  };

  const runSearch = async (v: SearchFormValues) => {
    setLoading(true);
    setError(null);
    setPage(0);
    setAllItems([]);
    try {
      const res = await fetch(`${API_BASE}${SEARCH_PATH}?${buildQuery(v)}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string }).error || "Search failed");
      }
      const data = await res.json() as { items: Listing[]; total: number };
      setAllItems(data.items);
      setHasSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  const onSubmit = () => runSearch(values);

  // Warm the Lambda on page load so the user's first search avoids a cold start
  useEffect(() => {
    fetch(`${API_BASE}${SEARCH_PATH}?warmup=true`).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-[#FDF6F0]">

      {/* Top bar */}
      <header className="border-b border-pink-100 bg-[#FDF6F0] px-6 py-4">
        <div className="mx-auto max-w-screen-xl">
          <form className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
            <span className="text-2xl font-bold tracking-tight whitespace-nowrap">VintagEbay</span>
            <div className="flex flex-1 gap-2">
              <input
                className="flex-1 rounded-full border border-stone-300 px-5 py-2.5 text-sm focus:border-stone-400 focus:outline-none focus:ring-0"
                placeholder="Search for vintage clothing..."
                value={values.keyword}
                onChange={(e) => setValues({ ...values, keyword: e.target.value })}
              />
              <button
                type="submit"
                disabled={loading}
                className="rounded-full bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-700 disabled:opacity-50"
              >
                Search
              </button>
            </div>
          </form>
        </div>
      </header>

      {/* Body */}
      <div className="mx-auto max-w-screen-xl flex flex-col md:flex-row gap-6 pl-2 pr-6 py-6">

        {/* Filters sidebar */}
        <aside className="w-full md:w-44 md:shrink-0 md:sticky md:top-4 md:self-start">
          <button
            type="button"
            className="flex w-full items-center justify-between py-2 text-sm font-semibold text-stone-700 md:hidden"
            onClick={() => setFiltersOpen((o) => !o)}
          >
            <span>Filters</span>
            <span className="text-stone-400">{filtersOpen ? "▲" : "▼"}</span>
          </button>
          <div className={filtersOpen ? "block" : "hidden md:block"}>
            <SearchForm values={values} onChange={setValues} onSubmit={onSubmit} loading={loading} />
          </div>
        </aside>

        {/* Results */}
        <section className="flex-1 min-w-0 space-y-4">
          {hasSearched && !loading && allItems.length > 0 && (
            <div className="text-sm text-stone-500">
              {allItems.length} curated vintage picks
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          {!hasSearched && !loading && (
            <div className="py-20 text-center space-y-2">
              <p className="text-sm text-stone-400">Search for something vintage to get started.</p>
              <p className="text-xs text-stone-300">Try "vintage levi jeans", "y2k baby tee", or "90s windbreaker"</p>
            </div>
          )}

          {loading && <SkeletonGrid />}

          {!loading && hasSearched && pageItems.length > 0 && (
            <ListingGrid items={pageItems} keyword={values.keyword} />
          )}

          {hasSearched && !loading && allItems.length === 0 && !error && (
            <div className="py-20 text-center text-sm text-stone-400">
              No listings found. Try widening your search.
            </div>
          )}

          {allItems.length > PAGE_SIZE && !loading && (
            <div className="flex items-center justify-between pt-4">
              <div className="text-xs text-stone-400">
                Page {page + 1} of {totalPages} · {pageItems.length} listings
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => goToPage(page - 1)}
                  disabled={!hasPrev}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  onClick={() => goToPage(page + 1)}
                  disabled={!hasNext}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
