import React from "react";
import { headers } from "next/headers";
import { NONCE_HEADER } from "@/lib/http/security-headers";
import { serializeJsonLd } from "@/lib/store/seo";

/**
 * Dados estruturados (L6). `<script type="application/ld+json">` nativo (o guia do Next indica
 * não usar next/script para isso); o conteúdo passa por `serializeJsonLd`, que escapa `<`, `>`
 * e `&` para nome ou descrição de produto não fecharem a tag.
 */
export async function JsonLd({ data }: { data: Array<object | null> | object | null }) {
  const items = (Array.isArray(data) ? data : [data]).filter((item): item is object => item !== null);
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  if (items.length === 0) return null;
  return (
    <>
      {items.map((item, i) => (
        <script key={i} nonce={nonce} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(item) }} />
      ))}
    </>
  );
}
