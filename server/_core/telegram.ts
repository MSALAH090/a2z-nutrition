import { getSetting } from "../db";
import { decryptSecret } from "./security";

export type TelegramConfig = {
  botToken: string;
  chatId: string;
  configured: boolean;
};

export async function getTelegramConfig(): Promise<TelegramConfig> {
  const envToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const envChat = (process.env.TELEGRAM_CHAT_ID || "").trim();
  if (envToken && envChat) {
    return { botToken: envToken, chatId: envChat, configured: true };
  }

  const [rawToken, rawChat] = await Promise.all([
    getSetting("telegram_bot_token"),
    getSetting("telegram_chat_id"),
  ]);
  const botToken = rawToken ? decryptSecret(rawToken) : "";
  const chatId = (rawChat || "").trim();
  return {
    botToken,
    chatId,
    configured: Boolean(botToken && chatId),
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  htmlText: string
): Promise<{ ok: boolean; error?: string }> {
  if (!botToken || !chatId) {
    return { ok: false, error: "إعدادات تيليجرام غير مكتملة" };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(5_000),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return {
        ok: false,
        error: `Telegram HTTP ${res.status}: ${body.replace(/bot[^/\s]+/gi, "bot[REDACTED]").slice(0, 140)}`,
      };
    }
    return { ok: true };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "فشل الاتصال بـ Telegram API";
    return {
      ok: false,
      error: rawMsg.replace(/bot[^/\s]+/gi, "bot[REDACTED]"),
    };
  }
}

export async function sendTelegramOrderAlert(params: {
  orderId: number;
  customerName: string;
  phone: string;
  city: string;
  address: string;
  paymentMethod: string;
  paymentReference?: string | null;
  hasReceipt?: boolean;
  couponCode?: string | null;
  total: number;
  items: { productName: string; size: string; quantity: number; price: number }[];
}): Promise<boolean> {
  const cfg = await getTelegramConfig();
  if (!cfg.configured) return false;

  const paymentLabel =
    params.paymentMethod === "instapay"
      ? "إنستاباي (InstaPay)"
      : params.paymentMethod === "vodafone_cash"
        ? "فودافون كاش"
        : "الدفع عند الاستلام";

  const itemsText = params.items
    .map(
      (i) =>
        `• ${escapeHtml(i.productName)} (${escapeHtml(i.size)} × ${i.quantity}) — ${i.price * i.quantity} ج.م`
    )
    .join("\n");

  const lines = [
    `🛒 <b>طلب جديد #${params.orderId} — SOLE Nutrition</b>`,
    ``,
    `👤 <b>العميل:</b> ${escapeHtml(params.customerName)}`,
    `📱 <b>الموبايل:</b> <code>${escapeHtml(params.phone)}</code>`,
    `📍 <b>العنوان:</b> ${escapeHtml(params.city)} — ${escapeHtml(params.address)}`,
    `💳 <b>الدفع:</b> ${paymentLabel}`,
    ...(params.paymentReference
      ? [`🧾 <b>مرجع التحويل:</b> <code>${escapeHtml(params.paymentReference)}</code>`]
      : []),
    ...(params.hasReceipt ? [`📎 <b>صورة الإيصال:</b> مرفقة مع الطلب في لوحة التحكم`] : []),
    ...(params.couponCode ? [`🎟️ <b>كوبون:</b> <code>${escapeHtml(params.couponCode)}</code>`] : []),
    ``,
    `<b>المنتجات:</b>`,
    itemsText,
    ``,
    `💰 <b>الإجمالي المطلوب: ${params.total.toLocaleString("ar-EG")} ج.م</b>`,
  ];

  const result = await sendTelegramMessage(cfg.botToken, cfg.chatId, lines.join("\n"));
  if (!result.ok) {
    console.warn("[Telegram] Order alert failed:", result.error);
  }
  return result.ok;
}
