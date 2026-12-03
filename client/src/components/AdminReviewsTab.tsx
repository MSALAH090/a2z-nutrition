import { useState, useMemo } from "react";
import { Star, ShieldCheck, Eye, EyeOff, Trash2, RefreshCw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

type ReviewFilter = "all" | "pending" | "approved";

export function AdminReviewsTab() {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const {
    data: reviews = [],
    isLoading,
    refetch,
    isFetching,
  } = trpc.admin.reviews.useQuery();

  const toggleMutation = trpc.admin.toggleReviewApproval.useMutation({
    onSuccess: async () => {
      toast.success("تم تحديث حالة التقييم");
      await Promise.all([
        refetch(),
        utils.products.all.invalidate(),
        utils.products.bySlug.invalidate(),
      ]);
    },
    onError: (err) => toast.error(err.message || "تعذر التحديث"),
  });

  const deleteMutation = trpc.admin.deleteReview.useMutation({
    onSuccess: async () => {
      toast.success("تم حذف التقييم نهائياً");
      await Promise.all([
        refetch(),
        utils.products.all.invalidate(),
        utils.products.bySlug.invalidate(),
      ]);
    },
    onError: (err) => toast.error(err.message || "تعذر حذف التقييم"),
  });

  const stats = useMemo(() => {
    const total = reviews.length;
    const pending = reviews.filter((r) => !r.isApproved).length;
    const approved = total - pending;
    const avg =
      total > 0
        ? (reviews.reduce((s, r) => s + r.rating, 0) / total).toFixed(1)
        : "0.0";
    return { total, pending, approved, avg };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    if (filter === "pending") return reviews.filter((r) => !r.isApproved);
    if (filter === "approved") return reviews.filter((r) => r.isApproved);
    return reviews;
  }, [reviews, filter]);

  return (
    <div className="space-y-4 sm:space-y-5" dir="rtl">
      {/* Compact Stats Bar */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <Card className="rounded-2xl border-primary/25 bg-primary/5">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground">متوسط التقييم</p>
            <p className="font-serif text-xl font-extrabold text-primary mt-0.5 flex items-center gap-1 tabular-price">
              <Star className="size-4 fill-primary text-primary" />
              {stats.avg}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border/80">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground">منشور بالمتجر</p>
            <p className="font-serif text-xl font-extrabold text-emerald-500 mt-0.5 tabular-price">
              {stats.approved}
            </p>
          </CardContent>
        </Card>
        <Card
          className={cn(
            "rounded-2xl",
            stats.pending > 0
              ? "border-amber-500/40 bg-amber-500/5"
              : "border-border/80"
          )}
        >
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground">بانتظار الموافقة</p>
            <p className="font-serif text-xl font-extrabold text-amber-500 mt-0.5 tabular-price">
              {stats.pending}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filter Chips & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {[
            { id: "all" as ReviewFilter, label: `الكل (${stats.total})` },
            {
              id: "pending" as ReviewFilter,
              label: `بانتظار الموافقة (${stats.pending})`,
            },
            {
              id: "approved" as ReviewFilter,
              label: `منشور (${stats.approved})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-bold shrink-0 transition-all",
                filter === tab.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground/80 hover:border-primary/40"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <Button
          variant="outline"
          size="sm"
          className="h-9 rounded-xl text-xs"
          onClick={() => refetch()}
          disabled={isFetching}
        >
          <RefreshCw
            className={`ml-1.5 size-3.5 ${isFetching ? "animate-spin" : ""}`}
          />
          تحديث
        </Button>
      </div>

      {isLoading ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          جاري تحميل التقييمات...
        </p>
      ) : filteredReviews.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-16 text-center text-sm text-muted-foreground bg-card/40">
          لا توجد تقييمات في هذا التصنيف حالياً.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredReviews.map((rev) => (
            <Card
              key={rev.id}
              className={cn(
                "rounded-2xl transition-colors",
                !rev.isApproved
                  ? "border-amber-500/40 bg-amber-500/[0.03]"
                  : "border-border/70"
              )}
            >
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm">{rev.authorName}</span>
                    {rev.isVerifiedPurchase && (
                      <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[10px]">
                        <ShieldCheck className="ml-1 size-3" />
                        مشتري موثّق
                      </Badge>
                    )}
                    <Badge
                      variant={rev.isApproved ? "secondary" : "destructive"}
                      className="text-[10px]"
                    >
                      {rev.isApproved ? "ظاهر بالمتجر" : "بانتظار الموافقة"}
                    </Badge>
                    {rev.productName && (
                      <span className="text-xs font-semibold text-primary">
                        • {rev.productName}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={cn(
                          "size-3.5",
                          s <= rev.rating
                            ? "fill-primary text-primary"
                            : "text-muted-foreground/30"
                        )}
                      />
                    ))}
                    <span className="mr-2 text-[11px] text-muted-foreground">
                      {new Date(rev.createdAt).toLocaleDateString("ar-EG")}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    {rev.comment}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                  <Button
                    size="sm"
                    variant={rev.isApproved ? "outline" : "default"}
                    className={cn(
                      "h-8 rounded-xl text-xs flex-1 sm:flex-initial",
                      !rev.isApproved && "btn-luxury-gold font-bold"
                    )}
                    disabled={toggleMutation.isPending}
                    onClick={() =>
                      toggleMutation.mutate({
                        reviewId: rev.id,
                        isApproved: !rev.isApproved,
                      })
                    }
                  >
                    {rev.isApproved ? (
                      <>
                        <EyeOff className="ml-1 size-3.5" />
                        إخفاء
                      </>
                    ) : (
                      <>
                        <Eye className="ml-1 size-3.5" />
                        اعتماد وإظهار
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 rounded-xl text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate({ reviewId: rev.id })}
                  >
                    <Trash2 className="ml-1 size-3.5" />
                    حذف
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
