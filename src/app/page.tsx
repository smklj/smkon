import type { Viewport } from "next";
import LojaLayout from "./loja/layout";
import LojaHomePage from "./loja/page";

export const revalidate = 60;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
  colorScheme: "light",
};

export default async function RootStorePage() {
  return (
    <LojaLayout>
      <LojaHomePage />
    </LojaLayout>
  );
}
