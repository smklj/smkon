import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // vendor/: runtime público (ex.: WASM do transcritor da legenda automática), sem sessão.
    // Rotas /api/* nunca escapam do proxy mesmo se terminarem com extensão de imagem.
    "/((?!_next/static|_next/image|vendor/|favicon.ico|(?!api/).*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
