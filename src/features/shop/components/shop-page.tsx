import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ORDER_STATUS_LABEL, yuan } from "../shop-core";
import "./shop.css";

export interface ShopProduct {
  id: number;
  categoryId: number | null;
  name: string;
  slug: string;
  subtitle: string | null;
  description: string | null;
  cover: string | null;
  priceFen: number;
  originalPriceFen: number | null;
  type: "virtual" | "physical";
  deliveryType: "card" | "fixed" | "manual" | "express";
  stock: number | null;
  shippingFeeFen: number;
  minBuy: number;
  maxBuy: number;
  purchaseNote: string | null;
  salesCount: number;
}

interface ShopOrder {
  id: string;
  productName: string;
  productType: "virtual" | "physical";
  unitPriceFen: number;
  quantity: number;
  amountFen: number;
  discountFen: number;
  shippingFen: number;
  status: string;
  address: { name: string; phone: string; region: string; address: string } | null;
  deliveryContent: string | null;
  trackingCompany: string | null;
  trackingNo: string | null;
  createdAt: number;
  paidAt: number | null;
}

async function api<T>(path: string, init?: RequestInit) {
  const res = await fetch(`/api/shop/${path}`, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
  };
  return { ok: res.ok, status: res.status, data };
}

function stockText(p: ShopProduct): string {
  if (p.stock === null) return "库存充足";
  if (p.stock <= 0) return "已售罄";
  return `库存 ${p.stock}`;
}

export function ShopPage() {
  const [category, setCategory] = useState("");
  const [q, setQ] = useState("");
  const query = useQuery({
    queryKey: ["shop", "products", category, q],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      if (q.trim()) params.set("q", q.trim());
      const res = await api<{
        categories: Array<{ id: number; name: string; slug: string }>;
        products: Array<ShopProduct>;
      }>(`products?${params}`);
      if (!res.ok) throw new Error(res.data.error ?? "加载失败");
      return res.data;
    },
  });
  const products = query.data?.products ?? [];
  return (
    <main className="shop-page">
      <div className="shop-heading">
        <h1>商店</h1>
        <p>
          虚拟商品付款后自动发货，实物商品填地址寄出。用博客账号下单，订单在「我的订单」里查。{" "}
          <a href="/shop/orders">我的订单</a>
        </p>
      </div>
      <div className="shop-toolbar">
        <button
          type="button"
          className="shop-chip"
          data-active={category === ""}
          onClick={() => setCategory("")}
        >
          全部
        </button>
        {(query.data?.categories ?? []).map((c) => (
          <button
            key={c.id}
            type="button"
            className="shop-chip"
            data-active={category === c.slug}
            onClick={() => setCategory(c.slug)}
          >
            {c.name}
          </button>
        ))}
        <input
          type="search"
          placeholder="搜索商品"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {query.isLoading ? (
        <p className="shop-empty">加载中…</p>
      ) : products.length === 0 ? (
        <p className="shop-empty">暂时没有商品。</p>
      ) : (
        <div className="shop-grid">
          {products.map((p) => (
            <a key={p.id} className="shop-card" href={`/shop/${p.slug}`}>
              {p.cover ? <img src={p.cover} alt={p.name} loading="lazy" /> : null}
              <div className="shop-card-body">
                <div className="shop-card-name">{p.name}</div>
                {p.subtitle ? (
                  <div className="shop-card-sub">{p.subtitle}</div>
                ) : null}
                <div className="shop-meta">
                  {p.type === "physical" ? "实物" : "虚拟"} · {stockText(p)}
                  {p.salesCount > 0 ? ` · 已售 ${p.salesCount}` : ""}
                </div>
                <div className="shop-price">
                  <span className="shop-price-now">{yuan(p.priceFen)}</span>
                  {p.originalPriceFen && p.originalPriceFen > p.priceFen ? (
                    <span className="shop-price-old">
                      {yuan(p.originalPriceFen)}
                    </span>
                  ) : null}
                </div>
              </div>
            </a>
          ))}
        </div>
      )}
    </main>
  );
}

