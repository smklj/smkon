import type { AnchorHTMLAttributes, ReactNode } from "react";

/** Stub de next/link para o harness. */
export default function Link({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}
