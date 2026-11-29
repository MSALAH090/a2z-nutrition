import { useAuth } from "@/_core/hooks/useAuth";
import { useTheme } from "@/contexts/ThemeContext";
import { trpc } from "@/lib/trpc";
import {
  generate2kStudioFromProductImages,
  generateBasaltNicheFromImageUrl,
} from "@/lib/studioCutoutEngine";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  ShoppingBag,
  Clock,
  CheckCircle,
  Truck,
  Package,
  XCircle,
  Phone,
  MapPin,
  User,
  Plus,
  Pencil,
  Trash2,
  Upload,
  ImageOff,
  FileText,
  BadgePercent,
  Bell,
  BellRing,
  Volume2,
  VolumeX,
  Settings,
  Shield,
  LogOut,
  ExternalLink,
  Search,
  RefreshCw,
  RotateCcw,
  AlertTriangle,
  DollarSign,
  Wallet,
  Smartphone,
  Banknote,
  Eye,
  EyeOff,
  CheckCheck,
  Moon,
  Sun,
  MessageCircle,
  Copy,
  TrendingUp,
  LayoutTemplate,
  Calculator,
  Sparkles,
  Crown,
  Printer,
  Download,
  Users,
  Star,
  Send,
  Pause,
  Play,
  X,
} from "lucide-react";
import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import { BrandLogo } from "@/components/BrandLogo";
import { AdminHomeCustomizer } from "@/components/AdminHomeCustomizer";
import { AdminAccountingTab } from "@/components/AdminAccountingTab";
import { AdminAiProductStudio } from "@/components/AdminAiProductStudio";
import { AdminAiCommander } from "@/components/AdminAiCommander";
import { AdminCustomersTab } from "@/components/AdminCustomersTab";
import { AdminReviewsTab } from "@/components/AdminReviewsTab";
import { broadcastStorefrontUpdate } from "@/lib/instantNavigation";
import { exportOrdersToCsv, printOrderInvoice } from "@/lib/orderExports";
import { EGYPT_GOVERNORATES } from "@shared/egyptShipping";
import { PACK_OPTIONS, formatPackWithFlavor, getPackUnitPrice } from "@shared/packPricing";

function formatPrice(value: number) {
  return new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDate(date: Date | string) {
  return new Date(date).toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function generateSlug(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || `product-${Date.now().toString(36)}`;
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5 chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.36);
    });
  } catch {
    // Ignore autoplay restrictions before user interaction
  }
}

function formatWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) {
    return `2${digits}`;
  }
  return digits;
}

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
  "كرياتين",
  "بري وورك أوت وسيترولين",
  "أحماض أمينية واستشفاء",
  "حوارق دهون وطاقة",
  "فيتامينات",
  "صحة وعافية",
  "إكسسوارات الجيم",
];

const statusConfig: Record<string, { label: string; icon: typeof Clock; color: string }> = {
  pending: { label: "قيد الانتظار", icon: Clock, color: "bg-yellow-500/10 text-yellow-500 border-yellow-500/20" },
  awaiting_payment: { label: "بانتظار مراجعة التحويل", icon: Wallet, color: "bg-amber-500/15 text-amber-400 border-amber-500/30" },
  confirmed: { label: "تم التأكيد", icon: CheckCircle, color: "bg-blue-500/10 text-blue-500 border-blue-500/20" },
  shipped: { label: "تم الشحن", icon: Truck, color: "bg-purple-500/10 text-purple-500 border-purple-500/20" },
  delivered: { label: "تم التوصيل", icon: Package, color: "bg-green-500/10 text-green-500 border-green-500/20" },
  returned: { label: "مرتجع بعد الشحن", icon: RefreshCw, color: "bg-orange-500/15 text-orange-400 border-orange-500/30" },
  cancelled: { label: "ملغي", icon: XCircle, color: "bg-red-500/10 text-red-500 border-red-500/20" },
};

const paymentMethodConfig: Record<string, { label: string; icon: typeof Banknote; color: string }> = {
  cod: { label: "الدفع عند الاستلام", icon: Banknote, color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" },
  instapay: { label: "إنستاباي", icon: Wallet, color: "bg-indigo-500/10 text-indigo-400 border-indigo-500/20" },
  vodafone_cash: { label: "فودافون كاش", icon: Smartphone, color: "bg-red-500/10 text-red-400 border-red-500/20" },
};

type ProductFormData = {
  name: string;
  brand: string;
  slug: string;
  description: string;
  price: number;
  compareAtPrice: number | null;
  stock: number;
  costPrice: number;
  imageUrl: string;
  nicheImageUrl: string;
  category: string;
  colorway: string;
  nutritionFacts: string;
  ingredients: string;
  rating: number;
  reviewCount: number;
  isNew: boolean;
  isBestSeller: boolean;
  allowPackDiscount: boolean;
  setAsHero: boolean;
  galleryImages: string[];
  flavors: string[];
  flavorStocks: Record<string, number>;
};

const defaultProductForm: ProductFormData = {
  name: "",
  brand: DEFAULT_BRANDS[0],
  slug: "",
  description: "",
  price: 0,
  compareAtPrice: null,
  stock: 10,
  costPrice: 0,
  imageUrl: "",
  nicheImageUrl: "",
  category: DEFAULT_CATEGORIES[0],
  colorway: "",
  nutritionFacts: "",
  ingredients: "",
  rating: 48,
  reviewCount: 0,
  isNew: true,
  isBestSeller: false,
  allowPackDiscount: true,
  setAsHero: false,
  galleryImages: [],
  flavors: [],
  flavorStocks: {},
};

const SEEN_ORDERS_KEY = "sole-admin-seen-orders";
const SOUND_MUTED_KEY = "sole-admin-sound-muted";

function loadSeenOrderIds(): Set<number> {
  try {
    const raw = localStorage.getItem(SEEN_ORDERS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((n) => typeof n === "number"));
    }
  } catch {
    // ignore storage parse error
  }
  return new Set();
}

function saveSeenOrderIds(ids: Set<number>) {
  try {
    localStorage.setItem(SEEN_ORDERS_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // ignore storage write error
  }
}

function AdminLoginGate({ onSuccess }: { onSuccess: () => void }) {
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [error, setError] = useState("");
  const utils = trpc.useUtils();

  const verifyMutation = trpc.admin.verifyToken.useMutation({
    onSuccess: async (result) => {
      if (result.success) {
        sessionStorage.setItem("sole-admin-token", "verified");
        await utils.auth.me.invalidate();
        toast.success("أهلاً بك في لوحة تحكم الأدمن!");
        onSuccess();
      } else if (result.blocked) {
        setError(result.message || "محاولات كتير جداً. جرب بعد 15 دقيقة.");
      } else {
        setError(result.message || "كود غلط. حاول تاني.");
      }
    },
    onError: (err) => {
      setError(err.message || "حصل خطأ في الاتصال. جرب تاني.");
    },
  });

  const handleVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setError("");
    verifyMutation.mutate({ token: token.trim() });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4" dir="rtl">
      <div className="w-full max-w-md">
        <div className="luxury-hero-card rounded-3xl p-8 text-center">
          <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-primary/40 bg-primary/15 shadow-[0_0_24px_rgba(242,202,80,0.2)]">
            <BrandLogo size={36} />
          </div>
          <h1 className="gold-text font-serif text-2xl font-extrabold">لوحة تحكم الأدمن</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            أدخل كود الأدمن السري للحصول على كافة صلاحيات إدارة المنتجات، الأسعار، والطلبات
          </p>
          <form onSubmit={handleVerify} className="mt-6 space-y-4">
            <div className="relative">
              <input
                type={showToken ? "text" : "password"}
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  setError("");
                }}
                placeholder="أدخل كود الأدمن السري"
                className="w-full rounded-xl border border-primary/25 bg-background/70 px-4 py-3 pl-11 text-center text-base font-mono tracking-wider focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30"
                autoFocus
                disabled={verifyMutation.isPending}
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary"
                aria-label={showToken ? "إخفاء الكود" : "إظهار الكود"}
              >
                {showToken ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {error && <p className="text-sm font-medium text-destructive">{error}</p>}
            <button
              type="submit"
              className="btn-luxury-gold flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm disabled:opacity-60"
              disabled={verifyMutation.isPending || !token.trim()}
            >
              {verifyMutation.isPending ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[#1c1400]" />
                  جاري التحقق وتفعيل الصلاحيات...
                </>
              ) : (
                "دخول لوحة التحكم"
              )}
            </button>
          </form>
          <div className="mt-6 flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
            <span>محمية بكود صاحب المتجر</span>
            <Link href="/">
              <span className="text-primary hover:underline">العودة للمتجر</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, refresh } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!user || user.role !== "admin") {
    return <AdminLoginGate onSuccess={() => refresh()} />;
  }

  return <>{children}</>;
}

