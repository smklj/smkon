import type { PaymentTerms } from "../commerce/pricing";
import type { ProductReview, ReviewSummary } from "../commerce/reviews";
import type { ProductVariant } from "../commerce/variants";
import type { VariantSummary } from "../commerce/product-card";

export type StoreFulfillmentMode = "internal_physical" | "internal_digital" | "external_affiliate";

export type StoreDigitalDeliveryType =
  | "file"
  | "link"
  | "license_key"
  | "course_access"
  | "file_download"
  | "external_access"
  | "instructions_only";

export type StoreProduct = {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  sku: string | null;
  short_description: string | null;
  description: string | null;
  category: string;
  subcategory: string | null;
  price_cents: number;
  compare_at_price_cents: number | null;
  currency: string;
  image_urls: string[];
  fulfillment_mode: StoreFulfillmentMode;
  is_published_in_store: boolean;
  is_featured: boolean;
  is_bestseller: boolean;
  is_new_arrival: boolean;
  stock_quantity: number;
  track_inventory: boolean;
  weight_grams: number | null;
  height_cm: number | null;
  width_cm: number | null;
  length_cm: number | null;
  affiliate_url: string | null;
  source: string;
  type?: string | null;
  revenue_domain?: string | null;
  digital_delivery_type: StoreDigitalDeliveryType | null;
  digital_benefits: string[];
  digital_instructions: string | null;
  brand?: string | null;
  gtin_ean?: string | null;
  ncm?: string | null;
  cost_cents?: number | null;
  video_url?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  score: number | null;
  updated_at: string;
  /** Eixos de variação ("Cor", "Tamanho"). Vazio = produto sem variação (L1b). */
  variant_option_names: string[];
  /** Variações ativas; carregadas só na PDP (listagem traz apenas os eixos). */
  variants?: ProductVariant[];
  /** Resumo das variações para o card da listagem (L2); ausente fora da listagem. */
  variant_summary?: VariantSummary | null;
  /** Resumo de avaliações aprovadas (para exibir estrelas nos cards). */
  review_summary?: ReviewSummary | null;
};

/** Avaliações aprovadas de um produto (L1b). `summary` null = nenhuma avaliação aprovada. */
export type StoreProductReviews = {
  summary: ReviewSummary | null;
  reviews: ProductReview[];
};

export type StoreBanner = {
  id: string;
  title: string;
  subtitle?: string;
  badge_text?: string;
  cta_text: string;
  cta_href: string;
  image_url: string;
  mobile_image_url?: string;
  active: boolean;
};

export type StoreCategoryNav = {
  id: string;
  name: string;
  slug: string;
  icon?: string;
  badge?: string;
  description?: string;
};

export type StoreSocialLinks = {
  instagram?: string;
  tiktok?: string;
  youtube?: string;
  whatsapp?: string;
  shopee?: string;
};

export type StoreSettings = {
  id: string;
  organization_id: string;
  store_name: string;
  store_tagline: string;
  logo_url: string | null;
  hero_banners: StoreBanner[];
  announcement_bar: {
    enabled: boolean;
    text: string;
    link?: string;
  };
  categories_nav: StoreCategoryNav[];
  primary_color: string;
  accent_color: string;
  support_email: string | null;
  support_whatsapp: string | null;
  social_links: StoreSocialLinks;
  shipping_origin_cep: string;
  free_shipping_min_cents: number | null;
  is_store_active: boolean;
  updated_at: string;
  /** Dados legais (Decreto 7.962/2013) exibidos no rodapé quando configurados. */
  legal_business_name?: string | null;
  legal_document?: string | null;
  legal_address?: string | null;
  support_hours_label?: string | null;
  /** E-mail operacional para alertas de novas vendas e conflitos. */
  store_alert_email?: string | null;
  /** IDs de pixels de marketing (só carregam com consentimento LGPD de marketing). */
  meta_pixel_id?: string | null;
  ga4_measurement_id?: string | null;
  google_ads_id?: string | null;
  tiktok_pixel_id?: string | null;
  /** Pix e parcelamento: só o que a loja configurou (src/lib/commerce/pricing.ts). */
  payment_terms: PaymentTerms;
};

export type CartItem = {
  productId: string;
  /** Variação escolhida (L1b); ausente em produto sem variação e em carrinhos antigos. */
  variantId?: string | null;
  /** "Cor: Preto · Tamanho: G". */
  variantLabel?: string | null;
  name: string;
  slug: string;
  priceCents: number;
  compareAtPriceCents: number | null;
  imageUrl: string;
  quantity: number;
  fulfillmentMode: StoreFulfillmentMode;
  digitalDeliveryType?: StoreDigitalDeliveryType | null;
  maxStock: number;
  trackInventory: boolean;
  weightGrams?: number | null;
  dimensions?: {
    height: number;
    width: number;
    length: number;
  };
};