export function ShopProductPage({ slug }: { slug: string }) {
  const query = useQuery({
    queryKey: ["shop", "product", slug],
    queryFn: async () => {
      const res = await api<{ product: ShopProduct }>(
        `product/${encodeURIComponent(slug)}`,
      );
      if (!res.ok) throw new Error(res.data.error ?? "商品不存在");
      return res.data.product;
    },
  });
  const [quantity, setQuantity] = useState(1);
  const [couponCode, setCouponCode] = useState("");
  const [buyerNote, setBuyerNote] = useState("");
  const [address, setAddress] = useState({
    name: "",
    phone: "",
    region: "",
    address: "",
  });
  const [error, setError] = useState("");
  const [buying, setBuying] = useState(false);
  const p = query.data;

  const buy = async () => {
    if (!p) return;
    setBuying(true);
    setError("");
    const res = await api<{ checkoutUrl: string | null; free?: boolean }>(
      "order",
      {
        method: "POST",
        body: JSON.stringify({
          productId: p.id,
          quantity,
          couponCode: couponCode.trim() || undefined,
          buyerNote: buyerNote.trim() || undefined,
          address: p.type === "physical" ? address : undefined,
        }),
      },
    );
    setBuying(false);
    if (res.status === 401) {
      window.location.href = `/login?redirectTo=${encodeURIComponent(`/shop/${p.slug}`)}`;
      return;
    }
    if (!res.ok) {
      setError(res.data.error ?? "下单失败，稍后再试。");
      return;
    }
    if (res.data.checkoutUrl) {
      window.location.href = res.data.checkoutUrl;
      return;
    }
    window.location.href = "/shop/orders?paid=1";
  };

  if (query.isLoading)
    return (
      <main className="shop-page">
        <p className="shop-empty">加载中…</p>
      </main>
    );
  if (!p)
    return (
      <main className="shop-page">
        <p className="shop-empty">商品不存在或已下架。 <a href="/shop">回商店</a></p>
      </main>
    );
  const soldOut = p.stock !== null && p.stock <= 0;
  return (
    <main className="shop-page">
      <div className="shop-heading">
        <h1>{p.name}</h1>
        {p.subtitle ? <p>{p.subtitle}</p> : null}
      </div>
      <div className="shop-detail">
        <div>
          {p.cover ? <img className="shop-cover" src={p.cover} alt={p.name} /> : null}
          {p.description ? (
            // Admin-authored product description (same trust as posts).
            <div
              className="shop-desc"
              dangerouslySetInnerHTML={{ __html: p.description }}
            />
          ) : null}
          {p.purchaseNote ? (
            <div className="shop-desc">
              <strong>购买说明</strong>
              {"\n"}
              {p.purchaseNote}
            </div>
          ) : null}
        </div>
        <div className="shop-buy">
          <div className="shop-price">
            <span className="shop-price-now">{yuan(p.priceFen)}</span>
            {p.originalPriceFen && p.originalPriceFen > p.priceFen ? (
              <span className="shop-price-old">{yuan(p.originalPriceFen)}</span>
            ) : null}
          </div>
          <div className="shop-meta">
            {p.type === "physical"
              ? `实物商品${p.shippingFeeFen ? `，运费 ${yuan(p.shippingFeeFen)}` : "，包邮"}`
              : p.deliveryType === "manual"
                ? "虚拟商品，付款后人工发货"
                : "虚拟商品，付款后自动发货"}{" "}
            · {stockText(p)}
            {p.salesCount > 0 ? ` · 已售 ${p.salesCount}` : ""}
          </div>
          <label>
            数量
            <input
              type="number"
              min={p.minBuy}
              max={p.maxBuy}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value) || 1)}
            />
          </label>
          {p.type === "physical" ? (
            <>
              <label>
                收货人
                <input
                  value={address.name}
                  onChange={(e) => setAddress({ ...address, name: e.target.value })}
                />
              </label>
              <label>
                手机号
                <input
                  value={address.phone}
                  onChange={(e) => setAddress({ ...address, phone: e.target.value })}
                />
              </label>
              <label>
                省 / 市 / 区
                <input
                  value={address.region}
                  onChange={(e) => setAddress({ ...address, region: e.target.value })}
                />
              </label>
              <label>
                详细地址
                <input
                  value={address.address}
                  onChange={(e) => setAddress({ ...address, address: e.target.value })}
                />
              </label>
            </>
          ) : null}
          <label>
            优惠券（没有就不填）
            <input
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
            />
          </label>
          <label>
            备注（可选）
            <input
              value={buyerNote}
              onChange={(e) => setBuyerNote(e.target.value)}
            />
          </label>
          {error ? <div className="shop-error">{error}</div> : null}
          <Button disabled={buying || soldOut} onClick={buy}>
            {soldOut ? "已售罄" : buying ? "下单中…" : "提交订单并支付"}
          </Button>
          <div className="shop-meta">
            支付走 Waffo（微信 / 支付宝等按地区显示），大陆 IP 可直接购买。
          </div>
        </div>
      </div>
    </main>
  );
}

