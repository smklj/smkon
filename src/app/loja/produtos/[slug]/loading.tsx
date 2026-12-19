export default function ProductDetailLoading() {
  return (
    <div className="pdp" aria-busy="true" aria-label="Carregando produto">
      <span className="sr-only">Carregando informações do produto…</span>
      <div className="store-skel" style={{ width: "240px", height: "16px", marginBottom: "16px" }} />
      <div className="pdp-main">
        <div className="pdp-gallery" aria-hidden="true">
          <div className="store-skel" style={{ width: "100%", aspectRatio: "1 / 1", borderRadius: "var(--radius-md)" }} />
          <div style={{ display: "flex", gap: "8px" }}>
            <div className="store-skel" style={{ width: "72px", height: "72px", borderRadius: "var(--radius-sm)" }} />
            <div className="store-skel" style={{ width: "72px", height: "72px", borderRadius: "var(--radius-sm)" }} />
          </div>
        </div>
        <div className="pdp-buybox" aria-hidden="true" style={{ gap: "14px" }}>
          <div className="store-skel" style={{ width: "120px", height: "16px" }} />
          <div className="store-skel" style={{ width: "90%", height: "32px" }} />
          <div className="store-skel" style={{ width: "60%", height: "20px" }} />
          <div className="store-skel" style={{ width: "45%", height: "42px", marginTop: "8px" }} />
          <div className="store-skel" style={{ width: "100%", height: "48px", borderRadius: "var(--radius-md)", marginTop: "12px" }} />
          <div className="store-skel" style={{ width: "100%", height: "48px", borderRadius: "var(--radius-md)" }} />
        </div>
      </div>
    </div>
  );
}