export type ShippingQuote = {
  serviceId: string;
  serviceName: string;
  carrierName: string;
  priceCents: number;
  deliveryDays: number;
  description?: string;
  /** true quando o valor vem da tabela da loja, não de cotação da transportadora. */
  isEstimate?: boolean;
};

export type ShippingOption = ShippingQuote;

export type StoreCouponInfo = {
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  discountAmountCents: number;
  description?: string;
  /** Mínimo do pedido para o cupom valer (L3: a sacola avisa quanto falta). */
  minOrderCents?: number;
};

export type StoreOrderAddress = {
  recipientName: string;
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  postalCode: string;
};

export type StoreOrderCustomer = {
  name: string;
  email: string;
  document: string;
  phone: string;
};

export type StoreOrderSummary = {
  itemsSubtotalCents: number;
  shippingAmountCents: number;
  discountAmountCents: number;
  totalAmountCents: number;
};

export type StorePaymentMethod = "pix" | "credit_card" | "boleto" | "checkout_pro";

export type StorePaymentStatus = "pending" | "processing" | "approved" | "rejected" | "refunded" | "cancelled";

export type StoreOrderStatus =
  | "pending_payment"
  | "awaiting_payment"
  | "paid"
  | "payment_confirmed"
  | "preparing"
  | "shipped"
  | "delivered"
  | "completed"
  | "cancelled"
  | "refunded";

export type CreateStoreOrderDraft = {
  items: Array<{ productId: string; variantId?: string | null; quantity: number }>;
  customer: StoreOrderCustomer;
  shippingAddress?: StoreOrderAddress;
  shippingOption?: {
    serviceId: string;
    serviceName: string;
    carrierName: string;
    priceCents: number;
    deliveryDays: number;
  };
  couponCode?: string;
  paymentMethod: StorePaymentMethod;
  notes?: string;
};

export type StoreOrderItemView = {
  id: string;
  product_id: string;
  product_name: string;
  product_slug: string;
  sku: string | null;
  image_url: string | null;
  fulfillment_mode: StoreFulfillmentMode;
  quantity: number;
  unit_price_cents: number;
  subtotal_cents: number;
  variant_label: string | null;
  /** Já existe avaliação enviada para este item (L1b). */
  reviewed: boolean;
};

/** Entrega digital vista pelo comprador (L4). O token nunca sai do servidor: o botão usa a rota do pedido. */
export type StoreDigitalDeliveryView = {
  id: string;
  product_id: string;
  product_name: string;
  /** /api/store/orders/<código>/downloads/<id> (vale com o cookie de acesso do pedido). */
  download_url: string;
  download_count: number;
  max_downloads: number;
  /** Validade efetiva (gravada, ou criação + prazo padrão). */
  expires_at: string;
  state: "available" | "expired" | "limit_reached" | "revoked";
};

export type StoreShipmentEventView = {
  id: string;
  status: string;
  description: string;
  location: string | null;
  occurred_at: string;
};

export type StoreOrderView = {
  id: string;
  order_code: string;
  status: StoreOrderStatus;
  payment_provider?: string;
  payment_method: StorePaymentMethod;
  payment_status: StorePaymentStatus;
  payment_checkout_url?: string | null;
  boleto_url?: string | null;
  has_physical_items?: boolean;
  has_digital_items?: boolean;
  shipping_status?: string;
  items_subtotal_cents: number;
  shipping_amount_cents: number;
  discount_amount_cents: number;
  total_amount_cents: number;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  shipping_address: StoreOrderAddress | null;
  shipping_carrier_name: string | null;
  shipping_service_name: string | null;
  shipping_estimated_days: number | null;
  tracking_code: string | null;
  tracking_url: string | null;
  invoice_number?: string | null;
  invoice_key?: string | null;
  invoice_url?: string | null;
  pix_discount_cents?: number;
  notes?: string | null;
  paid_at: string | null;
  created_at: string;
  items: StoreOrderItemView[];
  digital_deliveries?: StoreDigitalDeliveryView[];
  shipment_events?: StoreShipmentEventView[];
  pix_payment?: {
    qr_code: string;
    qr_code_base64?: string;
    ticket_url?: string;
    expires_at?: string;
  };
};
