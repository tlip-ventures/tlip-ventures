import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BackLink, Facts, MoneySummary, PaymentsCard } from "@/components/pos/detail";
import { ChatIcon } from "@/components/pos/icons";
import { BackToListButton, DeliveredButton, SendOutButton } from "@/components/pos/delivery-actions";
import { CancelWebsiteOrderButton, MarkOrderPaidButton, PaymentButton, VoidSaleButton } from "@/components/pos/record-actions";
import { CollectedButton, ReservedDateButton } from "@/components/pos/reservation-actions";
import { buttonClass, ButtonLink, Card, Notice, PageHeader, PageShell, Pill, ScrollTable, TableHead, Th } from "@/components/pos/ui";
import { formatPesewas } from "@/lib/money";
import { formatDay, formatDayTime, phoneText } from "@/lib/pos/format";
import { buildReceiptMessage, lineName, receiptWhatsappUrl } from "@/lib/pos/receipt";
import { DELIVERY_PILLS, deliveryProgress } from "@/lib/pos/deliveries";
import { ghanaToday } from "@/lib/pos/invoices";
import { paymentPill, saleStatusPill } from "@/lib/pos/records";
import { reservationDueText } from "@/lib/pos/reservations";
import { requirePosUser } from "@/lib/server/pos/auth";
import { listRiders } from "@/lib/server/pos/deliveries";
import { getSaleDetail } from "@/lib/server/pos/records";
import { getSaleReceipt } from "@/lib/server/pos/sell";

export const metadata: Metadata = { title: "Sale" };

