import { Camera, Globe, Video, Send, MessageCircle } from "lucide-react";
import { Link } from "wouter";
import { BrandLogo } from "./BrandLogo";
import { trpc } from "@/lib/trpc";

const columns = [
  {
    title: "الأقسام الرئيسية",
    links: [
      { label: "البروتين والأيزوليت", href: `/store?category=${encodeURIComponent("بروتين")}` },
      { label: "الكرياتين النقي", href: `/store?category=${encodeURIComponent("كرياتين")}` },
      { label: "بري وورك أوت وسيترولين", href: `/store?category=${encodeURIComponent("بري وورك أوت وسيترولين")}` },
      { label: "أحماض أمينية واستشفاء", href: `/store?category=${encodeURIComponent("أحماض أمينية واستشفاء")}` },
      { label: "حوارق دهون وطاقة", href: `/store?category=${encodeURIComponent("حوارق دهون وطاقة")}` },
    ],
  },
  {
    title: "السياسات والثقة",
    links: [
      { label: "سياسة الشحن والتوصيل", href: "/policies/shipping" },
      { label: "سياسة الاسترجاع والاستبدال", href: "/policies/returns" },
      { label: "سياسة الخصوصية", href: "/policies/privacy" },
      { label: "تواصل معنا", href: "/contact" },
      { label: "تتبع الطلب", href: "/account" },
    ],
  },
  {
    title: "عن البوتيك",
    links: [
      { label: "الرئيسية", href: "/" },
      { label: "كل المنتجات", href: "/store" },
      { label: "الفيتامينات", href: `/store?category=${encodeURIComponent("فيتامينات")}` },
      { label: "إكسسوارات الجيم", href: `/store?category=${encodeURIComponent("إكسسوارات الجيم")}` },
      { label: "حسابي VIP", href: "/account" },
      { label: "المفضلة", href: "/favorites" },
    ],
  },
];

function normalizeExternalUrl(raw?: string): string | null {
  const trimmed = (raw || "").trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function SiteFooter() {
  const { data: paymentInfo } = trpc.settings.paymentInfo.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
  const storeName = paymentInfo?.storeName || "SOLE Nutrition";
  const waDigits = (paymentInfo?.whatsappNumber || "").replace(/\D/g, "");
  const waHref = waDigits
    ? `https://wa.me/${waDigits.startsWith("0") && waDigits.length === 11 ? `2${waDigits}` : waDigits}`
    : null;

  const activeSocials = [
    { icon: Camera, label: "إنستغرام", href: normalizeExternalUrl(paymentInfo?.socialInstagram) },
    { icon: Globe, label: "فيسبوك", href: normalizeExternalUrl(paymentInfo?.socialFacebook) },
    { icon: Video, label: "تيك توك", href: normalizeExternalUrl(paymentInfo?.socialTiktok) },
    { icon: Video, label: "يوتيوب", href: normalizeExternalUrl(paymentInfo?.socialYoutube) },
    { icon: Send, label: "تيليجرام", href: normalizeExternalUrl(paymentInfo?.socialTelegram) },
    { icon: MessageCircle, label: "واتساب", href: waHref },
  ].filter((s): s is { icon: typeof Camera; label: string; href: string } => Boolean(s.href));

  return (
    <footer className="border-t border-primary/15 bg-card/60 pb-8 md:pb-0">
      <div className="mx-auto max-w-7xl px-4 py-12 md:px-8 md:py-14">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <Link href="/" className="inline-flex items-center gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10">
                <BrandLogo size={24} />
              </div>
              <div>
                <span className="gold-text block font-serif text-xl font-extrabold tracking-wide">
                  {storeName}
                </span>
                <span className="text-[11px] text-muted-foreground">بوتيك المكملات الفاخرة</span>
              </div>
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
              بوتيك مكملات غذائية أصلية معتمدة للنخبة في مصر. جودة مضمونة 100%، شحن سريع لكل المحافظات، وتجربة شراء استثنائية.
            </p>
            {activeSocials.length > 0 && (
              <div className="mt-5 flex flex-wrap gap-2">
                {activeSocials.map((s) => (
                  <a
                    key={s.label}
                    href={s.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={s.label}
                    title={s.label}
                    className="flex size-9 items-center justify-center rounded-full border border-primary/20 bg-background/60 text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                  >
                    <s.icon className="size-4" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {columns.map((col) => (
            <div key={col.title}>
              <h3 className="text-sm font-bold text-primary">{col.title}</h3>
              <ul className="mt-4 space-y-2.5">
                {col.links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href}>
                      <span className="text-sm text-muted-foreground transition-colors hover:text-primary">
                        {link.label}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-primary/15 pt-6 text-xs text-muted-foreground md:flex-row">
          <p>© 2026 {storeName}. كل الحقوق محفوظة.</p>
          <p>المكملات الغذائية لا تُغني عن نظام غذائي متوازن أو استشارة الطبيب المختص.</p>
        </div>
      </div>
    </footer>
  );
}
