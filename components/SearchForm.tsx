import { useEffect, useState } from "react";

type TaxonomyCategory = { id: string; name: string };

export type SearchFormValues = {
  keyword: string;
  maxPrice: string;
  condition: "" | "preowned" | "used" | "new";
  size: string;
  sortBy: "best_match" | "price_low" | "price_high" | "newest";
  categoryId: string;
  excludeTerms: string;
  section: "" | "women" | "men" | "kids";
};

type SearchFormProps = {
  values: SearchFormValues;
  onChange: (values: SearchFormValues) => void;
  onSubmit: () => void;
  loading: boolean;
};

const inputClass = "w-full bg-transparent py-1.5 text-sm text-stone-900 placeholder-stone-300 border-b border-stone-200 focus:border-stone-500 focus:outline-none";
const selectClass = "w-full bg-transparent py-1.5 text-sm text-stone-900 border-b border-stone-200 focus:border-stone-500 focus:outline-none";
const labelClass = "block text-[11px] font-semibold uppercase tracking-widest text-stone-400 mb-1";

const TOP_SIZES = ["XS", "S", "M", "L", "XL", "XXL"];

export default function SearchForm({ values, onChange, onSubmit, loading }: SearchFormProps) {
  const [topCategories, setTopCategories] = useState<TaxonomyCategory[]>([]);
  const [subCategories, setSubCategories] = useState<TaxonomyCategory[]>([]);
  const [selectedTopId, setSelectedTopId] = useState("");
  const [sizeType, setSizeType] = useState<"" | "tops" | "bottoms">("");
  const [waist, setWaist] = useState("");
  const [inseam, setInseam] = useState("");

  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "";
  const taxonomyPath = (parentId: string) =>
    apiBase ? `${apiBase}/taxonomy?parentId=${parentId}` : `/api/taxonomy?parentId=${parentId}`;

  useEffect(() => {
    fetch(taxonomyPath("11450"))
      .then((r) => r.json())
      .then((data: TaxonomyCategory[]) => setTopCategories(data))
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedTopId) { setSubCategories([]); return; }
    fetch(taxonomyPath(selectedTopId))
      .then((r) => r.json())
      .then((data: TaxonomyCategory[]) => setSubCategories(data))
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTopId]);

  const handleTopCategory = (id: string) => {
    setSelectedTopId(id);
    setSubCategories([]);
    onChange({ ...values, categoryId: id });
  };

  const handleSubCategory = (id: string) => {
    onChange({ ...values, categoryId: id || selectedTopId });
  };

  const SECTIONS: { label: string; value: SearchFormValues["section"] }[] = [
    { label: "All", value: "" },
    { label: "Women", value: "women" },
    { label: "Men", value: "men" },
    { label: "Kids", value: "kids" },
  ];

  return (
    <form className="flex flex-col" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <p className="text-[11px] font-bold uppercase tracking-widest text-stone-400 mb-4">Filters</p>

      <div className="pb-3">
        <label className={labelClass}>Section</label>
        <div className="flex flex-col gap-1 mt-1">
          {SECTIONS.map(({ label, value }) => (
            <button
              key={label}
              type="button"
              onClick={() => onChange({ ...values, section: value, categoryId: "" })}
              className={`text-left py-1 text-sm font-medium transition ${values.section === value ? "text-stone-900 font-semibold" : "text-stone-400 hover:text-stone-700"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <hr className="border-stone-100" />

      {topCategories.length > 0 && !values.section && (
        <>
          <div className="py-3">
            <label className={labelClass}>Category</label>
            <select className={selectClass} value={selectedTopId} onChange={(e) => handleTopCategory(e.target.value)}>
              <option value="">All Clothing</option>
              {topCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>
            {subCategories.length > 0 && (
              <select className={`${selectClass} mt-2`} value={values.categoryId === selectedTopId ? "" : values.categoryId} onChange={(e) => handleSubCategory(e.target.value)}>
                <option value="">All in category</option>
                {subCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            )}
          </div>
          <hr className="border-stone-100" />
        </>
      )}

      <div className="py-3">
        <label className={labelClass}>Max price</label>
        <input
          type="number"
          min="0"
          step="1"
          className={inputClass}
          placeholder="e.g. 120"
          value={values.maxPrice}
          onChange={(e) => onChange({ ...values, maxPrice: e.target.value })}
        />
      </div>
      <hr className="border-stone-100" />

      <div className="py-3">
        <label className={labelClass}>Condition</label>
        <select className={selectClass} value={values.condition} onChange={(e) => onChange({ ...values, condition: e.target.value as SearchFormValues["condition"] })}>
          <option value="">Any</option>
          <option value="preowned">Pre-owned</option>
          <option value="used">Used</option>
          <option value="new">New</option>
        </select>
      </div>
      <hr className="border-stone-100" />

      <div className="py-3">
        <label className={labelClass}>Size</label>
        <div className="flex gap-1 mb-2">
          {(["", "tops", "bottoms"] as const).map((t) => (
            <button
              key={t || "any"}
              type="button"
              onClick={() => {
                setSizeType(t);
                setWaist("");
                setInseam("");
                onChange({ ...values, size: "" });
              }}
              className={`flex-1 rounded py-1 text-[11px] font-medium border transition ${sizeType === t ? "bg-stone-900 text-white border-stone-900" : "text-stone-500 border-stone-200 hover:border-stone-400"}`}
            >
              {t === "" ? "Any" : t === "tops" ? "Tops" : "Bottoms"}
            </button>
          ))}
        </div>

        {sizeType === "tops" && (
          <div className="flex flex-wrap gap-1">
            {TOP_SIZES.map((s) => {
              const selected = values.size.split(",").map(v => v.trim()).filter(Boolean);
              const isActive = selected.includes(s);
              return (
              <button
                key={s}
                type="button"
                onClick={() => {
                  const next = isActive ? selected.filter(v => v !== s) : [...selected, s];
                  onChange({ ...values, size: next.join(",") });
                }}
                className={`rounded px-2 py-1 text-xs font-medium border transition ${isActive ? "bg-stone-900 text-white border-stone-900" : "text-stone-600 border-stone-200 hover:border-stone-400"}`}
              >
                {s}
              </button>
              );
            })}
          </div>
        )}

        {sizeType === "bottoms" && (
          <div className="flex items-center gap-1">
            <input
              type="number"
              min="20"
              max="50"
              className={`${inputClass} w-full`}
              placeholder="W"
              value={waist}
              onChange={(e) => {
                setWaist(e.target.value);
                const combined = e.target.value && inseam ? `${e.target.value}x${inseam}` : "";
                onChange({ ...values, size: combined });
              }}
            />
            <span className="text-stone-400 text-sm">×</span>
            <input
              type="number"
              min="20"
              max="40"
              className={`${inputClass} w-full`}
              placeholder="L"
              value={inseam}
              onChange={(e) => {
                setInseam(e.target.value);
                const combined = waist && e.target.value ? `${waist}x${e.target.value}` : "";
                onChange({ ...values, size: combined });
              }}
            />
          </div>
        )}
      </div>
      <hr className="border-stone-100" />

      <div className="py-3">
        <label className={labelClass}>Sort</label>
        <select className={selectClass} value={values.sortBy} onChange={(e) => onChange({ ...values, sortBy: e.target.value as SearchFormValues["sortBy"] })}>
          <option value="best_match">Best match</option>
          <option value="price_low">Price: low to high</option>
          <option value="price_high">Price: high to low</option>
          <option value="newest">Newest first</option>
        </select>
      </div>

      <hr className="border-stone-100" />

      <div className="py-3">
        <label className={labelClass}>Exclude words</label>
        <input
          className={inputClass}
          placeholder="e.g. patched, faded"
          value={values.excludeTerms}
          onChange={(e) => onChange({ ...values, excludeTerms: e.target.value })}
        />
        <p className="mt-1 text-[10px] text-stone-300">comma-separated</p>
      </div>

      <div className="pt-2">
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-lg bg-stone-900 py-2 text-sm font-semibold text-white transition hover:bg-stone-700 disabled:opacity-50"
        >
          Apply Filters
        </button>
      </div>
    </form>
  );
}
