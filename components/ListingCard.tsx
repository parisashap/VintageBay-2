"use client";

import { Listing } from "@/types/listing";

const VINTAGE_SIGNALS = [
  "vintage", "vtg", "y2k", "90s", "80s", "70s", "2000s", "00s",
  "grunge", "distressed", "faded", "boho", "fairycore", "preppy",
  "mcbling", "retro", "babydoll", "floral", "lace", "hippie",
];

const THEME_LABEL: Record<string, string> = {
  y2k: "Y2K", "90s": "90s", grunge: "Grunge", mcbling: "McBling",
  vintage: "Vintage", retro: "Retro", fairy: "Fairy", gothic: "Gothic",
  rock: "Rock", city: "City", classic: "Classic",
};

function getSignalTags(item: Listing): { label: string; kind: "theme" | "signal" | "condition" }[] {
  const tags: { label: string; kind: "theme" | "signal" | "condition" }[] = [];

  for (const theme of item.themes ?? []) {
    const label = THEME_LABEL[theme.toLowerCase()] ?? theme;
    tags.push({ label, kind: "theme" });
  }

  const titleLower = item.title.toLowerCase();
  for (const signal of VINTAGE_SIGNALS) {
    if (titleLower.includes(signal) && !tags.some((t) => t.label.toLowerCase() === signal)) {
      tags.push({ label: signal === "vtg" ? "vtg" : signal.toUpperCase(), kind: "signal" });
      if (tags.length >= 5) break;
    }
  }

  const condLower = item.condition.toLowerCase();
  if (condLower.includes("pre-owned") || condLower.includes("pre owned")) {
    tags.push({ label: "Pre-owned", kind: "condition" });
  }

  return tags.slice(0, 5);
}


export default function ListingCard({ item }: { item: Listing }) {
  const tags = getSignalTags(item);

  return (
    <article className="group flex flex-col gap-2">
      <a href={item.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-stone-100">
        <div className="aspect-[4/5] overflow-hidden">
          {item.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.image}
              alt={item.title}
              className="h-full w-full object-cover transition group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-stone-400">No image</div>
          )}
        </div>
      </a>

      <div className="flex flex-col gap-1.5 px-0.5">
        <a href={item.url} target="_blank" rel="noreferrer">
          <h3 className="line-clamp-2 text-sm text-stone-900 leading-snug hover:underline">
            {item.title}
          </h3>
        </a>

        <div className="text-sm font-bold text-stone-900">${item.price.toFixed(2)}</div>

        {item.shipping && <div className="text-xs text-stone-400">{item.shipping}</div>}

        {item.size && <div className="text-xs text-stone-500">Size {item.size}</div>}

        {tags.length > 0 && (
          <p className="text-[11px] text-stone-400 leading-snug">
            {tags.map((t) => t.label).join(" · ")}
          </p>
        )}

        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          className="mt-1 text-xs font-medium text-stone-400 hover:text-stone-700 hover:underline"
        >
          View on eBay →
        </a>
      </div>
    </article>
  );
}
