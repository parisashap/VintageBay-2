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


const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";
const TRACK_PATH = API_BASE ? `${API_BASE}/track` : null;

function trackClick(itemId: string, keyword: string) {
  if (!TRACK_PATH) return;
  fetch(`${TRACK_PATH}?itemId=${encodeURIComponent(itemId)}&keyword=${encodeURIComponent(keyword)}`, { keepalive: true }).catch(() => {});
}

export default function ListingCard({ item, keyword }: { item: Listing; keyword: string }) {
  const tags = getSignalTags(item);

  return (
    <article className="group flex flex-col gap-2">
      <a href={item.url} target="_blank" rel="noreferrer" onClick={() => trackClick(item.id, keyword)} className="block overflow-hidden rounded-lg bg-stone-100">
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

        <div className="flex items-center gap-2 flex-wrap">
          <div className="text-sm font-bold text-stone-900">
            ${(item.price + (item.shippingCost ?? 0)).toFixed(2)}
          </div>
          {item.isAuction && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
              Auction
            </span>
          )}
        </div>

        {item.shippingCost != null && (
          <div className="text-xs text-stone-400">
            ${item.price.toFixed(2)} + ${item.shippingCost.toFixed(2)} shipping
          </div>
        )}
        {item.shippingCost == null && item.shipping && (
          <div className="text-xs text-stone-400">{item.shipping}</div>
        )}

        {item.size && <div className="text-xs text-stone-500">Size {item.size}</div>}

        {tags.length > 0 && (
          <p className="text-[11px] text-stone-400 leading-snug">
            {tags.map((t) => t.label).join(" · ")}
          </p>
        )}

        <div className="text-xs text-stone-500">Authentic Score: {item.vintageConfidence}%</div>
      </div>
    </article>
  );
}
