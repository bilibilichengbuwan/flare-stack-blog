import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { Button } from "@/components/ui/button";
import { ORDER_STATUS_LABEL, yuan } from "../shop-core";
import "./shop-admin.css";

interface Category {
  id: number;
  name: string;
  slug: string;
  sort: number;
  status: string;
}
interface Product {
  id: number;
  categoryId: number | null;
  name: string;
  slug: string;
  subtitle: string | null;
  description: string | null;
  cover: string | null;
  priceFen: number;
  originalPriceFen: number | null;
  type: string;
  deliveryType: string;
  stock: number | null;
  shippingFeeFen: number;
  minBuy: number;
  maxBuy: number;
  purchaseNote: string | null;
  salesCount: number;
  status: string;
  sort: number;
  fixedContent: string | null;
  cardUnused: number | null;
}
interface Coupon {
  id: number;
  code: string;
  type: string;
  value: number;
  minAmountFen: number;
  maxUses: number | null;
  usedCount: number;
  active: boolean;
}
interface Order {
  id: string;
  productName: string;
  productType: string;
  quantity: number;
  amountFen: number;
  status: string;
  address: { name: string; phone: string; region: string; address: string } | null;
  buyerNote: string | null;
  deliveryContent: string | null;
  trackingCompany: string | null;
  trackingNo: string | null;
  createdAt: number;
  buyerName: string;
  buyerEmail: string;
}
interface Overview {
  stats: {
    productCount: number;
    activeCount: number;
    orderCount: number;
    paidCount: number;
    revenueFen: number;
    pendingShip: number;
  };
  categories: Array<Category>;
  coupons: Array<Coupon>;
  products: Array<Product>;
  orders: Array<Order>;
}

async function api<T>(path: string, init?: RequestInit) {
  const res = await fetch(`/api/shop/${path}`, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, data };
}

const EMPTY_PRODUCT = {
  id: 0,
  categoryId: "",
  name: "",
  slug: "",
  subtitle: "",
  description: "",
  cover: "",
  priceYuan: "",
  originalPriceYuan: "",
  type: "virtual",
  deliveryType: "fixed",
  fixedContent: "",
  stock: "",
  shippingFeeYuan: "",
  minBuy: "1",
  maxBuy: "99",
  purchaseNote: "",
  status: "active",
  sort: "0",
};