export default async function SalePage({ params }: PageProps<"/pos/sales/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const user = await requirePosUser();
  const [sale, receipt, riders] = await Promise.all([getSaleDetail(id), getSaleReceipt(id), listRiders()]);
  if (!sale || !receipt) notFound();

  const status = saleStatusPill(sale.status, sale.owed);
  const pay = paymentPill(sale.paid, sale.owed, sale.cancelled);
  // A basket sent from the website that hasn't been paid yet.
  const waiting = sale.source === "website" && (sale.status === "ordered" || sale.status === "pending");
  // Of what is still owed, the part for the delivery fee.
  const deliveryOwed = sale.cancelled ? 0 : Math.min(sale.owed, Math.max(0, sale.deliveryFee - sale.deliveryPaid));
  // Reserved and not yet collected or delivered.
  const openReservation = sale.reservation && !sale.reservation.collectedAt && !sale.cancelled ? sale.reservation : null;
  const today = ghanaToday(new Date());
  const canReturn = sale.status === "completed" && sale.lines.some((l) => l.kind === "item" && l.qty > l.returned);
  const whatsapp = receiptWhatsappUrl(
    receipt.customer?.phone ?? null,
    buildReceiptMessage({
      storeName: receipt.shop.name,
      code: receipt.code,
      createdAt: receipt.createdAt,
      lines: receipt.lines,
      subtotal: receipt.subtotal,
      discount: receipt.discount,
      total: receipt.total,
      payments: receipt.payments,
      owed: receipt.owed,
      footer: receipt.shop.footer,
      wholesale: receipt.wholesale,
        delivery: receipt.delivery,
    }),
  );

  return (
    <PageShell>
      <BackLink href="/pos/sales" label="Sales" />
      <PageHeader eyebrow="Sale" title={sale.code}>
        {waiting && <MarkOrderPaidButton saleId={sale.id} code={sale.code} total={sale.total} buttonKind="primary" size="md" />}
        {waiting && sale.customer?.phone && (
          <a href={`https://wa.me/${sale.customer.phone}`} target="_blank" rel="noopener noreferrer" className={buttonClass("outline")}>
            <ChatIcon size={16} />
            Open chat
          </a>
        )}
        {!waiting && sale.owed > 0 && <PaymentButton kind="sale" id={sale.id} owed={sale.owed} code={sale.code} buttonKind="primary" size="md" deliveryOwed={deliveryOwed} />}
        <a href={`/pos/receipt/${sale.id}`} target="_blank" rel="noopener" className={buttonClass("outline")}>
          Print receipt
        </a>
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={buttonClass("outline")}>
          <ChatIcon size={16} />
          WhatsApp receipt
        </a>
        {canReturn && (
          <ButtonLink href={`/pos/returns/new?sale=${sale.id}`} kind="outline">
            Return items
          </ButtonLink>
        )}
        {openReservation && !sale.delivery && (
          <CollectedButton saleId={sale.id} code={sale.code} owed={sale.owed} onShelf={sale.status === "reserved"} kind="outline" size="md" />
        )}
        {user.isOwner && (sale.status === "completed" || sale.status === "on_hold" || sale.status === "reserved") && sale.returns.length === 0 && (
          <VoidSaleButton saleId={sale.id} code={sale.code} paid={sale.paid} />
        )}
        {waiting && <CancelWebsiteOrderButton saleId={sale.id} code={sale.code} />}
      </PageHeader>

      {waiting && (
        <Notice tone="good">
          Website order waiting on WhatsApp. Its items stay on the shelf count until you mark it paid; confirm the price and delivery with the
          customer first.
        </Notice>
      )}

      {openReservation && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-pos-tint-green px-3 py-2.5 text-[13px] font-semibold leading-[19px] text-pos-green-ink">
            <span>
              Reserved{sale.customer ? ` for ${sale.customer.name}` : ""} · {reservationDueText(openReservation.until, today, Boolean(sale.delivery))}.{" "}
              {sale.status === "reserved"
                ? `Its items stay on the shelf until it is paid in full, ${sale.delivery ? "sent out" : "collected"}.`
                : `Its items are off the shelf, put aside for the customer.`}{" "}
              {sale.delivery ? "It leaves this list when delivered." : "Press Collected when the customer takes it."}
            </span>
            <ReservedDateButton saleId={sale.id} code={sale.code} until={openReservation.until} today={today} />
        </div>
      )}

      {sale.reservation?.collectedAt && (
        <Notice tone="good">
          Reserved order {sale.delivery ? "delivered" : "collected"} {formatDayTime(sale.reservation.collectedAt)}
          {sale.reservation.collectedBy ? ` (${sale.reservation.collectedBy})` : ""}.
        </Notice>
      )}

      {sale.status === "on_hold" && (
        <Notice tone="good">
          On hold{sale.customer ? ` for ${sale.customer.name}` : ""}: its items are off the shelf count, {formatPesewas(sale.paid)} paid,{" "}
          {formatPesewas(sale.owed)} still to pay. Use Mark paid as the money comes in; the sale completes itself when nothing is left to pay.
        </Notice>
      )}

      {sale.voided && (
        <Notice tone="bad">
          Cancelled {formatDayTime(sale.voided.at)} by {sale.voided.by}: {sale.voided.reason}.{" "}
          {sale.reservation ? "Any items that had left the shelf went back on the shelf count." : "Its items went back on the shelf count."}
        </Notice>
      )}

      <Card label="Sale">
        <Facts
          items={[
            ["Date", formatDayTime(sale.createdAt)],
            ["Sold by", sale.source === "website" ? "From the website" : sale.source === "import" ? "Imported from the old system" : sale.soldBy],
            ["Prices", sale.wholesale ? "Wholesale" : "Retail"],
            [
              "Customer",
              sale.customer ? (
                <>
                  {sale.customer.name}
                  {sale.customer.phone && <span className="block text-pos-muted">{phoneText(sale.customer.phone)}</span>}
                </>
              ) : (
                "Walk-in customer"
              ),
            ],
            [
              "Status",
              <span key="s" className="flex flex-wrap gap-1.5">
                <Pill className={status.className}>{status.label}</Pill>
                <Pill className={pay.className}>{pay.label}</Pill>
              </span>,
            ],
          ]}
        />
        <ScrollTable minWidth={560}>
          <TableHead>
            <Th>Item</Th>
            <Th align="right">Qty</Th>
            <Th align="right">Price</Th>
            <Th align="right">Total</Th>
            <Th>Returned</Th>
          </TableHead>
          <tbody>
            {sale.lines.map((l) => (
              <tr key={l.id} className="border-t border-pos-paper-deep">
                <td className="py-3 pl-[18px] pr-3 font-semibold">{lineName(l.product_name, l.option_values)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{l.qty}</td>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatPesewas(l.unit_price)}</td>
                <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{formatPesewas(l.line_total)}</td>
                <td className="py-3 pl-3 pr-[18px] text-pos-soft">{l.kind === "item" && l.returned ? `${l.returned} returned` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </ScrollTable>
        <MoneySummary
          rows={[
            ...(sale.discount > 0 || sale.delivery
              ? ([
                  ["Items", sale.deliveryIncluded ? sale.subtotal : sale.subtotal - sale.deliveryFee],
                  ...(sale.discount > 0 ? [["Discount", -sale.discount]] : []),
                  ...(sale.delivery ? [[sale.deliveryIncluded ? "Delivery (in the price)" : "Delivery", sale.deliveryFee]] : []),
                ] as [string, number][])
              : []),
            ["Total", sale.total, "bold"],
            ["Paid", sale.paid],
            ...(sale.deliveryFee > 0
              ? ([
                  ["Paid for items", sale.paid - sale.deliveryPaid, "sub"],
                  ["Paid for delivery", sale.deliveryPaid, "sub"],
                ] as [string, number, "sub"][])
              : []),
            ["Still owed", sale.owed, "owed"],
            ...(sale.deliveryFee > 0 && sale.owed > 0
              ? ([
                  ["Still owed for items", sale.owed - deliveryOwed, "sub"],
                  ["Still owed for delivery", deliveryOwed, "sub"],
                ] as [string, number, "sub"][])
              : []),
          ]}
        />
        {sale.note && <p className="m-0 border-t border-pos-paper-deep px-5 py-3 text-sm text-pos-soft">Note: {sale.note}</p>}
      </Card>

      {sale.delivery && (
        <Card label="Delivery">
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="m-0 flex flex-wrap items-center gap-2 text-lg font-bold leading-6">
                Delivery
                <Pill className={DELIVERY_PILLS[sale.delivery.status].className}>{DELIVERY_PILLS[sale.delivery.status].label}</Pill>
              </h2>
              <span className="text-[15px] font-semibold">{sale.delivery.address}</span>
              <span className="text-[13px] text-pos-soft">
                {[sale.delivery.contact_name, phoneText(sale.delivery.contact_phone)].filter(Boolean).join(" · ") || "No phone number"}
                {sale.delivery.note ? ` · ${sale.delivery.note}` : ""}
              </span>
              {deliveryProgress(sale.delivery.status, sale.delivery.rider) && (
                <span className="text-[13px] font-semibold text-pos-green-ink">
                  {deliveryProgress(sale.delivery.status, sale.delivery.rider)}
                  {sale.delivery.delivered_at ? `, ${formatDayTime(sale.delivery.delivered_at)}` : ""}
                </span>
              )}
            </div>
            {(sale.status === "completed" || sale.status === "on_hold" || sale.status === "reserved") && (
              <span className="flex flex-wrap gap-1.5">
                {sale.delivery.status === "to_deliver" && <SendOutButton saleId={sale.id} code={sale.code} rider={sale.delivery.rider} riders={riders} />}
                {sale.delivery.status === "out" && <DeliveredButton saleId={sale.id} code={sale.code} owed={sale.owed} />}
                {sale.delivery.status !== "to_deliver" && <BackToListButton saleId={sale.id} code={sale.code} />}
              </span>
            )}
          </div>
        </Card>
      )}

      <PaymentsCard
        title="Payments"
        payments={sale.payments}
        empty={sale.cancelled ? "No payments." : "Nothing paid yet. Use Mark paid when the customer pays."}
      />

      {sale.returns.length > 0 && (
        <Card label="Returns">
          <div className="px-5 py-4">
            <h2 className="m-0 text-lg font-bold leading-6">Returns</h2>
          </div>
          <ul className="m-0 list-none p-0">
            {sale.returns.map((r) => (
              <li key={r.id} className="flex justify-between gap-3 border-t border-pos-paper-deep px-5 py-3 text-sm">
                <Link href={`/pos/returns/${r.id}`} className="font-bold">
                  {r.code}
                </Link>
                <span className="text-pos-soft">{formatDay(r.created_at)}</span>
                <span className="tabular-nums">Refund {formatPesewas(r.refund_total)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </PageShell>
  );
}
