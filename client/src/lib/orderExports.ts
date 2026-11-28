import { getPackUnits } from "@shared/packPricing";

export type ExportableOrder = {
  id: number;
  status: string;
  total: number;
  subtotal?: number;
  shippingCost?: number;
  discountAmount?: number;
  couponCode?: string | null;
  paymentReceiptUrl?: string | null;
  paymentReference?: string | null;
  shippingName: string;
  shippingPhone: string;
  shippingCity: string;
  shippingAddress: string;
  shippingZip: string | null;
  shippingNotes: string | null;
  paymentMethod: string;
  createdAt: Date | string;
  items: {
    productName: string;
    size: string;
    quantity: number;
    price: number;
  }[];
};

const STATUS_AR: Record<string, string> = {
  pending: "قيد الانتظار",
  awaiting_payment: "بانتظار مراجعة التحويل",
  confirmed: "تم التأكيد",
  shipped: "تم الشحن",
  delivered: "تم التوصيل",
  returned: "مرتجع بعد الشحن",
  cancelled: "ملغي",
};

const PAYMENT_AR: Record<string, string> = {
  cod: "الدفع عند الاستلام",
  instapay: "إنستاباي",
  vodafone_cash: "فودافون كاش",
};

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function escapeCsvCell(val: string | number | null | undefined): string {
  const str = String(val ?? "");
  // Prevent CSV formula injection in Excel (including leading whitespace / tab / CR / pipe)
  const safe = /^[\s\t\r]*[=+\-@|]/.test(str) ? `'${str}` : str;
  if (safe.includes(",") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportOrdersToCsv(orders: ExportableOrder[], filenamePrefix = "sole-orders"): void {
  const headers = [
    "رقم الطلب",
    "التاريخ",
    "الحالة",
    "اسم العميل",
    "رقم الموبايل",
    "المحافظة",
    "العنوان",
    "طريقة الدفع",
    "مرجع التحويل",
    "الكوبون",
    "المجموع الفرعي",
    "الخصم",
    "الشحن",
    "الإجمالي",
    "المنتجات",
    "ملاحظات",
  ];

  const rows = orders.map((order) => {
    const dateStr = new Date(order.createdAt).toLocaleString("ar-EG");
    const itemsSummary = order.items
      .map((i) => `${i.productName} (${i.size} × ${i.quantity})`)
      .join(" | ");
    const itemsSubtotal = order.items.reduce((s, i) => s + i.price * i.quantity, 0);
    // Preserve leading zeros on Egyptian mobile numbers (01xxxxxxxxx) in Microsoft Excel
    const excelSafePhone = /^0\d+$/.test(order.shippingPhone.trim())
      ? `\t${order.shippingPhone.trim()}`
      : order.shippingPhone;
    return [
      order.id,
      dateStr,
      STATUS_AR[order.status] || order.status,
      order.shippingName,
      excelSafePhone,
      order.shippingCity,
      order.shippingAddress,
      PAYMENT_AR[order.paymentMethod] || order.paymentMethod,
      order.paymentReference || "",
      order.couponCode || "",
      order.subtotal ?? itemsSubtotal,
      order.discountAmount ?? 0,
      order.shippingCost ?? 0,
      order.total,
      itemsSummary,
      order.shippingNotes || "",
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  // UTF-8 BOM ensures Arabic text renders cleanly in Microsoft Excel
  const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printOrderInvoice(
  order: ExportableOrder,
  storeName = "SOLE Nutrition",
  supportPhone = ""
): void {
  const win = window.open("", "_blank", "width=840,height=920");
  if (!win) return;

  const dateStr = new Date(order.createdAt).toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const subtotal =
    typeof order.subtotal === "number"
      ? order.subtotal
      : order.items.reduce((s, i) => s + i.price * i.quantity, 0);
  const shippingCost = order.shippingCost ?? 0;
  const discountAmount = order.discountAmount ?? 0;
  const codCollect = order.paymentMethod === "cod" ? `${order.total.toLocaleString("ar-EG")} ج.م` : "مدفوع مسبقاً (0 ج.م)";

  const rowsHtml = order.items
    .map(
      (item, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(item.productName)}</strong><div class="sub">${escapeHtml(item.size)}</div></td>
        <td>${item.quantity}</td>
        <td>${item.price.toLocaleString("ar-EG")} ج.م</td>
        <td><strong>${(item.price * item.quantity).toLocaleString("ar-EG")} ج.م</strong></td>
      </tr>`
    )
    .join("");

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>فاتورة وبوليصة شحن #${order.id} — ${escapeHtml(storeName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: "Cairo", "Segoe UI", Tahoma, sans-serif; color: #111; margin: 0; padding: 24px; background: #fff; }
    .sheet { max-width: 760px; margin: 0 auto; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #c9971c; padding-bottom: 14px; margin-bottom: 18px; }
    .brand { font-size: 24px; font-weight: 900; letter-spacing: 1px; color: #111; }
    .brand small { display: block; font-size: 11px; color: #666; font-weight: 600; }
    .meta { text-align: left; font-size: 13px; }
    .meta strong { color: #b6840b; font-size: 16px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 18px; }
    .box { border: 1px solid #e2e2e2; border-radius: 10px; padding: 12px 14px; font-size: 13px; line-height: 1.7; }
    .box h3 { margin: 0 0 6px; font-size: 13px; color: #9a6f08; border-bottom: 1px solid #f0ece2; padding-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px; }
    th { background: #16181e; color: #f4d372; text-align: right; padding: 9px 10px; }
    td { border-bottom: 1px solid #ececec; padding: 9px 10px; vertical-align: top; }
    .sub { font-size: 11px; color: #666; }
    .totals { width: 290px; margin-right: auto; border: 1px solid #e5d8b0; border-radius: 10px; padding: 12px 14px; background: #fcfaf4; font-size: 13px; }
    .totals .row { display: flex; justify-content: space-between; margin-bottom: 6px; }
    .totals .grand { border-top: 2px solid #c9971c; padding-top: 8px; margin-top: 8px; font-size: 16px; font-weight: 900; color: #111; }
    .cut-line { border-top: 2px dashed #aaa; margin: 26px 0 18px; position: relative; text-align: center; }
    .cut-line span { position: relative; top: -11px; background: #fff; padding: 0 12px; font-size: 11px; color: #666; }
    .awb { border: 2px solid #111; border-radius: 12px; padding: 16px; }
    .awb-top { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 12px; }
    .awb-cod { background: #111; color: #f4d372; padding: 6px 12px; border-radius: 8px; font-weight: 800; font-size: 14px; }
    .awb-grid { display: grid; grid-template-columns: 1.3fr 0.7fr; gap: 12px; font-size: 13px; line-height: 1.8; }
    .actions { text-align: center; margin-top: 20px; }
    .btn { background: #111; color: #f4d372; border: none; padding: 10px 24px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 14px; }
    @media print { .actions { display: none; } body { padding: 10px; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="brand">
        ${escapeHtml(storeName)}
        <small>بوتيك المكملات الغذائية الأصلية — مصر${supportPhone ? ` • ${escapeHtml(supportPhone)}` : ""}</small>
      </div>
      <div class="meta">
        <div><strong>فاتورة #${order.id}</strong></div>
        <div>${escapeHtml(dateStr)}</div>
        <div>الحالة: ${escapeHtml(STATUS_AR[order.status] || order.status)}</div>
      </div>
    </div>

    <div class="grid">
      <div class="box">
        <h3>بيانات العميل والتوصيل</h3>
        <div><strong>الاسم:</strong> ${escapeHtml(order.shippingName)}</div>
        <div><strong>الموبايل:</strong> <span dir="ltr">${escapeHtml(order.shippingPhone)}</span></div>
        <div><strong>المحافظة:</strong> ${escapeHtml(order.shippingCity)}</div>
        <div><strong>العنوان:</strong> ${escapeHtml(order.shippingAddress)}</div>
        ${order.shippingNotes ? `<div><strong>ملاحظات:</strong> ${escapeHtml(order.shippingNotes)}</div>` : ""}
      </div>
      <div class="box">
        <h3>تفاصيل الدفع</h3>
        <div><strong>طريقة الدفع:</strong> ${escapeHtml(PAYMENT_AR[order.paymentMethod] || order.paymentMethod)}</div>
        ${order.paymentReference ? `<div><strong>مرجع التحويل:</strong> ${escapeHtml(order.paymentReference)}</div>` : ""}
        ${order.couponCode ? `<div><strong>كوبون الخصم:</strong> ${escapeHtml(order.couponCode)}</div>` : ""}
        <div><strong>المبلغ المطلوب عند التسليم:</strong> ${codCollect}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:40px">#</th>
          <th>المنتج / الحجم</th>
          <th style="width:70px">الكمية</th>
          <th style="width:110px">السعر</th>
          <th style="width:120px">الإجمالي</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="totals">
      <div class="row"><span>المجموع الفرعي:</span><span>${subtotal.toLocaleString("ar-EG")} ج.م</span></div>
      ${discountAmount > 0 ? `<div class="row"><span>الخصم:</span><span>-${discountAmount.toLocaleString("ar-EG")} ج.م</span></div>` : ""}
      <div class="row"><span>مصاريف الشحن:</span><span>${shippingCost === 0 ? "مجاني" : `${shippingCost.toLocaleString("ar-EG")} ج.م`}</span></div>
      <div class="row grand"><span>الإجمالي النهائي:</span><span>${order.total.toLocaleString("ar-EG")} ج.م</span></div>
    </div>

    <div class="cut-line"><span>✂️ بوليصة الشحن — تُلصق على الطرد ✂️</span></div>

    <div class="awb">
      <div class="awb-top">
        <div>
          <strong style="font-size:18px">${escapeHtml(storeName)}</strong>
          <div class="sub">بوليصة شحن رقم #${order.id} • إجمالي ${order.items.reduce((s, i) => s + i.quantity * getPackUnits(i.size), 0)} عبوة فعلية</div>
        </div>
        <div class="awb-cod">التحصيل: ${codCollect}</div>
      </div>
      <div class="awb-grid">
        <div>
          <div><strong>المستلم:</strong> ${escapeHtml(order.shippingName)}</div>
          <div><strong>الهاتف:</strong> <span dir="ltr" style="font-weight:800">${escapeHtml(order.shippingPhone)}</span></div>
          <div><strong>المحافظة:</strong> ${escapeHtml(order.shippingCity)}</div>
          <div><strong>العنوان:</strong> ${escapeHtml(order.shippingAddress)}</div>
          ${order.shippingNotes ? `<div><strong>ملاحظة المندوب:</strong> ${escapeHtml(order.shippingNotes)}</div>` : ""}
        </div>
        <div style="border-right:1px solid #ddd;padding-right:12px;">
          <div><strong>محتوى الطرد بالتفصيل (العبوات والنكهة):</strong></div>
          ${order.items
            .map((i) => {
              const physicalUnits = i.quantity * getPackUnits(i.size);
              return `<div class="sub" style="margin-top:4px;color:#111;">• <strong>${escapeHtml(i.productName)}</strong> — <span style="font-weight:800;color:#8a6100;">${escapeHtml(i.size)} × ${i.quantity}</span> (${physicalUnits} عبوة)</div>`;
            })
            .join("")}
        </div>
      </div>
    </div>

    <div class="actions">
      <button class="btn" onclick="window.print()">طباعة الفاتورة والبوليصة</button>
    </div>
  </div>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 250); };</script>
</body>
</html>`;

  win.opener = null;
  win.document.open();
  win.document.write(html);
  win.document.close();
}
