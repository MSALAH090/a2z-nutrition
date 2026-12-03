import { escapeCsvCell } from "@/lib/orderExports";
import type {
  AiCommanderKpi,
  AiCommanderProposal,
  AiCommanderReportTable,
  AiExecutedOrderReceipt,
  AiGeneratedImagePayload,
} from "@shared/aiCommanderTypes";
import { toast } from "sonner";

export type AiHubTabId = "chat" | "pricing" | "studio" | "history";

export interface CommanderChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachedImageUrl?: string;
  generatedImage?: AiGeneratedImagePayload | null;
  kpis?: AiCommanderKpi[];
  reportTable?: AiCommanderReportTable | null;
  proposal?: AiCommanderProposal | null;
  proposalStatus?: "pending" | "approved" | "rejected";
  appliedSnapshotId?: number;
  createdOrders?: AiExecutedOrderReceipt[];
  modelUsed?: string;
  createdAt: string;
}

export interface AttachedChatImage {
  dataUrl: string;
  base64: string;
  mimeType: string;
  name: string;
}

export interface QuickCommandItem {
  label: string;
  description: string;
  prompt: string;
  category: "reports" | "operations" | "marketing" | "design";
  icon:
    | "briefing"
    | "stock"
    | "bf"
    | "bundle"
    | "price"
    | "orders"
    | "reviews"
    | "design"
    | "marketing"
    | "reset";
  openTab?: AiHubTabId;
}

export const QUICK_COMMAND_CATEGORIES: {
  id: QuickCommandItem["category"];
  label: string;
}[] = [
  { id: "reports", label: "تقارير وتحليلات" },
  { id: "operations", label: "الطلبات والمنتجات والتقييمات" },
  { id: "marketing", label: "العروض والتسويق" },
  { id: "design", label: "التصميم والواجهة" },
];