export function ShopOrdersPage() {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const query = useQuery({
    queryKey: ["shop", "my-orders"],
    queryFn: async () => {
      const res = await api<{ orders: Array<ShopOrder> }>("my-orders");
      if (res.status === 401) {
        window.location.href = "/login?redirectTo=/shop/orders";
        throw new Error("请先登录");
      }
      if (!res.ok) throw new Error(res.data.error ?? "加载失败");
      return res.data.orders;
    },
    refetchInterval: 15000,
  });
  const repay = async (orderId: string) => {
    setError("");
    const res = await api<{ checkoutUrl: string }>(`order/${orderId}/pay`, {
      method: "POST",
      body: "{}",
    });
    if (!res.ok) {
      setError(res.data.error ?? "支付失败，稍后再试。");
      void queryClient.invalidateQueries({ queryKey: ["shop", "my-orders"] });
      return;
    }
    window.location.href = res.data.checkoutUrl;
  };
  const orders = query.data ?? [];
  return (
    <main className="shop-page">
      <div className="shop-heading">
        <h1>我的订单</h1>
        <p>
          付款后虚拟商品自动发货，内容显示在订单里。 <a href="/shop">回商店</a>
        </p>
      </div>
      {error ? <p className="shop-error">{error}</p> : null}
      {query.isLoading ? (
        <p className="shop-empty">加载中…</p>
      ) : orders.length === 0 ? (
        <p className="shop-empty">还没有订单。</p>
      ) : (
        orders.map((o) => (
          <div key={o.id} className="shop-order">
            <div className="shop-order-head">
              <span>{o.productName}</span>
              <span>
                {yuan(o.amountFen)} · {ORDER_STATUS_LABEL[o.status] ?? o.status}
              </span>
            </div>
            <div className="shop-meta">
              订单号 {o.id} · {new Date(o.createdAt).toLocaleString("zh-CN")} ·
              数量 {o.quantity}
              {o.discountFen ? ` · 优惠 ${yuan(o.discountFen)}` : ""}
              {o.shippingFen ? ` · 运费 ${yuan(o.shippingFen)}` : ""}
            </div>
            {o.address ? (
              <div className="shop-meta">
                收货：{o.address.name} {o.address.phone} {o.address.region}{" "}
                {o.address.address}
              </div>
            ) : null}
            {o.trackingNo ? (
              <div className="shop-meta">
                快递：{o.trackingCompany ?? ""} {o.trackingNo}
              </div>
            ) : null}
            {o.deliveryContent ? (
              <div className="shop-delivery">{o.deliveryContent}</div>
            ) : null}
            {o.status === "pending" ? (
              <div>
                <Button onClick={() => void repay(o.id)}>继续付款</Button>
              </div>
            ) : null}
            {o.status === "paid" && o.productType === "physical" ? (
              <div className="shop-meta">已付款，等待发货。</div>
            ) : null}
          </div>
        ))
      )}
    </main>
  );
}
