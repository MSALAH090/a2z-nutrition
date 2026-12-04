import { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  ShoppingBag,
  Wallet,
  Smartphone,
  Banknote,
  X,
  Copy,
  Check,
  Sparkles,
  BadgePercent,
  Upload,
  Receipt,
  Truck,
  Store,
} from "lucide-react";
import { Link } from "wouter";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { CartSheet } from "@/components/CartSheet";
import { formatEgp } from "@/components/ProductCard";
import { BrandLogo } from "@/components/BrandLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { trpc } from "@/lib/trpc";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/_core/hooks/useAuth";
import { getPackUnitPrice } from "@shared/packPricing";
import { computeActiveBundleDiscount } from "@shared/aiCommanderTypes";
import {
  EGYPT_GOVERNORATES,
  getGovernorateEta,
  getShippingFeeForCity,
} from "@shared/egyptShipping";
import { toast } from "sonner";

type PaymentMethod = "cod" | "instapay" | "vodafone_cash";

const paymentMethods: {
  value: PaymentMethod;
  label: string;
  description: string;
  icon: typeof Wallet;
}[] = [
  {
    value: "cod",
    label: "الدفع عند الاستلام",
    description: "ادفع نقداً عند استلام طلبك حتى باب البيت",
    icon: Banknote,
  },
  {
    value: "instapay",
    label: "إنستاباي (InstaPay)",
    description: "تحويل فوري وآمن عبر إنستاباي",
    icon: Wallet,
  },
  {
    value: "vodafone_cash",
    label: "فودافون كاش",
    description: "حوّل المبلغ مباشرة عبر محفظة فودافون كاش",
    icon: Smartphone,
  },
];

