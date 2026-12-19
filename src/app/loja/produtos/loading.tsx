export default function CatalogLoading() {
  return (
    <div className="catalog-page" aria-busy="true" aria-label="Carregando catálogo">
      <span className="sr-only">Carregando produtos…</span>
      <div className="catalog-head">
        <div className="store-skel" style={{ width: "220px", height: "32px" }} />
        <div className="store-skel" style={{ width: "160px", height: "18px" }} />
      </div>
      <div className="store-grid">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="store-skel-card" aria-hidden="true">
            <div className="store-skel store-skel-media" />
            <div className="store-skel-body">
              <div className="store-skel store-skel-line" />
              <div className="store-skel store-skel-line is-short" />
              <div className="store-skel store-skel-price" />
              <div className="store-skel store-skel-btn" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
