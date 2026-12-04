import { useMemo, useCallback } from "react";
import { Link } from "wouter";
import { decodeImageImmediately } from "@/lib/instantNavigation";
import { resolvePrebuiltProductCutoutUrl } from "@/lib/studioCutoutEngine";

export interface LabCategoryBanner {
  id: string;
  index: string;
  titleEn: string;
  titleAr: string;
  subtitleAr: string;
  telemetryTag: string;
  categories: string[];
  imageUrl: string;
  accentColor: string;
  accentGlow: string;
}

const LAB_BANNERS: LabCategoryBanner[] = [
  {
    id: "protein",
    index: "01",
    titleEn: "WHEY PROTEIN",
    titleAr: "البروتين والضخامة",
    subtitleAr: "أنقى تركيبات الواي أيزوليت والضخامة العضلية",
    telemetryTag: "25G ISOLATE • ULTRA PURE",
    categories: ["بروتين"],
    imageUrl: "/banners/banner-protein.jpg?v=6",
    accentColor: "#22c55e",
    accentGlow: "rgba(34, 197, 94, 0.55)",
  },
  {
    id: "massgainer",
    index: "02",
    titleEn: "MASS GAINER",
    titleAr: "الماس جينر والضخامة",
    subtitleAr: "أقوى تركيبات زيادة الوزن والسعرات والضخامة العضلية السريعة",
    telemetryTag: "HIGH CALORIE • EXTREME MASS",
    categories: ["ماس جينر"],
    imageUrl: "/banners/banner-massgainer.jpg?v=2",
    accentColor: "#f97316",
    accentGlow: "rgba(249, 115, 22, 0.55)",
  },
  {
    id: "preworkout",
    index: "03",
    titleEn: "PRE-WORKOUT",
    titleAr: "طاقة قبل التمرين",
    subtitleAr: "تركيز ذهني حاد، ضخ دم فائق، وأداء متفجر",
    telemetryTag: "HIGH VOLTAGE • PUMP MATRIX",
    categories: ["بري وورك أوت وسيترولين", "حوارق دهون وطاقة"],
    imageUrl: "/banners/banner-preworkout.jpg?v=7",
    accentColor: "#3b82f6",
    accentGlow: "rgba(59, 130, 246, 0.6)",
  },
  {
    id: "creatine",
    index: "04",
    titleEn: "CREATINE",
    titleAr: "الكرياتين والقوة",
    subtitleAr: "قوة انفجارية قصوى ورفع للأوزان بتركيبات ميكرونايزد",
    telemetryTag: "5G MICRONIZED • MAX ATP",
    categories: ["كرياتين"],
    imageUrl: "/banners/banner-creatine.jpg?v=6",
    accentColor: "#38bdf8",
    accentGlow: "rgba(56, 189, 248, 0.55)",
  },
  {
    id: "vitamins",
    index: "05",
    titleEn: "VITAMINS & WELLNESS",
    titleAr: "الفيتامينات والصحة",
    subtitleAr: "دعم المناعة، النوم العميق، وصحة المفاصل يومياً",
    telemetryTag: "DAILY LONGEVITY • D3 + K2",
    categories: ["فيتامينات", "صحة وعافية"],
    imageUrl: "/banners/banner-vitamins.jpg?v=5",
    accentColor: "#fbbf24",
    accentGlow: "rgba(251, 191, 36, 0.55)",
  },
  {
    id: "gear",
    index: "06",
    titleEn: "PRO GYM GEAR",
    titleAr: "معدات الجيم الاحترافية",
    subtitleAr: "أحزمة جلد طبيعي، سترابس، وشيكرات بتصميم فاخر",
    telemetryTag: "10MM LEATHER • ARMOURY",
    categories: ["إكسسوارات الجيم"],
    imageUrl: "/banners/banner-gear.jpg?v=2",
    accentColor: "#e8c05a",
    accentGlow: "rgba(232, 192, 90, 0.55)",
  },
];

interface SoleLabShowcaseProps {
  products: Array<{
    id: number;
    name?: string;
    category: string;
    colorway?: string | null;
    imageUrl?: string;
    nicheImageUrl?: string | null;
  }>;
  bannerOverrides?: Record<string, string>;
}

const MASS_GAINER_RE = /mass\s*gainer|serious\s*mass|ماس\s*جينر|زيادة\s*وزن/i;

function matchesBannerCategory(
  p: { name?: string; category: string; colorway?: string | null },
  categories: string[]
): boolean {
  if (categories.includes(p.category)) return true;
  if (categories.includes("ماس جينر")) {
    return MASS_GAINER_RE.test(`${p.name || ""} ${p.colorway || ""}`);
  }
  return false;
}

