import { Star, ShieldCheck, Eye, EyeOff, Trash2, RefreshCw } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export function AdminReviewsTab() {
  const utils = trpc.useUtils();
  const { data: reviews = [], isLoading, refetch, isFetching } = trpc.admin.reviews.useQuery();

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

  const pendingCount = reviews.filter((r) => !r.isApproved).length;

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-bold">إدارة تقييمات العملاء</h2>
          <p className="text-sm text-muted-foreground">
            {reviews.length} تقييم
            {pendingCount > 0 ? ` (${pendingCount} بانتظار الموافقة)` : ""} — يمكنك اعتماد أو إخفاء أو حذف أي تعليق مع إعادة حساب تقييم المنتج تلقائياً
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`ml-1.5 size-3.5 ${isFetching ? "animate-spin" : ""}`} />
          تحديث
        </Button>
      </div>

      {isLoading ? (
        <p className="py-12 text-center text-muted-foreground">جاري تحميل التقييمات...</p>
      ) : reviews.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-16 text-center text-muted-foreground">
          لا توجد تقييمات منشورة من العملاء بعد.
        </div>
      ) : (
        <div className="space-y-3">
          {reviews.map((rev) => (
            <Card key={rev.id} className={!rev.isApproved ? "opacity-65 border-dashed" : "border-border/60"}>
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
                    <Badge variant={rev.isApproved ? "secondary" : "destructive"} className="text-[10px]">
                      {rev.isApproved ? "ظاهر بالمتجر" : "بانتظار الموافقة / مخفي"}
                    </Badge>
                    {rev.productName && (
                      <span className="text-xs font-semibold text-primary">• {rev.productName}</span>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={cn(
                          "size-3.5",
                          s <= rev.rating ? "fill-primary text-primary" : "text-muted-foreground/30"
                        )}
                      />
                    ))}
                    <span className="mr-2 text-[11px] text-muted-foreground">
                      {new Date(rev.createdAt).toLocaleDateString("ar-EG")}
                    </span>
                  </div>

                  <p className="text-sm text-muted-foreground leading-relaxed">{rev.comment}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={toggleMutation.isPending}
                    onClick={() =>
                      toggleMutation.mutate({ reviewId: rev.id, isApproved: !rev.isApproved })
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
                        إظهار
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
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
