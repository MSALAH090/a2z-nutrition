import { MessageCircle } from "lucide-react";
import { trpc } from "@/lib/trpc";

function formatWhatsAppDigits(raw?: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length === 11) return `2${digits}`;
  return digits;
}

export function WhatsAppFloat() {
  const { data: paymentInfo } = trpc.settings.paymentInfo.useQuery(undefined, {
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });

  const phone = formatWhatsAppDigits(paymentInfo?.whatsappNumber);
  if (!phone) return null;

  const storeName = paymentInfo?.storeName || "SOLE Nutrition";
  const href = `https://wa.me/${phone}?text=${encodeURIComponent(
    `أهلاً فريق ${storeName}، أحتاج مساعدة في اختيار مكمل غذائي.`
  )}`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label="تواصل معنا عبر واتساب"
      title="تواصل معنا عبر واتساب"
      className="fixed left-4 bottom-[calc(88px+env(safe-area-inset-bottom))] md:bottom-6 md:left-6 z-40 flex size-12 items-center justify-center rounded-full border border-emerald-400/45 bg-emerald-600/95 text-white shadow-[0_8px_28px_rgba(16,185,129,0.42)] backdrop-blur-md transition-transform hover:scale-105 active:scale-95"
    >
      <MessageCircle className="size-6" />
    </a>
  );
}
