import { useState, useRef, useMemo } from "react";
import { Link } from "wouter";
import {
  Crown,
  DollarSign,
  ExternalLink,
  ImageOff,
  Layers,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import {
  generate2kStudioFromProductImages,
  generateBasaltNicheFromImageUrl,
} from "@/lib/studioCutoutEngine";
import { prepareImageForUpload } from "@/lib/compressImageForUpload";
import { broadcastStorefrontUpdate } from "@/lib/instantNavigation";
import { AdminAiProductStudio } from "@/components/AdminAiProductStudio";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { formatAdminPrice } from "./adminTypes";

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

type ProductFormSection = "basic" | "media" | "stock" | "details";
type StockHealthFilter = "all" | "in_stock" | "low" | "out";

export function AdminProductsTab() {
  const utils = trpc.useUtils();
  const [showForm, setShowForm] = useState(false);
  const [formSection, setFormSection] = useState<ProductFormSection>("basic");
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
  const [stockFilter, setStockFilter] = useState<StockHealthFilter>("all");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const galleryFileInputRef = useRef<HTMLInputElement>(null);

  const {
    data: products,
    isLoading,
    refetch,
  } = trpc.admin.products.useQuery(undefined, {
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
      utils.admin.inventoryMovements.invalidate(undefined, {
        refetchType: "all",
      }),
      utils.admin.aiCommanderBriefing.invalidate(undefined, {
        refetchType: "all",
      }),
      utils.settings.homeConfig.invalidate(undefined, { refetchType: "all" }),
    ]);
  };

  const createMutation = trpc.admin.createProduct.useMutation({
    onSuccess: async (created) => {
      const addedCap = (created.stock ?? 0) * (created.costPrice ?? 0);
      toast.success(
        addedCap > 0
          ? `تم إضافة المنتج بنجاح (+${created.stock} علبة • +${formatAdminPrice(addedCap)} أُضيفت لرأس المال)`
          : "تم إضافة المنتج بنجاح وظهوره في المتجر"
      );
      setShowForm(false);
      setFormData(defaultProductForm);
      setSlugTouched(false);
      utils.products.all.setData(undefined, (old) =>
        old ? [created, ...old] : [created]
      );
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
      utils.products.all.setData(undefined, (old) =>
        old
          ? old.map((p) =>
              p.id === vars.id
                ? {
                    ...p,
                    ...(vars.name !== undefined ? { name: vars.name } : {}),
                    ...(vars.brand !== undefined ? { brand: vars.brand } : {}),
                    ...(vars.slug !== undefined ? { slug: vars.slug } : {}),
                    ...(vars.description !== undefined
                      ? { description: vars.description }
                      : {}),
                    ...(vars.price !== undefined ? { price: vars.price } : {}),
                    ...(vars.compareAtPrice !== undefined
                      ? { compareAtPrice: vars.compareAtPrice }
                      : {}),
                    ...(vars.imageUrl !== undefined
                      ? { imageUrl: vars.imageUrl }
                      : {}),
                    ...(vars.category !== undefined
                      ? { category: vars.category }
                      : {}),
                    ...(vars.colorway !== undefined
                      ? { colorway: vars.colorway }
                      : {}),
                    ...(vars.nutritionFacts !== undefined
                      ? { nutritionFacts: vars.nutritionFacts }
                      : {}),
                    ...(vars.ingredients !== undefined
                      ? { ingredients: vars.ingredients }
                      : {}),
                    ...(vars.stock !== undefined ? { stock: vars.stock } : {}),
                    ...(vars.isNew !== undefined
                      ? { isNew: vars.isNew ? 1 : 0 }
                      : {}),
                    ...(vars.isBestSeller !== undefined
                      ? { isBestSeller: vars.isBestSeller ? 1 : 0 }
                      : {}),
                    ...(vars.allowPackDiscount !== undefined
                      ? { allowPackDiscount: vars.allowPackDiscount }
                      : {}),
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
  const [batchNicheProgress, setBatchNicheProgress] = useState<string | null>(
    null
  );
  const [batchStudio2kProgress, setBatchStudio2kProgress] = useState<
    string | null
  >(null);

  const handleGenerateSingleNicheImage = async () => {
    if (!formData.imageUrl.trim()) {
      toast.error("ارفع صورة المنتج الأساسية أولاً");
      return;
    }
    setGeneratingNicheSingle(true);
    try {
      const rendered = await generateBasaltNicheFromImageUrl(
        formData.imageUrl.trim()
      );
      if (!rendered) {
        toast.error("تعذر تجهيز صورة جدار البازلت من هذه الصورة");
        return;
      }
      const slug =
        formData.slug.trim() || generateSlug(formData.name || "product");
      const uploaded = await uploadNicheMutation.mutateAsync({
        fileBase64: rendered.base64,
        fileName: `${slug}-basalt-cutout.${rendered.ext}`,
        mimeType: rendered.mimeType,
      });
      setFormData((prev) => ({ ...prev, nicheImageUrl: uploaded.url }));
      toast.success("تم تفريغ العلبة (PNG شفاف) وربطها بالجدار الصخري!");
    } catch (err: any) {
      toast.error(err?.message || "تعذر تفريغ صورة العلبة للجدار");
    } finally {
      setGeneratingNicheSingle(false);
    }
  };

  const handleBatchGenerateBasaltNiches = async () => {
    if (!products || products.length === 0 || batchNicheProgress) return;
    const needsCutout = products.filter((p) => {
      const u =
        (p.nicheImageUrl || "").trim().split("?")[0]?.toLowerCase() || "";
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
          // continue
        }
      }
      toast.success(`تم تفريغ وحفظ صور الجدار (PNG) لـ ${succeeded} منتج!`);
    } finally {
      setBatchNicheProgress(null);
    }
  };

  const handleBatchUpgrade2kStudioImages = async () => {
    if (
      !products ||
      products.length === 0 ||
      batchStudio2kProgress ||
      batchNicheProgress
    )
      return;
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
          // continue
        }
      }
      toast.success(`تمت ترقية ${succeeded} منتج لستايل استوديو 2K بنجاح!`);
    } finally {
      setBatchStudio2kProgress(null);
    }
  };

  const handleGalleryFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.error("حجم الصورة الإضافية كبير جداً (الحد الأقصى 20 ميجا)");
      return;
    }
    setUploadingGallery(true);
    try {
      const prepared = await prepareImageForUpload(file);
      uploadGalleryMutation.mutate(prepared);
    } catch (err: any) {
      setUploadingGallery(false);
      toast.error(err?.message || "تعذر تجهيز الصورة للرفع");
    }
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
        old
          ? old.map((p) =>
              p.id === vars.id ? { ...p, stock: vars.stock! } : p
            )
          : old
      );
      utils.products.all.setData(undefined, (old) =>
        old
          ? old.map((p) =>
              p.id === vars.id ? { ...p, stock: vars.stock! } : p
            )
          : old
      );
      return { prevAdmin };
    },
    onSuccess: async (_data, vars) => {
      await Promise.all([
        invalidateProductQueries(),
        utils.admin.inventoryMovements.invalidate(undefined, {
          refetchType: "all",
        }),
      ]);
      if (typeof vars.stock === "number") {
        toast.success(
          vars.stock === 0
            ? "تم تحديث المخزون إلى 0 (نفذت الكمية)"
            : `تم حفظ المخزون (${vars.stock} عبوة)`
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
      await utils.settings.homeConfig.invalidate(undefined, {
        refetchType: "all",
      });
      toast.success("تم تعيين المنتج على الواجهة الرئيسية بدوران 360° فوراً!");
    },
    onError: (err) =>
      toast.error(err.message || "تعذر تعيين المنتج على الواجهة الرئيسية"),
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

  const stockStats = useMemo(() => {
    const list = products ?? [];
    return {
      total: list.length,
      inStock: list.filter((p) => p.stock > 5).length,
      low: list.filter((p) => p.stock > 0 && p.stock <= 5).length,
      out: list.filter((p) => p.stock <= 0).length,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    if (!products) return [];
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat =
        selectedCategory === "all" || p.category === selectedCategory;
      const matchesStock =
        stockFilter === "all" ||
        (stockFilter === "in_stock" && p.stock > 5) ||
        (stockFilter === "low" && p.stock > 0 && p.stock <= 5) ||
        (stockFilter === "out" && p.stock <= 0);
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q);
      return matchesCat && matchesStock && matchesQuery;
    });
  }, [products, searchQuery, selectedCategory, stockFilter]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      toast.error("حجم الصورة كبير جداً (الحد الأقصى 20 ميجا)");
      return;
    }
    setUploading(true);
    try {
      const prepared = await prepareImageForUpload(file);
      uploadMutation.mutate(prepared);
    } catch (err: any) {
      setUploading(false);
      toast.error(err?.message || "تعذر تجهيز الصورة للرفع");
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setFormSection("basic");
      toast.error("يرجى إدخال اسم المنتج");
      return;
    }
    if (!formData.brand.trim()) {
      setFormSection("basic");
      toast.error("يرجى اختيار أو كتابة الماركة");
      return;
    }
    if (!formData.category.trim()) {
      setFormSection("basic");
      toast.error("يرجى اختيار أو كتابة التصنيف");
      return;
    }
    if (!formData.imageUrl.trim()) {
      setFormSection("media");
      toast.error("يرجى رفع صورة للمنتج أو لصق رابط الصورة");
      return;
    }
    if (formData.price < 0 || Number.isNaN(formData.price)) {
      setFormSection("stock");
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
      description: formData.description.trim() || formData.name.trim(),
      imageUrl: formData.imageUrl.trim(),
      nicheImageUrl: formData.nicheImageUrl.trim() || null,
      compareAtPrice:
        formData.compareAtPrice && formData.compareAtPrice > 0
          ? formData.compareAtPrice
          : null,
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

  const openCreate = (startInMedia = false) => {
    setEditingId(null);
    setFormData(defaultProductForm);
    setSlugTouched(false);
    setCustomBrandMode(false);
    setCustomCategoryMode(false);
    setFormSection(startInMedia ? "media" : "basic");
    setShowForm(true);
  };

  const openEdit = (product: NonNullable<typeof products>[number]) => {
    setEditingId(product.id);
    setSlugTouched(true);
    setCustomBrandMode(!allBrands.includes(product.brand));
    setCustomCategoryMode(!allCategories.includes(product.category));
    setFormSection("basic");
    setFormData({
      name: product.name,
      brand: product.brand,
      slug: product.slug,
      description: product.description,
      price: product.price,
      compareAtPrice: product.compareAtPrice ?? null,
      stock: typeof product.stock === "number" ? product.stock : 10,
      costPrice:
        typeof product.costPrice === "number"
          ? product.costPrice
          : Math.round(product.price * 0.65),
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
      galleryImages: Array.isArray(product.galleryImages)
        ? product.galleryImages
        : [],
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
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Stock Health Filter Bar (Clickable Mini KPIs) */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {[
          {
            id: "all" as StockHealthFilter,
            label: "الكل",
            count: stockStats.total,
            tone: "text-foreground",
          },
          {
            id: "in_stock" as StockHealthFilter,
            label: "متوفر",
            count: stockStats.inStock,
            tone: "text-emerald-500",
          },
          {
            id: "low" as StockHealthFilter,
            label: "منخفض",
            count: stockStats.low,
            tone: "text-amber-500",
          },
          {
            id: "out" as StockHealthFilter,
            label: "نافذ",
            count: stockStats.out,
            tone: "text-destructive",
          },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setStockFilter(item.id)}
            className={cn(
              "rounded-2xl border p-2.5 sm:p-3 text-right transition-all",
              stockFilter === item.id
                ? "border-primary bg-primary/10 shadow-sm"
                : "border-border/70 bg-card hover:border-primary/35"
            )}
          >
            <p className="text-[10.5px] sm:text-xs text-muted-foreground truncate">
              {item.label}
            </p>
            <p
              className={cn(
                "font-serif text-lg sm:text-xl font-extrabold mt-0.5 tabular-price",
                item.tone
              )}
            >
              {item.count}
            </p>
          </button>
        ))}
      </div>

      {/* Batch Progress Banner (shown only when running) */}
      {(batchNicheProgress || batchStudio2kProgress) && (
        <div className="rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3 text-xs font-bold text-primary flex items-center gap-2">
          <Sparkles className="size-4 animate-spin shrink-0" />
          <span>
            {batchNicheProgress
              ? `جاري تفريغ صور الجدار لكل المنتجات (${batchNicheProgress})...`
              : `جاري ترقية صور المتجر لستايل 2K (${batchStudio2kProgress})...`}
          </span>
        </div>
      )}

      {/* Search + Primary Actions */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم المنتج، الماركة، أو التصنيف..."
            className="pr-9 h-10 rounded-xl bg-card"
          />
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            onClick={() => openCreate(true)}
            className="btn-luxury-gold h-10 rounded-xl px-4 text-xs font-extrabold flex-1 sm:flex-initial gap-1.5"
          >
            <Sparkles className="size-4" />
            إضافة منتج (AI / يدوي)
          </Button>

          <DropdownMenu dir="rtl">
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="size-10 rounded-xl shrink-0"
                aria-label="أدوات الصور الجماعية"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onClick={() => openCreate(false)}>
                <Plus className="ml-2 size-4 text-primary" />
                إضافة منتج يدوية مباشرة
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={
                  Boolean(batchNicheProgress) ||
                  Boolean(batchStudio2kProgress) ||
                  !products?.length
                }
                onClick={() => void handleBatchGenerateBasaltNiches()}
              >
                <Wand2 className="ml-2 size-4 text-emerald-500" />
                تفريغ صور الجدار لكل المنتجات (PNG)
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={
                  Boolean(batchStudio2kProgress) ||
                  Boolean(batchNicheProgress) ||
                  !products?.length
                }
                onClick={() => void handleBatchUpgrade2kStudioImages()}
              >
                <Sparkles className="ml-2 size-4 text-primary" />
                ترقية صور المتجر لستايل 2K
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Single-Row Scrollable Category Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar -mx-1 px-1">
        <button
          type="button"
          onClick={() => setSelectedCategory("all")}
          className={cn(
            "rounded-full border px-3.5 py-1.5 text-xs font-bold shrink-0 transition-all",
            selectedCategory === "all"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground/80 hover:border-primary/40"
          )}
        >
          كل الفئات ({products?.length || 0})
        </button>
        {allCategories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-bold shrink-0 transition-all",
              selectedCategory === cat
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground/80 hover:border-primary/40"
            )}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Products Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="rounded-2xl animate-pulse">
              <CardContent className="p-4">
                <div className="h-44 bg-muted rounded-xl mb-3" />
                <div className="h-4 bg-muted rounded w-3/4 mb-2" />
                <div className="h-4 bg-muted rounded w-1/2" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-dashed border-border bg-card/40">
          <ImageOff className="mx-auto mb-3 size-11 opacity-30" />
          <p className="text-sm text-muted-foreground">
            {products && products.length > 0
              ? "لا توجد منتجات مطابقة للبحث أو الفلتر."
              : 'لا توجد منتجات بعد — اضغط "إضافة منتج" للبدء.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProducts.map((product) => {
            const unitProfit = Math.max(0, product.price - product.costPrice);
            const marginPct =
              product.price > 0
                ? Math.round((unitProfit / product.price) * 100)
                : 0;
            const isHero = homeConfig?.heroProductId === product.id;

            return (
              <Card
                key={product.id}
                className={cn(
                  "rounded-2xl border-border/70 hover:border-primary/35 transition-all flex flex-col overflow-hidden",
                  isHero && "ring-1 ring-primary/40 border-primary/50"
                )}
              >
                <CardContent className="p-3.5 sm:p-4 flex-1 flex flex-col gap-3">
                  {/* Top Visual Preview + Badges */}
                  <div className="flex sm:flex-col gap-3">
                    <div className="relative w-24 h-28 sm:w-full sm:h-44 rounded-xl bg-[#0a0c10] p-1.5 border border-border/40 shrink-0 overflow-hidden">
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-contain"
                      />
                      <Link href={`/products/${product.slug}`}>
                        <Button
                          size="icon"
                          variant="secondary"
                          className="absolute top-1.5 left-1.5 size-7 rounded-full bg-background/80 backdrop-blur"
                          title="معاينة في المتجر"
                        >
                          <ExternalLink className="size-3.5" />
                        </Button>
                      </Link>
                      {isHero && (
                        <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[9.5px] font-extrabold text-primary-foreground shadow">
                          <Crown className="size-3" />
                          360°
                        </span>
                      )}
                    </div>

                    {/* Product Identity & Pricing */}
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1 mb-1">
                          {product.stock <= 0 ? (
                            <Badge
                              variant="destructive"
                              className="h-5 px-1.5 text-[10px] font-bold"
                            >
                              نفذت الكمية
                            </Badge>
                          ) : product.stock <= 5 ? (
                            <Badge className="h-5 px-1.5 text-[10px] bg-amber-500 text-black font-bold hover:bg-amber-500">
                              متبقي {product.stock}
                            </Badge>
                          ) : (
                            <Badge className="h-5 px-1.5 text-[10px] bg-emerald-600 text-white font-bold hover:bg-emerald-600">
                              متاح {product.stock}
                            </Badge>
                          )}
                          {product.colorway && (
                            <Badge
                              variant="outline"
                              className="h-5 px-1.5 text-[10px] border-primary/30 text-primary"
                            >
                              {product.colorway}
                            </Badge>
                          )}
                        </div>
                        <h3 className="font-bold text-sm leading-snug line-clamp-2">
                          {product.name}
                        </h3>
                        <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                          {product.brand} • {product.category}
                        </p>
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-serif text-base sm:text-lg font-extrabold text-primary tabular-price">
                            {formatAdminPrice(product.price)}
                          </span>
                          {product.compareAtPrice &&
                            product.compareAtPrice > product.price && (
                              <span className="text-[11px] text-muted-foreground line-through tabular-price">
                                {formatAdminPrice(product.compareAtPrice)}
                              </span>
                            )}
                        </div>
                        <span className="text-[10.5px] font-bold text-emerald-500 tabular-price">
                          هامش {marginPct}%
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Quick Inline Stock & Profit Bar */}
                  <div className="rounded-xl border border-primary/15 bg-background/70 p-2.5 space-y-2 mt-auto">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-muted-foreground">
                        المخزون (علبة):
                      </span>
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
                            const val = Math.max(
                              0,
                              Math.floor(Number(e.target.value) || 0)
                            );
                            if (val !== product.stock) {
                              updateStockMutation.mutate({
                                id: product.id,
                                stock: val,
                              });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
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
                      <span>
                        التكلفة:{" "}
                        <strong className="text-foreground tabular-price">
                          {formatAdminPrice(product.costPrice)}
                        </strong>
                      </span>
                      <span>
                        ربح العلبة:{" "}
                        <strong className="text-emerald-500 tabular-price">
                          +{formatAdminPrice(unitProfit)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Clean Action Row */}
                  <div className="grid grid-cols-[1fr_1fr_auto_auto] gap-1.5 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-xl text-xs px-2"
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
                      السعر
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-8 rounded-xl text-xs px-2"
                      onClick={() => openEdit(product)}
                    >
                      <Pencil className="ml-1 size-3.5" />
                      تعديل
                    </Button>
                    <Button
                      size="icon"
                      variant={isHero ? "default" : "outline"}
                      disabled={setHeroMutation.isPending}
                      className={cn(
                        "size-8 rounded-xl",
                        isHero
                          ? "btn-luxury-gold border-0"
                          : "border-primary/30 text-primary hover:bg-primary/10"
                      )}
                      title={
                        isHero
                          ? "معروض الآن في الهيرو 360°"
                          : "عرض على الواجهة الرئيسية 360°"
                      }
                      onClick={() =>
                        setHeroMutation.mutate({ productId: product.id })
                      }
                    >
                      <Crown className="size-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 rounded-xl text-destructive hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`حذف ${product.name}`}
                      onClick={() => setDeleteId(product.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Quick Price Change Dialog */}
      <Dialog
        open={!!quickPriceProduct}
        onOpenChange={(open) => !open && setQuickPriceProduct(null)}
      >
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
                    setQuickPriceProduct({
                      ...quickPriceProduct,
                      price: Number(e.target.value),
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>السعر قبل الخصم (اختياري)</Label>
                <Input
                  type="number"
                  min={0}
                  value={quickPriceProduct.compareAtPrice ?? ""}
                  onChange={(e) =>
                    setQuickPriceProduct({
                      ...quickPriceProduct,
                      compareAtPrice: e.target.value
                        ? Number(e.target.value)
                        : null,
                    })
                  }
                  placeholder="اتركه فارغاً لإلغاء الخصم"
                />
              </div>
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setQuickPriceProduct(null)}
                >
                  إلغاء
                </Button>
                <Button
                  type="submit"
                  className="btn-luxury-gold font-extrabold"
                  disabled={updateMutation.isPending}
                >
                  {updateMutation.isPending ? "جاري الحفظ..." : "حفظ السعر"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Clean 4-Section Add/Edit Product Modal */}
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
        <DialogContent
          className="max-h-[92vh] max-w-2xl overflow-y-auto p-4 sm:p-6"
          dir="rtl"
        >
          <DialogHeader>
            <DialogTitle className="font-serif text-lg sm:text-xl">
              {editingId ? "تعديل بيانات المنتج" : "إضافة منتج جديد"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              تنقّل بين الأقسام الأربعة لإكمال بيانات المنتج بسرعة وبشكل مرتب
            </DialogDescription>
          </DialogHeader>

          {/* 4-Tab Section Switcher inside Product Modal */}
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-border bg-muted/40 p-1">
            {[
              { id: "media" as ProductFormSection, label: "الصور والـ AI", icon: Sparkles },
              { id: "basic" as ProductFormSection, label: "البيانات", icon: Tag },
              { id: "stock" as ProductFormSection, label: "السعر والمخزون", icon: Package },
              { id: "details" as ProductFormSection, label: "التفاصيل", icon: Layers },
            ].map((sec) => {
              const Icon = sec.icon;
              const active = formSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setFormSection(sec.id)}
                  className={cn(
                    "flex flex-col sm:flex-row items-center justify-center gap-1 rounded-lg py-2 px-1.5 text-[10.5px] sm:text-xs font-bold transition-all",
                    active
                      ? "bg-card text-primary shadow-sm border border-primary/30"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{sec.label}</span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* SECTION: MEDIA & AI STUDIO */}
            {formSection === "media" && (
              <div className="space-y-4">
                <AdminAiProductStudio
                  onApplyProduct={(aiData) => {
                    setCustomBrandMode(!allBrands.includes(aiData.brand));
                    setCustomCategoryMode(
                      !allCategories.includes(aiData.category)
                    );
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
                  currentCostPrice={formData.costPrice}
                  onApplyMarketPrice={(price, compareAtPrice) =>
                    setFormData((prev) => ({
                      ...prev,
                      price,
                      compareAtPrice,
                    }))
                  }
                />

                {/* Main Product Image */}
                <div className="space-y-2 rounded-xl border border-border p-3">
                  <Label className="text-xs font-bold">
                    صورة المنتج الأساسية *
                  </Label>
                  <div className="flex gap-3 items-start">
                    <div className="w-20 h-20 rounded-xl bg-[#0a0c10] border border-border flex items-center justify-center overflow-hidden shrink-0">
                      {formData.imageUrl ? (
                        <img
                          src={formData.imageUrl}
                          alt="preview"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <ImageOff className="size-6 opacity-30" />
                      )}
                    </div>
                    <div className="flex flex-col gap-2 flex-1 min-w-0">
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
                        className="w-full h-9 rounded-xl text-xs"
                      >
                        <Upload className="ml-1.5 size-3.5" />
                        {uploading ? "جاري رفع الصورة..." : "رفع صورة من الجهاز"}
                      </Button>
                      <Input
                        placeholder="أو الصق رابط الصورة (https://...)"
                        value={formData.imageUrl}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            imageUrl: e.target.value,
                          }))
                        }
                        className="h-9 text-xs"
                        dir="ltr"
                      />
                    </div>
                  </div>
                </div>

                {/* Transparent Basalt Cutout */}
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs font-extrabold text-emerald-500">
                      صورة العلبة المفرّغة (PNG للجدار الصخري)
                    </Label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={generatingNicheSingle || !formData.imageUrl}
                      onClick={() => void handleGenerateSingleNicheImage()}
                      className="h-7 text-[11px] border-emerald-500/40 text-emerald-500 hover:bg-emerald-500/15"
                    >
                      <Sparkles className="ml-1 size-3" />
                      {generatingNicheSingle
                        ? "جاري التفريغ..."
                        : "تفريغ تلقائي (PNG)"}
                    </Button>
                  </div>
                  <div className="flex gap-3 items-center">
                    <div
                      className="w-14 h-16 rounded-lg border border-emerald-500/30 flex items-center justify-center overflow-hidden shrink-0 p-1"
                      style={{
                        backgroundImage:
                          "repeating-conic-gradient(#1a1d24 0% 25%, #0f1116 0% 50%)",
                        backgroundSize: "10px 10px",
                      }}
                    >
                      {formData.nicheImageUrl ? (
                        <img
                          src={formData.nicheImageUrl}
                          alt="cutout preview"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <ImageOff className="size-4 opacity-30" />
                      )}
                    </div>
                    <div className="flex-1 space-y-1">
                      <Input
                        placeholder="رابط PNG مفرّغ (اختياري)"
                        value={formData.nicheImageUrl}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            nicheImageUrl: e.target.value,
                          }))
                        }
                        className="h-8 text-xs"
                        dir="ltr"
                      />
                      {formData.nicheImageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              nicheImageUrl: "",
                            }))
                          }
                          className="text-[11px] text-destructive hover:underline"
                        >
                          مسح الصورة المفرّغة
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Extra Gallery Images */}
                <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs font-extrabold text-primary">
                      معرض صور إضافية (حتى 8 صور)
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
                      disabled={
                        uploadingGallery || formData.galleryImages.length >= 8
                      }
                      onClick={() => galleryFileInputRef.current?.click()}
                      className="h-7 text-xs"
                    >
                      <Upload className="ml-1 size-3" />
                      {uploadingGallery ? "جاري الرفع..." : "رفع صورة"}
                    </Button>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      value={galleryUrlDraft}
                      onChange={(e) => setGalleryUrlDraft(e.target.value)}
                      placeholder="أو الصق رابط صورة إضافية..."
                      className="h-8 text-xs"
                      dir="ltr"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-8 text-xs shrink-0"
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
                        <div
                          key={url}
                          className="relative size-14 rounded-lg border border-primary/30 overflow-hidden bg-background"
                        >
                          <img
                            src={url}
                            alt=""
                            className="size-full object-cover"
                          />
                          <button
                            type="button"
                            aria-label="حذف الصورة"
                            onClick={() =>
                              setFormData((p) => ({
                                ...p,
                                galleryImages: p.galleryImages.filter(
                                  (u) => u !== url
                                ),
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
              </div>
            )}

            {/* SECTION: BASIC INFO */}
            {formSection === "basic" && (
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">اسم المنتج *</Label>
                  <Input
                    required
                    value={formData.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setFormData((p) => ({
                        ...p,
                        name: nextName,
                        slug:
                          !slugTouched && !editingId
                            ? generateSlug(nextName)
                            : p.slug,
                      }));
                    }}
                    placeholder="مثال: Gold Standard Whey 2kg"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold">الماركة *</Label>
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
                        onChange={(e) =>
                          setFormData((p) => ({ ...p, brand: e.target.value }))
                        }
                        placeholder="اكتب اسم الماركة..."
                      />
                    ) : (
                      <Select
                        value={formData.brand}
                        onValueChange={(v) =>
                          setFormData((p) => ({ ...p, brand: v }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="اختار الماركة" />
                        </SelectTrigger>
                        <SelectContent>
                          {allBrands.map((b) => (
                            <SelectItem key={b} value={b}>
                              {b}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold">التصنيف *</Label>
                      <button
                        type="button"
                        onClick={() => setCustomCategoryMode((v) => !v)}
                        className="text-xs text-primary hover:underline"
                      >
                        {customCategoryMode
                          ? "اختيار من القائمة"
                          : "+ تصنيف جديد"}
                      </button>
                    </div>
                    {customCategoryMode ? (
                      <Input
                        required
                        value={formData.category}
                        onChange={(e) =>
                          setFormData((p) => ({
                            ...p,
                            category: e.target.value,
                          }))
                        }
                        placeholder="اكتب اسم التصنيف..."
                      />
                    ) : (
                      <Select
                        value={formData.category}
                        onValueChange={(v) =>
                          setFormData((p) => ({ ...p, category: v }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="اختار التصنيف" />
                        </SelectTrigger>
                        <SelectContent>
                          {allCategories.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">
                      عدد السكوب / حجم العبوة
                    </Label>
                    <Input
                      value={formData.colorway}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, colorway: e.target.value }))
                      }
                      placeholder="مثال: 60 سكوب — 300 جم"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">
                      الرابط المختصر (Slug)
                    </Label>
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
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">الوصف *</Label>
                  <Textarea
                    required
                    value={formData.description}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        description: e.target.value,
                      }))
                    }
                    placeholder="وصف تفصيلي للمنتج وفوائده وطريقة الاستخدام..."
                    rows={3}
                  />
                </div>
              </div>
            )}

            {/* SECTION: PRICE, STOCK & FLAVORS */}
            {formSection === "stock" && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">السعر (ج.م) *</Label>
                    <Input
                      required
                      type="number"
                      min={0}
                      value={formData.price}
                      onChange={(e) =>
                        setFormData((p) => ({
                          ...p,
                          price: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">
                      السعر قبل الخصم (اختياري)
                    </Label>
                    <Input
                      type="number"
                      min={0}
                      value={formData.compareAtPrice ?? ""}
                      onChange={(e) =>
                        setFormData((p) => ({
                          ...p,
                          compareAtPrice: e.target.value
                            ? Number(e.target.value)
                            : null,
                        }))
                      }
                      placeholder="بدون خصم"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-xs font-extrabold text-primary">
                      المخزون والتكلفة (مربوط بالحسابات)
                    </Label>
                    {formData.stock <= 0 && (
                      <Badge variant="destructive" className="text-[10px]">
                        نفذت الكمية
                      </Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">الكمية المتاحة *</Label>
                      <Input
                        required
                        type="number"
                        min={0}
                        value={formData.stock}
                        onChange={(e) =>
                          setFormData((p) => ({
                            ...p,
                            stock: Math.max(
                              0,
                              Math.floor(Number(e.target.value) || 0)
                            ),
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">سعر التكلفة / الشراء</Label>
                      <Input
                        type="number"
                        min={0}
                        value={formData.costPrice || ""}
                        onChange={(e) =>
                          setFormData((p) => ({
                            ...p,
                            costPrice: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        placeholder={
                          formData.price > 0
                            ? String(Math.round(formData.price * 0.65))
                            : "0"
                        }
                      />
                    </div>
                  </div>
                  {formData.price > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground border-t border-primary/15 pt-2">
                      <span>
                        ربح العلبة:{" "}
                        <strong className="text-emerald-500 tabular-price">
                          {formatAdminPrice(
                            Math.max(
                              0,
                              formData.price -
                                (formData.costPrice > 0
                                  ? formData.costPrice
                                  : Math.round(formData.price * 0.65))
                            )
                          )}
                        </strong>
                      </span>
                      <span>
                        رأس مال الكمية:{" "}
                        <strong className="text-primary tabular-price">
                          {formatAdminPrice(
                            formData.stock *
                              (formData.costPrice > 0
                                ? formData.costPrice
                                : Math.round(formData.price * 0.65))
                          )}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>

                {/* Flavors + Per-Flavor Stocks */}
                <div className="rounded-xl border border-border p-3.5 space-y-2.5">
                  <Label className="text-xs font-extrabold text-primary">
                    النكهات والمخزون لكل نكهة (اختياري)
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
                      placeholder="شوكولاتة، فانيليا، فراولة..."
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
                    <div className="space-y-2.5 pt-1">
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
                                  const nextFlavors = p.flavors.filter(
                                    (x) => x !== fl
                                  );
                                  const nextStocks = { ...p.flavorStocks };
                                  delete nextStocks[fl];
                                  const hasRemaining =
                                    Object.keys(nextStocks).length > 0;
                                  const nextTotal = hasRemaining
                                    ? Object.values(nextStocks).reduce(
                                        (s, n) => s + n,
                                        0
                                      )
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
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {formData.flavors.map((fl) => (
                          <div
                            key={`stock-${fl}`}
                            className="flex items-center justify-between gap-1.5 rounded-lg border border-border bg-card px-2 py-1"
                          >
                            <span className="text-[11px] font-medium truncate">
                              {fl}
                            </span>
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
                                    nextStocks[fl] = Math.max(
                                      0,
                                      Math.floor(Number(raw) || 0)
                                    );
                                  }
                                  const hasAny =
                                    Object.keys(nextStocks).length > 0;
                                  const sum = Object.values(nextStocks).reduce(
                                    (s, n) => s + n,
                                    0
                                  );
                                  return {
                                    ...p,
                                    flavorStocks: nextStocks,
                                    stock: hasAny ? sum : p.stock,
                                  };
                                });
                              }}
                              placeholder="تلقائي"
                              className="h-7 w-14 text-center text-xs tabular-price px-1"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SECTION: DETAILS & DISPLAY FLAGS */}
            {formSection === "details" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">القيم الغذائية</Label>
                    <Textarea
                      value={formData.nutritionFacts}
                      onChange={(e) =>
                        setFormData((p) => ({
                          ...p,
                          nutritionFacts: e.target.value,
                        }))
                      }
                      placeholder="كل حصة: بروتين 24 جم..."
                      rows={3}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">المكونات</Label>
                    <Textarea
                      value={formData.ingredients}
                      onChange={(e) =>
                        setFormData((p) => ({
                          ...p,
                          ingredients: e.target.value,
                        }))
                      }
                      placeholder="المكونات والتحذيرات..."
                      rows={3}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">
                      التقييم (0 - 50، مثل 48 = 4.8★)
                    </Label>
                    <Input
                      type="number"
                      min={0}
                      max={50}
                      value={formData.rating}
                      onChange={(e) =>
                        setFormData((p) => ({
                          ...p,
                          rating: Math.min(
                            50,
                            Math.max(0, Number(e.target.value) || 0)
                          ),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">عدد التقييمات</Label>
                    <Input
                      type="number"
                      min={0}
                      value={formData.reviewCount}
                      onChange={(e) =>
                        setFormData((p) => ({
                          ...p,
                          reviewCount: Number(e.target.value),
                        }))
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2.5 rounded-xl border border-border p-3.5">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="isNew"
                      checked={formData.isNew}
                      onCheckedChange={(v) =>
                        setFormData((p) => ({ ...p, isNew: !!v }))
                      }
                    />
                    <Label htmlFor="isNew" className="text-xs cursor-pointer">
                      منتج جديد (وصل حديثاً)
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="isBestSeller"
                      checked={formData.isBestSeller}
                      onCheckedChange={(v) =>
                        setFormData((p) => ({ ...p, isBestSeller: !!v }))
                      }
                    />
                    <Label
                      htmlFor="isBestSeller"
                      className="text-xs cursor-pointer"
                    >
                      الأكثر مبيعاً
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="allowPackDiscount"
                      checked={formData.allowPackDiscount}
                      onCheckedChange={(v) =>
                        setFormData((p) => ({ ...p, allowPackDiscount: !!v }))
                      }
                    />
                    <Label
                      htmlFor="allowPackDiscount"
                      className="text-xs cursor-pointer"
                    >
                      تفعيل خصم الباكات التلقائي (5% للعبوتين و10% لـ 3 عبوات)
                    </Label>
                  </div>

                  <label
                    htmlFor="setAsHero"
                    className="mt-2 flex cursor-pointer items-center gap-2.5 rounded-xl border border-primary/35 bg-primary/10 px-3 py-2.5 text-xs font-bold text-primary"
                  >
                    <Checkbox
                      id="setAsHero"
                      checked={formData.setAsHero}
                      onCheckedChange={(v) =>
                        setFormData((p) => ({ ...p, setAsHero: !!v }))
                      }
                    />
                    <Crown className="size-4 shrink-0" />
                    <span>
                      اجعل هذا المنتج هو الواجهة الرئيسية 360° تلقائياً فور الحفظ
                    </span>
                  </label>
                </div>
              </div>
            )}

            <DialogFooter className="gap-2 pt-2 border-t border-border/60">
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
              <Button
                type="submit"
                className="btn-luxury-gold font-extrabold"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {createMutation.isPending || updateMutation.isPending
                  ? "جاري الحفظ..."
                  : editingId
                    ? "حفظ التعديلات"
                    : "إضافة المنتج"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
      >
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>تأكيد حذف المنتج</AlertDialogTitle>
            <AlertDialogDescription>
              هل أنت متأكد من حذف هذا المنتج نهائياً من المتجر؟ لا يمكن التراجع عن هذا الإجراء.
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
