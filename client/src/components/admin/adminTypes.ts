import {
  LayoutDashboard,
  Sparkles,
  FileText,
  ShoppingBag,
  Users,
  Star,
  Calculator,
  LayoutTemplate,
  BadgePercent,
  Settings,
  Shield,
  Clock,
  CheckCircle,
  Truck,
  Package,
  XCircle,
  RefreshCw,
  Wallet,
  Banknote,
  Smartphone,
  BookOpen,
  type LucideIcon,
} from "lucide-react";

export type AdminTabId =
  | "overview"
  | "commander"
  | "personal"
  | "orders"
  | "products"
  | "customers"
  | "reviews"
  | "accounting"
  | "home"
  | "coupons"
  | "settings"
  | "logs";

export type AdminNavGroupId = "command" | "sales" | "inventory" | "store";

export interface AdminNavItem {
  id: AdminTabId;
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
  group: AdminNavGroupId;
  accent?: "gold";
}

export const ADMIN_NAV_GROUPS: { id: AdminNavGroupId; label: string }[] = [
  { id: "command", label: "القيادة والذكاء" },
  { id: "sales", label: "المبيعات والعملاء" },
  { id: "inventory", label: "المخزون والمالية" },
  { id: "store", label: "المتجر والأمان" },
];

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    id: "overview",
    label: "الرئيسية والملخص",
    shortLabel: "الرئيسية",
    description: "ملخص المبيعات اليومية، الطلبات المعلّقة، ونواقص المخزون",
    icon: LayoutDashboard,
    group: "command",
  },
  {
    id: "commander",
    label: "مركز الذكاء AI",
    shortLabel: "مركز AI",
    description: "الشات التنفيذي، تحديث قوائم الأسعار، واستوديو التصميم والإعلانات",
    icon: Sparkles,
    group: "command",
    accent: "gold",
  },
  {
    id: "personal",
    label: "الدفتر الشخصي AI",
    shortLabel: "الدفتر الشخصي",
    description: "حسابات رأس المال والبضاعة الخاصة بالأزرار والشات (منفصل تماماً عن المتجر)",
    icon: BookOpen,
    group: "command",
    accent: "gold",
  },
  {
    id: "orders",
    label: "الطلبات والتتبع",
    shortLabel: "الطلبات",
    description: "متابعة الطلبات، مراجعة التحويلات، الطباعة والتواصل السريع",
    icon: FileText,
    group: "sales",
  },
  {
    id: "customers",
    label: "العملاء (CRM)",
    shortLabel: "العملاء",
    description: "قاعدة العملاء، سجل المشتريات، شارات VIP وإعادة التعيين",
    icon: Users,
    group: "sales",
  },
  {
    id: "reviews",
    label: "تقييمات العملاء",
    shortLabel: "التقييمات",
    description: "مراجعة تقييمات المنتجات واعتمادها أو إخفاؤها",
    icon: Star,
    group: "sales",
  },
  {
    id: "coupons",
    label: "كوبونات الخصم",
    shortLabel: "الكوبونات",
    description: "إنشاء وإدارة أكواد الخصم وتتبع عدد الاستخدامات",
    icon: BadgePercent,
    group: "sales",
  },
  {
    id: "products",
    label: "المنتجات والأسعار",
    shortLabel: "المنتجات",
    description: "الكتالوج، الأسعار، المخزون، النكهات واستوديو الصور الذكي",
    icon: ShoppingBag,
    group: "inventory",
  },
  {
    id: "accounting",
    label: "الحسابات والمخزون",
    shortLabel: "الحسابات",
    description: "الأرباح والخسائر، الجرد، الموردون، المشتريات والمصاريف",
    icon: Calculator,
    group: "inventory",
  },
  {
    id: "home",
    label: "تخصيص الرئيسية",
    shortLabel: "الرئيسية للمتجر",
    description: "التحكم في البانرات، الهيرو 360°، وأقسام واجهة المتجر",
    icon: LayoutTemplate,
    group: "store",
  },
  {
    id: "settings",
    label: "إعدادات المتجر",
    shortLabel: "الإعدادات",
    description: "بيانات التواصل، الشحن، وسائل الدفع، تليجرام والتتبع",
    icon: Settings,
    group: "store",
  },
  {
    id: "logs",
    label: "سجل الدخول والأمان",
    shortLabel: "سجل الدخول",
    description: "مراقبة محاولات الدخول للوحة التحكم والتدقيق الأمني",
    icon: Shield,
    group: "store",
  },
];

export const ADMIN_PRIMARY_MOBILE_TABS: AdminTabId[] = [
  "overview",
  "orders",
  "commander",
  "products",
];

export const ADMIN_MORE_MOBILE_TABS: AdminTabId[] = [
  "personal",
  "accounting",
  "customers",
  "reviews",
  "coupons",
  "home",
  "settings",
  "logs",
];

export function getAdminNavItem(id: AdminTabId): AdminNavItem {
  return ADMIN_NAV_ITEMS.find((item) => item.id === id) ?? ADMIN_NAV_ITEMS[0];
}

export function formatAdminPrice(value: number): string {
  return new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatAdminDate(date: Date | string): string {
  return new Date(date).toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) {
    return `2${digits}`;
  }
  return digits;
}

export const orderStatusConfig: Record<
  string,
  { label: string; icon: LucideIcon; color: string }
> = {
  pending: {
    label: "قيد الانتظار",
    icon: Clock,
    color: "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/25",
  },
  awaiting_payment: {
    label: "بانتظار مراجعة التحويل",
    icon: Wallet,
    color: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
  },
  confirmed: {
    label: "تم التأكيد",
    icon: CheckCircle,
    color: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/25",
  },
  shipped: {
    label: "تم الشحن",
    icon: Truck,
    color: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/25",
  },
  delivered: {
    label: "تم التوصيل",
    icon: Package,
    color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
  },
  returned: {
    label: "مرتجع بعد الشحن",
    icon: RefreshCw,
    color: "bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30",
  },
  cancelled: {
    label: "ملغي",
    icon: XCircle,
    color: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/25",
  },
};

export const paymentMethodConfig: Record<
  string,
  { label: string; icon: LucideIcon; color: string }
> = {
  cod: {
    label: "الدفع عند الاستلام",
    icon: Banknote,
    color: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25",
  },
  instapay: {
    label: "إنستاباي",
    icon: Wallet,
    color: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/25",
  },
  vodafone_cash: {
    label: "فودافون كاش",
    icon: Smartphone,
    color: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/25",
  },
};