function ProductsTab() {
  const utils = trpc.useUtils();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState<ProductFormData>(defaultProductForm);
  const [slugTouched, setSlugTouched] = useState(false);
  const [customBrandMode, setCustomBrandMode] = useState(false);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [quickPriceProduct, setQuickPriceProduct] = useState<{
    id: number;
    name: string;
    price: number;
    compareAtPrice: number | null;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [galleryUrlDraft, setGalleryUrlDraft] = useState("");
  const [flavorDraft, setFlavorDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const galleryFileInputRef = useRef<HTMLInputElement>(null);

  const { data: products, isLoading, refetch } = trpc.admin.products.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const { data: homeConfig } = trpc.settings.homeConfig.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });

  const invalidateProductQueries = async () => {
    broadcastStorefrontUpdate();
    await Promise.all([
      refetch(),
      utils.products.all.invalidate(undefined, { refetchType: "all" }),
      utils.products.list.invalidate(undefined, { refetchType: "all" }),
      utils.products.bestSellers.invalidate(undefined, { refetchType: "all" }),
      utils.products.newArrivals.invalidate(undefined, { refetchType: "all" }),
      utils.products.bySlug.invalidate(undefined, { refetchType: "all" }),
      utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
      utils.admin.inventoryMovements.invalidate(undefined, { refetchType: "all" }),
      utils.admin.aiCommanderBriefing.invalidate(undefined, { refetchType: "all" }),
      utils.settings.homeConfig.invalidate(undefined, { refetchType: "all" }),
    ]);
  };

  const createMutation = trpc.admin.createProduct.useMutation({
    onSuccess: async (created) => {
      const addedCap = (created.stock ?? 0) * (created.costPrice ?? 0);
      toast.success(
        addedCap > 0
          ? `تم إضافة المنتج بنجاح (+${created.stock} علبة • +${formatPrice(addedCap)} أُضيفت تلقائياً لرأس المال)`
          : "تم إضافة المنتج بنجاح وظهوره في المتجر"
      );
      setShowForm(false);
      setFormData(defaultProductForm);
      setSlugTouched(false);
      // Immediately prepend into storefront cache so navigating back shows it at 0ms
      utils.products.all.setData(undefined, (old) => (old ? [created, ...old] : [created]));
      await invalidateProductQueries();
    },
    onError: (err) => toast.error(err.message || "حصل خطأ أثناء إضافة المنتج."),
  });

  const updateMutation = trpc.admin.updateProduct.useMutation({
    onSuccess: async (_res, vars) => {
      toast.success("تم تحديث المنتج بنجاح");
      setShowForm(false);
      setEditingId(null);
      setQuickPriceProduct(null);
      setFormData(defaultProductForm);
      setSlugTouched(false);
      // Immediately patch storefront & admin cache so new price/details reflect at 0ms
      utils.products.all.setData(undefined, (old) =>
        old
          ? old.map((p) =>
              p.id === vars.id
                ? {
                    ...p,
                    ...(vars.name !== undefined ? { name: vars.name } : {}),
                    ...(vars.brand !== undefined ? { brand: vars.brand } : {}),
                    ...(vars.slug !== undefined ? { slug: vars.slug } : {}),
                    ...(vars.description !== undefined ? { description: vars.description } : {}),
                    ...(vars.price !== undefined ? { price: vars.price } : {}),
                    ...(vars.compareAtPrice !== undefined ? { compareAtPrice: vars.compareAtPrice } : {}),
                    ...(vars.imageUrl !== undefined ? { imageUrl: vars.imageUrl } : {}),
                    ...(vars.category !== undefined ? { category: vars.category } : {}),
                    ...(vars.colorway !== undefined ? { colorway: vars.colorway } : {}),
                    ...(vars.nutritionFacts !== undefined ? { nutritionFacts: vars.nutritionFacts } : {}),
                    ...(vars.ingredients !== undefined ? { ingredients: vars.ingredients } : {}),
                    ...(vars.stock !== undefined ? { stock: vars.stock } : {}),
                    ...(vars.isNew !== undefined ? { isNew: vars.isNew ? 1 : 0 } : {}),
                    ...(vars.isBestSeller !== undefined ? { isBestSeller: vars.isBestSeller ? 1 : 0 } : {}),
                    ...(vars.allowPackDiscount !== undefined ? { allowPackDiscount: vars.allowPackDiscount } : {}),
                  }
                : p
            )
          : old
      );
      await invalidateProductQueries();
    },
    onError: (err) => toast.error(err.message || "حصل خطأ أثناء تعديل المنتج."),
  });

  const deleteMutation = trpc.admin.deleteProduct.useMutation({
    onSuccess: async (_res, vars) => {
      toast.success("تم حذف المنتج نهائياً من المتجر");
      setDeleteId(null);
      // Immediately remove from storefront & admin cache at 0ms
      utils.products.all.setData(undefined, (old) =>
        old ? old.filter((p) => p.id !== vars.id) : old
      );
      utils.admin.products.setData(undefined, (old) =>
        old ? old.filter((p) => p.id !== vars.id) : old
      );
      await invalidateProductQueries();
    },
    onError: (err) => toast.error(err.message || "حصل خطأ أثناء حذف المنتج."),
  });

  const uploadMutation = trpc.admin.uploadImage.useMutation({
    onSuccess: (data) => {
      setFormData((prev) => ({ ...prev, imageUrl: data.url }));
      toast.success("تم رفع الصورة بنجاح");
    },
    onError: (err) => toast.error(err.message || "فشل رفع الصورة"),
    onSettled: () => setUploading(false),
  });

  const uploadGalleryMutation = trpc.admin.uploadImage.useMutation({
    onSuccess: (data) => {
      setFormData((prev) => ({
        ...prev,
        galleryImages: prev.galleryImages.includes(data.url)
          ? prev.galleryImages
          : [...prev.galleryImages, data.url].slice(0, 8),
      }));
      toast.success("تم إضافة الصورة إلى معرض المنتج");
    },
    onError: (err) => toast.error(err.message || "فشل رفع الصورة الإضافية"),
    onSettled: () => setUploadingGallery(false),
  });

  const uploadNicheMutation = trpc.admin.uploadImage.useMutation();
  const [generatingNicheSingle, setGeneratingNicheSingle] = useState(false);
  const [batchNicheProgress, setBatchNicheProgress] = useState<string | null>(null);
  const [batchStudio2kProgress, setBatchStudio2kProgress] = useState<string | null>(null);

  const handleGenerateSingleNicheImage = async () => {
    if (!formData.imageUrl.trim()) {
      toast.error("ارفع صورة المنتج الأساسية أولاً");
      return;
    }
    setGeneratingNicheSingle(true);
    try {
      const rendered = await generateBasaltNicheFromImageUrl(formData.imageUrl.trim());
      if (!rendered) {
        toast.error("تعذر تجهيز صورة جدار البازلت من هذه الصورة");
        return;
      }
      const slug = formData.slug.trim() || generateSlug(formData.name || "product");
      const uploaded = await uploadNicheMutation.mutateAsync({
        fileBase64: rendered.base64,
        fileName: `${slug}-basalt-cutout.${rendered.ext}`,
        mimeType: rendered.mimeType,
      });
      setFormData((prev) => ({ ...prev, nicheImageUrl: uploaded.url }));
      toast.success("تم تفريغ العلبة (PNG شفاف) وربطها تلقائياً بتصميم الجدار الصخري!");
    } catch (err: any) {
      toast.error(err?.message || "تعذر تفريغ صورة العلبة للجدار");
    } finally {
      setGeneratingNicheSingle(false);
    }
  };

  const handleBatchGenerateBasaltNiches = async () => {
    if (!products || products.length === 0 || batchNicheProgress) return;
    const needsCutout = products.filter((p) => {
      const u = (p.nicheImageUrl || "").trim().split("?")[0]?.toLowerCase() || "";
      return !u || (!u.endsWith(".png") && !u.startsWith("data:image/png"));
    });
    const targets = needsCutout.length > 0 ? needsCutout : products;
    let done = 0;
    let succeeded = 0;
    setBatchNicheProgress(`0 / ${targets.length}`);
    try {
      for (const prod of targets) {
        done++;
        setBatchNicheProgress(`${done} / ${targets.length}`);
        try {
          const rendered = await generateBasaltNicheFromImageUrl(prod.imageUrl);
          if (!rendered) continue;
          const uploaded = await uploadNicheMutation.mutateAsync({
            fileBase64: rendered.base64,
            fileName: `${prod.slug || `p-${prod.id}`}-basalt-cutout.${rendered.ext}`,
            mimeType: rendered.mimeType,
          });
          await updateMutation.mutateAsync({
            id: prod.id,
            nicheImageUrl: uploaded.url,
          });
          succeeded++;
        } catch {
          // Continue cleanly to next product
        }
      }
      toast.success(`تم تفريغ وحفظ صور العلب (PNG شفاف) لـ ${succeeded} منتج بنجاح!`);
    } finally {
      setBatchNicheProgress(null);
    }
  };

  const handleBatchUpgrade2kStudioImages = async () => {
    if (!products || products.length === 0 || batchStudio2kProgress || batchNicheProgress) return;
    let done = 0;
    let succeeded = 0;
    setBatchStudio2kProgress(`0 / ${products.length}`);
    try {
      for (const prod of products) {
        done++;
        setBatchStudio2kProgress(`${done} / ${products.length}`);
        try {
          const rendered = await generate2kStudioFromProductImages(
            prod.imageUrl,
            prod.nicheImageUrl,
            "obsidian_gold"
          );
          if (!rendered) continue;
          const uploaded = await uploadNicheMutation.mutateAsync({
            fileBase64: rendered.base64,
            fileName: `${prod.slug || `p-${prod.id}`}-studio-2k.${rendered.ext}`,
            mimeType: rendered.mimeType,
          });
          await updateMutation.mutateAsync({
            id: prod.id,
            imageUrl: uploaded.url,
          });
          succeeded++;
        } catch {
          // Continue cleanly to next product
        }
      }
      toast.success(`تمت ترقية ${succeeded} منتج لستايل استوديو 2K الفاخر بنجاح!`);
    } finally {
      setBatchStudio2kProgress(null);
    }
  };

  const handleGalleryFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("حجم الصورة الإضافية يجب أن يكون أقل من 5 ميجا");
      return;
    }
    const allowedMimes = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"] as const;
    type AllowedMime = (typeof allowedMimes)[number];
    const mime = (allowedMimes.includes(file.type as AllowedMime) ? file.type : null) as AllowedMime | null;
    if (!mime) {
      toast.error("صيغة الصورة غير مدعومة");
      return;
    }
    setUploadingGallery(true);
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = (reader.result as string).split(",")[1];
      uploadGalleryMutation.mutate({
        fileBase64: base64,
        fileName: file.name,
        mimeType: mime,
      });
    };
    reader.readAsDataURL(file);
    if (galleryFileInputRef.current) galleryFileInputRef.current.value = "";
  };

  const addFlavorTags = (raw: string) => {
    const parts = raw
      .split(/[,،]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setFormData((prev) => ({
      ...prev,
      flavors: Array.from(new Set([...prev.flavors, ...parts])).slice(0, 12),
    }));
    setFlavorDraft("");
  };

  const updateStockMutation = trpc.admin.updateProductStock.useMutation({
    onMutate: async (vars) => {
      if (typeof vars.stock !== "number") return;
      await utils.admin.products.cancel();
      const prevAdmin = utils.admin.products.getData();
      utils.admin.products.setData(undefined, (old) =>
        old ? old.map((p) => (p.id === vars.id ? { ...p, stock: vars.stock! } : p)) : old
      );
      utils.products.all.setData(undefined, (old) =>
        old ? old.map((p) => (p.id === vars.id ? { ...p, stock: vars.stock! } : p)) : old
      );
      return { prevAdmin };
    },
    onSuccess: async (_data, vars) => {
      await Promise.all([
        invalidateProductQueries(),
        utils.admin.inventoryMovements.invalidate(undefined, { refetchType: "all" }),
      ]);
      if (typeof vars.stock === "number") {
        toast.success(
          vars.stock === 0
            ? "تم تحديث المخزون إلى 0 (نفذت الكمية) وحفظه في الجرد"
            : `تم حفظ المخزون (${vars.stock} عبوة) وتحديث الجرد والحسابات`
        );
      }
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prevAdmin) {
        utils.admin.products.setData(undefined, ctx.prevAdmin);
      }
      toast.error(err.message || "تعذر تحديث الكمية");
    },
  });

  const setHeroMutation = trpc.admin.setHeroProduct.useMutation({
    onSuccess: async (_res, vars) => {
      utils.settings.homeConfig.setData(undefined, (old) =>
        old ? { ...old, heroProductId: vars.productId } : old
      );
      broadcastStorefrontUpdate();
      await utils.settings.homeConfig.invalidate(undefined, { refetchType: "all" });
      toast.success("تم تعيين المنتج على الواجهة الرئيسية بدوران 360° فوراً!");
    },
    onError: (err) => toast.error(err.message || "تعذر تعيين المنتج على الواجهة الرئيسية"),
  });

  const allBrands = useMemo(() => {
    const set = new Set(DEFAULT_BRANDS);
    products?.forEach((p) => p.brand && set.add(p.brand));
    return Array.from(set);
  }, [products]);

  const allCategories = useMemo(() => {
    const set = new Set(DEFAULT_CATEGORIES);
    products?.forEach((p) => p.category && set.add(p.category));
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    if (!products) return [];
    return products.filter((p) => {
      const matchesCat = selectedCategory === "all" || p.category === selectedCategory;
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [products, searchQuery, selectedCategory]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("حجم الصورة كبير جداً (الحد الأقصى 10 ميجا)");
      return;
    }
    const allowedMimes = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"] as const;
    type AllowedMime = (typeof allowedMimes)[number];
    const mime = (allowedMimes.includes(file.type as AllowedMime) ? file.type : null) as AllowedMime | null;
    if (!mime) {
      toast.error("صيغة الصورة غير مدعومة (المسموح: JPG, PNG, WebP, GIF)");
      return;
    }

    setUploading(true);
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = (reader.result as string).split(",")[1];
      uploadMutation.mutate({
        fileBase64: base64,
        fileName: file.name,
        mimeType: mime,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      toast.error("يرجى إدخال اسم المنتج");
      return;
    }
    if (!formData.brand.trim()) {
      toast.error("يرجى اختيار أو كتابة الماركة");
      return;
    }
    if (!formData.category.trim()) {
      toast.error("يرجى اختيار أو كتابة التصنيف");
      return;
    }
    if (!formData.imageUrl.trim()) {
      toast.error("يرجى رفع صورة للمنتج أو لصق رابط الصورة");
      return;
    }
    if (formData.price < 0 || Number.isNaN(formData.price)) {
      toast.error("يرجى إدخال سعر صحيح");
      return;
    }
    const finalSlug = formData.slug.trim() || generateSlug(formData.name);

    const payload = {
      ...formData,
      name: formData.name.trim(),
      brand: formData.brand.trim(),
      category: formData.category.trim(),
      slug: finalSlug,
      description: formData.description.trim(),
      imageUrl: formData.imageUrl.trim(),
      nicheImageUrl: formData.nicheImageUrl.trim() || null,
      compareAtPrice: formData.compareAtPrice && formData.compareAtPrice > 0 ? formData.compareAtPrice : null,
      stock: Math.max(0, Math.floor(Number(formData.stock) || 0)),
      costPrice:
        formData.costPrice > 0
          ? Math.round(Number(formData.costPrice))
          : Math.round(formData.price * 0.65),
      colorway: formData.colorway.trim() || null,
      nutritionFacts: formData.nutritionFacts.trim() || null,
      ingredients: formData.ingredients.trim() || null,
    };

    if (editingId) {
      updateMutation.mutate({ id: editingId, ...payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const openCreate = () => {
    setEditingId(null);
    setFormData(defaultProductForm);
    setSlugTouched(false);
    setCustomBrandMode(false);
    setCustomCategoryMode(false);
    setShowForm(true);
  };

  const openEdit = (product: NonNullable<typeof products>[number]) => {
    setEditingId(product.id);
    setSlugTouched(true);
    setCustomBrandMode(!allBrands.includes(product.brand));
    setCustomCategoryMode(!allCategories.includes(product.category));
    setFormData({
      name: product.name,
      brand: product.brand,
      slug: product.slug,
      description: product.description,
      price: product.price,
      compareAtPrice: product.compareAtPrice ?? null,
      stock: typeof product.stock === "number" ? product.stock : 10,
      costPrice: typeof product.costPrice === "number" ? product.costPrice : Math.round(product.price * 0.65),
      imageUrl: product.imageUrl,
      nicheImageUrl: product.nicheImageUrl || "",
      category: product.category,
      colorway: product.colorway || "",
      nutritionFacts: product.nutritionFacts || "",
      ingredients: product.ingredients || "",
      rating: product.rating,
      reviewCount: product.reviewCount,
      isNew: product.isNew === 1,
      isBestSeller: product.isBestSeller === 1,
      allowPackDiscount: product.allowPackDiscount !== false,
      setAsHero: homeConfig?.heroProductId === product.id,
      galleryImages: Array.isArray(product.galleryImages) ? product.galleryImages : [],
      flavors: Array.isArray(product.flavors) ? product.flavors : [],
      flavorStocks:
        product.flavorStocks && typeof product.flavorStocks === "object"
          ? { ...product.flavorStocks }
          : {},
    });
    setShowForm(true);
  };

  const handleQuickPriceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickPriceProduct) return;
    if (quickPriceProduct.price < 0 || Number.isNaN(quickPriceProduct.price)) {
      toast.error("أدخل سعر صحيح");
      return;
    }
    updateMutation.mutate({
      id: quickPriceProduct.id,
      price: quickPriceProduct.price,
      compareAtPrice:
        quickPriceProduct.compareAtPrice && quickPriceProduct.compareAtPrice > 0
          ? quickPriceProduct.compareAtPrice
          : null,
    });
  };

  return (
    <div>
      {/* Header & Search */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="font-serif text-xl font-bold">إدارة المنتجات والأسعار</h2>
          <p className="text-sm text-muted-foreground">
            {products?.length || 0} منتج في المتجر — أضف، عدّل الأسعار، أو احذف المنتجات بسهولة
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreate}
            className="btn-luxury-gold inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs sm:text-sm"
          >
            <Sparkles className="size-4" />
            <span>إضافة منتج بالذكاء الاصطناعي</span>
          </button>
          <Button onClick={openCreate} size="lg" variant="outline" className="h-10 rounded-xl border-primary/30">
            <Plus className="ml-2 size-4" />
            إضافة يدوية
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            disabled={Boolean(batchNicheProgress) || Boolean(batchStudio2kProgress) || !products?.length}
            onClick={() => void handleBatchGenerateBasaltNiches()}
            className="h-10 rounded-xl border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-xs"
          >
            <Sparkles className="ml-1.5 size-4" />
            {batchNicheProgress
              ? `جاري تفريغ العلب (${batchNicheProgress})...`
              : "تفريغ صور الجدار لكل المنتجات (PNG)"}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            disabled={Boolean(batchStudio2kProgress) || Boolean(batchNicheProgress) || !products?.length}
            onClick={() => void handleBatchUpgrade2kStudioImages()}
            className="h-10 rounded-xl border-primary/45 bg-primary/10 text-primary hover:bg-primary/20 text-xs"
          >
            <Sparkles className="ml-1.5 size-4" />
            {batchStudio2kProgress
              ? `جاري ترقية الصور 2K (${batchStudio2kProgress})...`
              : "ترقية صور المتجر لستايل 2K"}
          </Button>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم المنتج أو الماركة..."
            className="pr-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={selectedCategory === "all" ? "default" : "outline"}
            className="rounded-full text-xs"
            onClick={() => setSelectedCategory("all")}
          >
            الكل ({products?.length || 0})
          </Button>
          {allCategories.map((cat) => (
            <Button
              key={cat}
              size="sm"
              variant={selectedCategory === cat ? "default" : "outline"}
              className="rounded-full text-xs"
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </Button>
          ))}
        </div>
      </div>

      {/* Products Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardContent className="p-4">
                <div className="h-48 bg-muted rounded-lg mb-3" />
                <div className="h-4 bg-muted rounded w-3/4 mb-2" />
                <div className="h-4 bg-muted rounded w-1/2" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="py-20 text-center rounded-2xl border border-dashed border-border">
          <ImageOff className="mx-auto mb-4 size-12 opacity-30" />
          <p className="text-muted-foreground">
            {products && products.length > 0
              ? "مفيش منتجات مطابقة للبحث ده."
              : 'مفيش منتجات لسه. اضغط "إضافة منتج جديد" عشان تبدأ.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProducts.map((product) => (
            <Card key={product.id} className="border-border/50 hover:border-primary/30 transition-colors flex flex-col">
              <CardContent className="p-4 flex-1 flex flex-col">
                <div className="relative">
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-48 object-contain rounded-lg bg-[#0a0c10] p-1"
                  />
                  <div className="absolute top-2 right-2 flex flex-wrap gap-1">
                    {product.stock <= 0 ? (
                      <Badge variant="destructive" className="font-bold">نفذت الكمية (0)</Badge>
                    ) : product.stock <= 3 ? (
                      <Badge className="bg-amber-500 text-black font-bold">متبقي {product.stock} فقط</Badge>
                    ) : (
                      <Badge className="bg-emerald-600 text-white font-bold">متاح: {product.stock} عبوة</Badge>
                    )}
                    {product.isNew === 1 && (
                      <Badge className="bg-primary text-primary-foreground">جديد</Badge>
                    )}
                    {product.isBestSeller === 1 && (
                      <Badge variant="secondary">الأكثر مبيعاً</Badge>
                    )}
                  </div>
                  <Link href={`/products/${product.slug}`}>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="absolute top-2 left-2 size-8 p-0 rounded-full bg-background/80 backdrop-blur"
                      title="معاينة في المتجر"
                    >
                      <ExternalLink className="size-3.5" />
                    </Button>
                  </Link>
                </div>

                <div className="mt-3 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold line-clamp-1">{product.name}</p>
                      <p className="text-xs text-muted-foreground">{product.brand} — {product.category}</p>
                    </div>
                    <div className="text-left shrink-0">
                      <p className="font-serif font-bold text-primary">{formatPrice(product.price)}</p>
                      {product.compareAtPrice && product.compareAtPrice > product.price && (
                        <p className="text-xs text-muted-foreground line-through">
                          {formatPrice(product.compareAtPrice)}
                        </p>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1.5 line-clamp-2">{product.description}</p>

                  {/* Live Stock Control + Capital & Profit Strip (Synced with Accounting) */}
                  <div className="mt-3 rounded-xl border border-primary/15 bg-background/70 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-muted-foreground">المخزون (عدد العلب):</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={product.stock <= 0}
                          onClick={() =>
                            updateStockMutation.mutate({
                              id: product.id,
                              stock: Math.max(0, product.stock - 1),
                            })
                          }
                          className="flex size-7 items-center justify-center rounded-lg border border-primary/25 bg-card text-sm font-bold hover:border-primary hover:text-primary disabled:opacity-40"
                          aria-label="تقليل المخزون"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={0}
                          defaultValue={product.stock}
                          key={`${product.id}-${product.stock}`}
                          onBlur={(e) => {
                            const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                            if (val !== product.stock) {
                              updateStockMutation.mutate({ id: product.id, stock: val });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.currentTarget.blur();
                            }
                          }}
                          className="h-7 w-14 rounded-lg border border-primary/25 bg-card text-center text-xs font-extrabold tabular-price focus:border-primary focus:outline-none"
                          aria-label={`مخزون ${product.name}`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateStockMutation.mutate({
                              id: product.id,
                              stock: product.stock + 1,
                            })
                          }
                          className="flex size-7 items-center justify-center rounded-lg border border-primary/25 bg-card text-sm font-bold hover:border-primary hover:text-primary"
                          aria-label="زيادة المخزون"
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground border-t border-border/50 pt-1.5">
                      <span>التكلفة: <strong className="text-foreground tabular-price">{formatPrice(product.costPrice)}</strong></span>
                      <span>
                        ربح العلبة:{" "}
                        <strong className="text-emerald-400 tabular-price">
                          +{formatPrice(Math.max(0, product.price - product.costPrice))}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Always-visible action buttons (desktop + mobile friendly) */}
                <div className="mt-4 pt-3 border-t border-border/50 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant={homeConfig?.heroProductId === product.id ? "default" : "outline"}
                    disabled={setHeroMutation.isPending}
                    className={
                      homeConfig?.heroProductId === product.id
                        ? "gold-gradient border-0 text-xs font-extrabold w-full"
                        : "border-primary/30 text-primary hover:bg-primary/10 text-xs font-bold w-full"
                    }
                    onClick={() => setHeroMutation.mutate({ productId: product.id })}
                  >
                    <Crown className="ml-1.5 size-3.5" />
                    {homeConfig?.heroProductId === product.id
                      ? "معروض الآن كواجهة رئيسية 360°"
                      : "عرض على الواجهة الرئيسية 360°"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 text-xs"
                    onClick={() =>
                      setQuickPriceProduct({
                        id: product.id,
                        name: product.name,
                        price: product.price,
                        compareAtPrice: product.compareAtPrice ?? null,
                      })
                    }
                  >
                    <DollarSign className="ml-1 size-3.5 text-primary" />
                    تغيير السعر
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1 text-xs"
                    onClick={() => openEdit(product)}
                  >
                    <Pencil className="ml-1 size-3.5" />
                    تعديل
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    className="px-2.5"
                    aria-label={`حذف ${product.name}`}
                    onClick={() => setDeleteId(product.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Quick Price Change Dialog */}
      <Dialog open={!!quickPriceProduct} onOpenChange={(open) => !open && setQuickPriceProduct(null)}>
        <DialogContent className="max-w-sm" dir="rtl">
          <DialogHeader>
            <DialogTitle>تغيير السعر السريع</DialogTitle>
            <DialogDescription>{quickPriceProduct?.name}</DialogDescription>
          </DialogHeader>
          {quickPriceProduct && (
            <form onSubmit={handleQuickPriceSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label>السعر الجديد (ج.م)</Label>
                <Input
                  type="number"
                  min={0}
                  required
                  autoFocus
                  value={quickPriceProduct.price}
                  onChange={(e) =>
                    setQuickPriceProduct({ ...quickPriceProduct, price: Number(e.target.value) })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>السعر قبل الخصم (اختياري — اتركه فارغاً لإلغاء الخصم)</Label>
                <Input
                  type="number"
                  min={0}
                  value={quickPriceProduct.compareAtPrice ?? ""}
                  onChange={(e) =>
                    setQuickPriceProduct({
                      ...quickPriceProduct,
                      compareAtPrice: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="بدون خصم"
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setQuickPriceProduct(null)}>
                  إلغاء
                </Button>
                <Button type="submit" disabled={updateMutation.isPending}>
                  {updateMutation.isPending ? "جاري الحفظ..." : "حفظ السعر"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Add/Edit Full Product Dialog */}
      <Dialog
        open={showForm}
        onOpenChange={(open) => {
          if (!open) {
            setShowForm(false);
            setEditingId(null);
            setFormData(defaultProductForm);
            setSlugTouched(false);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle>{editingId ? "تعديل بيانات المنتج" : "إضافة منتج جديد"}</DialogTitle>
            <DialogDescription>
              {editingId ? "عدّل أي بيانات أو سعر أو صورة للمنتج" : "أدخل بيانات المنتج الجديد ليظهر فوراً في المتجر"}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Gemini AI Product Studio — auto-cutout, luxury studio redesign & full metadata fill */}
            <AdminAiProductStudio
              onApplyProduct={(aiData) => {
                setCustomBrandMode(!allBrands.includes(aiData.brand));
                setCustomCategoryMode(!allCategories.includes(aiData.category));
                setSlugTouched(false);
                setFormData((prev) => ({
                  ...prev,
                  name: aiData.name,
                  brand: aiData.brand,
                  category: aiData.category,
                  slug: aiData.slug,
                  description: aiData.description,
                  colorway: aiData.colorway,
                  nutritionFacts: aiData.nutritionFacts,
                  ingredients: aiData.ingredients,
                  price: aiData.price,
                  costPrice: Math.round(aiData.price * 0.68),
                  stock: prev.stock > 0 ? prev.stock : 10,
                  imageUrl: aiData.imageUrl,
                  nicheImageUrl: aiData.nicheImageUrl || prev.nicheImageUrl,
                }));
              }}
              onSelectImageUrl={(url) =>
                setFormData((prev) => ({ ...prev, imageUrl: url }))
              }
              onSelectNicheImageUrl={(url) =>
                setFormData((prev) => ({ ...prev, nicheImageUrl: url }))
              }
            />

            {/* Image Upload (Normal Storefront Style + Dedicated Basalt Wall Style) */}
            <div className="space-y-3">
              <div className="space-y-2">
                <Label>صورة المنتج للمتجر والسوق العادي *</Label>
                <div className="flex gap-3 items-start">
                  <div className="w-24 h-24 rounded-lg bg-[#0a0c10] border border-border flex items-center justify-center overflow-hidden shrink-0">
                    {formData.imageUrl ? (
                      <img src={formData.imageUrl} alt="preview" className="w-full h-full object-contain" />
                    ) : (
                      <ImageOff className="size-8 opacity-30" />
                    )}
                  </div>
                  <div className="flex flex-col gap-2 flex-1">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="w-full"
                    >
                      {uploading ? (
                        <>
                          <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-primary ml-2" />
                          جاري رفع الصورة...
                        </>
                      ) : (
                        <>
                          <Upload className="ml-2 size-3.5" />
                          رفع صورة من الجهاز
                        </>
                      )}
                    </Button>
                    <Input
                      placeholder="أو الصق رابط الصورة مباشرة (https://...)"
                      value={formData.imageUrl}
                      onChange={(e) => setFormData((prev) => ({ ...prev, imageUrl: e.target.value }))}
                      dir="ltr"
                    />
                  </div>
                </div>
              </div>

              {/* Dedicated Transparent Bottle Cutout Slot for Basalt Wall (Auto-populated by AI Studio!) */}
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-xs font-extrabold text-emerald-300">
                    صورة العلبة المفرّغة فقط (PNG شفاف لتصميم الجدار الصخري الجديد)
                  </Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={generatingNicheSingle || !formData.imageUrl}
                    onClick={() => void handleGenerateSingleNicheImage()}
                    className="h-7 text-[11px] border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15"
                  >
                    <Sparkles className="ml-1 size-3" />
                    {generatingNicheSingle ? "جاري تفريغ العلبة..." : "تفريغ تلقائي من صورة المنتج (PNG)"}
                  </Button>
                </div>
                <div className="flex gap-3 items-center">
                  <div
                    className="w-16 h-20 rounded-md border border-emerald-500/30 flex items-center justify-center overflow-hidden shrink-0 p-1"
                    style={{
                      backgroundImage:
                        "repeating-conic-gradient(#1a1d24 0% 25%, #0f1116 0% 50%)",
                      backgroundSize: "10px 10px",
                    }}
                  >
                    {formData.nicheImageUrl ? (
                      <img
                        src={formData.nicheImageUrl}
                        alt="transparent bottle cutout preview"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <ImageOff className="size-5 opacity-30" />
                    )}
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <Input
                      placeholder="صورة العلبة مفرّغة PNG فقط (تُنشأ تلقائياً بالذكاء الاصطناعي أو الصق رابطاً)"
                      value={formData.nicheImageUrl}
                      onChange={(e) => setFormData((prev) => ({ ...prev, nicheImageUrl: e.target.value }))}
                      className="h-8 text-xs"
                      dir="ltr"
                    />
                    {formData.nicheImageUrl && (
                      <button
                        type="button"
                        onClick={() => setFormData((prev) => ({ ...prev, nicheImageUrl: "" }))}
                        className="text-[11px] text-destructive hover:underline"
                      >
                        مسح صورة العلبة المفرّغة
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Name */}
            <div className="space-y-2">
              <Label>اسم المنتج *</Label>
              <Input
                required
                value={formData.name}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setFormData((p) => ({
                    ...p,
                    name: nextName,
                    slug: !slugTouched && !editingId ? generateSlug(nextName) : p.slug,
                  }));
                }}
                placeholder="مثال: Gold Standard Whey 2kg"
              />
            </div>

            {/* Brand + Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>الماركة *</Label>
                  <button
                    type="button"
                    onClick={() => setCustomBrandMode((v) => !v)}
                    className="text-xs text-primary hover:underline"
                  >
                    {customBrandMode ? "اختيار من القائمة" : "+ ماركة جديدة"}
                  </button>
                </div>
                {customBrandMode ? (
                  <Input
                    required
                    value={formData.brand}
                    onChange={(e) => setFormData((p) => ({ ...p, brand: e.target.value }))}
                    placeholder="اكتب اسم الماركة..."
                  />
                ) : (
                  <Select
                    value={formData.brand}
                    onValueChange={(v) => setFormData((p) => ({ ...p, brand: v }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="اختار الماركة" />
                    </SelectTrigger>
                    <SelectContent>
                      {allBrands.map((b) => (
                        <SelectItem key={b} value={b}>{b}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>التصنيف *</Label>
                  <button
                    type="button"
                    onClick={() => setCustomCategoryMode((v) => !v)}
                    className="text-xs text-primary hover:underline"
                  >
                    {customCategoryMode ? "اختيار من القائمة" : "+ تصنيف جديد"}
                  </button>
                </div>
                {customCategoryMode ? (
                  <Input
                    required
                    value={formData.category}
                    onChange={(e) => setFormData((p) => ({ ...p, category: e.target.value }))}
                    placeholder="اكتب اسم التصنيف..."
                  />
                ) : (
                  <Select
                    value={formData.category}
                    onValueChange={(v) => setFormData((p) => ({ ...p, category: v }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="اختار التصنيف" />
                    </SelectTrigger>
                    <SelectContent>
                      {allCategories.map((c) => (
                        <SelectItem key={c} value={c}>{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>

            {/* Price */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>السعر (ج.م) *</Label>
                <Input
                  required
                  type="number"
                  min={0}
                  value={formData.price}
                  onChange={(e) => setFormData((p) => ({ ...p, price: Number(e.target.value) }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-2">
                <Label>السعر قبل الخصم (اختياري)</Label>
                <Input
                  type="number"
                  min={0}
                  value={formData.compareAtPrice ?? ""}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      compareAtPrice: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  placeholder="اتركه فارغاً بدون خصم"
                />
              </div>
            </div>

            {/* Stock + Cost Price (Synced directly with Accounting & Storefront Out-of-Stock) */}
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-extrabold text-primary">
                  المخزون والتكلفة (مربوط تلقائياً بالحسابات ورأس المال ونفاد الكمية)
                </Label>
                {formData.stock <= 0 && (
                  <Badge variant="destructive" className="text-[10px]">سيظهر: نفذت الكمية</Badge>
                )}
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">الكمية المتاحة (عدد العلب) *</Label>
                  <Input
                    required
                    type="number"
                    min={0}
                    value={formData.stock}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, stock: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))
                    }
                    placeholder="10"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">سعر التكلفة / الشراء للعلبة (ج.م)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={formData.costPrice || ""}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, costPrice: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    placeholder={formData.price > 0 ? String(Math.round(formData.price * 0.65)) : "0"}
                  />
                </div>
              </div>
              {formData.price > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground border-t border-primary/15 pt-2">
                  <span>
                    صافي ربح العلبة:{" "}
                    <strong className="text-emerald-400 tabular-price">
                      {formatPrice(
                        Math.max(
                          0,
                          formData.price - (formData.costPrice > 0 ? formData.costPrice : Math.round(formData.price * 0.65))
                        )
                      )}
                    </strong>
                  </span>
                  <span>
                    رأس مال كمية هذا المنتج:{" "}
                    <strong className="text-primary tabular-price">
                      {formatPrice(
                        formData.stock * (formData.costPrice > 0 ? formData.costPrice : Math.round(formData.price * 0.65))
                      )}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            {/* Slug + Colorway */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>الرابط المختصر (Slug)</Label>
                <Input
                  required
                  value={formData.slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setFormData((p) => ({ ...p, slug: e.target.value }));
                  }}
                  placeholder="gold-standard-whey-2kg"
                  dir="ltr"
                />
              </div>
              <div className="space-y-2">
                <Label>حجم العبوة أو النكهة</Label>
                <Input
                  value={formData.colorway}
                  onChange={(e) => setFormData((p) => ({ ...p, colorway: e.target.value }))}
                  placeholder="مثال: 2 كجم — شوكولاتة"
                />
              </div>
            </div>

            {/* Extra Gallery Images + Flavors */}
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3.5 space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-xs font-extrabold text-primary">
                    معرض صور إضافية (جدول القيم الغذائية / زوايا أخرى — حتى 8 صور)
                  </Label>
                  <input
                    ref={galleryFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={handleGalleryFileChange}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={uploadingGallery || formData.galleryImages.length >= 8}
                    onClick={() => galleryFileInputRef.current?.click()}
                    className="h-8 text-xs"
                  >
                    <Upload className="ml-1 size-3.5" />
                    {uploadingGallery ? "جاري الرفع..." : "رفع صورة إضافية"}
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Input
                    value={galleryUrlDraft}
                    onChange={(e) => setGalleryUrlDraft(e.target.value)}
                    placeholder="أو الصق رابط صورة إضافية (https://...)"
                    className="h-9 text-xs"
                    dir="ltr"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-9 text-xs shrink-0"
                    onClick={() => {
                      const u = galleryUrlDraft.trim();
                      if (!u) return;
                      setFormData((p) => ({
                        ...p,
                        galleryImages: p.galleryImages.includes(u)
                          ? p.galleryImages
                          : [...p.galleryImages, u].slice(0, 8),
                      }));
                      setGalleryUrlDraft("");
                    }}
                  >
                    إضافة
                  </Button>
                </div>
                {formData.galleryImages.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {formData.galleryImages.map((url) => (
                      <div key={url} className="relative size-14 rounded-lg border border-primary/30 overflow-hidden bg-background">
                        <img src={url} alt="" className="size-full object-cover" />
                        <button
                          type="button"
                          aria-label="حذف الصورة"
                          onClick={() =>
                            setFormData((p) => ({
                              ...p,
                              galleryImages: p.galleryImages.filter((u) => u !== url),
                            }))
                          }
                          className="absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-full bg-black/75 text-white hover:bg-destructive"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-primary/15 pt-3">
                <Label className="text-xs font-extrabold text-primary">
                  النكهات / المتغيرات المتاحة (اختياري — مثال: شوكولاتة، فانيليا، فراولة)
                </Label>
                <div className="flex gap-2">
                  <Input
                    value={flavorDraft}
                    onChange={(e) => setFlavorDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addFlavorTags(flavorDraft);
                      }
                    }}
                    placeholder="اكتب نكهة أو أكثر مفصولة بفاصلة ثم اضغط إضافة"
                    className="h-9 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-9 text-xs shrink-0"
                    onClick={() => addFlavorTags(flavorDraft)}
                  >
                    إضافة نكهة
                  </Button>
                </div>
                {formData.flavors.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {formData.flavors.map((fl) => (
                        <span
                          key={fl}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-background px-2.5 py-0.5 text-xs font-semibold"
                        >
                          {fl}
                          <button
                            type="button"
                            aria-label={`حذف ${fl}`}
                            onClick={() =>
                              setFormData((p) => {
                                const nextFlavors = p.flavors.filter((x) => x !== fl);
                                const nextStocks = { ...p.flavorStocks };
                                delete nextStocks[fl];
                                const hasRemaining = Object.keys(nextStocks).length > 0;
                                const nextTotal = hasRemaining
                                  ? Object.values(nextStocks).reduce((s, n) => s + n, 0)
                                  : p.stock;
                                return {
                                  ...p,
                                  flavors: nextFlavors,
                                  flavorStocks: nextStocks,
                                  stock: nextTotal,
                                };
                              })
                            }
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>

                    <div className="rounded-lg border border-primary/15 bg-background/60 p-2.5 space-y-2">
                      <p className="text-[11px] font-bold text-primary">
                        توزيع المخزون لكل نكهة (اختياري — يجمع الإجمالي تلقائياً)
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {formData.flavors.map((fl) => (
                          <div key={`stock-${fl}`} className="flex items-center justify-between gap-1.5 rounded-md border border-border bg-card px-2 py-1">
                            <span className="text-[11px] font-medium truncate">{fl}</span>
                            <Input
                              type="number"
                              min={0}
                              value={formData.flavorStocks[fl] ?? ""}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setFormData((p) => {
                                  const nextStocks = { ...p.flavorStocks };
                                  if (raw === "") {
                                    delete nextStocks[fl];
                                  } else {
                                    nextStocks[fl] = Math.max(0, Math.floor(Number(raw) || 0));
                                  }
                                  const hasAny = Object.keys(nextStocks).length > 0;
                                  const sum = Object.values(nextStocks).reduce((s, n) => s + n, 0);
                                  return {
                                    ...p,
                                    flavorStocks: nextStocks,
                                    stock: hasAny ? sum : p.stock,
                                  };
                                });
                              }}
                              placeholder="تلقائي"
                              className="h-7 w-16 text-center text-xs tabular-price px-1"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Description */}
            <div className="space-y-2">
              <Label>الوصف *</Label>
              <Textarea
                required
                value={formData.description}
                onChange={(e) => setFormData((p) => ({ ...p, description: e.target.value }))}
                placeholder="وصف تفصيلي للمنتج وفوائده وطريقة الاستخدام..."
                rows={3}
              />
            </div>

            {/* Nutrition + Ingredients */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>القيم الغذائية</Label>
                <Textarea
                  value={formData.nutritionFacts}
                  onChange={(e) => setFormData((p) => ({ ...p, nutritionFacts: e.target.value }))}
                  placeholder="مثال: كل حصة: بروتين 24 جم، كربوهيدرات 3 جم..."
                  rows={3}
                />
              </div>
              <div className="space-y-2">
                <Label>المكونات</Label>
                <Textarea
                  value={formData.ingredients}
                  onChange={(e) => setFormData((p) => ({ ...p, ingredients: e.target.value }))}
                  placeholder="اكتب المكونات والتحذيرات هنا..."
                  rows={3}
                />
              </div>
            </div>

            {/* Rating + Reviews */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>التقييم (0 - 50، مثال: 48 = 4.8★)</Label>
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={formData.rating}
                  onChange={(e) =>
                    setFormData((p) => ({
                      ...p,
                      rating: Math.min(50, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>عدد التقييمات</Label>
                <Input
                  type="number"
                  min={0}
                  value={formData.reviewCount}
                  onChange={(e) => setFormData((p) => ({ ...p, reviewCount: Number(e.target.value) }))}
                />
              </div>
            </div>

            {/* Checkboxes */}
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap gap-6">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="isNew"
                    checked={formData.isNew}
                    onCheckedChange={(v) => setFormData((p) => ({ ...p, isNew: !!v }))}
                  />
                  <Label htmlFor="isNew" className="text-sm cursor-pointer">منتج جديد (وصل حديثاً)</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="isBestSeller"
                    checked={formData.isBestSeller}
                    onCheckedChange={(v) => setFormData((p) => ({ ...p, isBestSeller: !!v }))}
                  />
                  <Label htmlFor="isBestSeller" className="text-sm cursor-pointer">الأكثر مبيعاً</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="allowPackDiscount"
                    checked={formData.allowPackDiscount}
                    onCheckedChange={(v) => setFormData((p) => ({ ...p, allowPackDiscount: !!v }))}
                  />
                  <Label htmlFor="allowPackDiscount" className="text-sm cursor-pointer">
                    تفعيل خصم الباكات التلقائي (5% للعبوتين و10% لـ 3 عبوات)
                  </Label>
                </div>
              </div>

              <label
                htmlFor="setAsHero"
                className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-primary/35 bg-primary/10 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-primary"
              >
                <Checkbox
                  id="setAsHero"
                  checked={formData.setAsHero}
                  onCheckedChange={(v) => setFormData((p) => ({ ...p, setAsHero: !!v }))}
                />
                <Crown className="size-4 shrink-0" />
                <span>اجعل هذا المنتج هو الواجهة الرئيسية (Hero) ويدور 360° تلقائياً فور الحفظ</span>
              </label>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                  setFormData(defaultProductForm);
                }}
              >
                إلغاء
              </Button>
              <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending}>
                {createMutation.isPending || updateMutation.isPending ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary-foreground ml-2" />
                    جاري الحفظ...
                  </>
                ) : editingId ? (
                  "حفظ التعديلات"
                ) : (
                  "إضافة المنتج"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>تأكيد حذف المنتج</AlertDialogTitle>
            <AlertDialogDescription>
              هل أنت متأكد إنك عايز تحذف المنتج ده نهائياً من المتجر؟ الإجراء ده مش هينفع تتراجع عنه.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteId && deleteMutation.mutate({ id: deleteId })}
              className="bg-destructive text-destructive-foreground"
            >
              {deleteMutation.isPending ? "جاري الحذف..." : "نعم، احذف المنتج"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type AdminOrder = {
  id: number;
  userId: number;
  status: "pending" | "awaiting_payment" | "confirmed" | "shipped" | "delivered" | "returned" | "cancelled";
  total: number;
  subtotal?: number;
  shippingCost?: number;
  discountAmount?: number;
  couponCode?: string | null;
  paymentReceiptUrl?: string | null;
  paymentReference?: string | null;
  shippingName: string;
  shippingPhone: string;
  shippingCity: string;
  shippingAddress: string;
  shippingZip: string | null;
  shippingNotes: string | null;
  paymentMethod: string;
  createdAt: Date;
  userName: string | null;
  items: {
    id: number;
    orderId: number;
    productId: number;
    quantity: number;
    size: string;
    price: number;
    productName: string;
    imageUrl: string;
  }[];
};

const ORDERS_PAGE_SIZE = 20;

function OrdersTab({
  orders,
  isLoading,
  isFetching,
  refetch,
  unreadOrderIds,
  highlightedOrderId,
  onMarkSeen,
}: {
  orders: AdminOrder[] | undefined;
  isLoading: boolean;
  isFetching: boolean;
  refetch: () => void;
  unreadOrderIds: Set<number>;
  highlightedOrderId: number | null;
  onMarkSeen: (id: number) => void;
}) {
  const utils = trpc.useUtils();
  const { data: catalogProducts = [] } = trpc.admin.products.useQuery();
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  // POS Quick Manual Order Dialog state
  const [posOpen, setPosOpen] = useState(false);
  const [posForm, setPosForm] = useState({
    customerName: "",
    customerPhone: "",
    city: "القاهرة",
    address: "",
    notes: "",
    paymentMethod: "cod" as "cod" | "instapay" | "vodafone_cash",
    status: "confirmed" as "pending" | "awaiting_payment" | "confirmed" | "shipped" | "delivered",
    customDiscount: 0,
    shippingCost: 0,
  });
  const [posItems, setPosItems] = useState<Array<{ productId: number; packLabel: string; flavor: string; quantity: number }>>([]);
  const [posPickProductId, setPosPickProductId] = useState<number>(0);

  // Edit Order Details Dialog state
  const [editingOrder, setEditingOrder] = useState<AdminOrder | null>(null);
  const [editOrderForm, setEditOrderForm] = useState({
    shippingName: "",
    shippingPhone: "",
    shippingCity: "",
    shippingAddress: "",
    shippingNotes: "",
  });

  // Pre-launch Reset Test Orders Dialog state
  const [resetOrdersOpen, setResetOrdersOpen] = useState(false);
  const [resetOrdersRestoreStock, setResetOrdersRestoreStock] = useState(false);
  const [resetOrdersCoupons, setResetOrdersCoupons] = useState(true);
  const [resetOrdersCarts, setResetOrdersCarts] = useState(true);

  const resetTestOrdersMutation = trpc.admin.resetTestOrders.useMutation({
    onSuccess: async (res) => {
      setResetOrdersOpen(false);
      refetch();
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.admin.orders.invalidate(undefined, { refetchType: "all" }),
        utils.admin.pendingOrdersCount.invalidate(undefined, { refetchType: "all" }),
        utils.admin.products.invalidate(undefined, { refetchType: "all" }),
        utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
        utils.admin.inventoryMovements.invalidate(undefined, { refetchType: "all" }),
        utils.admin.customers.invalidate(undefined, { refetchType: "all" }),
        utils.admin.coupons.invalidate(undefined, { refetchType: "all" }),
        utils.admin.aiCommanderBriefing.invalidate(undefined, { refetchType: "all" }),
        utils.products.all.invalidate(undefined, { refetchType: "all" }),
      ]);
      toast.success(
        `تم تصفير ${res.deletedOrdersCount} طلب تجريبي بنجاح وإعادة الترقيم ليبدأ أول طلب حقيقي من #1 ✨`
      );
    },
    onError: (err) => toast.error(err.message || "تعذر تصفير الطلبات التجريبية"),
  });

  const updateStatusMutation = trpc.admin.updateOrderStatus.useMutation({
    onSuccess: async (_, vars) => {
      onMarkSeen(vars.orderId);
      refetch();
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.admin.products.invalidate(undefined, { refetchType: "all" }),
        utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
        utils.admin.inventoryMovements.invalidate(undefined, { refetchType: "all" }),
        utils.admin.customers.invalidate(undefined, { refetchType: "all" }),
        utils.admin.pendingOrdersCount.invalidate(undefined, { refetchType: "all" }),
        utils.products.all.invalidate(undefined, { refetchType: "all" }),
      ]);
      if (vars.status === "cancelled" || vars.status === "returned") {
        toast.success(
          vars.status === "returned"
            ? `تم تسجيل الطلب #${vars.orderId} كمرتجع بعد الشحن وإعادة الكميات للمخزون`
            : `تم إلغاء الطلب #${vars.orderId} وإرجاع الكميات للمخزون تلقائياً`
        );
      } else {
        toast.success(`تم تحديث حالة الطلب #${vars.orderId} ومزامنة المخزون والحسابات`);
      }
    },
    onError: (err) => toast.error(err.message || "حصل خطأ أثناء تحديث الحالة."),
  });

  const updateOrderDetailsMutation = trpc.admin.updateOrderDetails.useMutation({
    onSuccess: async () => {
      toast.success("تم تحديث بيانات الطلب والعميل بنجاح");
      setEditingOrder(null);
      refetch();
    },
    onError: (err) => toast.error(err.message || "تعذر تعديل بيانات الطلب"),
  });

  const createManualOrderMutation = trpc.admin.createManualOrder.useMutation({
    onSuccess: async (created) => {
      toast.success(`تم تسجيل الطلب اليدوي #${created.id} وخصم المخزون بنجاح`);
      setPosOpen(false);
      setPosItems([]);
      setPosForm({
        customerName: "",
        customerPhone: "",
        city: "القاهرة",
        address: "",
        notes: "",
        paymentMethod: "cod",
        status: "confirmed",
        customDiscount: 0,
        shippingCost: 0,
      });
      refetch();
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.admin.products.invalidate(undefined, { refetchType: "all" }),
        utils.admin.getAccounting.invalidate(undefined, { refetchType: "all" }),
        utils.admin.inventoryMovements.invalidate(undefined, { refetchType: "all" }),
        utils.admin.customers.invalidate(undefined, { refetchType: "all" }),
        utils.products.all.invalidate(undefined, { refetchType: "all" }),
      ]);
    },
    onError: (err) => toast.error(err.message || "تعذر تسجيل الطلب اليدوي"),
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [filterStatus, searchQuery]);

  useEffect(() => {
    if (!highlightedOrderId) return;
    setFilterStatus("all");
    setSearchQuery("");
    setCurrentPage(1);
    const el = document.getElementById(`admin-order-${highlightedOrderId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedOrderId]);

  const statusCounts = useMemo(() => {
    const list = orders ?? [];
    return {
      all: list.length,
      awaiting_payment: list.filter((o) => o.status === "awaiting_payment").length,
      pending: list.filter((o) => o.status === "pending").length,
      confirmed: list.filter((o) => o.status === "confirmed").length,
      shipped: list.filter((o) => o.status === "shipped").length,
      delivered: list.filter((o) => o.status === "delivered").length,
      returned: list.filter((o) => o.status === "returned").length,
      cancelled: list.filter((o) => o.status === "cancelled").length,
    };
  }, [orders]);

  const activeRevenue = useMemo(() => {
    return (orders ?? [])
      .filter((o) => o.status !== "cancelled" && o.status !== "returned")
      .reduce((sum, o) => sum + Math.max(0, o.total - (o.shippingCost ?? 0)), 0);
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const list = orders ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((o) => {
      const matchesStatus = filterStatus === "all" || o.status === filterStatus;
      const matchesQuery =
        !q ||
        String(o.id).includes(q) ||
        o.shippingName.toLowerCase().includes(q) ||
        o.shippingPhone.toLowerCase().includes(q) ||
        o.shippingCity.toLowerCase().includes(q) ||
        (o.userName?.toLowerCase().includes(q) ?? false);
      return matchesStatus && matchesQuery;
    });
  }, [orders, filterStatus, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOrders = useMemo(() => {
    const start = (safePage - 1) * ORDERS_PAGE_SIZE;
    return filteredOrders.slice(start, start + ORDERS_PAGE_SIZE);
  }, [filteredOrders, safePage]);

  const posCatalogById = useMemo(
    () => new Map(catalogProducts.map((p) => [p.id, p])),
    [catalogProducts]
  );
  const posSubtotal = useMemo(() => {
    return posItems.reduce((sum, it) => {
      const p = posCatalogById.get(it.productId);
      if (!p) return sum;
      const unit = getPackUnitPrice(
        formatPackWithFlavor(it.packLabel, it.flavor),
        p.price,
        p.allowPackDiscount !== false
      );
      return sum + unit * it.quantity;
    }, 0);
  }, [posItems, posCatalogById]);
  const posTotal = Math.max(0, posSubtotal - posForm.customDiscount + posForm.shippingCost);

  const nextActionMap: Record<string, { label: string; nextStatus: AdminOrder["status"] }> = {
    awaiting_payment: { label: "تأكيد استلام التحويل", nextStatus: "confirmed" },
    pending: { label: "تأكيد الطلب", nextStatus: "confirmed" },
    confirmed: { label: "تم الشحن", nextStatus: "shipped" },
    shipped: { label: "تم التوصيل", nextStatus: "delivered" },
  };

  return (
    <div>
      {/* Revenue & Status Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
        <Card className="border-primary/30 bg-primary/5 col-span-2 md:col-span-1 lg:col-span-2">
          <CardContent className="pt-4 pb-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">مبيعات المنتجات (بدون الملغي والمرتجع)</p>
              <TrendingUp className="size-4 text-primary" />
            </div>
            <p className="font-serif text-2xl font-bold mt-1 text-primary">{formatPrice(activeRevenue)}</p>
          </CardContent>
        </Card>
        {[
          { label: "كل الطلبات", count: statusCounts.all, color: "text-foreground" },
          { label: "قيد الانتظار / مراجعة", count: statusCounts.pending + statusCounts.awaiting_payment, color: "text-yellow-500" },
          { label: "تم الشحن", count: statusCounts.shipped, color: "text-purple-500" },
          { label: "تم التوصيل", count: statusCounts.delivered, color: "text-green-500" },
        ].map((stat) => (
          <Card key={stat.label} className="border-border/50">
            <CardContent className="pt-4 pb-3">
              <p className="text-xs text-muted-foreground">{stat.label}</p>
              <p className={`font-serif text-2xl font-bold mt-1 ${stat.color}`}>{stat.count}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Search + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث برقم الطلب، اسم العميل، الموبايل، أو المدينة..."
            className="pr-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => {
              if (catalogProducts.length > 0 && posItems.length === 0) {
                const first = catalogProducts.find((p) => p.stock > 0) || catalogProducts[0];
                if (first) {
                  setPosPickProductId(first.id);
                  setPosItems([
                    {
                      productId: first.id,
                      packLabel: PACK_OPTIONS[0].label,
                      flavor: first.flavors?.[0] || "",
                      quantity: 1,
                    },
                  ]);
                }
              }
              setPosOpen(true);
            }}
            className="btn-luxury-gold h-9 rounded-xl px-3.5 text-xs"
          >
            <Plus className="ml-1 size-3.5" />
            بيع يدوي سريع (POS)
          </Button>
          <Badge variant="outline" className="text-xs px-3 py-1 bg-primary/10 text-primary border-primary/20">
            مزامنة ذكية خفيفة
          </Badge>
          <Button
            variant="outline"
            size="sm"
            disabled={filteredOrders.length === 0}
            onClick={() => {
              exportOrdersToCsv(filteredOrders);
              toast.success(`تم تصدير ${filteredOrders.length} طلب إلى ملف Excel/CSV`);
            }}
          >
            <Download className="ml-1.5 size-3.5" />
            تصدير Excel
          </Button>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`ml-1.5 size-3.5 ${isFetching ? "animate-spin" : ""}`} />
            تحديث
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setResetOrdersOpen(true)}
            className="border-destructive/45 bg-destructive/8 text-destructive hover:bg-destructive/15"
          >
            <RotateCcw className="ml-1.5 size-3.5" />
            تصفير الطلبات التجريبية
          </Button>
        </div>
      </div>

      {/* Confirmation Dialog for Wiping Pre-Launch Test Orders */}
      <Dialog open={resetOrdersOpen} onOpenChange={(o) => !resetTestOrdersMutation.isPending && setResetOrdersOpen(o)}>
        <DialogContent className="max-w-lg" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-serif text-lg font-extrabold text-destructive">
              <RotateCcw className="size-5" />
              تصفير جميع الطلبات التجريبية والبدء من #1
            </DialogTitle>
            <DialogDescription className="text-right text-xs leading-relaxed">
              هذا الإجراء يمسح كل الطلبات التجريبية الحالية ({statusCounts.all} طلب) وإيصالاتها التجريبية، ويعيد ترقيم الطلبات ليبدأ أول طلب حقيقي بعد النشر من <strong>#1</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5 text-xs">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background/60 p-3">
              <input
                type="checkbox"
                checked={resetOrdersCoupons}
                onChange={(e) => setResetOrdersCoupons(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span>
                <strong className="block text-foreground">تصفير عدّاد استخدامات الكوبونات (usedCount = 0)</strong>
                <span className="text-[11px] text-muted-foreground">
                  حتى لا تُحسب تجاربك السابقة من الحد الأقصى للكوبونات.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background/60 p-3">
              <input
                type="checkbox"
                checked={resetOrdersCarts}
                onChange={(e) => setResetOrdersCarts(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span>
                <strong className="block text-foreground">مسح السلات التجريبية المفتوحة</strong>
                <span className="text-[11px] text-muted-foreground">
                  ينظف السلات القديمة من فترة التجربة.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-background/60 p-3">
              <input
                type="checkbox"
                checked={resetOrdersRestoreStock}
                onChange={(e) => setResetOrdersRestoreStock(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span>
                <strong className="block text-foreground">استرجاع كميات الطلبات التجريبية إلى المخزون</strong>
                <span className="text-[11px] text-muted-foreground">
                  اتركه غير مُفعّل إذا كنت ضبطت كميات المخزون الفعلية يدوياً بالفعل.
                </span>
              </span>
            </label>

            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-[11.5px] text-amber-200 leading-relaxed">
              <strong className="flex items-center gap-1.5 font-extrabold mb-0.5">
                <AlertTriangle className="size-4 shrink-0" />
                تنبيه مهم قبل النشر:
              </strong>
              سيتم حذف كل الطلبات الموجودة حالياً نهائياً (لا يمكن التراجع بعد التنفيذ). منتجاتك، أسعارك، وإعدادات المتجر لن تُمس نهائياً.
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-start">
            <Button
              type="button"
              variant="destructive"
              disabled={resetTestOrdersMutation.isPending}
              onClick={() =>
                resetTestOrdersMutation.mutate({
                  confirmPhrase: "RESET_ORDERS",
                  restoreStockFromOrders: resetOrdersRestoreStock,
                  resetCouponUsage: resetOrdersCoupons,
                  clearCarts: resetOrdersCarts,
                })
              }
              className="rounded-xl px-5 font-extrabold"
            >
              {resetTestOrdersMutation.isPending ? (
                <>
                  <RefreshCw className="ml-1.5 size-4 animate-spin" />
                  جاري تصفير الطلبات...
                </>
              ) : (
                <>
                  <Trash2 className="ml-1.5 size-4" />
                  تأكيد مسح الطلبات والبدء من #1 ✓
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={resetTestOrdersMutation.isPending}
              onClick={() => setResetOrdersOpen(false)}
              className="rounded-xl"
            >
              إلغاء
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="flex flex-wrap gap-2 mb-6">
        {[
          { key: "all", label: "الكل" },
          { key: "awaiting_payment", label: "مراجعة التحويل" },
          { key: "pending", label: "قيد الانتظار" },
          { key: "confirmed", label: "تم التأكيد" },
          { key: "shipped", label: "تم الشحن" },
          { key: "delivered", label: "تم التوصيل" },
          { key: "returned", label: "مرتجع بعد الشحن" },
          { key: "cancelled", label: "ملغي" },
        ].map((tab) => (
          <Button
            key={tab.key}
            variant={filterStatus === tab.key ? "default" : "outline"}
            size="sm"
            onClick={() => setFilterStatus(tab.key)}
            className="rounded-full text-xs"
          >
            {tab.label}
            <Badge variant="secondary" className="mr-1.5 text-[10px] px-1.5 h-4">
              {statusCounts[tab.key as keyof typeof statusCounts]}
            </Badge>
          </Button>
        ))}
      </div>

      {/* Orders List */}
      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardContent className="p-6">
                <div className="h-6 bg-muted rounded w-1/3 mb-4" />
                <div className="h-4 bg-muted rounded w-1/2 mb-2" />
                <div className="h-4 bg-muted rounded w-1/4" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="py-20 text-center rounded-2xl border border-dashed border-border">
          <Package className="mx-auto mb-4 size-12 opacity-30" />
          <p className="text-muted-foreground">مفيش طلبات مطابقة</p>
        </div>
      ) : (
        <div className="space-y-4">
          {paginatedOrders.map((order) => {
            const config = statusConfig[order.status] || statusConfig.pending;
            const StatusIcon = config.icon;
            const paymentInfo = paymentMethodConfig[order.paymentMethod] || paymentMethodConfig.cod;
            const PaymentIcon = paymentInfo.icon;
            const isUnread = unreadOrderIds.has(order.id);
            const isHighlighted = highlightedOrderId === order.id;
            const quickNext = nextActionMap[order.status];
            const waPhone = formatWhatsAppPhone(order.shippingPhone);
            const waMessage = encodeURIComponent(
              `أهلاً ${order.shippingName}، بخصوص طلبك رقم #${order.id} من A2Z بإجمالي ${order.total} ج.م`
            );

            return (
              <Card
                key={order.id}
                id={`admin-order-${order.id}`}
                onClick={() => isUnread && onMarkSeen(order.id)}
                className={`transition-all ${
                  isHighlighted
                    ? "border-primary ring-2 ring-primary/30 shadow-lg"
                    : isUnread
                    ? "border-primary/60 bg-primary/[0.03]"
                    : "border-border/50 hover:border-primary/20"
                }`}
              >
                <CardContent className="p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <StatusIcon className={`size-4 ${config.color.split(" ")[1]}`} />
                      <span className="font-serif text-lg font-bold">طلب #{order.id}</span>
                      <Badge variant="outline" className={config.color}>{config.label}</Badge>
                      <Badge variant="outline" className={paymentInfo.color}>
                        <PaymentIcon className="ml-1 size-3" />
                        {paymentInfo.label}
                      </Badge>
                      {isUnread && (
                        <Badge className="bg-destructive text-destructive-foreground animate-pulse">
                          طلب جديد
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs text-muted-foreground">{formatDate(order.createdAt)}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingOrder(order);
                          setEditOrderForm({
                            shippingName: order.shippingName,
                            shippingPhone: order.shippingPhone,
                            shippingCity: order.shippingCity,
                            shippingAddress: order.shippingAddress,
                            shippingNotes: order.shippingNotes || "",
                          });
                        }}
                      >
                        <Pencil className="ml-1 size-3" />
                        تعديل
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          printOrderInvoice(order);
                        }}
                      >
                        <Printer className="ml-1 size-3" />
                        فاتورة / بوليصة
                      </Button>
                      <Link href={`/orders/${order.id}`}>
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
                          <ExternalLink className="ml-1 size-3" />
                          صفحة التتبع
                        </Button>
                      </Link>
                    </div>
                  </div>

                  {/* Customer Info */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4 p-3.5 rounded-xl bg-muted/30 text-sm">
                    <div className="flex items-center gap-2">
                      <User className="size-4 text-primary shrink-0" />
                      <div>
                        <p className="font-medium">{order.shippingName}</p>
                        {order.userName && order.userName !== order.shippingName && (
                          <p className="text-xs text-muted-foreground">الحساب: {order.userName}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Phone className="size-4 text-primary shrink-0" />
                      <div className="flex items-center gap-2 flex-wrap">
                        <a href={`tel:${order.shippingPhone}`} className="font-mono hover:underline" dir="ltr">
                          {order.shippingPhone}
                        </a>
                        <a
                          href={`https://wa.me/${waPhone}?text=${waMessage}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-500 hover:bg-emerald-500/25"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <MessageCircle className="size-3" />
                          واتساب
                        </a>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <MapPin className="size-4 text-primary shrink-0 mt-0.5" />
                      <div>
                        <p>{order.shippingCity} — {order.shippingAddress}</p>
                        {order.shippingZip && (
                          <p className="text-xs text-muted-foreground">الرمز البريدي: {order.shippingZip}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Items */}
                  <div className="space-y-2 mb-4">
                    {order.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between text-sm border-b border-border/30 pb-2 last:border-b-0"
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={item.imageUrl}
                            alt={item.productName}
                            className="size-12 rounded-lg object-cover bg-muted"
                          />
                          <div>
                            <p className="font-medium">{item.productName}</p>
                            <p className="text-xs text-muted-foreground">
                              {item.size} × {item.quantity} ({formatPrice(item.price)} للقطعة)
                            </p>
                          </div>
                        </div>
                        <span className="font-semibold">{formatPrice(item.price * item.quantity)}</span>
                      </div>
                    ))}
                  </div>

                  {/* Footer Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-border/40">
                    <div>
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-sm text-muted-foreground">الإجمالي: </span>
                        <span className="font-serif text-xl font-bold text-primary">{formatPrice(order.total)}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                        {typeof order.subtotal === "number" && (
                          <span>فرعي: {formatPrice(order.subtotal)}</span>
                        )}
                        {typeof order.shippingCost === "number" && (
                          <span>شحن: {order.shippingCost === 0 ? "مجاني" : formatPrice(order.shippingCost)}</span>
                        )}
                        {typeof order.discountAmount === "number" && order.discountAmount > 0 && (
                          <span className="text-emerald-500 font-semibold">
                            خصم{order.couponCode ? ` (${order.couponCode})` : ""}: -{formatPrice(order.discountAmount)}
                          </span>
                        )}
                      </div>
                      {order.shippingNotes && (
                        <p className="text-xs text-amber-500 mt-1">ملاحظات العميل: {order.shippingNotes}</p>
                      )}
                      {(order.paymentReference || order.paymentReceiptUrl) && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
                          <span className="font-bold text-primary">إيصال التحويل:</span>
                          {order.paymentReference && (
                            <span className="font-mono text-foreground" dir="ltr">
                              {order.paymentReference}
                            </span>
                          )}
                          {order.paymentReceiptUrl && (
                            <a
                              href={order.paymentReceiptUrl}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-background/80 px-2 py-0.5 font-semibold text-primary hover:bg-primary/15"
                            >
                              <ExternalLink className="size-3" />
                              عرض صورة الإيصال
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {quickNext && (
                        <Button
                          size="sm"
                          disabled={updateStatusMutation.isPending}
                          onClick={(e) => {
                            e.stopPropagation();
                            updateStatusMutation.mutate({
                              orderId: order.id,
                              status: quickNext.nextStatus,
                            });
                          }}
                        >
                          <CheckCircle className="ml-1.5 size-3.5" />
                          {quickNext.label}
                        </Button>
                      )}
                      <Select
                        value={order.status}
                        onValueChange={(value) => {
                          updateStatusMutation.mutate({
                            orderId: order.id,
                            status: value as AdminOrder["status"],
                          });
                        }}
                      >
                        <SelectTrigger className="w-[165px]" onClick={(e) => e.stopPropagation()}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="awaiting_payment">بانتظار مراجعة التحويل</SelectItem>
                          <SelectItem value="pending">قيد الانتظار</SelectItem>
                          <SelectItem value="confirmed">تم التأكيد</SelectItem>
                          <SelectItem value="shipped">تم الشحن</SelectItem>
                          <SelectItem value="delivered">تم التوصيل</SelectItem>
                          <SelectItem value="returned">مرتجع بعد الشحن</SelectItem>
                          <SelectItem value="cancelled">ملغي</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-card px-4 py-3 text-xs">
              <span className="text-muted-foreground tabular-price">
                عرض {(safePage - 1) * ORDERS_PAGE_SIZE + 1} –{" "}
                {Math.min(safePage * ORDERS_PAGE_SIZE, filteredOrders.length)} من أصل{" "}
                {filteredOrders.length} طلب
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  السابق
                </Button>
                <span className="font-bold tabular-price">
                  صفحة {safePage} / {totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  التالي
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* POS Quick Manual Order Dialog */}
      <Dialog open={posOpen} onOpenChange={setPosOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl text-primary">
              تسجيل طلب بيع يدوي سريع (POS — واتساب / هاتف)
            </DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (posItems.length === 0) {
                toast.error("أضف منتجاً واحداً على الأقل");
                return;
              }
              createManualOrderMutation.mutate({
                customerName: posForm.customerName,
                customerPhone: posForm.customerPhone,
                city: posForm.city,
                address: posForm.address,
                notes: posForm.notes || undefined,
                paymentMethod: posForm.paymentMethod,
                status: posForm.status,
                customDiscount: posForm.customDiscount,
                shippingCost: posForm.shippingCost,
                items: posItems.map((it) => ({
                  productId: it.productId,
                  quantity: it.quantity,
                  size: formatPackWithFlavor(it.packLabel, it.flavor),
                })),
              });
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">اسم العميل *</Label>
                <Input
                  required
                  value={posForm.customerName}
                  onChange={(e) => setPosForm((p) => ({ ...p, customerName: e.target.value }))}
                  placeholder="الاسم الكامل"
                />
              </div>
              <div>
                <Label className="text-xs">رقم الموبايل *</Label>
                <Input
                  required
                  value={posForm.customerPhone}
                  onChange={(e) => setPosForm((p) => ({ ...p, customerPhone: e.target.value }))}
                  placeholder="01xxxxxxxxx"
                  dir="ltr"
                />
              </div>
              <div>
                <Label className="text-xs">المحافظة *</Label>
                <select
                  value={posForm.city}
                  onChange={(e) => setPosForm((p) => ({ ...p, city: e.target.value }))}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {EGYPT_GOVERNORATES.map((g) => (
                    <option key={g.name} value={g.name}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">العنوان التفصيلي *</Label>
                <Input
                  required
                  value={posForm.address}
                  onChange={(e) => setPosForm((p) => ({ ...p, address: e.target.value }))}
                  placeholder="الشارع، الدور، علامة مميزة"
                />
              </div>
            </div>

            {/* POS Product Picker */}
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-extrabold text-primary">أصناف الطلب</Label>
                <div className="flex items-center gap-2">
                  <select
                    value={posPickProductId}
                    onChange={(e) => setPosPickProductId(Number(e.target.value))}
                    className="h-8 max-w-[210px] rounded-md border border-input bg-background px-2 text-xs"
                  >
                    {catalogProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.stock} متاح)
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => {
                      const prod = catalogProducts.find((p) => p.id === posPickProductId) || catalogProducts[0];
                      if (!prod) return;
                      setPosItems((prev) => [
                        ...prev,
                        {
                          productId: prod.id,
                          packLabel: PACK_OPTIONS[0].label,
                          flavor: prod.flavors?.[0] || "",
                          quantity: 1,
                        },
                      ]);
                    }}
                  >
                    <Plus className="ml-1 size-3" />
                    إضافة صنف
                  </Button>
                </div>
              </div>

              {posItems.map((it, idx) => {
                const prod = posCatalogById.get(it.productId);
                return (
                  <div
                    key={`${it.productId}-${idx}`}
                    className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_0.8fr_70px_auto] gap-2 items-center rounded-lg border border-border bg-card p-2 text-xs"
                  >
                    <span className="font-bold truncate">{prod?.name || `#${it.productId}`}</span>
                    <select
                      value={it.packLabel}
                      onChange={(e) =>
                        setPosItems((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, packLabel: e.target.value } : row))
                        )
                      }
                      className="h-8 rounded border border-input bg-background px-2"
                    >
                      {(prod?.allowPackDiscount === false ? [PACK_OPTIONS[0]] : PACK_OPTIONS).map((pk) => (
                        <option key={pk.label} value={pk.label}>
                          {pk.label}
                        </option>
                      ))}
                    </select>
                    {prod && prod.flavors && prod.flavors.length > 0 ? (
                      <select
                        value={it.flavor}
                        onChange={(e) =>
                          setPosItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, flavor: e.target.value } : row))
                          )
                        }
                        className="h-8 rounded border border-input bg-background px-2"
                      >
                        {prod.flavors.map((fl) => (
                          <option key={fl} value={fl}>
                            {fl}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] text-muted-foreground text-center">بدون نكهة</span>
                    )}
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      value={it.quantity}
                      onChange={(e) =>
                        setPosItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) } : row
                          )
                        )
                      }
                      className="h-8 text-center"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-destructive"
                      onClick={() => setPosItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <Label className="text-xs">طريقة الدفع</Label>
                <select
                  value={posForm.paymentMethod}
                  onChange={(e) =>
                    setPosForm((p) => ({
                      ...p,
                      paymentMethod: e.target.value as "cod" | "instapay" | "vodafone_cash",
                    }))
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="cod">الدفع عند الاستلام</option>
                  <option value="instapay">إنستاباي</option>
                  <option value="vodafone_cash">فودافون كاش</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">حالة الطلب</Label>
                <select
                  value={posForm.status}
                  onChange={(e) =>
                    setPosForm((p) => ({
                      ...p,
                      status: e.target.value as "pending" | "awaiting_payment" | "confirmed" | "shipped" | "delivered",
                    }))
                  }
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="confirmed">مؤكد</option>
                  <option value="delivered">تم التوصيل (استلام فوري)</option>
                  <option value="shipped">تم الشحن</option>
                  <option value="pending">قيد الانتظار</option>
                </select>
              </div>
              <div>
                <Label className="text-xs">خصم يدوي (ج.م)</Label>
                <Input
                  type="number"
                  min={0}
                  value={posForm.customDiscount}
                  onChange={(e) =>
                    setPosForm((p) => ({ ...p, customDiscount: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <Label className="text-xs">الشحن المحصّل (ج.م)</Label>
                <Input
                  type="number"
                  min={0}
                  value={posForm.shippingCost}
                  onChange={(e) =>
                    setPosForm((p) => ({ ...p, shippingCost: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-primary/20 bg-card px-4 py-2.5">
              <span className="text-xs text-muted-foreground">الإجمالي النهائي للطلب:</span>
              <span className="font-serif text-lg font-extrabold text-primary tabular-price">
                {formatPrice(posTotal)}
              </span>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPosOpen(false)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={createManualOrderMutation.isPending}>
                {createManualOrderMutation.isPending ? "جاري الحفظ..." : "تسجيل الطلب وخصم المخزون"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Order Details Dialog */}
      <Dialog open={!!editingOrder} onOpenChange={(v) => !v && setEditingOrder(null)}>
        <DialogContent className="max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle className="font-serif text-lg">
              تعديل بيانات الطلب #{editingOrder?.id}
            </DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!editingOrder) return;
              updateOrderDetailsMutation.mutate({
                orderId: editingOrder.id,
                shippingName: editOrderForm.shippingName,
                shippingPhone: editOrderForm.shippingPhone,
                shippingCity: editOrderForm.shippingCity,
                shippingAddress: editOrderForm.shippingAddress,
                shippingNotes: editOrderForm.shippingNotes || null,
              });
            }}
          >
            <div>
              <Label className="text-xs">اسم العميل</Label>
              <Input
                required
                value={editOrderForm.shippingName}
                onChange={(e) => setEditOrderForm((p) => ({ ...p, shippingName: e.target.value }))}
              />
            </div>
            <div>
              <Label className="text-xs">رقم الموبايل</Label>
              <Input
                required
                value={editOrderForm.shippingPhone}
                onChange={(e) => setEditOrderForm((p) => ({ ...p, shippingPhone: e.target.value }))}
                dir="ltr"
              />
            </div>
            <div>
              <Label className="text-xs">المحافظة</Label>
              <select
                value={editOrderForm.shippingCity}
                onChange={(e) => setEditOrderForm((p) => ({ ...p, shippingCity: e.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {EGYPT_GOVERNORATES.map((g) => (
                  <option key={g.name} value={g.name}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">العنوان</Label>
              <Input
                required
                value={editOrderForm.shippingAddress}
                onChange={(e) => setEditOrderForm((p) => ({ ...p, shippingAddress: e.target.value }))}
              />
            </div>
            <div>
              <Label className="text-xs">ملاحظات</Label>
              <Textarea
                rows={2}
                value={editOrderForm.shippingNotes}
                onChange={(e) => setEditOrderForm((p) => ({ ...p, shippingNotes: e.target.value }))}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingOrder(null)}>
                إلغاء
              </Button>
              <Button type="submit" disabled={updateOrderDetailsMutation.isPending}>
                {updateOrderDetailsMutation.isPending ? "جاري الحفظ..." : "حفظ التعديلات"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CouponsTab() {
  const [code, setCode] = useState("");
  const [discountPercent, setDiscountPercent] = useState(10);
  const [maxUses, setMaxUses] = useState<number | undefined>();
  const [minOrderAmount, setMinOrderAmount] = useState<number | undefined>();
  const [maxDiscountAmount, setMaxDiscountAmount] = useState<number | undefined>();
  const [expiresAt, setExpiresAt] = useState("");
  const { data: coupons, refetch, isLoading, isError } = trpc.admin.coupons.useQuery();

  const createMutation = trpc.admin.createCoupon.useMutation({
    onSuccess: () => {
      toast.success("تم إضافة الكوبون بنجاح");
      setCode("");
      setMaxUses(undefined);
      setMinOrderAmount(undefined);
      setMaxDiscountAmount(undefined);
      setExpiresAt("");
      refetch();
    },
    onError: (err) => toast.error(err.message || "الكود موجود بالفعل أو البيانات غير صحيحة"),
  });

  const deleteMutation = trpc.admin.deleteCoupon.useMutation({
    onSuccess: () => {
      toast.success("تم حذف الكوبون");
      refetch();
    },
    onError: () => toast.error("فشل حذف الكوبون. جرب تاني."),
  });

  const toggleMutation = trpc.admin.toggleCoupon.useMutation({
    onSuccess: (_, vars) => {
      toast.success(vars.isActive ? "تم تفعيل الكوبون" : "تم إيقاف الكوبون مؤقتاً");
      refetch();
    },
    onError: () => toast.error("فشل تحديث حالة الكوبون"),
  });

  return (
    <div className="space-y-6" dir="rtl">
      <Card>
        <CardContent className="p-5">
          <h2 className="font-serif text-xl font-bold mb-4">إضافة كوبون خصم جديد</h2>
          <form
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end"
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate({
                code: code.trim().toUpperCase(),
                discountPercent,
                maxUses,
                minOrderAmount,
                maxDiscountAmount,
                expiresAt: expiresAt || undefined,
              });
            }}
          >
            <div>
              <Label>كود الخصم</Label>
              <Input
                className="mt-1 font-mono"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="WELCOME10"
                minLength={3}
                required
              />
            </div>
            <div>
              <Label>نسبة الخصم %</Label>
              <Input
                className="mt-1"
                type="number"
                min={1}
                max={100}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(Number(e.target.value))}
                required
              />
            </div>
            <div>
              <Label>حد أدنى للطلب (ج.م)</Label>
              <Input
                className="mt-1"
                type="number"
                min={1}
                value={minOrderAmount ?? ""}
                onChange={(e) =>
                  setMinOrderAmount(e.target.value ? Number(e.target.value) : undefined)
                }
                placeholder="اختياري"
              />
            </div>
            <div>
              <Label>سقف الخصم (ج.م)</Label>
              <Input
                className="mt-1"
                type="number"
                min={1}
                value={maxDiscountAmount ?? ""}
                onChange={(e) =>
                  setMaxDiscountAmount(e.target.value ? Number(e.target.value) : undefined)
                }
                placeholder="اختياري"
              />
            </div>
            <div>
              <Label>أقصى استخدام</Label>
              <Input
                className="mt-1"
                type="number"
                min={1}
                value={maxUses ?? ""}
                onChange={(e) => setMaxUses(e.target.value ? Number(e.target.value) : undefined)}
                placeholder="غير محدود"
              />
            </div>
            <div>
              <Label>تاريخ الانتهاء</Label>
              <Input
                className="mt-1"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={createMutation.isPending}>
              <Plus className="ml-2 size-4" />
              إضافة الكوبون
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-3">
        {isLoading ? (
          <p className="py-12 text-center text-muted-foreground">جاري تحميل الكوبونات...</p>
        ) : isError ? (
          <p className="py-12 text-center text-destructive">حصل خطأ في تحميل الكوبونات. حدّث الصفحة وجرب تاني.</p>
        ) : coupons && coupons.length > 0 ? (
          coupons.map((coupon) => {
            const isExpired = coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now();
            const isExhausted = coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses;
            return (
              <Card key={coupon.id}>
                <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-mono text-lg font-bold">{coupon.code}</p>
                      <Badge variant={isExpired || isExhausted || coupon.isActive === 0 ? "destructive" : "secondary"}>
                        {coupon.isActive === 0
                          ? "متوقف مؤقتاً"
                          : isExpired
                            ? "منتهي"
                            : isExhausted
                              ? "مكتمل"
                              : `خصم ${coupon.discountPercent}%`}
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-1">
                      مستخدم {coupon.usedCount}
                      {coupon.maxUses ? ` من ${coupon.maxUses}` : " مرة (غير محدود)"}
                      {coupon.minOrderAmount ? ` • حد أدنى ${formatPrice(coupon.minOrderAmount)}` : ""}
                      {coupon.maxDiscountAmount ? ` • سقف خصم ${formatPrice(coupon.maxDiscountAmount)}` : ""}
                      {coupon.expiresAt ? ` — ينتهي ${formatDate(coupon.expiresAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={toggleMutation.isPending}
                      onClick={() =>
                        toggleMutation.mutate({ id: coupon.id, isActive: coupon.isActive === 0 })
                      }
                    >
                      {coupon.isActive === 0 ? (
                        <>
                          <Play className="ml-1.5 size-3.5" />
                          تفعيل
                        </>
                      ) : (
                        <>
                          <Pause className="ml-1.5 size-3.5" />
                          إيقاف
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(coupon.code);
                        toast.success(`تم نسخ الكود ${coupon.code}`);
                      }}
                    >
                      <Copy className="ml-1.5 size-3.5" />
                      نسخ
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => deleteMutation.mutate({ id: coupon.id })}
                      disabled={deleteMutation.isPending}
                    >
                      <Trash2 className="ml-1.5 size-3.5" />
                      حذف
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })
        ) : (
          <p className="py-12 text-center text-muted-foreground">مفيش كوبونات خصم لسه.</p>
        )}
      </div>
    </div>
  );
}

function SettingsTab() {
  const utils = trpc.useUtils();
  const { data: settingsData, isLoading } = trpc.admin.getSettings.useQuery();
  const { data: subscribers = [] } = trpc.admin.newsletterSubscribers.useQuery();
  const [form, setForm] = useState({
    store_name: "A2Z",
    instapay_number: "",
    vodafone_cash_number: "",
    shipping_fee: "50",
    shipping_fee_delta: "65",
    shipping_fee_upper: "85",
    free_shipping_threshold: "500",
    whatsapp_number: "",
    support_email: "",
    social_instagram: "",
    social_facebook: "",
    social_tiktok: "",
    social_youtube: "",
    social_telegram: "",
    telegram_bot_token: "",
    telegram_chat_id: "",
  });
  const telegramConfigured = settingsData?.telegram_configured === "1";

  const testTelegramMutation = trpc.admin.testTelegram.useMutation({
    onSuccess: () => toast.success("تم إرسال رسالة تجريبية بنجاح إلى تيليجرام!"),
    onError: (err) => toast.error(err.message || "فشل الاتصال ببوت تيليجرام"),
  });

  useEffect(() => {
    if (settingsData) {
      setForm({
        store_name: settingsData.store_name && settingsData.store_name !== "SOLE Nutrition" ? settingsData.store_name : "A2Z",
        instapay_number: settingsData.instapay_number || "",
        vodafone_cash_number: settingsData.vodafone_cash_number || "",
        shipping_fee: settingsData.shipping_fee || "50",
        shipping_fee_delta: settingsData.shipping_fee_delta || "65",
        shipping_fee_upper: settingsData.shipping_fee_upper || "85",
        free_shipping_threshold: settingsData.free_shipping_threshold || "500",
        whatsapp_number: settingsData.whatsapp_number || "",
        support_email: settingsData.support_email || "",
        social_instagram: settingsData.social_instagram || "",
        social_facebook: settingsData.social_facebook || "",
        social_tiktok: settingsData.social_tiktok || "",
        social_youtube: settingsData.social_youtube || "",
        social_telegram: settingsData.social_telegram || "",
        telegram_bot_token: "",
        telegram_chat_id: settingsData.telegram_chat_id || "",
      });
    }
  }, [settingsData]);

  const updateMutation = trpc.admin.updateSettings.useMutation({
    onSuccess: async () => {
      toast.success("تم حفظ إعدادات المتجر بنجاح");
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.admin.getSettings.invalidate(undefined, { refetchType: "all" }),
        utils.settings.paymentInfo.invalidate(undefined, { refetchType: "all" }),
        utils.settings.storeConfig.invalidate(undefined, { refetchType: "all" }),
      ]);
    },
    onError: (err) => toast.error(err.message || "فشل حفظ الإعدادات"),
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateMutation.mutate({
      pairs: Object.entries(form).map(([key, value]) => ({ key, value: value.trim() })),
    });
  };

  if (isLoading) {
    return <p className="py-12 text-center text-muted-foreground">جاري تحميل الإعدادات...</p>;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_0.85fr] gap-6 items-start">
      <Card>
        <CardContent className="p-6">
          <h2 className="font-serif text-xl font-bold mb-1">إعدادات المتجر والشحن والدفع والتواصل</h2>
          <p className="text-sm text-muted-foreground mb-6">
            أي تعديل هنا بيتطبق فوراً على المتجر، السلة، الدفع، زر واتساب، والفوتر
          </p>
          <form onSubmit={handleSave} className="space-y-5">
            <div className="space-y-2">
              <Label>اسم المتجر</Label>
              <Input
                value={form.store_name}
                onChange={(e) => setForm((p) => ({ ...p, store_name: e.target.value }))}
                required
              />
            </div>

            {/* Payment Numbers */}
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-3">
              <p className="text-xs font-extrabold text-primary">أرقام التحويل الإلكتروني (تظهر للعميل فقط عند كتابتها)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">رقم / عنوان إنستاباي (InstaPay)</Label>
                  <Input
                    value={form.instapay_number}
                    onChange={(e) => setForm((p) => ({ ...p, instapay_number: e.target.value }))}
                    placeholder="010xxxxxxxx أو user@instapay"
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">رقم فودافون كاش (Vodafone Cash)</Label>
                  <Input
                    value={form.vodafone_cash_number}
                    onChange={(e) => setForm((p) => ({ ...p, vodafone_cash_number: e.target.value }))}
                    placeholder="010xxxxxxxx"
                    dir="ltr"
                  />
                </div>
              </div>
            </div>

            {/* Shipping Zones */}
            <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-3">
              <p className="text-xs font-extrabold text-primary">تسعير الشحن حسب المنطقة الجغرافية (ج.م)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">القاهرة والجيزة والقليوبية</Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.shipping_fee}
                    onChange={(e) => setForm((p) => ({ ...p, shipping_fee: e.target.value }))}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">الإسكندرية والدلتا والقناة</Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.shipping_fee_delta}
                    onChange={(e) => setForm((p) => ({ ...p, shipping_fee_delta: e.target.value }))}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">الصعيد والبحر الأحمر وسيناء</Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.shipping_fee_upper}
                    onChange={(e) => setForm((p) => ({ ...p, shipping_fee_upper: e.target.value }))}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">الحد الأدنى للشحن المجاني</Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.free_shipping_threshold}
                    onChange={(e) => setForm((p) => ({ ...p, free_shipping_threshold: e.target.value }))}
                    required
                  />
                </div>
              </div>
            </div>

            {/* WhatsApp & Social Links */}
            <div className="rounded-xl border border-border/60 bg-muted/20 p-4 space-y-3">
              <p className="text-xs font-extrabold text-primary">واتساب الدعم وروابط السوشيال ميديا</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">رقم واتساب الدعم والطلبات السريعة</Label>
                  <Input
                    value={form.whatsapp_number}
                    onChange={(e) => setForm((p) => ({ ...p, whatsapp_number: e.target.value }))}
                    placeholder="010xxxxxxxx"
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">بريد خدمة العملاء</Label>
                  <Input
                    type="email"
                    value={form.support_email}
                    onChange={(e) => setForm((p) => ({ ...p, support_email: e.target.value }))}
                    placeholder="support@solenutrition.eg"
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">رابط إنستغرام</Label>
                  <Input
                    value={form.social_instagram}
                    onChange={(e) => setForm((p) => ({ ...p, social_instagram: e.target.value }))}
                    placeholder="https://instagram.com/..."
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">رابط فيسبوك</Label>
                  <Input
                    value={form.social_facebook}
                    onChange={(e) => setForm((p) => ({ ...p, social_facebook: e.target.value }))}
                    placeholder="https://facebook.com/..."
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">رابط تيك توك</Label>
                  <Input
                    value={form.social_tiktok}
                    onChange={(e) => setForm((p) => ({ ...p, social_tiktok: e.target.value }))}
                    placeholder="https://tiktok.com/@..."
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">رابط تيليجرام</Label>
                  <Input
                    value={form.social_telegram}
                    onChange={(e) => setForm((p) => ({ ...p, social_telegram: e.target.value }))}
                    placeholder="https://t.me/..."
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">رابط يوتيوب</Label>
                  <Input
                    value={form.social_youtube}
                    onChange={(e) => setForm((p) => ({ ...p, social_youtube: e.target.value }))}
                    placeholder="https://youtube.com/@..."
                    dir="ltr"
                  />
                </div>
              </div>
            </div>

            {/* Instant Telegram Bot Order Alerts */}
            <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-sky-400">
                    بوت تيليجرام لإشعارات الطلبات الفورية على موبايلك (Telegram Bot)
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    يُرسل لك تفاصيل كل طلب جديد لحظياً حتى لو المتصفح مقفول — التوكن يُحفظ مشفراً
                  </p>
                </div>
                {telegramConfigured && (
                  <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px]">
                    متصل ومُشفّر
                  </Badge>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs">Telegram Bot Token (من @BotFather)</Label>
                  <Input
                    type="password"
                    value={form.telegram_bot_token}
                    onChange={(e) => setForm((p) => ({ ...p, telegram_bot_token: e.target.value }))}
                    placeholder={
                      telegramConfigured
                        ? "محفوظ ومشفّر (اتركه فارغاً للإبقاء عليه)"
                        : "123456:ABC-DEF..."
                    }
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Chat ID (معرّف حسابك أو الجروب)</Label>
                  <Input
                    value={form.telegram_chat_id}
                    onChange={(e) => setForm((p) => ({ ...p, telegram_chat_id: e.target.value }))}
                    placeholder="مثال: 987654321"
                    dir="ltr"
                  />
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={testTelegramMutation.isPending}
                onClick={() =>
                  testTelegramMutation.mutate({
                    botToken: form.telegram_bot_token.trim() || undefined,
                    chatId: form.telegram_chat_id.trim() || undefined,
                  })
                }
                className="text-xs border-sky-500/40 text-sky-400 hover:bg-sky-500/10"
              >
                <Send className="ml-1.5 size-3.5" />
                {testTelegramMutation.isPending ? "جاري الإرسال..." : "إرسال رسالة تجريبية لتيليجرام"}
              </Button>
            </div>

            <Button type="submit" disabled={updateMutation.isPending} size="lg">
              {updateMutation.isPending ? "جاري الحفظ..." : "حفظ كل الإعدادات"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* VIP Newsletter Subscribers */}
      <Card>
        <CardContent className="p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="font-serif text-lg font-bold">مشتركو نادي النخبة</h3>
              <p className="text-xs text-muted-foreground">
                {subscribers.length} بريد إلكتروني مسجل للعروض الحصرية
              </p>
            </div>
            {subscribers.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-xs"
                onClick={() => {
                  navigator.clipboard.writeText(subscribers.map((s) => s.email).join("\n"));
                  toast.success(`تم نسخ ${subscribers.length} بريد إلكتروني`);
                }}
              >
                <Copy className="ml-1.5 size-3.5" />
                نسخ الكل
              </Button>
            )}
          </div>
          {subscribers.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              لا يوجد مشتركون في النشرة البريدية بعد.
            </p>
          ) : (
            <div className="max-h-96 overflow-y-auto divide-y divide-border/50 rounded-xl border border-border/50">
              {subscribers.map((sub) => (
                <div key={sub.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <span className="font-mono truncate" dir="ltr">{sub.email}</span>
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    {formatDate(sub.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AccessLogsTab() {
  const { data: logs, isLoading, refetch } = trpc.admin.getAccessLogs.useQuery();

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="font-serif text-xl font-bold">سجل محاولات الدخول للوحة التحكم</h2>
          <p className="text-sm text-muted-foreground">آخر 50 محاولة دخول لمراقبة أمان المتجر</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          <RefreshCw className="ml-1.5 size-3.5" />
          تحديث
        </Button>
      </div>
      {isLoading ? (
        <p className="py-12 text-center text-muted-foreground">جاري التحميل...</p>
      ) : !logs || logs.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">مفيش سجلات لسه.</p>
      ) : (
        <div className="space-y-2">
          {logs.map((log) => (
            <Card key={log.id} className="border-border/50">
              <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-3">
                  <Badge variant={log.success === 1 ? "default" : "destructive"}>
                    {log.success === 1 ? "دخول ناجح" : log.reason === "rate_limited" ? "محظور مؤقتاً" : "كود خطأ"}
                  </Badge>
                  <span className="font-mono text-xs text-muted-foreground">{log.ipAddress || "غير معروف"}</span>
                  <span className="text-xs text-muted-foreground hidden sm:inline truncate max-w-xs">
                    {log.reason}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground">{formatDate(log.createdAt)}</span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminDashboard() {
  const { logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<
    "commander" | "orders" | "products" | "customers" | "reviews" | "accounting" | "home" | "coupons" | "settings" | "logs"
  >("orders");
  const [highlightedOrderId, setHighlightedOrderId] = useState<number | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [seenOrderIds, setSeenOrderIds] = useState<Set<number>>(() => loadSeenOrderIds());
  const [soundMuted, setSoundMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_MUTED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [browserNotifPermission, setBrowserNotifPermission] = useState<NotificationPermission>(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      return Notification.permission;
    }
    return "default";
  });

  const knownOrderIdsRef = useRef<Set<number> | null>(null);
  const prevPendingCountRef = useRef<number | null>(null);

  // Full orders loaded once & on focus/mutations (eliminates heavy 5s full-table polling)
  const {
    data: orders,
    isLoading: ordersLoading,
    isFetching: ordersFetching,
    refetch: refetchOrders,
  } = trpc.admin.orders.useQuery(undefined, {
    refetchInterval: false,
    refetchOnWindowFocus: true,
  });

  // Lightweight pending count poll every 15s -> fetches orders ONLY when count changes
  const { data: livePendingCount } = trpc.admin.pendingOrdersCount.useQuery(undefined, {
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (typeof livePendingCount !== "number") return;
    if (prevPendingCountRef.current !== null && prevPendingCountRef.current !== livePendingCount) {
      void refetchOrders();
    }
    prevPendingCountRef.current = livePendingCount;
  }, [livePendingCount, refetchOrders]);

  const markOrderSeen = useCallback((orderId: number) => {
    setSeenOrderIds((prev) => {
      if (prev.has(orderId)) return prev;
      const next = new Set(prev);
      next.add(orderId);
      saveSeenOrderIds(next);
      return next;
    });
  }, []);

  const markAllSeen = useCallback(() => {
    if (!orders) return;
    const next = new Set(seenOrderIds);
    orders.forEach((o) => next.add(o.id));
    setSeenOrderIds(next);
    saveSeenOrderIds(next);
    toast.success("تم تحديد كل الإشعارات كمقروءة");
  }, [orders, seenOrderIds]);

  const jumpToOrder = useCallback(
    (orderId: number) => {
      setActiveTab("orders");
      setHighlightedOrderId(orderId);
      setNotificationsOpen(false);
      markOrderSeen(orderId);
    },
    [markOrderSeen]
  );

  // Detect newly arrived orders in real time
  useEffect(() => {
    if (!orders) return;
    const currentIds = new Set(orders.map((o) => o.id));

    if (knownOrderIdsRef.current === null) {
      knownOrderIdsRef.current = currentIds;
      // On very first visit ever, mark already-delivered/cancelled historical orders as seen
      // so only active pending orders appear as unread notifications
      if (seenOrderIds.size === 0 && orders.length > 0) {
        const initialSeen = new Set(
          orders.filter((o) => o.status !== "pending").map((o) => o.id)
        );
        setSeenOrderIds(initialSeen);
        saveSeenOrderIds(initialSeen);
      }
      return;
    }

    const newlyArrived = orders.filter((o) => !knownOrderIdsRef.current!.has(o.id));
    if (newlyArrived.length > 0) {
      if (!soundMuted) {
        playNotificationChime();
      }

      newlyArrived.forEach((newOrder) => {
        toast.success(`🔔 طلب جديد #${newOrder.id} من ${newOrder.shippingName}`, {
          description: `الإجمالي: ${formatPrice(newOrder.total)} — ${newOrder.shippingCity}`,
          duration: 10000,
          action: {
            label: "عرض الطلب",
            onClick: () => jumpToOrder(newOrder.id),
          },
        });

        if (
          typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted"
        ) {
          try {
            new Notification(`طلب جديد #${newOrder.id} — A2Z`, {
              body: `${newOrder.shippingName} طلب بقيمة ${formatPrice(newOrder.total)} (${newOrder.shippingCity})`,
            });
          } catch {
            // ignore browser notification error
          }
        }
      });
    }

    knownOrderIdsRef.current = currentIds;
  }, [orders, soundMuted, jumpToOrder, seenOrderIds.size]);

  const unreadOrders = useMemo(() => {
    return (orders ?? []).filter((o) => !seenOrderIds.has(o.id) && o.status !== "cancelled");
  }, [orders, seenOrderIds]);

  const unreadOrderIdSet = useMemo(
    () => new Set(unreadOrders.map((o) => o.id)),
    [unreadOrders]
  );

  const pendingOrdersCount = useMemo(() => {
    return (orders ?? []).filter((o) => o.status === "pending" || o.status === "awaiting_payment").length;
  }, [orders]);

  const toggleSound = () => {
    setSoundMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_MUTED_KEY, next ? "1" : "0");
      } catch {}
      if (!next) playNotificationChime();
      return next;
    });
  };

  const requestDesktopNotifications = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast.error("المتصفح لا يدعم إشعارات سطح المكتب");
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserNotifPermission(perm);
    if (perm === "granted") {
      toast.success("تم تفعيل إشعارات المتصفح للطلبات الجديدة");
    } else {
      toast.error("تم رفض إذن الإشعارات من المتصفح");
    }
  };

  return (
    <div className="min-h-screen bg-background" dir="rtl">
      {/* Header */}
      <header className="border-b border-primary/20 bg-card/90 backdrop-blur-md sticky top-0 z-40 shadow-[0_4px_24px_rgba(0,0,0,0.35)]">
        <div className="mx-auto max-w-7xl flex flex-wrap items-center justify-between gap-3 px-4 md:px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl border border-primary/35 bg-primary/10 shadow-[0_0_14px_rgba(242,202,80,0.16)]">
              <BrandLogo size={24} />
            </div>
            <div>
              <h1 className="gold-text font-serif text-lg md:text-xl font-extrabold leading-tight">
                لوحة تحكم A2Z
              </h1>
              <p className="text-xs text-muted-foreground">
                إدارة المنتجات، الأسعار، الطلبات، الإشعارات، والإعدادات
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Sound Toggle */}
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full"
              onClick={toggleSound}
              title={soundMuted ? "تشغيل صوت الإشعارات" : "كتم صوت الإشعارات"}
            >
              {soundMuted ? <VolumeX className="size-4 text-muted-foreground" /> : <Volume2 className="size-4 text-primary" />}
            </Button>

            {/* Notifications Bell */}
            <Popover open={notificationsOpen} onOpenChange={setNotificationsOpen}>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className="relative rounded-full" aria-label="إشعارات الطلبات">
                  {unreadOrders.length > 0 ? (
                    <BellRing className="size-5 text-primary animate-pulse" />
                  ) : (
                    <Bell className="size-5" />
                  )}
                  {unreadOrders.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 flex min-w-5 h-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
                      {unreadOrders.length > 99 ? "99+" : unreadOrders.length}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 sm:w-96 p-0" dir="rtl">
                <div className="flex items-center justify-between border-b border-border px-4 py-3">
                  <div>
                    <h3 className="font-bold text-sm">إشعارات الطلبات</h3>
                    <p className="text-xs text-muted-foreground">
                      {unreadOrders.length > 0
                        ? `${unreadOrders.length} طلبات جديدة غير مقروءة`
                        : "كل الإشعارات مقروءة"}
                    </p>
                  </div>
                  {unreadOrders.length > 0 && (
                    <Button variant="ghost" size="sm" className="text-xs h-7" onClick={markAllSeen}>
                      <CheckCheck className="ml-1 size-3.5" />
                      قراءة الكل
                    </Button>
                  )}
                </div>

                {browserNotifPermission !== "granted" && (
                  <div className="border-b border-border bg-primary/5 px-4 py-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">فعّل إشعارات المتصفح حتى لو التبويب مقفول</span>
                    <Button size="sm" variant="outline" className="h-7 text-xs shrink-0" onClick={requestDesktopNotifications}>
                      تفعيل
                    </Button>
                  </div>
                )}

                <div className="max-h-80 overflow-y-auto divide-y divide-border">
                  {unreadOrders.length === 0 ? (
                    <div className="py-10 text-center text-sm text-muted-foreground">
                      <Bell className="mx-auto mb-2 size-8 opacity-30" />
                      مفيش إشعارات جديدة حالياً
                    </div>
                  ) : (
                    unreadOrders.slice(0, 15).map((order) => (
                      <button
                        key={order.id}
                        onClick={() => jumpToOrder(order.id)}
                        className="w-full text-right px-4 py-3 hover:bg-muted/50 transition-colors flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">
                            طلب جديد #{order.id} — {order.shippingName}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {order.shippingCity} • {order.items.length} منتج
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            {formatDate(order.createdAt)}
                          </p>
                        </div>
                        <span className="font-bold text-sm text-primary shrink-0">
                          {formatPrice(order.total)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </PopoverContent>
            </Popover>

            {/* Theme toggle */}
            <Button
              variant="ghost"
              size="icon"
              className="rounded-full"
              onClick={toggleTheme}
              aria-label="تغيير المظهر"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>

            {/* Back to store */}
            <Link href="/">
              <Button variant="outline" size="sm" className="rounded-full text-xs">
                <ExternalLink className="ml-1.5 size-3.5" />
                المتجر
              </Button>
            </Link>

            {/* Logout */}
            <Button
              variant="ghost"
              size="sm"
              className="rounded-full text-xs text-destructive hover:text-destructive"
              onClick={async () => {
                sessionStorage.removeItem("sole-admin-token");
                await logout();
                toast.success("تم تسجيل الخروج من لوحة التحكم");
              }}
            >
              <LogOut className="ml-1 size-3.5" />
              خروج
            </Button>
          </div>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="border-t border-border/50 bg-background/60">
          <div className="mx-auto max-w-7xl flex items-center gap-2 overflow-x-auto px-4 md:px-6 py-2">
            <Button
              variant={activeTab === "commander" ? "default" : "outline"}
              size="sm"
              onClick={() => setActiveTab("commander")}
              className={
                activeTab === "commander"
                  ? "rounded-full shrink-0 btn-luxury-gold border-0"
                  : "rounded-full shrink-0 border-primary/45 bg-primary/10 text-primary hover:bg-primary/20"
              }
            >
              <Sparkles className="ml-1.5 size-4" />
              القائد الذكي AI
            </Button>
            <Button
              variant={activeTab === "orders" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("orders")}
              className="rounded-full shrink-0"
            >
              <FileText className="ml-1.5 size-4" />
              الطلبات والتتبع
              {pendingOrdersCount > 0 && (
                <Badge
                  variant={activeTab === "orders" ? "secondary" : "destructive"}
                  className="mr-1.5 h-5 px-1.5 text-[10px]"
                >
                  {pendingOrdersCount}
                </Badge>
              )}
            </Button>
            <Button
              variant={activeTab === "products" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("products")}
              className="rounded-full shrink-0"
            >
              <ShoppingBag className="ml-1.5 size-4" />
              المنتجات والأسعار
            </Button>
            <Button
              variant={activeTab === "customers" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("customers")}
              className="rounded-full shrink-0"
            >
              <Users className="ml-1.5 size-4" />
              العملاء (CRM)
            </Button>
            <Button
              variant={activeTab === "reviews" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("reviews")}
              className="rounded-full shrink-0"
            >
              <Star className="ml-1.5 size-4" />
              التقييمات
            </Button>
            <Button
              variant={activeTab === "accounting" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("accounting")}
              className="rounded-full shrink-0"
            >
              <Calculator className="ml-1.5 size-4" />
              الحسابات والمخزون
            </Button>
            <Button
              variant={activeTab === "home" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("home")}
              className="rounded-full shrink-0"
            >
              <LayoutTemplate className="ml-1.5 size-4" />
              تخصيص الرئيسية
            </Button>
            <Button
              variant={activeTab === "coupons" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("coupons")}
              className="rounded-full shrink-0"
            >
              <BadgePercent className="ml-1.5 size-4" />
              كوبونات الخصم
            </Button>
            <Button
              variant={activeTab === "settings" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("settings")}
              className="rounded-full shrink-0"
            >
              <Settings className="ml-1.5 size-4" />
              إعدادات المتجر
            </Button>
            <Button
              variant={activeTab === "logs" ? "default" : "ghost"}
              size="sm"
              onClick={() => setActiveTab("logs")}
              className="rounded-full shrink-0"
            >
              <Shield className="ml-1.5 size-4" />
              سجل الدخول
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 md:px-6 py-6">
        {activeTab === "commander" && <AdminAiCommander />}
        {activeTab === "orders" && (
          <OrdersTab
            orders={orders}
            isLoading={ordersLoading}
            isFetching={ordersFetching}
            refetch={refetchOrders}
            unreadOrderIds={unreadOrderIdSet}
            highlightedOrderId={highlightedOrderId}
            onMarkSeen={markOrderSeen}
          />
        )}
        {activeTab === "products" && <ProductsTab />}
        {activeTab === "customers" && <AdminCustomersTab />}
        {activeTab === "reviews" && <AdminReviewsTab />}
        {activeTab === "accounting" && <AdminAccountingTab orders={orders} />}
        {activeTab === "home" && <AdminHomeCustomizer />}
        {activeTab === "coupons" && <CouponsTab />}
        {activeTab === "settings" && <SettingsTab />}
        {activeTab === "logs" && <AccessLogsTab />}
      </main>

      {/* Quick Floating Launcher to Summon SOLE AI Commander from Any Admin Tab */}
      {activeTab !== "commander" && (
        <button
          type="button"
          onClick={() => {
            setActiveTab("commander");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          aria-label="فتح القائد الذكي SOLE AI"
          className="btn-luxury-gold fixed bottom-5 left-5 z-40 inline-flex h-12 items-center gap-2 rounded-full px-5 text-xs sm:text-sm font-extrabold shadow-[0_14px_40px_rgba(242,202,80,0.35)]"
        >
          <Sparkles className="size-4" />
          <span>أمر القائد الذكي AI</span>
        </button>
      )}
    </div>
  );
}

export default function Admin() {
  // Prevent search engines from indexing the private admin portal without exposing its URL in robots.txt
  useEffect(() => {
    const robotsMeta = document.querySelector('meta[name="robots"]');
    const previous = robotsMeta?.getAttribute("content") ?? null;
    if (robotsMeta) {
      robotsMeta.setAttribute("content", "noindex, nofollow");
    } else {
      const meta = document.createElement("meta");
      meta.name = "robots";
      meta.content = "noindex, nofollow";
      document.head.appendChild(meta);
    }
    return () => {
      const currentMeta = document.querySelector('meta[name="robots"]');
      if (currentMeta && previous !== null) {
        currentMeta.setAttribute("content", previous);
      }
    };
  }, []);

  return (
    <AuthGuard>
      <AdminDashboard />
    </AuthGuard>
  );
}
