"use client";

import { useActionState, useState } from "react";
import { createProductAction, type FormState } from "@/app/(app)/produtos/actions";
import { ProductImageUploader } from "@/components/admin/store/ProductImageUploader";
import {
  PRODUCT_SOURCES,
  PRODUCT_TYPES,
  REVENUE_DOMAINS,
  REVENUE_DOMAIN_LABEL,
  SOURCE_LABEL,
  TYPE_LABEL,
  type ProductSource,
  type ProductType,
  type RevenueDomain,
} from "@/lib/products/types";
import type { StoreFulfillmentMode } from "@/lib/store/types";

export function ProductForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createProductAction, null);
  const [fulfillmentMode, setFulfillmentMode] = useState<StoreFulfillmentMode>("external_affiliate");
  const [source, setSource] = useState<ProductSource>("shopee");
  const [revenueDomain, setRevenueDomain] = useState<RevenueDomain>("affiliate");
  const [productType, setProductType] = useState<ProductType>("physical");
  const [category, setCategory] = useState("Achados da Shopee");
  const [subcategory, setSubcategory] = useState("");
  const [affiliateUrl, setAffiliateUrl] = useState("");
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [publishInStore, setPublishInStore] = useState(true);

  const requiresAffiliateUrl =
    fulfillmentMode === "external_affiliate" || source === "shopee" || revenueDomain === "affiliate";

  const handleVitrineChange = (nextMode: StoreFulfillmentMode) => {
    setFulfillmentMode(nextMode);
    if (nextMode === "external_affiliate") {
      setRevenueDomain("affiliate");
      if (source === "smkon_store" || source === "manual") setSource("shopee");
      if (!category.trim() || ["Produtos Físicos", "Infoprodutos", "Geral"].includes(category.trim())) {
        setCategory("Achados da Shopee");
      }
    } else if (nextMode === "internal_digital") {
      setRevenueDomain("owned_sales");
      setSource("smkon_store");
      setProductType("digital");
      if (!category.trim() || ["Achados da Shopee", "Produtos Físicos", "Geral"].includes(category.trim())) {
        setCategory("Infoprodutos");
      }
    } else {
      setRevenueDomain("owned_sales");
      setSource("smkon_store");
      setProductType("physical");
      if (!category.trim() || ["Achados da Shopee", "Infoprodutos", "Geral"].includes(category.trim())) {
        setCategory("Produtos Físicos");
      }
    }
  };

  return (
    <form action={action} className="form-grid">
      <input type="hidden" name="image_urls_json" value={JSON.stringify(imageUrls)} />

      <label className="field field-wide">
        <span>Nome do produto *</span>
        <input name="name" required maxLength={200} placeholder="Ex.: Teclado Mecânico Compacto ou Curso de Copywriting" />
      </label>

      <label className="field field-wide">
        <span>Vitrine / Seção da loja *</span>
        <select
          name="fulfillment_mode"
          value={fulfillmentMode}
          onChange={(e) => handleVitrineChange(e.target.value as StoreFulfillmentMode)}
        >
          <option value="external_affiliate">Achados da Shopee / Afiliado (redireciona para o link externo)</option>
          <option value="internal_digital">Infoprodutos (entrega digital própria)</option>
          <option value="internal_physical">Produtos Físicos (venda e frete próprios)</option>
        </select>
        <small>Define onde o item aparece na vitrine e separa redirecionamento de afiliado do checkout próprio.</small>
      </label>

      <label className="field">
        <span>Fonte / Plataforma *</span>
        <select
          name="source"
          value={source}
          onChange={(e) => {
            const next = e.target.value as ProductSource;
            setSource(next);
            if (next === "shopee") {
              handleVitrineChange("external_affiliate");
              setSource("shopee");
            }
          }}
        >
          {PRODUCT_SOURCES.map((value) => (
            <option key={value} value={value}>
              {SOURCE_LABEL[value]}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Tipo de produto</span>
        <select name="type" value={productType} onChange={(e) => setProductType(e.target.value as ProductType)}>
          {PRODUCT_TYPES.map((value) => (
            <option key={value} value={value}>
              {TYPE_LABEL[value]}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Domínio de receita</span>
        <select
          name="revenue_domain"
          value={revenueDomain}
          onChange={(e) => {
            const next = e.target.value as RevenueDomain;
            setRevenueDomain(next);
            if (next === "affiliate") {
              handleVitrineChange("external_affiliate");
            } else if (next === "owned_sales" && fulfillmentMode === "external_affiliate") {
              handleVitrineChange(productType === "digital" || productType === "info" ? "internal_digital" : "internal_physical");
            }
          }}
        >
          {REVENUE_DOMAINS.map((value) => (
            <option key={value} value={value}>
              {REVENUE_DOMAIN_LABEL[value]}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Categoria</span>
        <input
          name="category"
          list="panel-product-categories"
          maxLength={80}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Achados da Shopee, Infoprodutos, Produtos Físicos…"
        />
        <datalist id="panel-product-categories">
          <option value="Achados da Shopee" />
          <option value="Infoprodutos" />
          <option value="Produtos Físicos" />
        </datalist>
      </label>

      <label className="field">
        <span>Subcategoria (opcional)</span>
        <input
          name="subcategory"
          maxLength={80}
          value={subcategory}
          onChange={(e) => setSubcategory(e.target.value)}
          placeholder="Ex.: Eletrônicos, Setup, Planilhas…"
        />
      </label>

      <label className="field field-wide">
        <span>{requiresAffiliateUrl ? "Link de afiliado (https://) *" : "Link de afiliado (opcional)"}</span>
        <input
          name="affiliate_url"
          type="url"
          inputMode="url"
          required={requiresAffiliateUrl}
          value={affiliateUrl}
          onChange={(e) => setAffiliateUrl(e.target.value)}
          placeholder="https://s.shopee.com.br/... ou https://..."
          maxLength={2048}
        />
        {requiresAffiliateUrl ? (
          <small>Obrigatório para Achados da Shopee / Afiliados. O botão na loja levará direto para este link.</small>
        ) : null}
      </label>

      <label className="field">
        <span>Preço (R$)</span>
        <input name="price" inputMode="decimal" placeholder="197,00" />
        <small>Referência na vitrine. O score só usa preço verificado em evidência.</small>
      </label>

      <label className="field">
        <span>Comissão informada % (opcional)</span>
        <input name="commission_percent" inputMode="decimal" placeholder="40" />
        <small>Referência. O score só usa comissão verificada.</small>
      </label>

      <div className="field field-wide">
        <span>Fotos do produto (Galeria, Ctrl+V ou arrastar e soltar)</span>
        <ProductImageUploader
          urls={imageUrls}
          onChange={setImageUrls}
          disabled={pending}
          enableGlobalPaste
          onUploadingChange={setUploadingImages}
        />
      </div>

      <div className="field field-wide">
        <label className="store-admin-check">
          <input
            type="checkbox"
            name="is_published_in_store"
            value="1"
            checked={publishInStore}
            onChange={(e) => setPublishInStore(e.target.checked)}
          />
          <span>Publicar imediatamente na vitrine da loja (requer preço preenchido)</span>
        </label>
      </div>

      {state?.error ? (
        <p className="feedback feedback-error field-wide" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="form-actions">
        <button
          type="submit"
          className="button button-primary"
          disabled={pending || uploadingImages}
          aria-busy={pending || uploadingImages}
        >
          {uploadingImages ? "Enviando fotos…" : pending ? "Salvando…" : "Cadastrar produto"}
        </button>
        <span className="muted">O produto nasce sem score até ter evidências verificadas.</span>
      </div>
    </form>
  );
}
