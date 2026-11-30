import { Link, useRoute } from "wouter";
import {
  ShieldCheck,
  Truck,
  RotateCcw,
  Lock,
  MessageCircle,
  Mail,
  Clock,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartSheet } from "@/components/CartSheet";
import { formatEgp } from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { usePageSeo } from "@/lib/seo";

type PolicyKind = "returns" | "shipping" | "privacy" | "contact";

function normalizeWhatsApp(phone?: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) return `2${digits}`;
  return digits;
}

export default function PolicyPage() {
  const [, policyParams] = useRoute("/policies/:slug");
  const [isContactRoute] = useRoute("/contact");

  const kind: PolicyKind = isContactRoute
    ? "contact"
    : policyParams?.slug === "shipping"
      ? "shipping"
      : policyParams?.slug === "privacy"
        ? "privacy"
        : "returns";

  const { data: paymentInfo } = trpc.settings.paymentInfo.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
  const { data: storeConfig } = trpc.settings.storeConfig.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });

  const storeName = paymentInfo?.storeName || "A2Z";
  const whatsapp = normalizeWhatsApp(paymentInfo?.whatsappNumber);
  const supportEmail = (paymentInfo?.supportEmail || "").trim();
  const freeShippingThreshold = storeConfig?.freeShippingThreshold ?? 500;
  const cairoFee = storeConfig?.shippingFee ?? 50;
  const deltaFee = storeConfig?.shippingFeeDelta ?? 65;
  const upperFee = storeConfig?.shippingFeeUpper ?? 85;

  const metaByKind: Record<PolicyKind, { title: string; subtitle: string; icon: typeof ShieldCheck }> = {
    returns: {
      title: "سياسة الاسترجاع والاستبدال",
      subtitle: "نضمن لك منتجات أصلية 100% ومختومة من الشركة المصنعة مع حق فحص الشحنة عند الاستلام.",
      icon: RotateCcw,
    },
    shipping: {
      title: "سياسة الشحن والتوصيل",
      subtitle: "توصيل سريع وآمن لجميع محافظات مصر بتغليف محكم يحافظ على جودة المكملات.",
      icon: Truck,
    },
    privacy: {
      title: "سياسة الخصوصية وحماية البيانات",
      subtitle: "نلتزم بحماية بياناتك الشخصية وخصوصية طلباتك وفق أعلى معايير الأمان.",
      icon: Lock,
    },
    contact: {
      title: "تواصل مع فريق الدعم",
      subtitle: "فريق خدمة العملاء والخبراء جاهز لمساعدتك في اختيار المكمل الأنسب لهدفك الرياضي.",
      icon: MessageCircle,
    },
  };

  const active = metaByKind[kind];
  const HeaderIcon = active.icon;

  usePageSeo({
    title: `${active.title} — ${storeName}`,
    description: active.subtitle,
  });

  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <CartSheet />

      <main className="pt-[calc(5rem+env(safe-area-inset-top,0px))] md:pt-[calc(5.75rem+env(safe-area-inset-top,0px))] pb-16">
        <div className="mx-auto max-w-4xl px-4 md:px-8 space-y-6">
          <nav className="flex items-center gap-2 text-xs sm:text-sm text-muted-foreground">
            <Link href="/"><span className="hover:text-primary">الرئيسية</span></Link>
            <span>/</span>
            <span className="text-foreground font-semibold">{active.title}</span>
          </nav>

          {/* Hero Card */}
          <div className="luxury-hero-card rounded-3xl p-6 sm:p-8">
            <div className="flex items-start gap-4">
              <div className="flex size-13 shrink-0 items-center justify-center rounded-2xl border border-primary/35 bg-primary/15 text-primary">
                <HeaderIcon className="size-6" />
              </div>
              <div>
                <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
                  <Sparkles className="size-3" />
                  ضمان {storeName}
                </span>
                <h1 className="gold-text mt-2 font-serif text-2xl sm:text-3xl font-extrabold">
                  {active.title}
                </h1>
                <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                  {active.subtitle}
                </p>
              </div>
            </div>
          </div>

          {/* Content Body */}
          <div className="luxury-card rounded-3xl p-6 sm:p-8 space-y-6 text-sm leading-relaxed text-muted-foreground">
            {kind === "returns" && (
              <>
                <section className="space-y-2">
                  <h2 className="font-serif text-lg font-extrabold text-foreground">1. شروط الاسترجاع والاستبدال</h2>
                  <ul className="list-disc pr-5 space-y-1.5">
                    <li>يمكنك طلب الاسترجاع أو الاستبدال خلال <strong className="text-foreground">14 يوماً</strong> من تاريخ الاستلام.</li>
                    <li>للمكملات الغذائية (حفاظاً على سلامة وصحة عملائنا): يجب أن تكون العبوة <strong className="text-foreground">مغلقة تماماً وبختم المصنع الأصلي</strong> ولم يتم فتحها أو تلف غلافها الخارجي.</li>
                    <li>إكسسوارات الجيم يمكن استبدالها أو استرجاعها بحالتها الأصلية وفي عبوتها الأصلية.</li>
                  </ul>
                </section>
                <section className="space-y-2">
                  <h2 className="font-serif text-lg font-extrabold text-foreground">2. المنتجات التالفة أو غير المطابقة</h2>
                  <p>
                    في حال وصول منتج مختلف عن الطلب أو به تلف واضح أثناء الشحن، نتكفل بالكامل بمصاريف الشحن والاستبدال الفوري بدون أي تكلفة إضافية عليك.
                  </p>
                </section>
                <section className="space-y-2">
                  <h2 className="font-serif text-lg font-extrabold text-foreground">3. استرداد المبلغ</h2>
                  <p>
                    يتم استرداد المبلغ خلال <strong className="text-foreground">2 إلى 5 أيام عمل</strong> بعد فحص المنتج المرتجع عبر إنستاباي أو فودافون كاش حسب اختيارك.
                  </p>
                </section>
              </>
            )}

            {kind === "shipping" && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-2xl border border-primary/20 bg-background/60 p-4">
                    <p className="text-xs font-bold text-primary">القاهرة والجيزة والقليوبية</p>
                    <p className="mt-1 font-serif text-2xl font-extrabold text-foreground tabular-price">
                      {formatEgp(cairoFee)}
                    </p>
                    <p className="mt-1 text-xs">التوصيل خلال 24 - 48 ساعة</p>
                  </div>
                  <div className="rounded-2xl border border-primary/20 bg-background/60 p-4">
                    <p className="text-xs font-bold text-primary">الإسكندرية والدلتا والقناة</p>
                    <p className="mt-1 font-serif text-2xl font-extrabold text-foreground tabular-price">
                      {formatEgp(deltaFee)}
                    </p>
                    <p className="mt-1 text-xs">التوصيل خلال 2 - 3 أيام عمل</p>
                  </div>
                  <div className="rounded-2xl border border-primary/20 bg-background/60 p-4">
                    <p className="text-xs font-bold text-primary">الصعيد والبحر الأحمر وسيناء</p>
                    <p className="mt-1 font-serif text-2xl font-extrabold text-foreground tabular-price">
                      {formatEgp(upperFee)}
                    </p>
                    <p className="mt-1 text-xs">التوصيل خلال 3 - 5 أيام عمل</p>
                  </div>
                </div>

                <div className="rounded-2xl border border-primary/35 bg-primary/10 p-4 text-foreground font-semibold">
                  شحن مجاني بالكامل لجميع الطلبات التي تتجاوز{" "}
                  <span className="text-primary font-extrabold tabular-price">
                    {formatEgp(freeShippingThreshold)}
                  </span>{" "}
                  في كافة المحافظات.
                </div>

                <section className="space-y-2">
                  <h2 className="font-serif text-lg font-extrabold text-foreground">تفاصيل التوصيل</h2>
                  <ul className="list-disc pr-5 space-y-1.5">
                    <li>يتم تأكيد الطلب هاتفياً أو عبر واتساب قبل الشحن مباشرة.</li>
                    <li>يمكنك متابعة حالة شحنتك لحظياً من صفحة <Link href="/account"><span className="text-primary underline">تتبع الطلبات</span></Link>.</li>
                    <li>نغلف جميع العبوات بطبقات حماية مزدوجة لضمان وصولها بحالة مثالية.</li>
                  </ul>
                </section>
              </>
            )}

            {kind === "privacy" && (
              <>
                <section className="space-y-2">
                  <h2 className="font-serif text-lg font-extrabold text-foreground">1. البيانات التي نجمعها</h2>
                  <p>
                    نجمع فقط البيانات اللازمة لتنفيذ وتوصيل طلباتك (الاسم، رقم الموبايل، المحافظة، عنوان التوصيل، والبريد الإلكتروني في حال الاشتراك بالنشرة).
                  </p>
                </section>
                <section className="space-y-2">
                  <h2 className="font-serif text-lg font-extrabold text-foreground">2. كيف نحمي بياناتك</h2>
                  <ul className="list-disc pr-5 space-y-1.5">
                    <li>جميع كلمات المرور يتم تشفيرها بخوارزميات تشفير أحادية الاتجاه ولا يمكن لأي شخص الاطلاع عليها.</li>
                    <li>لا نبيع أو نشارك بياناتك مع أي جهات إعلانية خارجية؛ يتم استخدام رقم الهاتف والعنوان فقط مع شركة الشحن لتسليم طلبك.</li>
                    <li>الاتصال بالموقع محمي ببروتوكول HTTPS وترويسات أمان حديثة.</li>
                  </ul>
                </section>
                <section className="space-y-2">
                  <h2 className="font-serif text-lg font-extrabold text-foreground">3. حقوقك</h2>
                  <p>
                    يمكنك في أي وقت طلب تحديث بياناتك أو حذف حسابك بالتواصل المباشر مع فريق الدعم.
                  </p>
                </section>
              </>
            )}

            {kind === "contact" && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-5 space-y-3">
                    <div className="flex items-center gap-2.5 text-emerald-400">
                      <MessageCircle className="size-5" />
                      <h2 className="font-serif text-base font-extrabold">واتساب خدمة العملاء</h2>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      أسرع طريقة للاستفسار عن المكملات الأصلية، الجرعات، أو متابعة طلبك.
                    </p>
                    {whatsapp ? (
                      <a
                        href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(`أهلاً فريق ${storeName}، أحتاج مساعدة بخصوص المنتجات.`)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500 transition-colors"
                      >
                        <MessageCircle className="size-4" />
                        تحدث معنا على واتساب الآن
                      </a>
                    ) : (
                      <p className="text-xs font-semibold text-foreground">
                        يمكنك التواصل معنا عبر صفحة تتبع الطلبات أو البريد الإلكتروني.
                      </p>
                    )}
                  </div>

                  <div className="rounded-2xl border border-primary/20 bg-background/60 p-5 space-y-3">
                    <div className="flex items-center gap-2.5 text-primary">
                      <Clock className="size-5" />
                      <h2 className="font-serif text-base font-extrabold">مواعيد العمل والدعم</h2>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      يومياً من الساعة <strong className="text-foreground">10 صباحاً حتى 11 مساءً</strong> بتوقيت القاهرة.
                    </p>
                    {supportEmail && (
                      <a
                        href={`mailto:${supportEmail}`}
                        className="inline-flex items-center gap-2 text-xs font-mono font-bold text-primary hover:underline"
                        dir="ltr"
                      >
                        <Mail className="size-3.5" />
                        {supportEmail}
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/15 bg-background/50 p-4">
                  <div className="flex items-center gap-2.5">
                    <ShieldCheck className="size-5 text-primary shrink-0" />
                    <span className="text-xs sm:text-sm font-semibold text-foreground">
                      عندك رقم طلب وعايز تعرف حالته حالياً؟
                    </span>
                  </div>
                  <Link href="/account">
                    <Button variant="outline" size="sm" className="rounded-xl border-primary/30 text-primary">
                      صفحة تتبع الطلبات
                    </Button>
                  </Link>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap gap-2 text-xs">
              <Link href="/policies/returns"><span className="rounded-full border border-primary/20 bg-card px-3 py-1.5 hover:border-primary/50">الاسترجاع والاستبدال</span></Link>
              <Link href="/policies/shipping"><span className="rounded-full border border-primary/20 bg-card px-3 py-1.5 hover:border-primary/50">الشحن والتوصيل</span></Link>
              <Link href="/policies/privacy"><span className="rounded-full border border-primary/20 bg-card px-3 py-1.5 hover:border-primary/50">الخصوصية</span></Link>
              <Link href="/contact"><span className="rounded-full border border-primary/20 bg-card px-3 py-1.5 hover:border-primary/50">تواصل معنا</span></Link>
            </div>
            <Link href="/store">
              <button type="button" className="btn-luxury-gold inline-flex h-10 items-center gap-1.5 rounded-xl px-5 text-xs">
                <ArrowRight className="size-4" />
                العودة للمتجر
              </button>
            </Link>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
