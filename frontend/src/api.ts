// API client. When running locally (npm run dev) the Vite proxy forwards
// /api to the backend; VITE_API_URL lets you point elsewhere.
const BASE = (import.meta as any).env?.VITE_API_URL || "";

export interface Customer {
  id: number;
  name: string;
  phone: string;
  balance: number;
  created_at: string;
  ledger?: Tx[];
}

export interface Tx {
  id: number;
  customer_id: number;
  customer_name?: string;
  type: "udhaar_given" | "payment_received" | "stock_sold";
  item: string | null;
  qty: number | null;
  amount: number;
  note: string;
  created_at: string;
}

export interface StockItem {
  id: number;
  name: string;
  unit: string;
  qty: number;
  price: number;
}

export interface Dashboard {
  total_udhaar_outstanding: number;
  total_stock_value: number;
  today_transactions: number;
  today_net_udhaar: number;
  customer_count: number;
  low_stock: StockItem[];
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(BASE + path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error((body as any).detail || `Request failed: ${r.status}`);
  }
  return r.json() as Promise<T>;
}

export const api = {
  dashboard: () => req<Dashboard>("/api/dashboard"),
  customers: () => req<Customer[]>("/api/customers"),
  customer: (id: number) => req<Customer>(`/api/customers/${id}`),
  addCustomer: (name: string, phone: string) =>
    req<Customer>("/api/customers", {
      method: "POST",
      body: JSON.stringify({ name, phone }),
    }),
  transactions: (customerId?: number) =>
    req<Tx[]>(
      customerId ? `/api/transactions?customer_id=${customerId}` : "/api/transactions"
    ),
  addTransaction: (t: {
    customer_id: number;
    type: string;
    item?: string | null;
    qty?: number | null;
    amount: number;
    note?: string;
  }) =>
    req<Tx>("/api/transactions", { method: "POST", body: JSON.stringify(t) }),
  stock: () => req<StockItem[]>("/api/stock"),
  addStock: (s: { name: string; unit: string; qty: number; price: number }) =>
    req<StockItem>("/api/stock", { method: "POST", body: JSON.stringify(s) }),
  updateStock: (id: number, s: Partial<StockItem>) =>
    req<StockItem>(`/api/stock/${id}`, { method: "PATCH", body: JSON.stringify(s) }),
};
