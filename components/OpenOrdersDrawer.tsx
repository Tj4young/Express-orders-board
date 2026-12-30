"use client";

import Link from "next/link";
import { useMemo } from "react";

import type { OfficeId, Order } from "@/lib/types";

import { ClientLogo } from "./ClientLogo";

export function OpenOrdersDrawer({
  orders,
  currentOffice,
  onSelect,
}: {
  orders: Order[];
  currentOffice: OfficeId;
  onSelect: (order: Order) => void;
}) {
  const sorted = useMemo(() => {
    return [...orders]
      .filter((order) => order.office === currentOffice)
      .sort((a, b) => a.dateOpened.localeCompare(b.dateOpened) || a.client.localeCompare(b.client));
  }, [orders, currentOffice]);

  return (
    <aside className="orders-jump-panel" aria-label="Open orders" data-testid="open-orders-drawer">
      <p className="orders-drawer-note">Open jobs for this office. Tap one to show that card.</p>
      {currentOffice === "mesa" && (
        <Link className="btn btn-ghost orders-drawer-iec" href="/iec">
          IEC interviews
        </Link>
      )}
      {sorted.length === 0 ? (
        <p className="orders-drawer-note">No open orders right now. Filled jobs stay in the saved list.</p>
      ) : (
        <ul className="orders-jump-list">
          {sorted.map((order) => (
            <li key={order.id}>
              <button
                className="orders-jump"
                type="button"
                data-testid="open-order-jump"
                data-office={order.office}
                data-current="true"
                onClick={() => onSelect(order)}
              >
                <ClientLogo client={order.client} logo={order.logo} size={36} />
                <span className="orders-jump-copy">
                  <strong>{order.client}</strong>
                  <span>{order.position}</span>
                </span>
                <span className="orders-jump-count" aria-label={`${order.filled} of ${order.openings} filled`}>
                  {order.filled}/{order.openings}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
