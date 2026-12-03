import { useState, useMemo, useEffect } from "react";
import {
  Users,
  Crown,
  Ban,
  CheckCircle2,
  Search,
  MessageCircle,
  Save,
  RefreshCw,
  MapPin,
  ShoppingBag,
  KeyRound,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatEgp } from "@/components/ProductCard";
import { toast } from "sonner";

function formatWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) return `2${digits}`;
  return digits;
}

const CUSTOMERS_PAGE_SIZE = 20;

export function AdminCustomersTab() {
  const { data: customers = [], isLoading, refetch, isFetching } = trpc.admin.customers.useQuery();
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "repeat" | "blocked">("all");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [currentPage, setCurrentPage] = useState(1);

  const updateMutation = trpc.admin.updateCustomerCrm.useMutation({
    onSuccess: () => {
      toast.success("تم تحديث بيانات العميل بنجاح");
      void refetch();
    },
    onError: (err) => toast.error(err.message || "فشل تحديث بيانات العميل"),
  });

  const resetCodeMutation = trpc.admin.generateCustomerResetCode.useMutation({
    onSuccess: (res) => {
      navigator.clipboard?.writeText(res.code).catch(() => {});
      toast.success(
        `كود استعادة كلمة المرور لـ ${res.customerName}: ${res.code} (صالح 15 دقيقة — تم النسخ)`
      );
    },
    onError: (err) => toast.error(err.message || "تعذر توليد كود الاستعادة (قد لا يكون للعميل حساب مسجل بعد)"),
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [search, filterMode]);

  const stats = useMemo(() => {
    const total = customers.length;
    const repeat = customers.filter((c) => c.totalOrders >= 2).length;
    const blocked = customers.filter((c) => c.isBlocked).length;
    const totalLtv = customers.reduce((s, c) => s + c.totalSpend, 0);
    return { total, repeat, blocked, totalLtv };
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (filterMode === "repeat" && c.totalOrders < 2) return false;
      if (filterMode === "blocked" && !c.isBlocked) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        (c.email?.toLowerCase().includes(q) ?? false) ||
        c.note.toLowerCase().includes(q)
      );
    });
  }, [customers, search, filterMode]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / CUSTOMERS_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCustomers = useMemo(() => {
    const start = (safePage - 1) * CUSTOMERS_PAGE_SIZE;
    return filtered.slice(start, start + CUSTOMERS_PAGE_SIZE);
  }, [filtered, safePage]);

  return (
    <div className="space-y-4 sm:space-y-5" dir="rtl">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <Card className="rounded-2xl border-primary/25 bg-primary/5">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-muted-foreground">
              <span>إجمالي العملاء</span>
              <Users className="size-4 text-primary" />
            </div>
            <p className="mt-1 font-serif text-xl sm:text-2xl font-extrabold text-primary tabular-price">
              {stats.total}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-muted-foreground">
              <span>عملاء VIP المتكررون</span>
              <Crown className="size-4 text-primary" />
            </div>
            <p className="mt-1 font-serif text-xl sm:text-2xl font-extrabold tabular-price">
              {stats.repeat}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-muted-foreground">
              <span>إجمالي الإنفاق</span>
              <ShoppingBag className="size-4 text-emerald-500" />
            </div>
            <p className="mt-1 font-serif text-xl sm:text-2xl font-extrabold text-emerald-500 tabular-price">
              {formatEgp(stats.totalLtv)}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between text-[11px] sm:text-xs text-muted-foreground">
              <span>أرقام محظورة</span>
              <Ban className="size-4 text-destructive" />
            </div>
            <p className="mt-1 font-serif text-xl sm:text-2xl font-extrabold text-destructive tabular-price">
              {stats.blocked}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث بالاسم، رقم الموبايل، المحافظة، أو الملاحظات..."
            className="pr-9 h-10 rounded-xl bg-card"
          />
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: "all", label: `الكل (${stats.total})` },
            { id: "repeat", label: `متكررين (${stats.repeat})` },
            { id: "blocked", label: `محظورين (${stats.blocked})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id as "all" | "repeat" | "blocked")}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-bold shrink-0 transition-all ${
                filterMode === tab.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground/80 hover:border-primary/40"
              }`}
            >
              {tab.label}
            </button>
          ))}
          <Button variant="outline" size="icon" className="size-9 rounded-xl shrink-0" onClick={() => refetch()} disabled={isFetching} title="تحديث">
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Customer Cards */}
      {isLoading ? (
        <p className="py-12 text-center text-muted-foreground">جاري تحميل قاعدة العملاء...</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-16 text-center text-muted-foreground">
          لا يوجد عملاء مطابقون للبحث حالياً.
        </div>
      ) : (
        <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {paginatedCustomers.map((customer) => {
            const draftNote =
              noteDrafts[customer.contactKey] !== undefined
                ? noteDrafts[customer.contactKey]
                : customer.note;
            const noteChanged = draftNote.trim() !== customer.note.trim();
            const waPhone = formatWhatsApp(customer.phone);

            return (
              <Card
                key={customer.contactKey}
                className={
                  customer.isBlocked
                    ? "border-destructive/50 bg-destructive/5"
                    : customer.totalOrders >= 2
                      ? "border-primary/35"
                      : "border-border/60"
                }
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold text-base truncate">{customer.name}</h3>
                        {customer.totalOrders >= 2 && !customer.isBlocked && (
                          <Badge className="bg-primary/15 text-primary border border-primary/30 text-[10px]">
                            <Crown className="ml-1 size-3" />
                            عميل VIP
                          </Badge>
                        )}
                        {customer.isBlocked && (
                          <Badge variant="destructive" className="text-[10px]">
                            محظور من الطلب
                          </Badge>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <a href={`tel:${customer.phone}`} className="font-mono hover:underline" dir="ltr">
                          {customer.phone}
                        </a>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3 text-primary" />
                          {customer.city}
                        </span>
                      </div>
                    </div>

                    <div className="text-left shrink-0">
                      <p className="font-serif text-lg font-extrabold text-primary tabular-price">
                        {formatEgp(customer.totalSpend)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {customer.totalOrders} طلب ({customer.deliveredOrders} مُسلّم • {customer.cancelledOrders} ملغي)
                      </p>
                    </div>
                  </div>

                  {/* Inline CRM Note */}
                  <div className="flex items-center gap-2">
                    <Input
                      value={draftNote}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({
                          ...prev,
                          [customer.contactKey]: e.target.value,
                        }))
                      }
                      placeholder="ملاحظة داخلية (مثال: عميل ممتاز / مرتجع متكرر)..."
                      className="h-9 text-xs"
                    />
                    {noteChanged && (
                      <Button
                        size="sm"
                        className="h-9 shrink-0"
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            contactKey: customer.contactKey,
                            note: draftNote,
                          })
                        }
                      >
                        <Save className="ml-1 size-3.5" />
                        حفظ
                      </Button>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href={`https://wa.me/${waPhone}?text=${encodeURIComponent(
                          `أهلاً ${customer.name}، تحياتنا من A2Z Nutrition!`
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-500 hover:bg-emerald-500/25"
                      >
                        <MessageCircle className="size-3.5" />
                        واتساب
                      </a>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-[11px]"
                        disabled={resetCodeMutation.isPending}
                        onClick={() =>
                          resetCodeMutation.mutate({ contact: customer.email || customer.phone })
                        }
                      >
                        <KeyRound className="ml-1 size-3" />
                        كود استعادة المرور
                      </Button>
                    </div>

                    <Button
                      size="sm"
                      variant={customer.isBlocked ? "outline" : "destructive"}
                      className="h-8 text-xs"
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({
                          contactKey: customer.contactKey,
                          isBlocked: !customer.isBlocked,
                        })
                      }
                    >
                      {customer.isBlocked ? (
                        <>
                          <CheckCircle2 className="ml-1 size-3.5" />
                          فك الحظر
                        </>
                      ) : (
                        <>
                          <Ban className="ml-1 size-3.5" />
                          حظر الرقم
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-card px-4 py-3 text-xs">
            <span className="text-muted-foreground tabular-price">
              عرض {(safePage - 1) * CUSTOMERS_PAGE_SIZE + 1} –{" "}
              {Math.min(safePage * CUSTOMERS_PAGE_SIZE, filtered.length)} من أصل {filtered.length} عميل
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
    </div>
  );
}