export function ShopAdminPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"products" | "orders" | "coupons" | "categories">(
    "products",
  );
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [form, setForm] = useState({ ...EMPTY_PRODUCT });
  const [cards, setCards] = useState("");
  const [cardProductId, setCardProductId] = useState("");
  const [catForm, setCatForm] = useState({ id: 0, name: "", slug: "", sort: "0" });
  const [couponForm, setCouponForm] = useState({
    id: 0,
    code: "",
    type: "percent",
    value: "",
    minAmountYuan: "",
    maxUses: "",
  });
  const [ship, setShip] = useState<Record<string, { company: string; no: string; content: string }>>({});

  const query = useQuery({
    queryKey: ["shop-admin", "overview"],
    queryFn: async () => {
      const res = await api<Overview>("admin/overview");
      if (!res.ok) throw new Error(res.data.error ?? "加载失败");
      return res.data;
    },
    refetchOnMount: "always",
  });
  const data = query.data;

  const run = async (path: string, body: unknown, done: string) => {
    setError("");
    setOk("");
    const res = await api(path, { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) {
      setError(res.data.error ?? "操作失败");
      return false;
    }
    setOk(done);
    await queryClient.invalidateQueries({ queryKey: ["shop-admin"] });
    return true;
  };

  const editProduct = (p: Product) =>
    setForm({
      id: p.id,
      categoryId: p.categoryId ? String(p.categoryId) : "",
      name: p.name,
      slug: p.slug,
      subtitle: p.subtitle ?? "",
      description: p.description ?? "",
      cover: p.cover ?? "",
      priceYuan: (p.priceFen / 100).toFixed(2),
      originalPriceYuan:
        p.originalPriceFen !== null ? (p.originalPriceFen / 100).toFixed(2) : "",
      type: p.type,
      deliveryType: p.deliveryType,
      fixedContent: p.fixedContent ?? "",
      stock: p.stock === null ? "" : String(p.stock),
      shippingFeeYuan: p.shippingFeeFen ? (p.shippingFeeFen / 100).toFixed(2) : "",
      minBuy: String(p.minBuy),
      maxBuy: String(p.maxBuy),
      purchaseNote: p.purchaseNote ?? "",
      status: p.status,
      sort: String(p.sort),
    });

  return (
    <AdminPage body="list" title="商店" description="商品、卡密、优惠券和订单都在这里管，前台在 /shop。">
      <div className="shop-admin">
        {data ? (
          <div className="shop-admin-stats">
            <div className="shop-admin-stat">
              <b>{data.stats.activeCount}/{data.stats.productCount}</b>在售商品
            </div>
            <div className="shop-admin-stat">
              <b>{data.stats.paidCount}</b>已付款订单
            </div>
            <div className="shop-admin-stat">
              <b>{yuan(data.stats.revenueFen)}</b>累计收款
            </div>
            <div className="shop-admin-stat">
              <b>{data.stats.pendingShip}</b>待发货
            </div>
          </div>
        ) : null}
        <div className="shop-admin-tabs">
          {(
            [
              ["products", "商品"],
              ["orders", "订单"],
              ["coupons", "优惠券"],
              ["categories", "分类"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              variant={tab === key ? "primary" : "plain"}
              onClick={() => setTab(key)}
            >
              {label}
            </Button>
          ))}
          <a href="/shop" target="_blank" rel="noreferrer">
            打开前台商店
          </a>
        </div>
        {error ? <div className="shop-admin-error">{error}</div> : null}
        {ok ? <div className="shop-admin-ok">{ok}</div> : null}
        {query.isLoading ? <p>加载中…</p> : null}

        {tab === "products" && data ? (
          <>
            <form
              className="shop-admin-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run("admin/product", form, form.id ? "商品已保存。" : "商品已添加。").then(
                  (done) => done && setForm({ ...EMPTY_PRODUCT }),
                );
              }}
            >
              <label>
                商品名 *
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label>
                价格（元）*
                <input required inputMode="decimal" value={form.priceYuan} onChange={(e) => setForm({ ...form, priceYuan: e.target.value })} />
              </label>
              <label>
                原价（元，可空）
                <input inputMode="decimal" value={form.originalPriceYuan} onChange={(e) => setForm({ ...form, originalPriceYuan: e.target.value })} />
              </label>
              <label>
                类型
                <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                  <option value="virtual">虚拟商品</option>
                  <option value="physical">实物商品</option>
                </select>
              </label>
              {form.type === "virtual" ? (
                <label>
                  发货方式
                  <select value={form.deliveryType} onChange={(e) => setForm({ ...form, deliveryType: e.target.value })}>
                    <option value="fixed">固定内容自动发货</option>
                    <option value="card">卡密池自动发货</option>
                    <option value="manual">人工发货</option>
                  </select>
                </label>
              ) : (
                <label>
                  运费（元，0 包邮）
                  <input inputMode="decimal" value={form.shippingFeeYuan} onChange={(e) => setForm({ ...form, shippingFeeYuan: e.target.value })} />
                </label>
              )}
              <label>
                分类
                <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                  <option value="">不分类</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label>
                状态
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="active">上架</option>
                  <option value="draft">草稿</option>
                  <option value="inactive">下架</option>
                </select>
              </label>
              <label>
                库存（空 = 不限，卡密商品看卡密池）
                <input inputMode="numeric" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} />
              </label>
              <label>
                封面图 URL
                <input value={form.cover} onChange={(e) => setForm({ ...form, cover: e.target.value })} placeholder="https://… 或 /shop/xxx.webp" />
              </label>
              <label>
                副标题
                <input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} />
              </label>
              <label>
                slug（空 = 按商品名生成）
                <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
              </label>
              <label>
                排序（小在前）
                <input inputMode="numeric" value={form.sort} onChange={(e) => setForm({ ...form, sort: e.target.value })} />
              </label>
              <label>
                单次最少 / 最多
                <span style={{ display: "flex", gap: 8 }}>
                  <input inputMode="numeric" value={form.minBuy} onChange={(e) => setForm({ ...form, minBuy: e.target.value })} />
                  <input inputMode="numeric" value={form.maxBuy} onChange={(e) => setForm({ ...form, maxBuy: e.target.value })} />
                </span>
              </label>
              <label className="wide">
                商品详情（支持简单 HTML）
                <textarea rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </label>
              {form.type === "virtual" && form.deliveryType === "fixed" ? (
                <label className="wide">
                  发货内容（付款后显示给买家：下载链接、提取码等）
                  <textarea rows={4} value={form.fixedContent} onChange={(e) => setForm({ ...form, fixedContent: e.target.value })} />
                </label>
              ) : null}
              <label className="wide">
                购买说明
                <textarea rows={2} value={form.purchaseNote} onChange={(e) => setForm({ ...form, purchaseNote: e.target.value })} />
              </label>
              <div className="shop-admin-actions wide">
                <Button type="submit">{form.id ? "保存商品" : "添加商品"}</Button>
                {form.id ? (
                  <Button type="button" variant="plain" onClick={() => setForm({ ...EMPTY_PRODUCT })}>
                    取消编辑
                  </Button>
                ) : null}
              </div>
            </form>

            <div className="shop-admin-form">
              <label>
                导入卡密到商品
                <select value={cardProductId} onChange={(e) => setCardProductId(e.target.value)}>
                  <option value="">选卡密商品</option>
                  {data.products
                    .filter((p) => p.deliveryType === "card")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}（剩余 {p.cardUnused ?? 0}）
                      </option>
                    ))}
                </select>
              </label>
              <label className="wide">
                卡密，一行一个
                <textarea rows={4} value={cards} onChange={(e) => setCards(e.target.value)} />
              </label>
              <div className="shop-admin-actions wide">
                <Button
                  onClick={() =>
                    void run(
                      "admin/cards",
                      { productId: Number(cardProductId), content: cards },
                      "卡密已导入。",
                    ).then((done) => done && setCards(""))
                  }
                >
                  导入卡密
                </Button>
                <Button
                  variant="plain"
                  onClick={() =>
                    void run(
                      "admin/cards/clear",
                      { productId: Number(cardProductId) },
                      "未售卡密已清空。",
                    )
                  }
                >
                  清空未售卡密
                </Button>
              </div>
            </div>

            {data.products.map((p) => (
              <div key={p.id} className="shop-admin-row">
                <div className="grow">
                  <strong>{p.name}</strong> · {yuan(p.priceFen)} ·{" "}
                  {p.type === "physical" ? "实物" : "虚拟"} ·{" "}
                  {p.status === "active" ? "在售" : p.status === "draft" ? "草稿" : "下架"}
                  <div className="shop-admin-muted">
                    /shop/{p.slug} · 库存{" "}
                    {p.deliveryType === "card"
                      ? `卡密 ${p.cardUnused ?? 0}`
                      : p.stock === null
                        ? "不限"
                        : p.stock}{" "}
                    · 已售 {p.salesCount}
                  </div>
                </div>
                <div className="shop-admin-actions">
                  <Button variant="plain" onClick={() => editProduct(p)}>编辑</Button>
                  <Button
                    variant="plain"
                    onClick={() => {
                      if (window.confirm(`删除商品「${p.name}」？订单记录会保留。`))
                        void run("admin/product/delete", { id: p.id }, "商品已删除。");
                    }}
                  >
                    删除
                  </Button>
                </div>
              </div>
            ))}
          </>
        ) : null}

        {tab === "orders" && data ? (
          <>
            {data.orders.length === 0 ? <p>还没有订单。</p> : null}
            {data.orders.map((o) => {
              const s = ship[o.id] ?? { company: "", no: "", content: "" };
              return (
                <div key={o.id} className="shop-admin-row">
                  <div className="grow">
                    <strong>{o.productName}</strong> × {o.quantity} · {yuan(o.amountFen)} ·{" "}
                    {ORDER_STATUS_LABEL[o.status] ?? o.status}
                    <div className="shop-admin-muted">
                      {o.id} · {new Date(o.createdAt).toLocaleString("zh-CN")} ·{" "}
                      {o.buyerName} {o.buyerEmail}
                      {o.address
                        ? `\n收货：${o.address.name} ${o.address.phone} ${o.address.region} ${o.address.address}`
                        : ""}
                      {o.buyerNote ? `\n备注：${o.buyerNote}` : ""}
                      {o.trackingNo ? `\n快递：${o.trackingCompany ?? ""} ${o.trackingNo}` : ""}
                      {o.deliveryContent ? `\n已发内容：${o.deliveryContent}` : ""}
                    </div>
                    {o.status === "paid" ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                        {o.productType === "physical" ? (
                          <>
                            <input
                              placeholder="快递公司"
                              value={s.company}
                              onChange={(e) => setShip({ ...ship, [o.id]: { ...s, company: e.target.value } })}
                            />
                            <input
                              placeholder="快递单号"
                              value={s.no}
                              onChange={(e) => setShip({ ...ship, [o.id]: { ...s, no: e.target.value } })}
                            />
                          </>
                        ) : (
                          <input
                            placeholder="发货内容（卡密/链接）"
                            value={s.content}
                            onChange={(e) => setShip({ ...ship, [o.id]: { ...s, content: e.target.value } })}
                            style={{ flex: "1 1 240px" }}
                          />
                        )}
                      </div>
                    ) : null}
                  </div>
                  <div className="shop-admin-actions">
                    {o.status === "paid" ? (
                      <Button
                        onClick={() =>
                          void run(
                            "admin/order",
                            {
                              orderId: o.id,
                              op: "ship",
                              trackingCompany: s.company,
                              trackingNo: s.no,
                              deliveryContent: s.content,
                            },
                            "已发货。",
                          )
                        }
                      >
                        发货
                      </Button>
                    ) : null}
                    {o.status === "shipped" || o.status === "delivered" ? (
                      <Button variant="plain" onClick={() => void run("admin/order", { orderId: o.id, op: "complete" }, "订单已完成。")}>
                        完成
                      </Button>
                    ) : null}
                    {o.status === "pending" || o.status === "paid" ? (
                      <Button variant="plain" onClick={() => void run("admin/order", { orderId: o.id, op: "close" }, "订单已关闭。")}>
                        关闭
                      </Button>
                    ) : null}
                    {o.status !== "refunded" && o.status !== "pending" ? (
                      <Button
                        variant="plain"
                        onClick={() => {
                          if (window.confirm("只标记为已退款，实际退款要在 Waffo 后台操作。继续？"))
                            void run("admin/order", { orderId: o.id, op: "refund" }, "已标记退款（记得去 Waffo 后台真退）。");
                        }}
                      >
                        标记退款
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </>
        ) : null}

        {tab === "coupons" && data ? (
          <>
            <form
              className="shop-admin-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run("admin/coupon", couponForm, "优惠券已保存。").then(
                  (done) =>
                    done &&
                    setCouponForm({ id: 0, code: "", type: "percent", value: "", minAmountYuan: "", maxUses: "" }),
                );
              }}
            >
              <label>
                券码 *
                <input required value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })} />
              </label>
              <label>
                类型
                <select value={couponForm.type} onChange={(e) => setCouponForm({ ...couponForm, type: e.target.value })}>
                  <option value="percent">百分比（填 10 = 九折）</option>
                  <option value="fixed">固定金额（元）</option>
                </select>
              </label>
              <label>
                面值 *
                <input required value={couponForm.value} onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value })} />
              </label>
              <label>
                满多少可用（元）
                <input value={couponForm.minAmountYuan} onChange={(e) => setCouponForm({ ...couponForm, minAmountYuan: e.target.value })} />
              </label>
              <label>
                最多用几次（空 = 不限）
                <input value={couponForm.maxUses} onChange={(e) => setCouponForm({ ...couponForm, maxUses: e.target.value })} />
              </label>
              <div className="shop-admin-actions">
                <Button type="submit">{couponForm.id ? "保存" : "添加优惠券"}</Button>
              </div>
            </form>
            {data.coupons.map((c) => (
              <div key={c.id} className="shop-admin-row">
                <div className="grow">
                  <strong>{c.code}</strong> ·{" "}
                  {c.type === "percent" ? `减 ${c.value}%` : `减 ${yuan(c.value)}`}
                  {c.minAmountFen ? ` · 满 ${yuan(c.minAmountFen)}` : ""} · 已用{" "}
                  {c.usedCount}
                  {c.maxUses ? `/${c.maxUses}` : ""}
                </div>
                <Button
                  variant="plain"
                  onClick={() => void run("admin/coupon/delete", { id: c.id }, "优惠券已删除。")}
                >
                  删除
                </Button>
              </div>
            ))}
          </>
        ) : null}

        {tab === "categories" && data ? (
          <>
            <form
              className="shop-admin-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run("admin/category", catForm, "分类已保存。").then(
                  (done) => done && setCatForm({ id: 0, name: "", slug: "", sort: "0" }),
                );
              }}
            >
              <label>
                分类名 *
                <input required value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} />
              </label>
              <label>
                slug（空 = 自动）
                <input value={catForm.slug} onChange={(e) => setCatForm({ ...catForm, slug: e.target.value })} />
              </label>
              <label>
                排序
                <input value={catForm.sort} onChange={(e) => setCatForm({ ...catForm, sort: e.target.value })} />
              </label>
              <div className="shop-admin-actions">
                <Button type="submit">{catForm.id ? "保存" : "添加分类"}</Button>
              </div>
            </form>
            {data.categories.map((c) => (
              <div key={c.id} className="shop-admin-row">
                <div className="grow">
                  <strong>{c.name}</strong>{" "}
                  <span className="shop-admin-muted">/{c.slug}</span>
                </div>
                <div className="shop-admin-actions">
                  <Button
                    variant="plain"
                    onClick={() => setCatForm({ id: c.id, name: c.name, slug: c.slug, sort: String(c.sort) })}
                  >
                    编辑
                  </Button>
                  <Button
                    variant="plain"
                    onClick={() => void run("admin/category/delete", { id: c.id }, "分类已删除。")}
                  >
                    删除
                  </Button>
                </div>
              </div>
            ))}
          </>
        ) : null}
      </div>
    </AdminPage>
  );
}