export default function Checkout() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const { items, subtotal, refreshCart, fulfillmentMethod, setFulfillmentMethod } = useCart();
  const isStorePickup = fulfillmentMethod === "pickup";
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cod");
  const [orderPlaced, setOrderPlaced] = useState(false);
  const [placedOrderId, setPlacedOrderId] = useState<number | null>(null);
  const [placedOrderTotal, setPlacedOrderTotal] = useState<number>(0);
  const [couponCode, setCouponCode] = useState("");
  const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountPercent: number;
    minOrderAmount?: number | null;
    maxDiscountAmount?: number | null;
  } | null>(null);
  const [couponMessage, setCouponMessage] = useState("");
  const [copiedNumber, setCopiedNumber] = useState(false);
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentReceiptUrl, setPaymentReceiptUrl] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const receiptInputRef = useRef<HTMLInputElement>(null);

  const { data: paymentInfo } = trpc.settings.paymentInfo.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const { data: storeConfig } = trpc.settings.storeConfig.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const { data: homeConfig } = trpc.settings.homeConfig.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const { data: liveProducts = [] } = trpc.products.all.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
  const liveProductsById = new Map(liveProducts.map((p) => [p.id, p]));

  const storeName = paymentInfo?.storeName || "A2Z";
  const instapayNumber = (paymentInfo?.instapayNumber || "").trim();
  const vodafoneCashNumber = (paymentInfo?.vodafoneCashNumber || "").trim();
  const availablePaymentMethods = paymentMethods.filter((method) => {
    if (method.value === "instapay") return instapayNumber.length > 0;
    if (method.value === "vodafone_cash") return vodafoneCashNumber.length > 0;
    return true;
  });
  const freeShippingThreshold = storeConfig?.freeShippingThreshold ?? 500;
  const zoneFees = {
    cairoGiza: storeConfig?.shippingFee ?? 50,
    deltaCanal: storeConfig?.shippingFeeDelta ?? 65,
    upperRedSea: storeConfig?.shippingFeeUpper ?? 85,
  };

  useEffect(() => {
    if (
      (paymentMethod === "instapay" && !instapayNumber) ||
      (paymentMethod === "vodafone_cash" && !vodafoneCashNumber)
    ) {
      setPaymentMethod("cod");
    }
  }, [paymentMethod, instapayNumber, vodafoneCashNumber]);

  const [shipping, setShipping] = useState(() => {
    const defaults = {
      name: "",
      phone: "",
      city: "القاهرة",
      address: "",
      zip: "",
      notes: "",
    };
    try {
      const savedRaw = localStorage.getItem("sole-saved-address-v1");
      if (savedRaw) {
        const saved = JSON.parse(savedRaw) as Partial<typeof defaults>;
        return {
          ...defaults,
          name: typeof saved.name === "string" ? saved.name : defaults.name,
          phone: typeof saved.phone === "string" ? saved.phone : defaults.phone,
          city: typeof saved.city === "string" && saved.city ? saved.city : defaults.city,
          address: typeof saved.address === "string" ? saved.address : defaults.address,
          zip: typeof saved.zip === "string" ? saved.zip : defaults.zip,
        };
      }
    } catch {
      // ignore storage errors
    }
    return defaults;
  });

  useEffect(() => {
    if (user?.name && user.name !== "عميل زائر" && !shipping.name) {
      setShipping((prev) => ({ ...prev, name: user.name || "" }));
    }
  }, [user?.name, shipping.name]);

  const rawCouponDiscount = appliedCoupon
    ? Math.round((subtotal * appliedCoupon.discountPercent) / 100)
    : 0;
  const couponDiscountAmount =
    appliedCoupon && appliedCoupon.maxDiscountAmount
      ? Math.min(rawCouponDiscount, appliedCoupon.maxDiscountAmount)
      : rawCouponDiscount;

  const autoBundleMatch = computeActiveBundleDiscount(
    items.map((item) => {
      const liveProd = liveProductsById.get(item.productId);
      const packPrice = getPackUnitPrice(
        item.size,
        liveProd?.price ?? item.product.price,
        liveProd?.allowPackDiscount ?? true
      );
      return {
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: packPrice,
      };
    }),
    homeConfig
  );

  const isBundleDiscountWinning =
    autoBundleMatch.discountAmount > 0 && autoBundleMatch.discountAmount >= couponDiscountAmount;
  const discountAmount = Math.max(couponDiscountAmount, autoBundleMatch.discountAmount);
  const netSubtotalAfterDiscount = Math.max(0, subtotal - discountAmount);
  const cityShippingFee = getShippingFeeForCity(shipping.city, zoneFees);
  const deliveryEta = getGovernorateEta(shipping.city);
  const shippingCost = isStorePickup || netSubtotalAfterDiscount >= freeShippingThreshold ? 0 : cityShippingFee;
  const total = Math.max(0, netSubtotalAfterDiscount + shippingCost);

  const uploadReceiptMutation = trpc.orders.uploadReceipt.useMutation({
    onSuccess: (res) => {
      setPaymentReceiptUrl(res.url);
      toast.success("تم إرفاق صورة إيصال التحويل بنجاح");
    },
    onError: (err) => {
      toast.error(err.message || "فشل رفع صورة الإيصال. جرب صورة أصغر.");
    },
    onSettled: () => setUploadingReceipt(false),
  });

  const handleReceiptSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("يرجى اختيار صورة (JPG أو PNG أو WebP)");
      return;
    }
    setUploadingReceipt(true);
    try {
      // Compress receipt image on canvas (max 1000px JPEG) for super-fast mobile upload
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
      });
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("decode failed"));
        el.src = dataUrl;
      });
      const maxDim = 1000;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas failed");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const compressed = canvas.toDataURL("image/jpeg", 0.84);
      const base64 = compressed.split(",")[1];
      uploadReceiptMutation.mutate({
        fileBase64: base64,
        fileName: file.name.replace(/\.[^.]+$/, "") + ".jpg",
        mimeType: "image/jpeg",
      });
    } catch {
      setUploadingReceipt(false);
      toast.error("تعذر تجهيز صورة الإيصال. جرب صورة أخرى.");
    } finally {
      if (receiptInputRef.current) receiptInputRef.current.value = "";
    }
  };

  const createOrderMutation = trpc.orders.create.useMutation({
    onSuccess: async (order) => {
      try {
        localStorage.setItem(
          "sole-saved-address-v1",
          JSON.stringify({
            name: shipping.name,
            phone: shipping.phone,
            city: shipping.city,
            address: shipping.address,
            zip: shipping.zip,
          })
        );
      } catch {
        // ignore storage write errors
      }
      toast.success("تم تأكيد طلبك بنجاح!");
      setIsPlacingOrder(false);
      setPlacedOrderId(order.id);
      setPlacedOrderTotal(order.total);
      setOrderPlaced(true);
      await Promise.all([
        refreshCart(),
        utils.orders.list.invalidate(),
        utils.products.all.invalidate(),
        utils.products.bySlug.invalidate(),
      ]);
    },
    onError: (err) => {
      toast.error(err.message || "حصل خطأ أثناء تأكيد الطلب. جرب تاني.");
      setIsPlacingOrder(false);
    },
  });

  const applyCoupon = async () => {
    const trimmed = couponCode.trim().toUpperCase();
    if (trimmed.length < 3) return;
    setIsValidatingCoupon(true);
    setCouponMessage("");
    try {
      const result = await utils.coupons.validate.fetch({ code: trimmed, subtotal });
      if (result?.valid) {
        setAppliedCoupon({
          code: result.code,
          discountPercent: result.discountPercent,
          minOrderAmount: result.minOrderAmount,
          maxDiscountAmount: result.maxDiscountAmount,
        });
        const capNote = result.maxDiscountAmount
          ? ` (بحد أقصى ${formatEgp(result.maxDiscountAmount)})`
          : "";
        setCouponMessage(`تم تطبيق خصم ${result.discountPercent}%${capNote} بنجاح`);
      } else {
        setAppliedCoupon(null);
        setCouponMessage(result?.reason || "الكوبون غير صالح أو منتهي الصلاحية");
      }
    } catch {
      setAppliedCoupon(null);
      setCouponMessage("تعذر التحقق من الكوبون. جرب تاني.");
    } finally {
      setIsValidatingCoupon(false);
    }
  };

  const copyTransferNumber = async (num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedNumber(true);
      toast.success("تم نسخ الرقم");
      window.setTimeout(() => setCopiedNumber(false), 1800);
    } catch {
      toast.error("تعذر نسخ الرقم");
    }
  };

  if (orderPlaced) {
    const activeNumber = paymentMethod === "instapay" ? instapayNumber : vodafoneCashNumber;
    return (
      <div className="min-h-dvh bg-background">
        <SiteHeader />
        <CartSheet />
        <main className="pt-28 pb-20 px-4">
          <div className="mx-auto max-w-md text-center">
            <div className="luxury-hero-card rounded-3xl p-8">
              <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-primary/40 bg-primary/15 shadow-[0_0_24px_rgba(242,202,80,0.25)]">
                <BrandLogo size={36} />
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary">
                <Sparkles className="size-3.5" />
                طلب VIP مؤكد
              </span>
              <h1 className="gold-text mt-3 font-serif text-2xl sm:text-3xl font-extrabold">
                تم تأكيد طلبك بنجاح!
              </h1>
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                {isStorePickup
                  ? paymentMethod === "cod"
                    ? "وصلنا طلبك وهنجهّزه لك للاستلام من الستور (بدون أي مصاريف شحن) وهنتواصل معاك قريباً."
                    : paymentMethod === "instapay"
                    ? "تفضّل حوّل المبلغ على إنستاباي وهنجهّز طلبك للاستلام من الستور فور تأكيد التحويل."
                    : "تفضّل حوّل المبلغ على فودافون كاش وهنجهّز طلبك للاستلام من الستور فور تأكيد التحويل."
                  : paymentMethod === "cod"
                  ? "وصلنا طلبك وهنتواصل معاك قريباً لتأكيد موعد التوصيل."
                  : paymentMethod === "instapay"
                  ? "تفضّل حوّل المبلغ على إنستاباي وهنأكد طلبك فور استلام التحويل."
                  : "تفضّل حوّل المبلغ على فودافون كاش وهنأكد طلبك فور استلام التحويل."}
              </p>

              <p className="mt-4 inline-block rounded-full border border-primary/35 bg-primary/10 px-4 py-1 text-sm font-extrabold text-primary tabular-price">
                رقم الطلب: #{placedOrderId}
              </p>

              {(paymentMethod === "instapay" || paymentMethod === "vodafone_cash") && (
                <div className="mt-5 rounded-2xl border border-primary/25 bg-background/70 p-4 text-right text-sm">
                  <p className="mb-3 font-bold text-primary">بيانات التحويل:</p>
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">اسم الحساب:</span>
                      <span className="font-semibold">{storeName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">
                        {paymentMethod === "instapay" ? "رقم إنستاباي:" : "فودافون كاش:"}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyTransferNumber(activeNumber)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 font-mono text-xs font-bold text-primary"
                        dir="ltr"
                      >
                        {copiedNumber ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                        {activeNumber}
                      </button>
                    </div>
                    <div className="flex justify-between border-t border-primary/15 pt-2">
                      <span className="text-muted-foreground">المبلغ المطلوب:</span>
                      <span className="font-extrabold text-primary tabular-price">
                        {formatEgp(placedOrderTotal)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-6 flex flex-col gap-2.5">
                <Link href={`/orders/${placedOrderId}`}>
                  <button type="button" className="btn-luxury-gold flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm">
                    <ArrowRight className="size-4" />
                    تتبع حالة الطلب
                  </button>
                </Link>
                <Link href="/store">
                  <Button variant="outline" className="h-10 w-full rounded-xl border-primary/25">
                    كمّل تسوق
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="min-h-dvh bg-background">
        <SiteHeader />
        <CartSheet />
        <main className="pt-32 pb-20 px-4 text-center">
          <div className="luxury-card mx-auto max-w-md rounded-3xl p-8">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary">
              <ShoppingBag className="size-8" />
            </div>
            <h1 className="font-serif text-2xl font-extrabold">سلة التسوق فاضية</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              أضف منتجات للسلة أولاً عشان تكمل إتمام الطلب
            </p>
            <Link href="/store" className="mt-6 inline-block">
              <button type="button" className="btn-luxury-gold inline-flex h-11 items-center gap-2 rounded-xl px-6 text-sm">
                <ArrowRight className="size-4" />
                تصفح المتجر
              </button>
            </Link>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipping.name.trim() || !shipping.phone.trim()) {
      toast.error("يرجى كتابة الاسم الكامل ورقم الموبايل");
      return;
    }
    if (!isStorePickup && (!shipping.city.trim() || !shipping.address.trim())) {
      toast.error("يرجى اختيار المحافظة وكتابة العنوان بالتفصيل للشحن");
      return;
    }
    if (
      (paymentMethod === "instapay" || paymentMethod === "vodafone_cash") &&
      !paymentReceiptUrl &&
      paymentReference.trim().length < 4
    ) {
      toast.error("يرجى إرفاق سكرين شوت التحويل أو كتابة رقم العملية / الرقم المحوّل منه لتأكيد الدفع");
      return;
    }

    setIsPlacingOrder(true);
    createOrderMutation.mutate({
      fulfillmentMethod,
      shipping: {
        name: shipping.name.trim(),
        phone: shipping.phone.trim(),
        city: isStorePickup ? "استلام من الستور" : shipping.city.trim(),
        address: isStorePickup ? "شراء واستلام مباشر من الستور" : shipping.address.trim(),
        zip: isStorePickup ? undefined : shipping.zip.trim() || undefined,
        notes: shipping.notes.trim() || undefined,
      },
      total,
      paymentMethod,
      couponCode: appliedCoupon?.code,
      paymentReceiptUrl:
        paymentMethod !== "cod" && paymentReceiptUrl ? paymentReceiptUrl : undefined,
      paymentReference:
        paymentMethod !== "cod" && paymentReference.trim()
          ? paymentReference.trim()
          : undefined,
      items: items.map((item) => {
        const liveProd = liveProductsById.get(item.productId);
        const unitPrice = liveProd?.price ?? item.product.price;
        const allowPack = liveProd?.allowPackDiscount ?? true;
        return {
          productId: item.productId,
          quantity: item.quantity,
          size: item.size,
          price: getPackUnitPrice(item.size, unitPrice, allowPack),
          productName: liveProd?.name ?? item.product.name,
          imageUrl: liveProd?.imageUrl ?? item.product.imageUrl,
        };
      }),
    });
  };

  const activeTransferNumber = paymentMethod === "instapay" ? instapayNumber : vodafoneCashNumber;

  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />
      <CartSheet />

      <main className="pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-[calc(5.5rem+env(safe-area-inset-top,0px))] pb-12">
        <div className="mx-auto max-w-7xl px-4 md:px-8">
          <nav className="mb-5 flex items-center gap-2 text-xs sm:text-sm text-muted-foreground">
            <Link href="/"><span className="hover:text-primary">الرئيسية</span></Link>
            <span>/</span>
            <Link href="/store"><span className="hover:text-primary">المتجر</span></Link>
            <span>/</span>
            <span className="text-foreground font-semibold">إتمام الطلب</span>
          </nav>

          <h1 className="gold-text mb-6 font-serif text-2xl sm:text-3xl font-extrabold">
            إتمام الطلب
          </h1>

          <div className="grid grid-cols-1 gap-7 lg:grid-cols-[1fr_400px]">
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Shipping / Store Pickup Info */}
              <div className="luxury-card rounded-2xl p-5 sm:p-6">
                <h2 className="mb-4 font-serif text-lg font-extrabold text-primary">
                  1. طريقة الاستلام وبيانات التواصل
                </h2>

                {/* Delivery vs Store Pickup Switcher */}
                <div className="mb-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFulfillmentMethod("delivery")}
                    className={`flex items-center gap-3 rounded-2xl border p-3.5 text-right transition-all ${
                      !isStorePickup
                        ? "border-primary bg-primary/10 shadow-[0_0_20px_rgba(242,202,80,0.14)]"
                        : "border-primary/15 bg-background/50 hover:border-primary/40"
                    }`}
                  >
                    <div
                      className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                        !isStorePickup ? "gold-gradient" : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      <Truck className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold">شحن وتوصيل للمنزل</p>
                      <p className="text-[11px] text-muted-foreground">
                        {netSubtotalAfterDiscount >= freeShippingThreshold
                          ? "شحن مجاني لطلبك ✨"
                          : `حسب المحافظة (${formatEgp(cityShippingFee)})`}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFulfillmentMethod("pickup")}
                    className={`flex items-center gap-3 rounded-2xl border p-3.5 text-right transition-all ${
                      isStorePickup
                        ? "border-emerald-500 bg-emerald-500/12 shadow-[0_0_20px_rgba(16,185,129,0.16)]"
                        : "border-primary/15 bg-background/50 hover:border-emerald-500/40"
                    }`}
                  >
                    <div
                      className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                        isStorePickup
                          ? "bg-emerald-500 text-white"
                          : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      <Store className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold">شراء / استلام من الستور</p>
                      <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                        بدون مصاريف شحن (0 ج.م)
                      </p>
                    </div>
                  </button>
                </div>

                {isStorePickup && (
                  <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                    <Store className="size-4 shrink-0 text-emerald-500" />
                    <span>
                      تم إلغاء مصاريف الشحن تلقائياً — اكتب اسمك ورقم موبايلك فقط وهنجهّز طلبك للاستلام المباشر من الستور.
                    </span>
                  </div>
                )}

                <div className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-foreground">
                      الاسم الكامل <span className="text-destructive">*</span>
                    </label>
                    <Input
                      value={shipping.name}
                      onChange={(e) => setShipping({ ...shipping, name: e.target.value })}
                      placeholder="اكتب اسمك الكامل"
                      className="h-11 rounded-xl bg-background/60"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-foreground">
                      رقم الموبايل <span className="text-destructive">*</span>
                    </label>
                    <Input
                      value={shipping.phone}
                      onChange={(e) => setShipping({ ...shipping, phone: e.target.value })}
                      placeholder="01xxxxxxxxx"
                      className="h-11 rounded-xl bg-background/60"
                      required
                      type="tel"
                      dir="ltr"
                    />
                  </div>
                  {!isStorePickup && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="mb-1.5 block text-xs font-bold text-foreground">
                            المحافظة <span className="text-destructive">*</span>
                          </label>
                          <Select
                            value={shipping.city}
                            onValueChange={(value) => setShipping({ ...shipping, city: value })}
                          >
                            <SelectTrigger className="h-11 rounded-xl bg-background/60">
                              <SelectValue placeholder="اختار المحافظة" />
                            </SelectTrigger>
                            <SelectContent>
                              {EGYPT_GOVERNORATES.map((gov) => {
                                const fee = getShippingFeeForCity(gov.name, zoneFees);
                                return (
                                  <SelectItem key={gov.name} value={gov.name}>
                                    {gov.name} — {subtotal >= freeShippingThreshold ? "شحن مجاني" : `${fee} ج.م`} ({gov.eta})
                                  </SelectItem>
                                );
                              })}
                            </SelectContent>
                          </Select>
                          <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                            <Truck className="size-3 text-primary" />
                            <span>التوصيل المتوقع لـ {shipping.city}: {deliveryEta}</span>
                          </p>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-bold text-foreground">
                            الرمز البريدي (اختياري)
                          </label>
                          <Input
                            value={shipping.zip}
                            onChange={(e) => setShipping({ ...shipping, zip: e.target.value })}
                            placeholder="الرمز البريدي"
                            className="h-11 rounded-xl bg-background/60"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-bold text-foreground">
                          العنوان بالتفصيل <span className="text-destructive">*</span>
                        </label>
                        <Input
                          value={shipping.address}
                          onChange={(e) => setShipping({ ...shipping, address: e.target.value })}
                          placeholder="الشارع، رقم العمارة، الدور، الشقة"
                          className="h-11 rounded-xl bg-background/60"
                          required
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-foreground">
                      {isStorePickup ? "ملاحظات / موعد الاستلام (اختياري)" : "ملاحظات إضافية"}
                    </label>
                    <Input
                      value={shipping.notes}
                      onChange={(e) => setShipping({ ...shipping, notes: e.target.value })}
                      placeholder={
                        isStorePickup
                          ? "مثال: هاجي أستلم النهاردة الساعة 7 مساءً"
                          : "مواعيد التوصيل المناسبة أو أي تعليمات خاصة"
                      }
                      className="h-11 rounded-xl bg-background/60"
                    />
                  </div>
                </div>
              </div>

              {/* Payment Method */}
              <div className="luxury-card rounded-2xl p-5 sm:p-6">
                <h2 className="mb-4 font-serif text-lg font-extrabold text-primary">
                  2. طريقة الدفع
                </h2>
                <RadioGroup
                  value={paymentMethod}
                  onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
                  className="space-y-3"
                >
                  {availablePaymentMethods.map((method) => {
                    const Icon = method.icon;
                    const isSelected = paymentMethod === method.value;
                    return (
                      <div key={method.value} className="relative">
                        <RadioGroupItem value={method.value} id={method.value} className="sr-only" />
                        <Label
                          htmlFor={method.value}
                          className={`flex cursor-pointer items-center gap-3.5 rounded-2xl border p-4 transition-all ${
                            isSelected
                              ? "border-primary bg-primary/10 shadow-[0_0_20px_rgba(242,202,80,0.12)]"
                              : "border-primary/15 bg-background/50 hover:border-primary/40"
                          }`}
                        >
                          <div
                            className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                              isSelected ? "gold-gradient" : "bg-secondary text-muted-foreground"
                            }`}
                          >
                            <Icon className="size-5" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-bold text-sm">
                              {method.value === "cod" && isStorePickup
                                ? "الدفع نقداً في الستور"
                                : method.label}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {method.value === "cod" && isStorePickup
                                ? "ادفع كاش عند استلام طلبك مباشرة من الستور"
                                : method.description}
                            </p>
                          </div>
                          <div
                            className={`flex size-5 items-center justify-center rounded-full border-2 ${
                              isSelected ? "border-primary" : "border-border"
                            }`}
                          >
                            {isSelected && <div className="size-2.5 rounded-full bg-primary" />}
                          </div>
                        </Label>
                      </div>
                    );
                  })}
                </RadioGroup>

                {(paymentMethod === "instapay" || paymentMethod === "vodafone_cash") && (
                  <div className="mt-4 space-y-3 rounded-2xl border border-primary/25 bg-primary/8 p-4 text-sm">
                    <p className="font-bold text-primary">
                      {paymentMethod === "instapay" ? "بيانات تحويل إنستاباي:" : "بيانات تحويل فودافون كاش:"}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                      <span>الاسم: <strong className="text-foreground">{storeName}</strong></span>
                      <button
                        type="button"
                        onClick={() => copyTransferNumber(activeTransferNumber)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-background/80 px-3 py-1 font-mono text-xs font-bold text-primary"
                        dir="ltr"
                      >
                        {copiedNumber ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                        {activeTransferNumber}
                      </button>
                    </div>

                    {/* Receipt Upload & Transfer Reference */}
                    <div className="border-t border-primary/15 pt-3 space-y-2.5">
                      <div>
                        <label className="mb-1 block text-xs font-bold text-foreground">
                          رقم العملية / الرقم المحوّل منه (اختياري لتسريع التأكيد)
                        </label>
                        <Input
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          placeholder="مثال: 010xxxxxxxx أو رقم مرجع التحويل"
                          className="h-10 rounded-xl bg-background/80 text-xs"
                          dir="ltr"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <input
                          ref={receiptInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={handleReceiptSelect}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={uploadingReceipt}
                          onClick={() => receiptInputRef.current?.click()}
                          className="h-9 rounded-xl border-primary/35 text-xs text-primary hover:bg-primary/15"
                        >
                          <Upload className="ml-1.5 size-3.5" />
                          {uploadingReceipt
                            ? "جاري رفع الإيصال..."
                            : paymentReceiptUrl
                              ? "تغيير صورة الإيصال"
                              : "إرفاق سكرين شوت التحويل"}
                        </Button>
                        {paymentReceiptUrl && (
                          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-400">
                            <Receipt className="size-3.5" />
                            <span>تم إرفاق الإيصال</span>
                            <button
                              type="button"
                              onClick={() => setPaymentReceiptUrl(null)}
                              aria-label="إزالة الإيصال"
                              className="hover:text-destructive"
                            >
                              <X className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      {paymentReceiptUrl && (
                        <img
                          src={paymentReceiptUrl}
                          alt="معاينة إيصال التحويل"
                          className="h-24 w-auto rounded-xl border border-primary/20 object-cover"
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Coupon */}
              <div className="luxury-card rounded-2xl p-5 sm:p-6">
                <h2 className="mb-3 flex items-center gap-2 font-serif text-base font-extrabold text-primary">
                  <BadgePercent className="size-4" />
                  3. كوبون الخصم VIP
                </h2>
                <div className="flex gap-2">
                  <Input
                    value={couponCode}
                    onChange={(e) => {
                      setCouponCode(e.target.value.toUpperCase());
                      if (appliedCoupon) {
                        setAppliedCoupon(null);
                        setCouponMessage("");
                      }
                    }}
                    placeholder="اكتب كود الخصم"
                    className="h-11 rounded-xl bg-background/60 font-mono"
                  />
                  {appliedCoupon ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-11 rounded-xl"
                      onClick={() => {
                        setAppliedCoupon(null);
                        setCouponCode("");
                        setCouponMessage("");
                      }}
                    >
                      <X className="ml-1 size-4" />
                      إزالة
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11 rounded-xl border-primary/30 text-primary hover:bg-primary/10"
                      onClick={applyCoupon}
                      disabled={isValidatingCoupon || couponCode.trim().length < 3}
                    >
                      {isValidatingCoupon ? "جاري التحقق..." : "تطبيق"}
                    </Button>
                  )}
                </div>
                {couponMessage && (
                  <p className={`mt-2 text-xs font-semibold ${appliedCoupon ? "text-primary" : "text-destructive"}`}>
                    {couponMessage}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isPlacingOrder}
                className="btn-luxury-gold flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base disabled:opacity-60"
              >
                {isPlacingOrder ? (
                  <>
                    <div className="size-4 animate-spin rounded-full border-2 border-[#1c1400]/30 border-t-[#1c1400]" />
                    <span>جاري تأكيد الطلب...</span>
                  </>
                ) : paymentMethod === "cod" ? (
                  `تأكيد الطلب • ${formatEgp(total)}`
                ) : (
                  `تأكيد الطلب والتحويل • ${formatEgp(total)}`
                )}
              </button>
            </form>

            {/* Sticky Order Summary */}
            <div className="luxury-card h-fit sticky top-24 rounded-2xl p-5 sm:p-6">
              <h2 className="mb-4 font-serif text-lg font-extrabold text-primary">ملخص الطلب</h2>

              <div className="space-y-3">
                {items.map((item) => {
                  const liveProd = liveProductsById.get(item.productId);
                  const packPrice = getPackUnitPrice(
                    item.size,
                    liveProd?.price ?? item.product.price,
                    liveProd?.allowPackDiscount ?? true
                  );
                  return (
                    <div key={item.id} className="flex gap-3 border-b border-primary/10 pb-3">
                      <img
                        src={item.product.imageUrl}
                        alt={item.product.name}
                        loading="lazy"
                        decoding="async"
                        className="size-16 rounded-xl border border-primary/15 object-cover bg-muted"
                      />
                      <div className="flex-1 min-w-0">
                        <h3 className="text-sm font-bold truncate">{item.product.name}</h3>
                        <p className="text-xs text-muted-foreground">
                          {item.size} × {item.quantity}
                        </p>
                        <p className="tabular-price mt-1 text-sm font-extrabold text-primary">
                          {formatEgp(packPrice * item.quantity)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 space-y-2 border-t border-primary/15 pt-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">المجموع الفرعي</span>
                  <span className="tabular-price font-semibold">{formatEgp(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {isStorePickup ? "استلام من الستور" : "الشحن"}
                  </span>
                  <span className={`tabular-price font-semibold ${isStorePickup ? "text-emerald-500" : "text-primary"}`}>
                    {isStorePickup
                      ? "بدون شحن (0 ج.م)"
                      : shippingCost === 0
                      ? "مجاناً"
                      : formatEgp(shippingCost)}
                  </span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-primary font-semibold">
                    <span>
                      {isBundleDiscountWinning
                        ? `خصم الباقة التلقائي (${autoBundleMatch.discountPercent}%)`
                        : `الخصم (${appliedCoupon?.discountPercent}%)`}
                    </span>
                    <span className="tabular-price">-{formatEgp(discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-primary/15 pt-3 text-base font-extrabold">
                  <span>الإجمالي</span>
                  <span className="gold-text tabular-price text-xl">{formatEgp(total)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
