import { useState, useMemo } from "react";
import {
  BadgePercent,
  Copy,
  Pause,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { formatAdminDate, formatAdminPrice } from "./adminTypes";

export function AdminCouponsTab() {
  const [code, setCode] = useState("");
  const [discountPercent, setDiscountPercent] = useState(10);
  const [maxUses, setMaxUses] = useState<number | undefined>();
  const [minOrderAmount, setMinOrderAmount] = useState<number | undefined>();
  const [maxDiscountAmount, setMaxDiscountAmount] = useState<number | undefined>();
  const [expiresAt, setExpiresAt] = useState("");
  const {
    data: coupons = [],
    refetch,
    isLoading,
    isError,
  } = trpc.admin.coupons.useQuery();

  const createMutation = trpc.admin.createCoupon.useMutation({
    onSuccess: () => {
      toast.success("تم إضافة الكوبون بنجاح");
      setCode("");
      setMaxUses(undefined);
      setMinOrderAmount(undefined);
      setMaxDiscountAmount(undefined);
      setExpiresAt("");
      void refetch();
    },
    onError: (err) =>
      toast.error(err.message || "الكود موجود بالفعل أو البيانات غير صحيحة"),
  });

  const deleteMutation = trpc.admin.deleteCoupon.useMutation({
    onSuccess: () => {
      toast.success("تم حذف الكوبون");
      void refetch();
    },
    onError: () => toast.error("فشل حذف الكوبون. جرب تاني."),
  });

  const toggleMutation = trpc.admin.toggleCoupon.useMutation({
    onSuccess: (_, vars) => {
      toast.success(
        vars.isActive ? "تم تفعيل الكوبون" : "تم إيقاف الكوبون مؤقتاً"
      );
      void refetch();
    },
    onError: () => toast.error("فشل تحديث حالة الكوبون"),
  });

  const stats = useMemo(() => {
    const now = Date.now();
    const active = coupons.filter(
      (c) =>
        c.isActive !== 0 &&
        (!c.expiresAt || new Date(c.expiresAt).getTime() >= now) &&
        (c.maxUses === null || c.usedCount < c.maxUses)
    ).length;
    const totalUses = coupons.reduce((s, c) => s + (c.usedCount || 0), 0);
    return { total: coupons.length, active, totalUses };
  }, [coupons]);

  return (
    <div className="space-y-4 sm:space-y-5" dir="rtl">
      {/* Compact Stats Row */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <Card className="rounded-2xl border-primary/25 bg-primary/5">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground">إجمالي الكوبونات</p>
            <p className="font-serif text-xl font-extrabold text-primary mt-0.5 tabular-price">
              {stats.total}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground">نشط حالياً</p>
            <p className="font-serif text-xl font-extrabold text-emerald-500 mt-0.5 tabular-price">
              {stats.active}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground">مرات الاستخدام</p>
            <p className="font-serif text-xl font-extrabold mt-0.5 tabular-price">
              {stats.totalUses}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Add New Coupon Card */}
      <Card className="rounded-2xl border-primary/25 bg-card/90">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <BadgePercent className="size-4.5 text-primary" />
            <h2 className="font-bold text-sm sm:text-base">
              إنشاء كوبون خصم جديد
            </h2>
          </div>

          <form
            className="grid grid-cols-2 lg:grid-cols-6 gap-3 items-end"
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
            <div className="col-span-2 sm:col-span-1">
              <Label className="text-xs">كود الخصم *</Label>
              <Input
                className="mt-1 h-9 rounded-xl font-mono text-xs"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="A2Z10"
                minLength={3}
                required
                dir="ltr"
              />
            </div>
            <div>
              <Label className="text-xs">نسبة الخصم % *</Label>
              <Input
                className="mt-1 h-9 rounded-xl text-xs"
                type="number"
                min={1}
                max={100}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(Number(e.target.value))}
                required
              />
            </div>
            <div>
              <Label className="text-xs">حد أدنى للطلب (ج.م)</Label>
              <Input
                className="mt-1 h-9 rounded-xl text-xs"
                type="number"
                min={1}
                value={minOrderAmount ?? ""}
                onChange={(e) =>
                  setMinOrderAmount(
                    e.target.value ? Number(e.target.value) : undefined
                  )
                }
                placeholder="اختياري"
              />
            </div>
            <div>
              <Label className="text-xs">سقف الخصم (ج.م)</Label>
              <Input
                className="mt-1 h-9 rounded-xl text-xs"
                type="number"
                min={1}
                value={maxDiscountAmount ?? ""}
                onChange={(e) =>
                  setMaxDiscountAmount(
                    e.target.value ? Number(e.target.value) : undefined
                  )
                }
                placeholder="اختياري"
              />
            </div>
            <div>
              <Label className="text-xs">أقصى استخدام</Label>
              <Input
                className="mt-1 h-9 rounded-xl text-xs"
                type="number"
                min={1}
                value={maxUses ?? ""}
                onChange={(e) =>
                  setMaxUses(
                    e.target.value ? Number(e.target.value) : undefined
                  )
                }
                placeholder="غير محدود"
              />
            </div>
            <div>
              <Label className="text-xs">تاريخ الانتهاء</Label>
              <Input
                className="mt-1 h-9 rounded-xl text-xs"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>

            <div className="col-span-2 lg:col-span-6 flex justify-end pt-1">
              <Button
                type="submit"
                disabled={createMutation.isPending}
                className="btn-luxury-gold h-10 rounded-xl px-5 text-xs font-extrabold w-full sm:w-auto"
              >
                <Plus className="ml-1.5 size-4" />
                {createMutation.isPending ? "جاري الإضافة..." : "إضافة الكوبون"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Coupons List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {isLoading ? (
          <p className="col-span-full py-12 text-center text-sm text-muted-foreground">
            جاري تحميل الكوبونات...
          </p>
        ) : isError ? (
          <p className="col-span-full py-12 text-center text-sm text-destructive">
            حصل خطأ في تحميل الكوبونات. حدّث الصفحة وجرب تاني.
          </p>
        ) : coupons.length > 0 ? (
          coupons.map((coupon) => {
            const isExpired =
              coupon.expiresAt &&
              new Date(coupon.expiresAt).getTime() < Date.now();
            const isExhausted =
              coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses;
            const isStopped = coupon.isActive === 0;
            const isInactive = isStopped || isExpired || isExhausted;

            return (
              <Card
                key={coupon.id}
                className={`rounded-2xl transition-colors ${
                  isInactive
                    ? "border-border/60 opacity-80"
                    : "border-primary/30 bg-card/95"
                }`}
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-base sm:text-lg font-extrabold tracking-wider text-primary">
                        {coupon.code}
                      </span>
                      <Badge
                        variant={isInactive ? "destructive" : "secondary"}
                        className="text-[10.5px] font-bold"
                      >
                        {isStopped
                          ? "متوقف مؤقتاً"
                          : isExpired
                            ? "منتهي"
                            : isExhausted
                              ? "مكتمل"
                              : `خصم ${coupon.discountPercent}%`}
                      </Badge>
                    </div>

                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 rounded-xl text-primary hover:bg-primary/10 shrink-0"
                      title="نسخ الكود"
                      onClick={() => {
                        navigator.clipboard.writeText(coupon.code);
                        toast.success(`تم نسخ الكود ${coupon.code}`);
                      }}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                  </div>

                  <p className="text-xs text-muted-foreground leading-relaxed">
                    مستخدم <strong className="text-foreground">{coupon.usedCount}</strong>
                    {coupon.maxUses
                      ? ` من ${coupon.maxUses}`
                      : " مرة (غير محدود)"}
                    {coupon.minOrderAmount
                      ? ` • حد أدنى ${formatAdminPrice(coupon.minOrderAmount)}`
                      : ""}
                    {coupon.maxDiscountAmount
                      ? ` • سقف ${formatAdminPrice(coupon.maxDiscountAmount)}`
                      : ""}
                    {coupon.expiresAt
                      ? ` • ينتهي ${formatAdminDate(coupon.expiresAt)}`
                      : ""}
                  </p>

                  <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-xl text-xs flex-1"
                      disabled={toggleMutation.isPending}
                      onClick={() =>
                        toggleMutation.mutate({
                          id: coupon.id,
                          isActive: coupon.isActive === 0,
                        })
                      }
                    >
                      {coupon.isActive === 0 ? (
                        <>
                          <Play className="ml-1.5 size-3.5 text-emerald-500" />
                          تفعيل الكوبون
                        </>
                      ) : (
                        <>
                          <Pause className="ml-1.5 size-3.5 text-amber-500" />
                          إيقاف مؤقت
                        </>
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 rounded-xl text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => deleteMutation.mutate({ id: coupon.id })}
                      disabled={deleteMutation.isPending}
                    >
                      <Trash2 className="ml-1 size-3.5" />
                      حذف
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })
        ) : (
          <div className="col-span-full rounded-2xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
            لا توجد كوبونات خصم مسجلة بعد.
          </div>
        )}
      </div>
    </div>
  );
}
