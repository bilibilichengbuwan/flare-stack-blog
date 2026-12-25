import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  AdminFormRow,
  AdminFormSection,
  AdminPage,
} from "@/components/admin/admin-page";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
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
  address: {
    name: string;
    phone: string;
    region: string;
    address: string;
  } | null;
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

const STATUS_LABEL: Record<string, string> = {
  active: "在售",
  draft: "草稿",
  inactive: "下架",
};

export function ShopAdminPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<
    "products" | "orders" | "coupons" | "categories"
  >("products");
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [form, setForm] = useState({ ...EMPTY_PRODUCT });
  const [cards, setCards] = useState("");
  const [cardProductId, setCardProductId] = useState("");
  const [catForm, setCatForm] = useState({
    id: 0,
    name: "",
    slug: "",
    sort: "0",
  });
  const [couponForm, setCouponForm] = useState({
    id: 0,
    code: "",
    type: "percent",
    value: "",
    minAmountYuan: "",
    maxUses: "",
  });
  const [ship, setShip] = useState<
    Record<string, { company: string; no: string; content: string }>
  >({});
  const formRef = useRef<HTMLFormElement>(null);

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

  const editProduct = (p: Product) => {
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
        p.originalPriceFen !== null
          ? (p.originalPriceFen / 100).toFixed(2)
          : "",
      type: p.type,
      deliveryType: p.deliveryType,
      fixedContent: p.fixedContent ?? "",
      stock: p.stock === null ? "" : String(p.stock),
      shippingFeeYuan: p.shippingFeeFen
        ? (p.shippingFeeFen / 100).toFixed(2)
        : "",
      minBuy: String(p.minBuy),
      maxBuy: String(p.maxBuy),
      purchaseNote: p.purchaseNote ?? "",
      status: p.status,
      sort: String(p.sort),
    });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <AdminPage
      body="form"
      title="商店"
      description="商品、卡密、优惠券和订单都在这里管，前台在 /shop。"
      tabs={
        <Tabs
          aria-label="商店管理"
          value={tab}
          onValueChange={setTab}
          items={[
            {
              value: "products",
              label: "商品",
              count: data?.stats.productCount,
            },
            {
              value: "orders",
              label: "订单",
              count: data?.stats.pendingShip
                ? data.stats.pendingShip
                : undefined,
            },
            { value: "coupons", label: "优惠券" },
            { value: "categories", label: "分类" },
          ]}
        />
      }
      tools={
        <a
          className="shop-admin-front-link"
          href="/shop"
          target="_blank"
          rel="noreferrer"
        >
          打开前台商店
        </a>
      }
    >
      <div className="shop-admin">
        {data ? (
          <p className="shop-admin-stats">
            在售{" "}
            <b>
              {data.stats.activeCount}/{data.stats.productCount}
            </b>
            <span aria-hidden="true">·</span>
            已付款 <b>{data.stats.paidCount}</b> 单
            <span aria-hidden="true">·</span>
            累计收款 <b>{yuan(data.stats.revenueFen)}</b>
            <span aria-hidden="true">·</span>
            待发货 <b>{data.stats.pendingShip}</b>
          </p>
        ) : null}
        {error ? (
          <p className="shop-admin-notice" data-tone="error" role="alert">
            {error}
          </p>
        ) : null}
        {ok ? (
          <p className="shop-admin-notice" data-tone="ok" role="status">
            {ok}
          </p>
        ) : null}
        {query.isLoading ? <p className="shop-admin-muted">加载中…</p> : null}

        {tab === "products" && data ? (
          <>
            <form
              ref={formRef}
              className="shop-admin-product-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(
                  "admin/product",
                  form,
                  form.id ? "商品已保存。" : "商品已添加。",
                ).then((done) => done && setForm({ ...EMPTY_PRODUCT }));
              }}
            >
              <AdminFormSection
                title={form.id ? `编辑商品` : "添加商品"}
                description={
                  form.id
                    ? `正在编辑「${form.name || "未命名"}」，保存后前台立即生效。`
                    : "填好基本信息和价格就能上架，其余都可以之后再改。"
                }
              >
                <AdminFormRow label="商品名" htmlFor="shop-name">
                  <Input
                    id="shop-name"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="副标题"
                  description="列表和详情页标题下面的一句话，可空。"
                  htmlFor="shop-subtitle"
                >
                  <Input
                    id="shop-subtitle"
                    value={form.subtitle}
                    onChange={(e) =>
                      setForm({ ...form, subtitle: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow label="分类" htmlFor="shop-category">
                  <Select
                    id="shop-category"
                    value={form.categoryId}
                    onChange={(categoryId) => setForm({ ...form, categoryId })}
                    options={[
                      { value: "", label: "不分类" },
                      ...data.categories.map((c) => ({
                        value: String(c.id),
                        label: c.name,
                      })),
                    ]}
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="封面图"
                  description="图片 URL，可空；空着前台用默认占位。"
                  htmlFor="shop-cover"
                >
                  <div className="shop-admin-cover">
                    <Input
                      id="shop-cover"
                      value={form.cover}
                      onChange={(e) =>
                        setForm({ ...form, cover: e.target.value })
                      }
                      placeholder="https://… 或 /shop/xxx.webp"
                    />
                    {form.cover ? (
                      <img src={form.cover} alt="封面预览" loading="lazy" />
                    ) : null}
                  </div>
                </AdminFormRow>
                <AdminFormRow
                  label="slug"
                  description="详情页地址 /shop/<slug>，空着按商品名生成。"
                  htmlFor="shop-slug"
                >
                  <Input
                    id="shop-slug"
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="商品详情"
                  description="支持简单 HTML。"
                  htmlFor="shop-description"
                >
                  <Textarea
                    id="shop-description"
                    rows={5}
                    value={form.description}
                    onChange={(e) =>
                      setForm({ ...form, description: e.target.value })
                    }
                  />
                </AdminFormRow>
              </AdminFormSection>

              <AdminFormSection title="定价与库存">
                <AdminFormRow label="价格（元）" htmlFor="shop-price">
                  <Input
                    id="shop-price"
                    required
                    inputMode="decimal"
                    value={form.priceYuan}
                    onChange={(e) =>
                      setForm({ ...form, priceYuan: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="原价（元）"
                  description="可空；填了前台会划线展示。"
                  htmlFor="shop-original-price"
                >
                  <Input
                    id="shop-original-price"
                    inputMode="decimal"
                    value={form.originalPriceYuan}
                    onChange={(e) =>
                      setForm({ ...form, originalPriceYuan: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="库存"
                  description="空着不限；卡密商品的库存看卡密池剩余。"
                  htmlFor="shop-stock"
                >
                  <Input
                    id="shop-stock"
                    inputMode="numeric"
                    value={form.stock}
                    onChange={(e) =>
                      setForm({ ...form, stock: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow label="单次购买数量" description="最少 / 最多。">
                  <div className="shop-admin-pair">
                    <Input
                      aria-label="单次最少"
                      inputMode="numeric"
                      value={form.minBuy}
                      onChange={(e) =>
                        setForm({ ...form, minBuy: e.target.value })
                      }
                    />
                    <span aria-hidden="true">–</span>
                    <Input
                      aria-label="单次最多"
                      inputMode="numeric"
                      value={form.maxBuy}
                      onChange={(e) =>
                        setForm({ ...form, maxBuy: e.target.value })
                      }
                    />
                  </div>
                </AdminFormRow>
              </AdminFormSection>

              <AdminFormSection title="发货方式">
                <AdminFormRow label="类型" htmlFor="shop-type">
                  <Select
                    id="shop-type"
                    value={form.type}
                    onChange={(type) => setForm({ ...form, type })}
                    options={[
                      { value: "virtual", label: "虚拟商品" },
                      { value: "physical", label: "实物商品" },
                    ]}
                  />
                </AdminFormRow>
                {form.type === "virtual" ? (
                  <AdminFormRow label="发货方式" htmlFor="shop-delivery">
                    <Select
                      id="shop-delivery"
                      value={form.deliveryType}
                      onChange={(deliveryType) =>
                        setForm({ ...form, deliveryType })
                      }
                      options={[
                        { value: "fixed", label: "固定内容自动发货" },
                        { value: "card", label: "卡密池自动发货" },
                        { value: "manual", label: "人工发货" },
                      ]}
                    />
                  </AdminFormRow>
                ) : (
                  <AdminFormRow
                    label="运费（元）"
                    description="0 或空着就是包邮。"
                    htmlFor="shop-shipping-fee"
                  >
                    <Input
                      id="shop-shipping-fee"
                      inputMode="decimal"
                      value={form.shippingFeeYuan}
                      onChange={(e) =>
                        setForm({ ...form, shippingFeeYuan: e.target.value })
                      }
                    />
                  </AdminFormRow>
                )}
                {form.type === "virtual" && form.deliveryType === "fixed" ? (
                  <AdminFormRow
                    label="发货内容"
                    description="付款后显示给买家：下载链接、提取码等。"
                    htmlFor="shop-fixed-content"
                  >
                    <Textarea
                      id="shop-fixed-content"
                      rows={4}
                      value={form.fixedContent}
                      onChange={(e) =>
                        setForm({ ...form, fixedContent: e.target.value })
                      }
                    />
                  </AdminFormRow>
                ) : null}
                {form.type === "virtual" && form.deliveryType === "card" ? (
                  <AdminFormRow label="卡密池">
                    <p className="shop-admin-muted">
                      先保存商品，再到下方「卡密池」导入卡密；每卖出一件自动发一个。
                    </p>
                  </AdminFormRow>
                ) : null}
                {form.type === "virtual" && form.deliveryType === "manual" ? (
                  <AdminFormRow label="人工发货">
                    <p className="shop-admin-muted">
                      付款后订单停在待发货，你在「订单」里填内容发货。
                    </p>
                  </AdminFormRow>
                ) : null}
              </AdminFormSection>

              <AdminFormSection title="其他">
                <AdminFormRow label="状态" htmlFor="shop-status">
                  <Select
                    id="shop-status"
                    value={form.status}
                    onChange={(status) => setForm({ ...form, status })}
                    options={[
                      { value: "active", label: "上架" },
                      { value: "draft", label: "草稿" },
                      { value: "inactive", label: "下架" },
                    ]}
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="排序"
                  description="数字小的排在前台前面。"
                  htmlFor="shop-sort"
                >
                  <Input
                    id="shop-sort"
                    inputMode="numeric"
                    value={form.sort}
                    onChange={(e) => setForm({ ...form, sort: e.target.value })}
                  />
                </AdminFormRow>
                <AdminFormRow label="购买说明" htmlFor="shop-purchase-note">
                  <Textarea
                    id="shop-purchase-note"
                    rows={2}
                    value={form.purchaseNote}
                    onChange={(e) =>
                      setForm({ ...form, purchaseNote: e.target.value })
                    }
                  />
                </AdminFormRow>
              </AdminFormSection>

              <div className="shop-admin-savebar">
                <Button type="submit" variant="ink">
                  {form.id ? "保存商品" : "添加商品"}
                </Button>
                {form.id ? (
                  <Button
                    type="button"
                    variant="quiet"
                    onClick={() => setForm({ ...EMPTY_PRODUCT })}
                  >
                    取消编辑
                  </Button>
                ) : null}
                {form.id ? (
                  <span className="shop-admin-muted">
                    编辑中：{form.name || "未命名"}
                  </span>
                ) : null}
              </div>
            </form>

            <AdminFormSection
              title="卡密池"
              description="给卡密商品批量导入，一行一个；导入后按顺序自动发货。"
            >
              <AdminFormRow label="导入到商品" htmlFor="shop-card-product">
                <Select
                  id="shop-card-product"
                  value={cardProductId}
                  onChange={setCardProductId}
                  options={[
                    { value: "", label: "选卡密商品" },
                    ...data.products
                      .filter((p) => p.deliveryType === "card")
                      .map((p) => ({
                        value: String(p.id),
                        label: `${p.name}（剩余 ${p.cardUnused ?? 0}）`,
                      })),
                  ]}
                />
              </AdminFormRow>
              <AdminFormRow
                label="卡密"
                description="一行一个，空行会忽略。"
                htmlFor="shop-cards"
              >
                <Textarea
                  id="shop-cards"
                  rows={4}
                  value={cards}
                  onChange={(e) => setCards(e.target.value)}
                />
              </AdminFormRow>
              <AdminFormRow label="">
                <div className="shop-admin-actions">
                  <Button
                    variant="ink"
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
                    variant="quiet"
                    tone="danger"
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
              </AdminFormRow>
            </AdminFormSection>

            <AdminFormSection
              title="已有商品"
              description={`共 ${data.products.length} 件。`}
            >
              {data.products.length === 0 ? (
                <p className="shop-admin-empty">
                  还没有商品，在上面添加第一件。
                </p>
              ) : (
                <ul className="shop-admin-list">
                  {data.products.map((p) => (
                    <li key={p.id} className="shop-admin-row">
                      {p.cover ? (
                        <img
                          className="shop-admin-thumb"
                          src={p.cover}
                          alt=""
                          loading="lazy"
                        />
                      ) : (
                        <span
                          className="shop-admin-thumb"
                          data-empty
                          aria-hidden="true"
                        />
                      )}
                      <div className="shop-admin-row-main">
                        <p className="shop-admin-row-title">
                          <strong>{p.name}</strong>
                          <span>{yuan(p.priceFen)}</span>
                          <span data-status={p.status}>
                            {STATUS_LABEL[p.status] ?? p.status}
                          </span>
                        </p>
                        <p className="shop-admin-muted">
                          {p.type === "physical" ? "实物" : "虚拟"} · /shop/
                          {p.slug} · 库存{" "}
                          {p.deliveryType === "card"
                            ? `卡密 ${p.cardUnused ?? 0}`
                            : p.stock === null
                              ? "不限"
                              : p.stock}{" "}
                          · 已售 {p.salesCount}
                        </p>
                      </div>
                      <div className="shop-admin-actions">
                        <Button
                          variant="quiet"
                          size="sm"
                          onClick={() => editProduct(p)}
                        >
                          编辑
                        </Button>
                        <Button
                          variant="quiet"
                          size="sm"
                          tone="danger"
                          onClick={() => {
                            if (
                              window.confirm(
                                `删除商品「${p.name}」？订单记录会保留。`,
                              )
                            )
                              void run(
                                "admin/product/delete",
                                { id: p.id },
                                "商品已删除。",
                              );
                          }}
                        >
                          删除
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </AdminFormSection>
          </>
        ) : null}

        {tab === "orders" && data ? (
          <AdminFormSection
            title="订单"
            description={
              data.stats.pendingShip
                ? `${data.stats.pendingShip} 单待发货，填好内容点发货即可。`
                : "没有待发货的订单。"
            }
          >
            {data.orders.length === 0 ? (
              <p className="shop-admin-empty">还没有订单。</p>
            ) : (
              <ul className="shop-admin-list">
                {data.orders.map((o) => {
                  const s = ship[o.id] ?? { company: "", no: "", content: "" };
                  return (
                    <li key={o.id} className="shop-admin-row" data-block>
                      <div className="shop-admin-row-main">
                        <p className="shop-admin-row-title">
                          <strong>{o.productName}</strong>
                          <span>
                            × {o.quantity} · {yuan(o.amountFen)}
                          </span>
                          <span>
                            {ORDER_STATUS_LABEL[o.status] ?? o.status}
                          </span>
                        </p>
                        <p className="shop-admin-muted shop-admin-pre">
                          {o.id} ·{" "}
                          {new Date(o.createdAt).toLocaleString("zh-CN")} ·{" "}
                          {o.buyerName} {o.buyerEmail}
                          {o.address
                            ? `\n收货：${o.address.name} ${o.address.phone} ${o.address.region} ${o.address.address}`
                            : ""}
                          {o.buyerNote ? `\n备注：${o.buyerNote}` : ""}
                          {o.trackingNo
                            ? `\n快递：${o.trackingCompany ?? ""} ${o.trackingNo}`
                            : ""}
                          {o.deliveryContent
                            ? `\n已发内容：${o.deliveryContent}`
                            : ""}
                        </p>
                        {o.status === "paid" ? (
                          <div className="shop-admin-ship">
                            {o.productType === "physical" ? (
                              <>
                                <Input
                                  aria-label="快递公司"
                                  placeholder="快递公司"
                                  value={s.company}
                                  onChange={(e) =>
                                    setShip({
                                      ...ship,
                                      [o.id]: { ...s, company: e.target.value },
                                    })
                                  }
                                />
                                <Input
                                  aria-label="快递单号"
                                  placeholder="快递单号"
                                  value={s.no}
                                  onChange={(e) =>
                                    setShip({
                                      ...ship,
                                      [o.id]: { ...s, no: e.target.value },
                                    })
                                  }
                                />
                              </>
                            ) : (
                              <Input
                                aria-label="发货内容"
                                placeholder="发货内容（卡密/链接）"
                                value={s.content}
                                onChange={(e) =>
                                  setShip({
                                    ...ship,
                                    [o.id]: { ...s, content: e.target.value },
                                  })
                                }
                              />
                            )}
                          </div>
                        ) : null}
                      </div>
                      <div className="shop-admin-actions">
                        {o.status === "paid" ? (
                          <Button
                            variant="ink"
                            size="sm"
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
                          <Button
                            variant="quiet"
                            size="sm"
                            onClick={() =>
                              void run(
                                "admin/order",
                                { orderId: o.id, op: "complete" },
                                "订单已完成。",
                              )
                            }
                          >
                            完成
                          </Button>
                        ) : null}
                        {o.status === "pending" || o.status === "paid" ? (
                          <Button
                            variant="quiet"
                            size="sm"
                            onClick={() =>
                              void run(
                                "admin/order",
                                { orderId: o.id, op: "close" },
                                "订单已关闭。",
                              )
                            }
                          >
                            关闭
                          </Button>
                        ) : null}
                        {o.status !== "refunded" && o.status !== "pending" ? (
                          <Button
                            variant="quiet"
                            size="sm"
                            tone="danger"
                            onClick={() => {
                              if (
                                window.confirm(
                                  "只标记为已退款，实际退款要在 Waffo 后台操作。继续？",
                                )
                              )
                                void run(
                                  "admin/order",
                                  { orderId: o.id, op: "refund" },
                                  "已标记退款（记得去 Waffo 后台真退）。",
                                );
                            }}
                          >
                            标记退款
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </AdminFormSection>
        ) : null}

        {tab === "coupons" && data ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run("admin/coupon", couponForm, "优惠券已保存。").then(
                  (done) =>
                    done &&
                    setCouponForm({
                      id: 0,
                      code: "",
                      type: "percent",
                      value: "",
                      minAmountYuan: "",
                      maxUses: "",
                    }),
                );
              }}
            >
              <AdminFormSection
                title={couponForm.id ? "编辑优惠券" : "添加优惠券"}
              >
                <AdminFormRow label="券码" htmlFor="shop-coupon-code">
                  <Input
                    id="shop-coupon-code"
                    required
                    value={couponForm.code}
                    onChange={(e) =>
                      setCouponForm({ ...couponForm, code: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow label="类型" htmlFor="shop-coupon-type">
                  <Select
                    id="shop-coupon-type"
                    value={couponForm.type}
                    onChange={(type) => setCouponForm({ ...couponForm, type })}
                    options={[
                      { value: "percent", label: "百分比（填 10 = 九折）" },
                      { value: "fixed", label: "固定金额（元）" },
                    ]}
                  />
                </AdminFormRow>
                <AdminFormRow label="面值" htmlFor="shop-coupon-value">
                  <Input
                    id="shop-coupon-value"
                    required
                    value={couponForm.value}
                    onChange={(e) =>
                      setCouponForm({ ...couponForm, value: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="满多少可用（元）"
                  htmlFor="shop-coupon-min"
                >
                  <Input
                    id="shop-coupon-min"
                    value={couponForm.minAmountYuan}
                    onChange={(e) =>
                      setCouponForm({
                        ...couponForm,
                        minAmountYuan: e.target.value,
                      })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="最多用几次"
                  description="空着不限。"
                  htmlFor="shop-coupon-max-uses"
                >
                  <Input
                    id="shop-coupon-max-uses"
                    value={couponForm.maxUses}
                    onChange={(e) =>
                      setCouponForm({ ...couponForm, maxUses: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow label="">
                  <Button type="submit" variant="ink">
                    {couponForm.id ? "保存" : "添加优惠券"}
                  </Button>
                </AdminFormRow>
              </AdminFormSection>
            </form>
            <AdminFormSection
              title="已有优惠券"
              description={`共 ${data.coupons.length} 张。`}
            >
              {data.coupons.length === 0 ? (
                <p className="shop-admin-empty">还没有优惠券。</p>
              ) : (
                <ul className="shop-admin-list">
                  {data.coupons.map((c) => (
                    <li key={c.id} className="shop-admin-row">
                      <div className="shop-admin-row-main">
                        <p className="shop-admin-row-title">
                          <strong>{c.code}</strong>
                          <span>
                            {c.type === "percent"
                              ? `减 ${c.value}%`
                              : `减 ${yuan(c.value)}`}
                            {c.minAmountFen
                              ? ` · 满 ${yuan(c.minAmountFen)}`
                              : ""}
                          </span>
                        </p>
                        <p className="shop-admin-muted">
                          已用 {c.usedCount}
                          {c.maxUses ? `/${c.maxUses}` : ""}
                        </p>
                      </div>
                      <div className="shop-admin-actions">
                        <Button
                          variant="quiet"
                          size="sm"
                          tone="danger"
                          onClick={() =>
                            void run(
                              "admin/coupon/delete",
                              { id: c.id },
                              "优惠券已删除。",
                            )
                          }
                        >
                          删除
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </AdminFormSection>
          </>
        ) : null}

        {tab === "categories" && data ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run("admin/category", catForm, "分类已保存。").then(
                  (done) =>
                    done &&
                    setCatForm({ id: 0, name: "", slug: "", sort: "0" }),
                );
              }}
            >
              <AdminFormSection title={catForm.id ? "编辑分类" : "添加分类"}>
                <AdminFormRow label="分类名" htmlFor="shop-cat-name">
                  <Input
                    id="shop-cat-name"
                    required
                    value={catForm.name}
                    onChange={(e) =>
                      setCatForm({ ...catForm, name: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow
                  label="slug"
                  description="空着自动生成。"
                  htmlFor="shop-cat-slug"
                >
                  <Input
                    id="shop-cat-slug"
                    value={catForm.slug}
                    onChange={(e) =>
                      setCatForm({ ...catForm, slug: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow label="排序" htmlFor="shop-cat-sort">
                  <Input
                    id="shop-cat-sort"
                    value={catForm.sort}
                    onChange={(e) =>
                      setCatForm({ ...catForm, sort: e.target.value })
                    }
                  />
                </AdminFormRow>
                <AdminFormRow label="">
                  <Button type="submit" variant="ink">
                    {catForm.id ? "保存" : "添加分类"}
                  </Button>
                </AdminFormRow>
              </AdminFormSection>
            </form>
            <AdminFormSection
              title="已有分类"
              description={`共 ${data.categories.length} 个。`}
            >
              {data.categories.length === 0 ? (
                <p className="shop-admin-empty">
                  还没有分类，商品可以不分类直接卖。
                </p>
              ) : (
                <ul className="shop-admin-list">
                  {data.categories.map((c) => (
                    <li key={c.id} className="shop-admin-row">
                      <div className="shop-admin-row-main">
                        <p className="shop-admin-row-title">
                          <strong>{c.name}</strong>
                          <span className="shop-admin-muted">/{c.slug}</span>
                        </p>
                      </div>
                      <div className="shop-admin-actions">
                        <Button
                          variant="quiet"
                          size="sm"
                          onClick={() =>
                            setCatForm({
                              id: c.id,
                              name: c.name,
                              slug: c.slug,
                              sort: String(c.sort),
                            })
                          }
                        >
                          编辑
                        </Button>
                        <Button
                          variant="quiet"
                          size="sm"
                          tone="danger"
                          onClick={() =>
                            void run(
                              "admin/category/delete",
                              { id: c.id },
                              "分类已删除。",
                            )
                          }
                        >
                          删除
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </AdminFormSection>
          </>
        ) : null}
      </div>
    </AdminPage>
  );
}
