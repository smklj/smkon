import Image from "next/image";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Prévia do catálogo PDV | SMKON",
  description: "Prévia visual dos produtos SMKON PDV para Windows.",
  robots: {
    index: false,
    follow: false,
  },
};

const PDV_VERSIONS = [
  {
    name: "PDV SMKON para Windows 10/11",
    compatibility: "Windows 10 e 11",
    image: "/products/pdv-smkon-win10-11.png",
    price: "R$ 59,90",
  },
  {
    name: "PDV SMKON para Windows 7/8",
    compatibility: "Windows 7 e 8",
    image: "/products/pdv-smkon-win7-8.png",
    price: "R$ 49,90",
  },
];

export default function PdvCatalogPreviewPage() {
  return (
    <section className="pdv-preview-page">
      <header className="pdv-preview-heading">
        <p className="pdv-preview-kicker">
          <span aria-hidden="true" />
          PRÉVIA DO CATÁLOGO
        </p>
        <h1>SMKON PDV para Windows</h1>
        <p className="pdv-preview-intro">
          Duas versões organizadas por compatibilidade, com valores abaixo de R$ 70.
          Os mockups são ilustrativos e a compra fica desativada nesta prévia.
        </p>
      </header>

      <section className="pdv-preview-grid" aria-label="Versões do SMKON PDV">
        {PDV_VERSIONS.map((product) => (
          <article className="pdv-preview-card" key={product.name}>
            <div className="pdv-preview-art">
              <Image
                src={product.image}
                alt={`Mockup ilustrativo do SMKON PDV para ${product.compatibility}`}
                fill
                sizes="(max-width: 720px) 100vw, (max-width: 1120px) 50vw, 540px"
                className="pdv-preview-image"
              />
              <span className="pdv-preview-art-label">Imagem ilustrativa</span>
            </div>

            <div className="pdv-preview-card-body">
              <p className="pdv-preview-category">SISTEMA DIGITAL · PDV</p>
              <h2>{product.name}</h2>
              <p className="pdv-preview-compatibility">
                Compatibilidade: <strong>{product.compatibility}</strong>
              </p>

              <div className="pdv-preview-price-row">
                <div>
                  <span className="pdv-preview-price-label">Preço sugerido</span>
                  <p className="pdv-preview-price">{product.price}</p>
                </div>
                <span className="pdv-preview-price-note">abaixo de R$ 70</span>
              </div>

              <span className="pdv-preview-cta" aria-disabled="true">
                Compra desativada nesta prévia
              </span>
              <p className="pdv-preview-delivery-note">
                O link oficial de download será conectado antes da publicação.
              </p>
            </div>
          </article>
        ))}
      </section>

      <aside className="pdv-preview-footnote">
        <span className="pdv-preview-footnote-mark" aria-hidden="true">i</span>
        <p>
          <strong>Prévia para revisão.</strong> Os preços e o visual estão preparados; as
          imagens não representam telas reais do software. A loja só libera a compra depois
          que os links oficiais de entrega forem adicionados.
        </p>
      </aside>
    </section>
  );
}
