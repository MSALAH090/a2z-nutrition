import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  X,
  SlidersHorizontal,
  Zap,
  Crown,
  Sparkles,
  ArrowUpDown,
  GalleryVerticalEnd,
} from "lucide-react";
import { useSearchParams } from "wouter";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartSheet } from "@/components/CartSheet";
import { ProductCard } from "@/components/ProductCard";
import { CategoryBasaltWall } from "@/components/CategoryBasaltWall";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { usePageSeo } from "@/lib/seo";

const DEFAULT_BRANDS = [
  "Optimum Nutrition",
  "MuscleTech",
  "NOW Foods",
  "California Gold Nutrition",
  "Rule 1",
  "Scivation",
];
const DEFAULT_CATEGORIES = [
  "بروتين",
  "ماس جينر",
  "كرياتين",
  "بري وورك أوت وسيترولين",
  "أحماض أمينية واستشفاء",
  "حوارق دهون وطاقة",
  "فيتامينات",
  "صحة وعافية",
  "إكسسوارات الجيم",
];

const priceRanges = [
  { label: "أقل من 1,000 ج.م", min: 0, max: 1000 },
  { label: "1,000 - 2,000 ج.م", min: 1000, max: 2000 },
  { label: "2,000 - 3,000 ج.م", min: 2000, max: 3000 },
  { label: "أكثر من 3,000 ج.م", min: 3000, max: 999999 },
];

type SortOption = "newest" | "price-asc" | "price-desc" | "rating";

const SORT_LABELS: Record<SortOption, string> = {
  rating: "الأعلى تقييماً",
  newest: "الأحدث وصولاً",
  "price-asc": "السعر: من الأقل للأعلى",
  "price-desc": "السعر: من الأعلى للأقل",
};

type FilterPanelProps = {
  sort: SortOption;
  setSort: (v: SortOption) => void;
  brands: string[];
  selectedBrands: string[];
  toggleBrand: (b: string) => void;
  categories: string[];
  selectedCategories: string[];
  toggleCategory: (c: string) => void;
  selectedPriceRange: { min: number; max: number } | null;
  setSelectedPriceRange: (r: { min: number; max: number } | null) => void;
  activeFiltersCount: number;
  resetFilters: () => void;
};

