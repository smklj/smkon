import type { Metadata } from "next";
import { CompositorLabLoader } from "@/components/studio/compositor-lab/CompositorLabLoader";

export const metadata: Metadata = {
  title: "Motor de render · Content Studio",
  description: "Compositor WebGL2 do Content Studio: mesclagem em shader, gestão de cor, medição de desempenho e exportação até 8K.",
};

export default function StudioMotorPage() {
  return <CompositorLabLoader />;
}
