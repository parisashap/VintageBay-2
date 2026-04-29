"use client";

import { Listing } from "@/types/listing";
import ListingCard from "@/components/ListingCard";

export default function ListingGrid({ items, keyword }: { items: Listing[]; keyword: string }) {
  return (
    <div className="grid gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {items.map((item) => (
        <ListingCard key={item.id} item={item} keyword={keyword} />
      ))}
    </div>
  );
}