function FilterPanel({
  sort,
  setSort,
  brands,
  selectedBrands,
  toggleBrand,
  categories,
  selectedCategories,
  toggleCategory,
  selectedPriceRange,
  setSelectedPriceRange,
  activeFiltersCount,
  resetFilters,
}: FilterPanelProps) {
  return (
    <div className="space-y-6">
      {/* Sort */}
      <div>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-primary">ترتيب حسب</h3>
        <div className="space-y-2">
          {(["rating", "newest", "price-asc", "price-desc"] as SortOption[]).map((opt) => (
            <label
              key={opt}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-primary/5"
            >
              <input
                type="radio"
                name="sort-panel"
                value={opt}
                checked={sort === opt}
                onChange={() => setSort(opt)}
                className="accent-primary"
              />
              <span className={sort === opt ? "font-bold text-primary" : "text-muted-foreground"}>
                {SORT_LABELS[opt]}
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Category */}
      <div className="border-t border-primary/10 pt-5">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-primary">التصنيف</h3>
        <div className="space-y-1.5">
          {categories.map((category) => (
            <label
              key={category}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-primary/5"
            >
              <input
                type="checkbox"
                checked={selectedCategories.includes(category)}
                onChange={() => toggleCategory(category)}
                className="accent-primary"
              />
              <span className={selectedCategories.includes(category) ? "font-bold text-foreground" : "text-muted-foreground"}>
                {category}
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Brand */}
      <div className="border-t border-primary/10 pt-5">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-primary">الماركة</h3>
        <div className="space-y-1.5">
          {brands.map((brand) => (
            <label
              key={brand}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-primary/5"
            >
              <input
                type="checkbox"
                checked={selectedBrands.includes(brand)}
                onChange={() => toggleBrand(brand)}
                className="accent-primary"
              />
              <span className={selectedBrands.includes(brand) ? "font-bold text-foreground" : "text-muted-foreground"}>
                {brand}
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Price */}
      <div className="border-t border-primary/10 pt-5">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-primary">نطاق السعر</h3>
        <div className="space-y-1.5">
          {priceRanges.map((range) => {
            const active =
              selectedPriceRange?.min === range.min && selectedPriceRange?.max === range.max;
            return (
              <label
                key={range.label}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-primary/5"
              >
                <input
                  type="radio"
                  name="price-panel"
                  checked={active}
                  onChange={() => setSelectedPriceRange(range)}
                  className="accent-primary"
                />
                <span className={active ? "font-bold text-primary" : "text-muted-foreground"}>
                  {range.label}
                </span>
              </label>
            );
          })}
          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-primary/5">
            <input
              type="radio"
              name="price-panel"
              checked={selectedPriceRange === null}
              onChange={() => setSelectedPriceRange(null)}
              className="accent-primary"
            />
            <span className={!selectedPriceRange ? "font-bold text-primary" : "text-muted-foreground"}>
              كل الأسعار
            </span>
          </label>
        </div>
      </div>

      {activeFiltersCount > 0 && (
        <Button
          variant="outline"
          onClick={resetFilters}
          className="w-full rounded-xl border-primary/30 text-primary hover:bg-primary/10"
        >
          <X className="ml-1 size-4" />
          إعادة تعيين الفلاتر
        </Button>
      )}
    </div>
  );
}

export default function Store() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get("search") || "");
  const [selectedBrands, setSelectedBrands] = useState<string[]>(() =>
    searchParams.get("brands") ? searchParams.get("brands")!.split(",").filter(Boolean) : []
  );
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() =>
    searchParams.get("category") ? searchParams.get("category")!.split(",").filter(Boolean) : []
  );
  const [selectedPriceRange, setSelectedPriceRange] = useState<{ min: number; max: number } | null>(() => {
    const min = searchParams.get("minPrice");
    const max = searchParams.get("maxPrice");
    if (min !== null && max !== null && !isNaN(Number(min)) && !isNaN(Number(max))) {
      return { min: Number(min), max: Number(max) };
    }
    return null;
  });
  const [sort, setSort] = useState<SortOption>(
    () => (searchParams.get("sort") as SortOption) || "rating"
  );
  const [onlyDeals, setOnlyDeals] = useState(false);
  const [onlyBestSellers, setOnlyBestSellers] = useState(
    () => searchParams.get("bestSellers") === "1"
  );
  const [viewMode, setViewMode] = useState<"wall" | "grid">(() => {
    const explicit = searchParams.get("view");
    if (explicit === "grid") return "grid";
    if (explicit === "wall") return "wall";
    // Automatically open in Cinematic Basalt Wall whenever a category is entered!
    return searchParams.get("category") ? "wall" : "grid";
  });
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const activeCategoryTitle =
    selectedCategories.length === 1 ? selectedCategories[0] : "المتجر الكامل";
  usePageSeo({
    title: `${activeCategoryTitle} — A2Z`,
    description:
      "تصفح جميع المكملات الغذائية الأصلية وإكسسوارات الجيم في مصر مع شحن سريع لجميع المحافظات.",
  });

  const spString = searchParams.toString();
  useEffect(() => {
    const sp = new URLSearchParams(spString);
    const urlSort = (sp.get("sort") as SortOption) || "rating";
    const urlBrands = sp.get("brands") ? sp.get("brands")!.split(",").filter(Boolean) : [];
    const urlCategories = sp.get("category") ? sp.get("category")!.split(",").filter(Boolean) : [];
    const urlSearch = sp.get("search") || "";
    const urlBestSellers = sp.get("bestSellers") === "1";
    const urlView = sp.get("view");
    const min = sp.get("minPrice");
    const max = sp.get("maxPrice");

    setSort((prev) => (prev !== urlSort ? urlSort : prev));
    setSelectedBrands((prev) => (prev.join(",") !== urlBrands.join(",") ? urlBrands : prev));
    setSelectedCategories((prev) => (prev.join(",") !== urlCategories.join(",") ? urlCategories : prev));
    setSearch((prev) => (prev !== urlSearch ? urlSearch : prev));
    setOnlyBestSellers((prev) => (prev !== urlBestSellers ? urlBestSellers : prev));
    if (urlView === "grid" || urlView === "wall") {
      setViewMode(urlView);
    } else if (urlCategories.length > 0) {
      setViewMode("wall");
    }
    if (min !== null && max !== null && !isNaN(Number(min)) && !isNaN(Number(max))) {
      setSelectedPriceRange((prev) =>
        prev?.min === Number(min) && prev?.max === Number(max)
          ? prev
          : { min: Number(min), max: Number(max) }
      );
    } else {
      setSelectedPriceRange((prev) => (prev !== null ? null : prev));
    }
  }, [spString]);

  const syncUrl = (next: {
    search?: string;
    brands?: string[];
    categories?: string[];
    priceRange?: { min: number; max: number } | null;
    sort?: SortOption;
    bestSellers?: boolean;
    view?: "wall" | "grid";
    replace?: boolean;
  }) => {
    const params = new URLSearchParams();
    const s = next.search !== undefined ? next.search : search;
    const b = next.brands !== undefined ? next.brands : selectedBrands;
    const c = next.categories !== undefined ? next.categories : selectedCategories;
    const p = next.priceRange !== undefined ? next.priceRange : selectedPriceRange;
    const o = next.sort !== undefined ? next.sort : sort;
    const bs = next.bestSellers !== undefined ? next.bestSellers : onlyBestSellers;
    const v = next.view !== undefined ? next.view : viewMode;

    if (s) params.set("search", s);
    if (b.length > 0) params.set("brands", b.join(","));
    if (c.length > 0) params.set("category", c.join(","));
    if (p) {
      params.set("minPrice", String(p.min));
      params.set("maxPrice", String(p.max));
    }
    if (o && o !== "rating") params.set("sort", o);
    if (bs) params.set("bestSellers", "1");
    if (v === "grid" && c.length > 0) params.set("view", "grid");
    if (v === "wall" && c.length === 0) params.set("view", "wall");
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    if (next.replace && typeof window !== "undefined") {
      window.history.replaceState(null, "", nextUrl);
    } else {
      setSearchParams(qs ? `?${qs}` : "");
    }
  };

  const { data: allProducts = [], isLoading } = trpc.products.all.useQuery(undefined, {
    refetchOnWindowFocus: true,
    staleTime: 60_000,
  });

  const brands = useMemo(() => {
    const set = new Set(DEFAULT_BRANDS);
    allProducts.forEach((p) => p.brand && set.add(p.brand));
    return Array.from(set);
  }, [allProducts]);

  const categories = useMemo(() => {
    const set = new Set(DEFAULT_CATEGORIES);
    allProducts.forEach((p) => p.category && set.add(p.category));
    return Array.from(set);
  }, [allProducts]);

  const products = useMemo(() => {
    let list = allProducts;
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          (p.colorway ? p.colorway.toLowerCase().includes(q) : false)
      );
    }
    if (selectedBrands.length > 0) {
      const brandSet = new Set(selectedBrands);
      list = list.filter((p) => brandSet.has(p.brand));
    }
    if (selectedCategories.length > 0) {
      const catSet = new Set(selectedCategories);
      const includeMass = catSet.has("ماس جينر");
      list = list.filter(
        (p) =>
          catSet.has(p.category) ||
          (includeMass && /mass\s*gainer|serious\s*mass|ماس\s*جينر|زيادة\s*وزن/i.test(`${p.name} ${p.colorway || ""}`))
      );
    }
    if (selectedPriceRange) {
      const { min, max } = selectedPriceRange;
      list = list.filter((p) => p.price >= min && p.price <= max);
    }
    if (onlyDeals) {
      list = list.filter((p) => p.compareAtPrice && p.compareAtPrice > p.price);
    }
    if (onlyBestSellers) {
      list = list.filter((p) => p.isBestSeller === 1);
    }

    const sorted = [...list];
    switch (sort) {
      case "newest":
        sorted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
      case "price-asc":
        sorted.sort((a, b) => a.price - b.price);
        break;
      case "price-desc":
        sorted.sort((a, b) => b.price - a.price);
        break;
      case "rating":
        sorted.sort((a, b) => b.rating - a.rating);
        break;
    }
    return sorted;
  }, [allProducts, search, selectedBrands, selectedCategories, selectedPriceRange, onlyDeals, onlyBestSellers, sort]);

  const handleSearchChange = (v: string) => {
    setSearch(v);
    syncUrl({ search: v, replace: true });
  };

  const handleSortChange = (v: SortOption) => {
    setSort(v);
    syncUrl({ sort: v });
  };

  const cycleSort = () => {
    const order: SortOption[] = ["rating", "newest", "price-asc", "price-desc"];
    const next = order[(order.indexOf(sort) + 1) % order.length];
    handleSortChange(next);
  };

  const selectSingleCategoryPill = (cat: string | null) => {
    const next = cat ? [cat] : [];
    setSelectedCategories(next);
    syncUrl({ categories: next, view: viewMode });
  };

  const handleViewModeChange = (nextView: "wall" | "grid") => {
    setViewMode(nextView);
    syncUrl({ view: nextView });
  };

  const toggleBrand = (brand: string) => {
    const next = selectedBrands.includes(brand)
      ? selectedBrands.filter((b) => b !== brand)
      : [...selectedBrands, brand];
    setSelectedBrands(next);
    syncUrl({ brands: next });
  };

  const toggleCategory = (category: string) => {
    const next = selectedCategories.includes(category)
      ? selectedCategories.filter((c) => c !== category)
      : [...selectedCategories, category];
    setSelectedCategories(next);
    syncUrl({ categories: next });
  };

  const handlePriceRangeChange = (range: { min: number; max: number } | null) => {
    setSelectedPriceRange(range);
    syncUrl({ priceRange: range });
  };

  const resetFilters = () => {
    setSearch("");
    setSelectedBrands([]);
    setSelectedCategories([]);
    setSelectedPriceRange(null);
    setOnlyDeals(false);
    setOnlyBestSellers(false);
    setSort("rating");
    setSearchParams("");
  };

  const activeFiltersCount = [
    search.trim() ? 1 : 0,
    selectedBrands.length > 0 ? 1 : 0,
    selectedCategories.length > 0 ? 1 : 0,
    selectedPriceRange ? 1 : 0,
    onlyDeals ? 1 : 0,
    onlyBestSellers ? 1 : 0,
  ].reduce((a, b) => a + b, 0);

  const filterPanelProps: FilterPanelProps = {
    sort,
    setSort: handleSortChange,
    brands,
    selectedBrands,
    toggleBrand,
    categories,
    selectedCategories,
    toggleCategory,
    selectedPriceRange,
    setSelectedPriceRange: handlePriceRangeChange,
    activeFiltersCount,
    resetFilters,
  };

  const isWallMode = viewMode === "wall";

  return (
    <div className={cn("min-h-dvh", isWallMode ? "bg-[#050608]" : "bg-background")}>
      {!isWallMode && <SiteHeader />}
      <CartSheet />

      {isWallMode ? (
        <CategoryBasaltWall
          products={products}
          isLoading={isLoading}
          categories={categories}
          selectedCategories={selectedCategories}
          onSelectCategory={selectSingleCategoryPill}
          onSwitchToGrid={() => handleViewModeChange("grid")}
          onOpenFilters={() => setMobileFiltersOpen(true)}
          isFilterOpen={mobileFiltersOpen}
          activeFiltersCount={activeFiltersCount}
          totalCatalogCount={allProducts.length}
          onResetFilters={resetFilters}
        />
      ) : (
        <main className="pt-[calc(4.25rem+env(safe-area-inset-top,0px))] md:pt-[calc(5rem+env(safe-area-inset-top,0px))] pb-10">
          <div className="mx-auto max-w-7xl px-4 md:px-8 space-y-5">
            {/* 1. Luxury Search Bar + Basalt Gallery Toggle + Gold Filter Trigger */}
              <div className="flex items-center gap-2.5 pt-4 md:pt-5">
                <div className="luxury-card flex h-12 flex-1 items-center gap-2.5 rounded-xl px-3.5 focus-within:border-primary/60">
                  <Search className="size-5 shrink-0 text-primary" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder="ابحث عن مكمل، نكهة، ماركة، أو هدف..."
                    className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/75 focus:outline-none"
                  />
                  {search && (
                    <button
                      type="button"
                      aria-label="مسح البحث"
                      onClick={() => handleSearchChange("")}
                      className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-primary/10 hover:text-primary"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleViewModeChange("wall")}
                  aria-label="تبديل إلى معرض التجاويف السينمائي"
                  className="luxury-card inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold text-primary transition-colors hover:border-primary/60"
                >
                  <GalleryVerticalEnd className="size-4" />
                  <span className="hidden sm:inline">معرض سينمائي</span>
                </button>

                <button
                  type="button"
                  aria-label="تصفية النتائج"
                  onClick={() => setMobileFiltersOpen(true)}
                  className="btn-luxury-gold relative flex size-12 shrink-0 items-center justify-center rounded-xl lg:hidden"
                >
                  <SlidersHorizontal className="size-5" />
                  {activeFiltersCount > 0 && (
                    <span className="absolute -left-1 -top-1 flex size-5 items-center justify-center rounded-full bg-background text-[10px] font-extrabold text-primary border border-primary/50">
                      {activeFiltersCount}
                    </span>
                  )}
                </button>
              </div>

              {/* 2. Horizontal Category Filter Pills */}
              <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
                <button
                  type="button"
                  onClick={() => selectSingleCategoryPill(null)}
                  className={cn(
                    "shrink-0 rounded-full px-4 py-2 text-xs sm:text-sm font-bold transition-all active:scale-95",
                    selectedCategories.length === 0
                      ? "gold-gradient gold-glow"
                      : "border border-primary/15 bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  )}
                >
                  الكل ({allProducts.length})
                </button>

                {categories.map((cat) => {
                  const active = selectedCategories.length === 1 && selectedCategories[0] === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => selectSingleCategoryPill(active ? null : cat)}
                      className={cn(
                        "shrink-0 rounded-full px-4 py-2 text-xs sm:text-sm font-bold transition-all active:scale-95",
                        active
                          ? "gold-gradient gold-glow"
                          : "border border-primary/15 bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      )}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              {/* 3. Sort & Quick Filter Row */}
              <div className="no-scrollbar -mx-4 flex items-center justify-between gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
                <button
                  type="button"
                  onClick={cycleSort}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-primary/20 bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/50"
                >
                  <ArrowUpDown className="size-3.5 text-primary" />
                  <span>الترتيب: {SORT_LABELS[sort]}</span>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setOnlyBestSellers((v) => !v)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all",
                      onlyBestSellers
                        ? "border-primary/60 bg-primary/15 text-primary"
                        : "border-primary/15 bg-card text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Zap className="size-3.5 text-primary" />
                    <span>الأكثر مبيعاً</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOnlyDeals((v) => !v)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all",
                      onlyDeals
                        ? "border-primary/60 bg-primary/15 text-primary"
                        : "border-primary/15 bg-card text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Crown className="size-3.5 text-primary" />
                    <span>عروض النخبة</span>
                  </button>

                  {activeFiltersCount > 0 && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex items-center gap-1 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive"
                    >
                      <X className="size-3.5" />
                      <span>مسح</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 4. Desktop Sidebar + Luxury Product Grid */}
              <div className="flex gap-7 pt-1">
                <aside className="hidden w-64 shrink-0 lg:block">
                  <div className="luxury-card sticky top-24 rounded-2xl p-5">
                    <div className="mb-4 flex items-center justify-between border-b border-primary/15 pb-3">
                      <div className="flex items-center gap-2">
                        <SlidersHorizontal className="size-4 text-primary" />
                        <h2 className="font-serif text-base font-extrabold">الفلاتر المتقدمة</h2>
                      </div>
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                        {products.length} منتج
                      </span>
                    </div>
                    <FilterPanel {...filterPanelProps} />
                  </div>
                </aside>

                <div className="flex-1 min-w-0 space-y-6">
                  {isLoading ? (
                    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div
                          key={i}
                          className="h-72 animate-pulse rounded-2xl border border-primary/10 bg-card"
                        />
                      ))}
                    </div>
                  ) : products.length === 0 ? (
                    <div className="luxury-card flex flex-col items-center justify-center rounded-2xl py-20 px-4 text-center">
                      <Sparkles className="mb-3 size-12 text-primary/40" />
                      <p className="font-serif text-lg font-bold">مفيش منتجات مطابقة للبحث</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        جرّب تغير كلمة البحث أو إعادة تعيين الفلاتر
                      </p>
                      {activeFiltersCount > 0 && (
                        <Button
                          onClick={resetFilters}
                          className="btn-luxury-gold mt-5 rounded-xl px-6"
                        >
                          عرض كل المنتجات
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
                      {products.map((p, idx) => (
                        <ProductCard key={p.id} product={p} eager={idx < 6} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
          </div>
        </main>
      )}

      {/* Luxury Filter Sheet (Portaled to document.body so it sits cleanly above Basalt Wall on iOS & Desktop) */}
      {mobileFiltersOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="تصفية وبحث النتائج"
            className={cn("fixed inset-0 z-[75]", !isWallMode && "lg:hidden")}
          >
            <div
              className="absolute inset-0 bg-black/75 backdrop-blur-xs"
              onClick={() => setMobileFiltersOpen(false)}
            />
            <div className="absolute bottom-0 inset-x-0 mx-auto max-h-[84vh] max-w-xl overflow-y-auto rounded-t-3xl border-t border-primary/25 bg-card p-6 pb-10 shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-primary/15 pb-3">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="size-4 text-primary" />
                  <h2 className="font-serif text-lg font-extrabold">بحث وتصفية النتائج</h2>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="إغلاق الفلاتر"
                  className="rounded-full"
                  onClick={() => setMobileFiltersOpen(false)}
                >
                  <X className="size-5" />
                </Button>
              </div>

              {isWallMode && (
                <div className="mb-5">
                  <label htmlFor="basalt-drawer-search" className="mb-2 block text-xs font-bold text-primary">
                    بحث سريع داخل القسم
                  </label>
                  <div className="luxury-card flex h-11 items-center gap-2 rounded-xl px-3">
                    <Search className="size-4 shrink-0 text-primary" />
                    <input
                      id="basalt-drawer-search"
                      type="text"
                      value={search}
                      onChange={(e) => handleSearchChange(e.target.value)}
                      placeholder="ابحث بالاسم، الماركة، أو النكهة..."
                      className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/75 focus:outline-none"
                    />
                    {search && (
                      <button
                        type="button"
                        aria-label="مسح البحث"
                        onClick={() => handleSearchChange("")}
                        className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:text-primary"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <FilterPanel {...filterPanelProps} />
              <Button
                className="btn-luxury-gold mt-6 h-11 w-full rounded-xl"
                onClick={() => setMobileFiltersOpen(false)}
              >
                عرض {products.length} منتج
              </Button>
            </div>
          </div>,
          document.body
        )}

      {!isWallMode && <SiteFooter />}
    </div>
  );
}
