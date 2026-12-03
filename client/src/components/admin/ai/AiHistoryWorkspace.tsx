import { CheckCircle2, History, RotateCcw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface HistorySnapshotItem {
  id: number;
  title: string;
  summary: string;
  status: string;
  createdAt: Date | string;
}

interface AiHistoryWorkspaceProps {
  history: HistorySnapshotItem[];
  rollingBackId: number | null;
  onRollback: (snapshotId: number) => void;
}

export function AiHistoryWorkspace({
  history,
  rollingBackId,
  onRollback,
}: AiHistoryWorkspaceProps) {
  return (
    <Card className="rounded-2xl border-border/80 bg-card/90 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-4 border-b border-border/60 bg-background/40">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <History className="size-4.5" />
          </span>
          <div>
            <h3 className="font-bold text-sm sm:text-base">
              سجل العمليات والتراجع الفوري
            </h3>
            <p className="text-[11px] text-muted-foreground">
              كل خطة تعتمدها محفوظ قبلها نسخة احتياطية كاملة للتراجع بضغطة واحدة
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className="border-emerald-500/35 bg-emerald-500/10 text-emerald-500 text-[11px] gap-1"
        >
          <ShieldCheck className="size-3.5" />
          {history.length} عملية مسجلة
        </Badge>
      </div>

      <CardContent className="p-0">
        {history.length === 0 ? (
          <div className="py-14 px-4 text-center space-y-2">
            <CheckCircle2 className="mx-auto size-9 text-muted-foreground/40" />
            <p className="text-sm font-semibold text-muted-foreground">
              لم يتم تنفيذ أي خطة عبر الذكاء الاصطناعي بعد
            </p>
            <p className="text-xs text-muted-foreground/80">
              عند اعتماد أي تعديل أسعار أو عروض أو تصميم، سيظهر هنا مع زر تراجع فوري.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {history.map((snap) => (
              <div
                key={snap.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3.5 hover:bg-muted/30 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-foreground">
                      {snap.title}
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px] font-bold",
                        snap.status === "applied"
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                          : "border-amber-500/40 bg-amber-500/10 text-amber-500"
                      )}
                    >
                      {snap.status === "applied" ? "مُنفّذ" : "تم التراجع"}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {snap.summary}
                  </p>
                  <p className="text-[11px] text-muted-foreground/80">
                    {new Date(snap.createdAt).toLocaleString("ar-EG")}
                  </p>
                </div>

                {snap.status === "applied" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={rollingBackId === snap.id}
                    onClick={() => onRollback(snap.id)}
                    className="h-9 rounded-xl border-amber-500/45 text-xs font-bold text-amber-500 hover:bg-amber-500/12 shrink-0 w-full sm:w-auto"
                  >
                    <RotateCcw className="ml-1.5 size-3.5" />
                    {rollingBackId === snap.id
                      ? "جاري التراجع..."
                      : "تراجع فوري ↩"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
