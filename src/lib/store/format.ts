export function maskCep(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function maskCpf(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

export function maskPhoneBr(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length === 0) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatMoney(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export type InstallmentPreview = {
  count: number;
  installmentCents: number;
  totalCents: number;
  interestFree: boolean;
  label: string;
};

export function computeCardInstallments(
  totalCents: number,
  maxInstallments = 12,
  interestFreeLimit = 6,
): InstallmentPreview[] {
  const safeTotal = Math.max(0, totalCents);
  if (safeTotal === 0) return [];

  const minInstallmentCents = 1000; // R$ 10,00 mínimo por parcela
  const options: InstallmentPreview[] = [];

  for (let n = 1; n <= maxInstallments; n += 1) {
    const interestFree = n <= interestFreeLimit;
    const rate = interestFree ? 0 : 0.0249 * (n - interestFreeLimit);
    const totalWithRate = Math.round(safeTotal * (1 + rate));
    const perParcel = Math.round(totalWithRate / n);
    if (n > 1 && perParcel < minInstallmentCents) break;

    options.push({
      count: n,
      installmentCents: perParcel,
      totalCents: totalWithRate,
      interestFree,
      label: `${n}x de ${formatMoney(perParcel)} ${interestFree ? "sem juros" : "c/ juros MP"}`,
    });
  }

  return options;
}
