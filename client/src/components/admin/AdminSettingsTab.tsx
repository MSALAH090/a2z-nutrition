import { useState, useEffect } from "react";
import {
  Copy,
  Mail,
  Save,
  Send,
  Store,
  Truck,
  Bell,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { broadcastStorefrontUpdate } from "@/lib/instantNavigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { formatAdminDate } from "./adminTypes";

type SettingsSectionId = "store" | "shipping" | "telegram" | "newsletter";

export function AdminSettingsTab() {
  const utils = trpc.useUtils();
  const [section, setSection] = useState<SettingsSectionId>("store");
  const { data: settingsData, isLoading } = trpc.admin.getSettings.useQuery();
  const { data: subscribers = [] } = trpc.admin.newsletterSubscribers.useQuery();

  const [form, setForm] = useState({
    store_name: "A2Z",
    instapay_number: "",
    vodafone_cash_number: "",
    shipping_fee: "50",
    shipping_fee_delta: "65",
    shipping_fee_upper: "85",
    free_shipping_threshold: "500",
    whatsapp_number: "",
    support_email: "",
    social_instagram: "",
    social_facebook: "",
    social_tiktok: "",
    social_youtube: "",
    social_telegram: "",
    telegram_bot_token: "",
    telegram_chat_id: "",
  });

  const telegramConfigured = settingsData?.telegram_configured === "1";

  const testTelegramMutation = trpc.admin.testTelegram.useMutation({
    onSuccess: () => toast.success("تم إرسال رسالة تجريبية بنجاح إلى تيليجرام!"),
    onError: (err) => toast.error(err.message || "فشل الاتصال ببوت تيليجرام"),
  });

  useEffect(() => {
    if (settingsData) {
      setForm({
        store_name:
          settingsData.store_name &&
          settingsData.store_name !== "SOLE Nutrition"
            ? settingsData.store_name
            : "A2Z",
        instapay_number: settingsData.instapay_number || "",
        vodafone_cash_number: settingsData.vodafone_cash_number || "",
        shipping_fee: settingsData.shipping_fee || "50",
        shipping_fee_delta: settingsData.shipping_fee_delta || "65",
        shipping_fee_upper: settingsData.shipping_fee_upper || "85",
        free_shipping_threshold: settingsData.free_shipping_threshold || "500",
        whatsapp_number: settingsData.whatsapp_number || "",
        support_email: settingsData.support_email || "",
        social_instagram: settingsData.social_instagram || "",
        social_facebook: settingsData.social_facebook || "",
        social_tiktok: settingsData.social_tiktok || "",
        social_youtube: settingsData.social_youtube || "",
        social_telegram: settingsData.social_telegram || "",
        telegram_bot_token: "",
        telegram_chat_id: settingsData.telegram_chat_id || "",
      });
    }
  }, [settingsData]);

  const updateMutation = trpc.admin.updateSettings.useMutation({
    onSuccess: async () => {
      toast.success("تم حفظ إعدادات المتجر بنجاح");
      broadcastStorefrontUpdate();
      await Promise.all([
        utils.admin.getSettings.invalidate(undefined, { refetchType: "all" }),
        utils.settings.paymentInfo.invalidate(undefined, { refetchType: "all" }),
        utils.settings.storeConfig.invalidate(undefined, { refetchType: "all" }),
      ]);
    },
    onError: (err) => toast.error(err.message || "فشل حفظ الإعدادات"),
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateMutation.mutate({
      pairs: Object.entries(form).map(([key, value]) => ({
        key,
        value: value.trim(),
      })),
    });
  };

  if (isLoading) {
    return (
      <p className="py-12 text-center text-sm text-muted-foreground">
        جاري تحميل الإعدادات...
      </p>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5" dir="rtl">
      {/* 4 Clean Sub-Tabs for Settings */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-2xl border border-primary/20 bg-card/90 p-1.5">
        {[
          { id: "store" as SettingsSectionId, label: "المتجر والسوشيال", icon: Store },
          { id: "shipping" as SettingsSectionId, label: "الشحن والدفع", icon: Truck },
          { id: "telegram" as SettingsSectionId, label: "إشعارات تيليجرام", icon: Bell },
          {
            id: "newsletter" as SettingsSectionId,
            label: `النشرة VIP (${subscribers.length})`,
            icon: Mail,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-2.5 text-xs font-extrabold transition-all",
                active
                  ? "btn-luxury-gold shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {section !== "newsletter" ? (
        <form onSubmit={handleSave} className="space-y-4">
          {/* SECTION 1: Store & Social */}
          {section === "store" && (
            <Card className="rounded-2xl border-border/80 bg-card/90">
              <CardContent className="p-4 sm:p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label className="text-xs font-bold">اسم المتجر</Label>
                    <Input
                      value={form.store_name}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, store_name: e.target.value }))
                      }
                      className="rounded-xl"
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">
                      رقم واتساب الدعم والطلبات
                    </Label>
                    <Input
                      value={form.whatsapp_number}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          whatsapp_number: e.target.value,
                        }))
                      }
                      placeholder="010xxxxxxxx"
                      className="rounded-xl"
                      dir="ltr"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">
                      بريد خدمة العملاء
                    </Label>
                    <Input
                      type="email"
                      value={form.support_email}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          support_email: e.target.value,
                        }))
                      }
                      placeholder="support@a2znutrition.eg"
                      className="rounded-xl"
                      dir="ltr"
                    />
                  </div>
                </div>

                <div className="border-t border-border/60 pt-4 space-y-3">
                  <p className="text-xs font-extrabold text-primary">
                    روابط حسابات السوشيال ميديا
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {[
                      {
                        key: "social_instagram",
                        label: "إنستغرام",
                        placeholder: "https://instagram.com/...",
                      },
                      {
                        key: "social_facebook",
                        label: "فيسبوك",
                        placeholder: "https://facebook.com/...",
                      },
                      {
                        key: "social_tiktok",
                        label: "تيك توك",
                        placeholder: "https://tiktok.com/@...",
                      },
                      {
                        key: "social_telegram",
                        label: "قناة تيليجرام",
                        placeholder: "https://t.me/...",
                      },
                      {
                        key: "social_youtube",
                        label: "يوتيوب",
                        placeholder: "https://youtube.com/@...",
                      },
                    ].map((field) => (
                      <div key={field.key} className="space-y-1">
                        <Label className="text-xs">{field.label}</Label>
                        <Input
                          value={form[field.key as keyof typeof form]}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              [field.key]: e.target.value,
                            }))
                          }
                          placeholder={field.placeholder}
                          className="rounded-xl text-xs"
                          dir="ltr"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* SECTION 2: Shipping & Payment */}
          {section === "shipping" && (
            <div className="space-y-4">
              <Card className="rounded-2xl border-primary/25 bg-card/90">
                <CardContent className="p-4 sm:p-5 space-y-3">
                  <p className="text-xs font-extrabold text-primary">
                    أرقام التحويل الإلكتروني (تظهر للعميل فقط عند إدخالها)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <Label className="text-xs">
                        رقم / عنوان إنستاباي (InstaPay)
                      </Label>
                      <Input
                        value={form.instapay_number}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            instapay_number: e.target.value,
                          }))
                        }
                        placeholder="010xxxxxxxx أو user@instapay"
                        className="rounded-xl"
                        dir="ltr"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">
                        رقم فودافون كاش (Vodafone Cash)
                      </Label>
                      <Input
                        value={form.vodafone_cash_number}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            vodafone_cash_number: e.target.value,
                          }))
                        }
                        placeholder="010xxxxxxxx"
                        className="rounded-xl"
                        dir="ltr"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="rounded-2xl border-border/80 bg-card/90">
                <CardContent className="p-4 sm:p-5 space-y-3">
                  <p className="text-xs font-extrabold text-primary">
                    أسعار الشحن حسب المناطق الجغرافية (ج.م)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <Label className="text-xs">القاهرة والجيزة والقليوبية</Label>
                      <Input
                        type="number"
                        min={0}
                        value={form.shipping_fee}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            shipping_fee: e.target.value,
                          }))
                        }
                        className="rounded-xl"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">
                        الإسكندرية والدلتا والقناة
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        value={form.shipping_fee_delta}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            shipping_fee_delta: e.target.value,
                          }))
                        }
                        className="rounded-xl"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">
                        الصعيد والبحر الأحمر وسيناء
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        value={form.shipping_fee_upper}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            shipping_fee_upper: e.target.value,
                          }))
                        }
                        className="rounded-xl"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs">
                        الحد الأدنى للشحن المجاني (ج.م)
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        value={form.free_shipping_threshold}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            free_shipping_threshold: e.target.value,
                          }))
                        }
                        className="rounded-xl"
                        required
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* SECTION 3: Telegram Instant Alerts */}
          {section === "telegram" && (
            <Card className="rounded-2xl border-sky-500/30 bg-sky-500/[0.04]">
              <CardContent className="p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-sky-400">
                      بوت تيليجرام لإشعارات الطلبات الفورية
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      يُرسل لك تفاصيل كل طلب جديد لحظياً حتى لو المتصفح مقفول — التوكن يُحفظ مشفراً
                    </p>
                  </div>
                  {telegramConfigured && (
                    <Badge className="bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 text-[11px]">
                      متصل ومُشفّر ✓
                    </Badge>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-xs">
                      Telegram Bot Token (من @BotFather)
                    </Label>
                    <Input
                      type="password"
                      value={form.telegram_bot_token}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          telegram_bot_token: e.target.value,
                        }))
                      }
                      placeholder={
                        telegramConfigured
                          ? "محفوظ ومشفّر (اتركه فارغاً للإبقاء عليه)"
                          : "123456:ABC-DEF..."
                      }
                      className="rounded-xl"
                      dir="ltr"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">
                      Chat ID (معرّف حسابك أو الجروب)
                    </Label>
                    <Input
                      value={form.telegram_chat_id}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          telegram_chat_id: e.target.value,
                        }))
                      }
                      placeholder="مثال: 987654321"
                      className="rounded-xl"
                      dir="ltr"
                    />
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testTelegramMutation.isPending}
                  onClick={() =>
                    testTelegramMutation.mutate({
                      botToken: form.telegram_bot_token.trim() || undefined,
                      chatId: form.telegram_chat_id.trim() || undefined,
                    })
                  }
                  className="rounded-xl text-xs border-sky-500/40 text-sky-400 hover:bg-sky-500/10"
                >
                  <Send className="ml-1.5 size-3.5" />
                  {testTelegramMutation.isPending
                    ? "جاري الإرسال..."
                    : "إرسال رسالة تجريبية لتيليجرام"}
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Persistent Save Button */}
          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={updateMutation.isPending}
              className="btn-luxury-gold h-11 rounded-xl px-6 text-sm font-extrabold w-full sm:w-auto gap-2"
            >
              <Save className="size-4" />
              {updateMutation.isPending
                ? "جاري الحفظ..."
                : "حفظ إعدادات المتجر"}
            </Button>
          </div>
        </form>
      ) : (
        /* SECTION 4: VIP Newsletter Subscribers */
        <Card className="rounded-2xl border-border/80 bg-card/90">
          <CardContent className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm sm:text-base">
                  مشتركو نادي النخبة (VIP)
                </h3>
                <p className="text-xs text-muted-foreground">
                  {subscribers.length} بريد إلكتروني مسجل للعروض الحصرية
                </p>
              </div>
              {subscribers.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-xl text-xs"
                  onClick={() => {
                    navigator.clipboard.writeText(
                      subscribers.map((s) => s.email).join("\n")
                    );
                    toast.success(`تم نسخ ${subscribers.length} بريد إلكتروني`);
                  }}
                >
                  <Copy className="ml-1.5 size-3.5" />
                  نسخ كل الإيميلات
                </Button>
              )}
            </div>

            {subscribers.length === 0 ? (
              <p className="py-12 text-center text-xs text-muted-foreground">
                لا يوجد مشتركون في النشرة البريدية بعد.
              </p>
            ) : (
              <div className="max-h-96 overflow-y-auto divide-y divide-border/50 rounded-xl border border-border/60">
                {subscribers.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <span className="font-mono truncate" dir="ltr">
                      {sub.email}
                    </span>
                    <span className="text-[11px] text-muted-foreground shrink-0">
                      {formatAdminDate(sub.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