export const QUICK_COMMANDS: QuickCommandItem[] = [
  {
    label: "موجز المدير العام اليومي",
    description: "أرباح اليوم، المخزون، الطلبات المعلّقة، وأهم الأولويات",
    prompt: "__BRIEFING__",
    category: "reports",
    icon: "briefing",
  },
  {
    label: "رادار أسعار المنافسين في مصر 🔍",
    description: "بحث حي على جوجل لأرخص وأعلى سعر منافس + ترشيح أفضل سعر",
    prompt: "",
    category: "reports",
    icon: "price",
    openTab: "pricing",
  },
  {
    label: "تقرير الأرباح والمخزون والـ VIP",
    description: "جدول تفصيلي بالأرقام مع تصدير CSV وطباعة PDF",
    prompt:
      "اعطني تقرير مفصل بالأرقام عن صافي الربح والمخزون والنواقص وأحدث الطلبات المعلقة وكبار العملاء VIP",
    category: "reports",
    icon: "stock",
  },
  {
    label: "تسجيل طلب سريع وخصم المخزون 🛒",
    description: "اكتب أو الصق رسالة واتساب للعميل ليسجّل الطلب ويخصم المخزون فوراً",
    prompt: "اعمل طلب للعميل واخصم الكمية من المخزون:\n",
    category: "operations",
    icon: "orders",
  },
  {
    label: "استبدال منتج داخل طلب قائم 🔄",
    description: "تبديل صنف بصنف آخر مع استرجاع مخزون القديم وخصم الجديد تلقائياً",
    prompt: "بدّل في طلب رقم # المنتج القديم بالمنتج الجديد واحسب فرق السعر وعدّل المخزون:\n",
    category: "operations",
    icon: "reset",
  },
  {
    label: "أكّد الطلبات المعلّقة بالجملة",
    description: "مراجعة كل طلبات pending وتجهيز خطة تأكيد آمنة",
    prompt: "اعرض لي كل الطلبات المعلقة (pending) وجهّز خطة لتأكيدها دفعة واحدة",
    category: "operations",
    icon: "orders",
  },
  {
    label: "تحديث قائمة أسعار شراء وبيع",
    description: "فتح أداة قوائم الأسعار لإرسال كشف المورد نصاً أو صورة",
    prompt: "",
    category: "operations",
    icon: "price",
    openTab: "pricing",
  },
  {
    label: "مراجعة التقييمات المعلّقة",
    description: "اعتماد التقييمات الإيجابية بضغطة واحدة",
    prompt: "اعرض لي التقييمات المعلقة للعملاء وجهّز خطة للموافقة على الإيجابي منها",
    category: "operations",
    icon: "reviews",
  },
  {
    label: "مصنع الإعلانات الجاهزة 8K 🔥",
    description: "إعلان بصور منتجاتك الحقيقية (1:1 / 4:5 / 9:16) + كابشن + سكريبت ريلز",
    prompt: "",
    category: "design",
    icon: "design",
    openTab: "studio",
  },
  {
    label: "إنشاء باندل ضخامة بخصم 10%",
    description: "دمج أفضل البروتين والكرياتين وحساب صافي الربح",
    prompt:
      "اعمل لي باندل ضخامة عضلية متكامل من أفضل البروتين والكرياتين والأحماض واعمل عليه عرض خصم 10% واحسب لي تكلفته وصافي ربحه",
    category: "marketing",
    icon: "bundle",
  },
  {
    label: "بوست سوشيال + رسالة واتساب VIP",
    description: "محتوى تسويقي مصري راقي جاهز للنشر فوراً",
    prompt:
      "اكتب لي بوست فيسبوك وإنستجرام احترافي باللهجة المصرية الراقية لأفضل منتجاتنا + رسالة واتساب جاهزة لعملاء الـ VIP بكود خصم",
    category: "marketing",
    icon: "marketing",
  },
  {
    label: "حملة بلاك فرايدي للرئيسية",
    description: "بوستر فاخر للرئيسية مع كوبون خصم 15% لمدة 5 أيام",
    prompt:
      "اعمل لي تصميم وحملة بلاك فرايدي احترافية على الواجهة الرئيسية بنفس فخامة A2Z مع كوبون خصم 15% لمدة 5 أيام",
    category: "marketing",
    icon: "bf",
  },
  {
    label: "إرجاع الواجهة للتصميم الأصلي",
    description: "إلغاء أي حملة مؤقتة واستعادة تصميم A2Z الذهبي",
    prompt: "الغِ الحملة الحالية ورجّع الواجهة الرئيسية لتصميم A2Z الذهبي الأصلي",
    category: "design",
    icon: "reset",
  },
];

export function exportReportToCsv(table: AiCommanderReportTable) {
  const headerLine = table.columns.map((c) => escapeCsvCell(c)).join(",");
  const rowLines = table.rows.map((row) =>
    row.map((cell) => escapeCsvCell(cell)).join(",")
  );
  const csv = "\uFEFF" + [headerLine, ...rowLines].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `a2z-ai-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast.success("تم تحميل التقرير بصيغة CSV (يفتح مباشرة في Excel)");
}

export function printReportTable(table: AiCommanderReportTable) {
  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(table.title)} — A2Z Nutrition</title>
<style>
  body { font-family: "Cairo", Arial, sans-serif; padding: 28px; color: #111; background: #fff; }
  h1 { margin: 0 0 6px; font-size: 20px; }
  p { margin: 0 0 18px; color: #555; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #d4d4d8; padding: 8px 10px; text-align: right; }
  th { background: #18181b; color: #f2ca50; font-weight: 700; }
  tr:nth-child(even) { background: #fafafa; }
</style>
</head>
<body>
  <h1>${escapeHtml(table.title)}</h1>
  <p>A2Z Nutrition • تقرير تنفيذي صادر بتاريخ ${new Date().toLocaleString("ar-EG")}</p>
  <table>
    <thead><tr>${table.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr></thead>
    <tbody>${table.rows
      .map(
        (r) =>
          `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`
      )
      .join("")}</tbody>
  </table>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;
  const win = window.open("", "_blank", "width=960,height=720");
  if (!win) {
    toast.error("اسمح للمتصفح بفتح النوافذ المنبثقة لطباعة التقرير");
    return;
  }
  win.opener = null;
  win.document.open();
  win.document.write(html);
  win.document.close();
}
