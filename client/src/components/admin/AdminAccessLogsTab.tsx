import { useState, useMemo } from "react";
import { RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatAdminDate } from "./adminTypes";

export function AdminAccessLogsTab() {
  const [filter, setFilter] = useState<"all" | "success" | "failed">("all");
  const {
    data: logs = [],
    isLoading,
    isFetching,
    refetch,
  } = trpc.admin.getAccessLogs.useQuery();

  const stats = useMemo(() => {
    const success = logs.filter((l) => l.success === 1).length;
    const failed = logs.length - success;
    return { total: logs.length, success, failed };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    if (filter === "success") return logs.filter((l) => l.success === 1);
    if (filter === "failed") return logs.filter((l) => l.success !== 1);
    return logs;
  }, [logs, filter]);

  return (
    <div className="space-y-4 sm:space-y-5" dir="rtl">
      {/* Compact Security Summary */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <Card className="rounded-2xl border-border/80">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground">إجمالي المحاولات</p>
            <p className="font-serif text-xl font-extrabold mt-0.5 tabular-price">
              {stats.total}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-emerald-500/25 bg-emerald-500/5">
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <ShieldCheck className="size-3.5 text-emerald-500" />
              دخول ناجح
            </p>
            <p className="font-serif text-xl font-extrabold text-emerald-500 mt-0.5 tabular-price">
              {stats.success}
            </p>
          </CardContent>
        </Card>
        <Card
          className={cn(
            "rounded-2xl",
            stats.failed > 0
              ? "border-destructive/35 bg-destructive/5"
              : "border-border/80"
          )}
        >
          <CardContent className="p-3.5">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <ShieldAlert className="size-3.5 text-destructive" />
              محاولات مرفوضة
            </p>
            <p className="font-serif text-xl font-extrabold text-destructive mt-0.5 tabular-price">
              {stats.failed}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {[
            { id: "all" as const, label: `الكل (${stats.total})` },
            { id: "success" as const, label: `ناجح (${stats.success})` },
            { id: "failed" as const, label: `مرفوض (${stats.failed})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-bold transition-all",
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
          onClick={() => void refetch()}
          disabled={isFetching}
        >
          <RefreshCw
            className={`ml-1.5 size-3.5 ${isFetching ? "animate-spin" : ""}`}
          />
          تحديث
        </Button>
      </div>

      {/* Timeline List */}
      {isLoading ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          جاري تحميل سجل الأمان...
        </p>
      ) : filteredLogs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
          لا توجد سجلات في هذا النطاق.
        </div>
      ) : (
        <div className="space-y-2">
          {filteredLogs.map((log) => (
            <Card key={log.id} className="rounded-2xl border-border/70">
              <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <Badge
                    variant={log.success === 1 ? "secondary" : "destructive"}
                    className={cn(
                      "text-[10.5px] font-bold",
                      log.success === 1 &&
                        "bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                    )}
                  >
                    {log.success === 1
                      ? "دخول ناجح"
                      : log.reason === "rate_limited"
                        ? "محظور مؤقتاً"
                        : "كود خطأ"}
                  </Badge>
                  <span
                    className="font-mono text-xs text-foreground/80"
                    dir="ltr"
                  >
                    {log.ipAddress || "غير معروف"}
                  </span>
                  {log.reason && (
                    <span className="text-[11px] text-muted-foreground truncate max-w-[200px]">
                      {log.reason}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-muted-foreground shrink-0">
                  {formatAdminDate(log.createdAt)}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