export function SoleLabShowcase({ products, bannerOverrides }: SoleLabShowcaseProps) {
  const countByBannerId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const banner of LAB_BANNERS) {
      map[banner.id] = products.filter((p) => matchesBannerCategory(p, banner.categories)).length;
    }
    return map;
  }, [products]);

  // Predictive 0ms pre-decode on touch/hover: wall + top 5 cutouts are ALREADY decoded in GPU RAM before navigation!
  const warmBannerCategoryWall = useCallback(
    (categories: string[]) => {
      if (typeof window === "undefined") return;
      const isDesktop =
        window.innerWidth >= 768 && window.innerWidth > window.innerHeight;
      decodeImageImmediately(
        isDesktop ? "/textures/basalt-empty-wall-desktop.jpg" : "/textures/basalt-empty-wall.jpg"
      );
      const matching = products.filter((p) => categories.includes(p.category)).slice(0, 5);
      for (const p of matching) {
        const src =
          (p.nicheImageUrl && !p.nicheImageUrl.startsWith("data:") ? p.nicheImageUrl : null) ||
          (p.imageUrl ? resolvePrebuiltProductCutoutUrl(p.imageUrl) || p.imageUrl : null);
        if (src) decodeImageImmediately(src);
      }
    },
    [products]
  );

  return (
    <section aria-label="أقسام SOLE">
      {/* Stacked Edge-to-Edge Editorial Cinema Banners (Full-bleed on Phone & iPad, Framed on XL Desktop) */}
      <div className="-mx-4 md:-mx-8 xl:mx-0 overflow-hidden border-y border-primary/20 bg-[#050608] xl:rounded-[1.75rem] xl:border xl:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
        <div className="divide-y divide-white/10">
          {LAB_BANNERS.map((banner, bannerIdx) => {
            const count = countByBannerId[banner.id] ?? 0;
            const href = `/store?category=${encodeURIComponent(banner.categories.join(","))}`;

            return (
              <Link
                key={banner.id}
                href={href}
                id={`sole-lab-card-${banner.id}`}
                onPointerDown={() => warmBannerCategoryWall(banner.categories)}
                onMouseEnter={() => warmBannerCategoryWall(banner.categories)}
                className="sole-lab-banner-card group relative block focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              >
                <article className="sole-lab-banner-frame relative min-h-[340px] w-full aspect-[4/3] sm:aspect-[16/10] md:min-h-[420px] md:aspect-[16/9] xl:aspect-[21/9.6] bg-[#07090d]">
                  {/* Full-bleed 8K SOLE Lab CGI Artwork */}
                  <img
                    src={bannerOverrides?.[banner.id] || banner.imageUrl}
                    alt={`${banner.titleAr} — ${banner.titleEn}`}
                    loading={bannerIdx < 2 ? "eager" : "lazy"}
                    fetchPriority={bannerIdx === 0 ? "high" : undefined}
                    decoding="async"
                    className="sole-lab-banner-art h-full w-full object-cover object-[center_24%]"
                  />

                  {/* Cinematic Obsidian Vignette + Seamless Bottom Contrast Scrim */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(180deg, rgba(5,6,9,0.42) 0%, rgba(5,6,9,0.04) 26%, rgba(5,6,9,0.16) 54%, rgba(5,6,9,0.82) 78%, rgba(5,6,9,0.97) 100%)",
                    }}
                  />

                  {/* Subtle Side Rim Accent Glow on Hover */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
                    style={{
                      boxShadow: `inset 0 0 0 1px ${banner.accentGlow}`,
                    }}
                  />

                  {/* Top Corner Futuristic Lab Telemetry HUD */}
                  <div className="pointer-events-none absolute inset-x-4 top-4 z-10 flex items-center justify-between gap-2 sm:inset-x-7 sm:top-6">
                    <div className="flex items-center gap-2">
                      <span
                        dir="ltr"
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/60 px-2.5 py-1 text-[11px] font-black tracking-[0.18em] text-white"
                      >
                        <span
                          className="size-1.5 rounded-full"
                          style={{
                            backgroundColor: banner.accentColor,
                            boxShadow: `0 0 8px ${banner.accentGlow}`,
                          }}
                        />
                        {banner.index}
                      </span>
                      {count > 0 && (
                        <span className="rounded-full border border-white/15 bg-black/55 px-2.5 py-1 text-[11px] font-bold text-white/85">
                          {count} {count === 1 ? "منتج" : "منتجات"}
                        </span>
                      )}
                    </div>

                    <span
                      dir="ltr"
                      className="hidden sm:inline-flex items-center rounded-full border border-white/15 bg-black/55 px-3 py-1 text-[10px] font-bold tracking-[0.22em] text-white/80 uppercase"
                    >
                      {banner.telemetryTag}
                    </span>
                  </div>

                  {/* Iconic Centered Bottom Editorial Typography + Glowing Underline CTA */}
                  <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center justify-end px-4 pb-6 pt-12 text-center sm:px-8 sm:pb-9 md:pb-11">
                    {/* Arabic Luxury Label */}
                    <p
                      className="mb-1 text-xs font-extrabold tracking-wide sm:text-sm"
                      style={{ color: banner.accentColor }}
                    >
                      {banner.titleAr}
                    </p>

                    {/* Bold Wide Geometric Display Title */}
                    <h3
                      dir="ltr"
                      className="sole-lab-title-glow font-sans text-3xl font-black tracking-[0.12em] text-white uppercase sm:text-4xl md:text-5xl lg:text-[3.4rem] leading-none"
                    >
                      {banner.titleEn}
                    </h3>

                    {/* Concise Arabic Tagline */}
                    <p className="mt-2 max-w-md text-xs text-white/75 sm:text-sm line-clamp-1">
                      {banner.subtitleAr}
                    </p>

                    {/* Signature Spaced SHOP ALL + Animated Glowing Underline */}
                    <div className="mt-3.5 sm:mt-4 flex flex-col items-center gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.26em] text-white/95 uppercase transition-colors group-hover:text-primary sm:text-sm">
                        <span>تسوّق الكل</span>
                        <span className="text-white/40">•</span>
                        <span dir="ltr">SHOP ALL</span>
                      </span>
                      <span
                        aria-hidden="true"
                        className="h-[3px] w-24 rounded-full bg-white/90 transition-all duration-300 group-hover:w-40"
                        style={{
                          boxShadow: `0 0 14px ${banner.accentGlow}`,
                        }}
                      />
                    </div>
                  </div>
                </article>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
