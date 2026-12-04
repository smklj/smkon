import Link from "next/link";
import { IconCheck } from "@/components/store/StoreIcons";

export type CheckoutStepNumber = 1 | 2 | 3 | 4;

type StepDef = {
  num: CheckoutStepNumber;
  label: string;
  sublabel: string;
  href?: string;
};

const STEPS: StepDef[] = [
  { num: 1, label: "Sacola", sublabel: "Itens e frete", href: "/loja/carrinho" },
  { num: 2, label: "Dados & Entrega", sublabel: "Destinatário e envio", href: "/loja/checkout" },
  { num: 3, label: "Pagamento", sublabel: "PIX, Cartão ou Boleto" },
  { num: 4, label: "Confirmação", sublabel: "Acompanhamento" },
];

export function CheckoutStepper({
  currentStep,
}: {
  currentStep: CheckoutStepNumber;
}) {
  return (
    <nav aria-label="Progresso da compra" className="store-stepper">
      <ol className="store-stepper-list">
        {STEPS.map((step) => {
          const isCompleted = step.num < currentStep;
          const isActive = step.num === currentStep;
          const content = (
            <div
              className={`store-stepper-item ${isActive ? "is-active" : ""} ${
                isCompleted ? "is-completed" : ""
              }`}
            >
              <span className="store-stepper-circle" aria-hidden="true">
                {isCompleted ? <IconCheck size={14} /> : step.num}
              </span>
              <span className="store-stepper-text">
                <strong>{step.label}</strong>
                <span>{step.sublabel}</span>
              </span>
            </div>
          );

          return (
            <li key={step.num} className="store-stepper-node">
              {isCompleted && step.href ? (
                <Link href={step.href} className="store-stepper-link">
                  {content}
                </Link>
              ) : (
                content
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
