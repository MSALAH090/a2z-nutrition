import { useState, useEffect } from "react";
import { Star, ShieldCheck, MessageSquarePlus, Send } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

function formatReviewDate(date: Date | string) {
  return new Date(date).toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function ProductReviewsSection({
  productId,
  productName,
}: {
  productId: number;
  productName: string;
}) {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const { data: reviews = [], isLoading } = trpc.reviews.byProduct.useQuery(
    { productId },
    { staleTime: 30_000 }
  );

  const [authorName, setAuthorName] = useState("");
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState("");

  useEffect(() => {
    if (user?.name && user.name !== "عميل زائر" && !authorName) {
      setAuthorName(user.name);
    }
  }, [user?.name, authorName]);

  const submitMutation = trpc.reviews.submit.useMutation({
    onSuccess: async (created) => {
      if (created?.isApproved) {
        toast.success("شكراً لتقييمك الموثّق! تم نشر رأيك فوراً.");
      } else {
        toast.success("شكراً لتقييمك! تم استلام رأيك وسيظهر فور مراجعته من الإدارة.");
      }
      setComment("");
      setRating(5);
      await Promise.all([
        utils.reviews.byProduct.invalidate({ productId }),
        utils.products.all.invalidate(),
        utils.products.bySlug.invalidate(),
      ]);
    },
    onError: (err) => {
      toast.error(err.message || "تعذر نشر التقييم. جرب تاني.");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (authorName.trim().length < 2) {
      toast.error("اكتب اسمك (حرفين على الأقل)");
      return;
    }
    if (comment.trim().length < 5) {
      toast.error("اكتب رأيك في المنتج (5 أحرف على الأقل)");
      return;
    }
    submitMutation.mutate({
      productId,
      authorName: authorName.trim(),
      rating,
      comment: comment.trim(),
    });
  };

  const avgRating =
    reviews.length > 0
      ? (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1)
      : null;

  return (
    <section className="mt-14 border-t border-primary/15 pt-10">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl sm:text-2xl font-extrabold flex items-center gap-2">
            <span>آراء وتقييمات العملاء</span>
            {avgRating && (
              <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-sm font-bold text-primary tabular-price">
                <Star className="size-3.5 fill-primary text-primary" />
                {avgRating}
              </span>
            )}
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            تجارب حقيقية لعملاء SOLE Nutrition مع {productName}
          </p>
        </div>
        <span className="text-xs font-semibold text-muted-foreground">
          {reviews.length} تقييم منشور
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
        {/* Reviews List */}
        <div className="space-y-3">
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl bg-card border border-primary/10" />
              ))}
            </div>
          ) : reviews.length === 0 ? (
            <div className="luxury-card rounded-2xl p-8 text-center">
              <MessageSquarePlus className="mx-auto mb-2.5 size-9 text-primary/45" />
              <p className="font-bold text-sm">كن أول من يقيّم هذا المنتج</p>
              <p className="mt-1 text-xs text-muted-foreground">
                شارك تجربتك مع الطعم، الذوبان، والنتائج لمساعدة غيرك في الاختيار
              </p>
            </div>
          ) : (
            reviews.map((rev) => (
              <div key={rev.id} className="luxury-card rounded-2xl p-4 sm:p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-foreground">{rev.authorName}</span>
                    {rev.isVerifiedPurchase && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                        <ShieldCheck className="size-3" />
                        مشتري موثّق
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {formatReviewDate(rev.createdAt)}
                  </span>
                </div>

                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={cn(
                        "size-4",
                        star <= rev.rating
                          ? "fill-primary text-primary"
                          : "text-muted-foreground/30"
                      )}
                    />
                  ))}
                </div>

                <p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-line">
                  {rev.comment}
                </p>
              </div>
            ))
          )}
        </div>

        {/* Submit Review Form */}
        <div className="luxury-hero-card h-fit rounded-2xl p-5">
          <h3 className="font-serif text-base font-extrabold text-primary mb-1">أضف تقييمك</h3>
          <p className="text-xs text-muted-foreground mb-4">
            تقييمك يساعد الرياضيين على اختيار المكمل الأنسب
          </p>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="mb-1.5 block text-xs font-bold">التقييم بالنجوم</label>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = star <= (hoverRating || rating);
                  return (
                    <button
                      key={star}
                      type="button"
                      aria-label={`${star} نجوم`}
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => setRating(star)}
                      className="p-1 transition-transform hover:scale-110 active:scale-95"
                    >
                      <Star
                        className={cn(
                          "size-6 transition-colors",
                          active ? "fill-primary text-primary" : "text-muted-foreground/35"
                        )}
                      />
                    </button>
                  );
                })}
                <span className="mr-2 text-xs font-bold text-primary tabular-price">
                  {rating} / 5
                </span>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">اسمك</label>
              <Input
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="مثال: كابتن أحمد"
                className="h-10 rounded-xl bg-background/70 text-sm"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">رأيك في المنتج</label>
              <Textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="احكيلنا عن الطعم، الذوبان، وسرعة التوصيل..."
                rows={3}
                className="rounded-xl bg-background/70 text-sm"
                required
              />
            </div>

            <button
              type="submit"
              disabled={submitMutation.isPending}
              className="btn-luxury-gold flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm disabled:opacity-60"
            >
              <Send className="size-4" />
              <span>{submitMutation.isPending ? "جاري النشر..." : "نشر التقييم"}</span>
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
