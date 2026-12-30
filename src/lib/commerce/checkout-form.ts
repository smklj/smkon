// L4 — regras puras do formulário de checkout.
// Uma fonte só para o navegador (erro por campo, no blur) e para o servidor (POST /api/store/checkout):
// o que a tela aceita é exatamente o que a API aceita.

export type CheckoutField =
  | "name"
  | "email"
  | "document"
  | "phone"
  | "postalCode"
  | "street"
  | "number"
  | "neighborhood"
  | "city"
  | "state"
  | "shipping";

export type CheckoutFormValues = {
  name: string;
  email: string;
  document: string;
  documentType?: "CPF" | "CNPJ";
  phone: string;
  notes?: string;
  postalCode?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
};

export type CheckoutErrors = Partial<Record<CheckoutField, string>>;

/** Ordem dos campos na tela: o foco vai para o primeiro com erro. */
export const CHECKOUT_FIELD_ORDER: readonly CheckoutField[] = [
  "name",
  "email",
  "document",
  "phone",
  "postalCode",
  "street",
  "number",
  "neighborhood",
  "city",
  "state",
  "shipping",
];

export const BRAZIL_UFS: readonly string[] = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB",
  "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

// DDDs em uso no Brasil (Anatel). 10–19 SP, 21–28 RJ/ES, 31–38 MG, 41–49 PR/SC, 51–55 RS,
// 61–69 Centro-Oeste/Norte, 71–79 BA/SE, 81–89 Nordeste, 91–99 Norte/MA.
const VALID_DDDS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43,
  44, 45, 46, 47, 48, 49, 51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77,
  79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99,
]);

export function onlyDigits(value: string | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

/** CPF com dígitos verificadores corretos (rejeita 000.000.000-00 e afins). */
export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(cpf[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

/** CNPJ com dígitos verificadores corretos (rejeita 00.000.000/0000-00 e afins). */
export function isValidCnpj(value: string): boolean {
  const cnpj = onlyDigits(value);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len: number) => {
    let sum = 0;
    let weight = len - 7;
    for (let i = 0; i < len; i += 1) {
      sum += Number(cnpj[i]) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

export function isValidCpfOrCnpj(value: string): boolean {
  const digits = onlyDigits(value);
  if (digits.length === 11) return isValidCpf(digits);
  if (digits.length === 14) return isValidCnpj(digits);
  return false;
}

export function normalizeEmail(value: string): string {
  return String(value ?? "").trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const email = normalizeEmail(value);
  if (email.length < 6 || email.length > 160) return false;
  // Formato prático: algo@dominio.tld, sem espaço, sem ponto duplo, TLD com 2+ letras.
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i.test(email) && !email.includes("..");
}

/** Erros de digitação comuns em domínios brasileiros. Devolve a sugestão ou null. */
export function suggestEmailDomain(value: string): string | null {
  const email = normalizeEmail(value);
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  const domain = email.slice(at + 1);
  const fixes: Record<string, string> = {
    "gmail.con": "gmail.com",
    "gmail.co": "gmail.com",
    "gmial.com": "gmail.com",
    "gmai.com": "gmail.com",
    "gamil.com": "gmail.com",
    "gmail.com.br": "gmail.com",
    "hotmail.con": "hotmail.com",
    "hotmal.com": "hotmail.com",
    "hotmail.co": "hotmail.com",
    "outlook.con": "outlook.com",
    "yahoo.con": "yahoo.com",
    "yahoo.com.b": "yahoo.com.br",
    "uol.com": "uol.com.br",
    "bol.com": "bol.com.br",
  };
  const fixed = fixes[domain];
  return fixed ? `${email.slice(0, at)}@${fixed}` : null;
}

/** Telefone brasileiro com DDD: fixo (10 dígitos) ou celular (11, começando com 9). */
export function isValidPhoneBr(value: string): boolean {
  let digits = onlyDigits(value);
  if (digits.length === 13 && digits.startsWith("55")) digits = digits.slice(2);
  if (digits.length !== 10 && digits.length !== 11) return false;
  if (!VALID_DDDS.has(Number(digits.slice(0, 2)))) return false;
  if (digits.length === 11) return digits[2] === "9";
  return /[2-5]/.test(digits[2]);
}

export function isValidCep(value: string): boolean {
  const cep = onlyDigits(value);
  return cep.length === 8 && !/^0{8}$/.test(cep);
}

/** Nome e sobrenome, como pedem a nota e o Mercado Pago. */
export function isValidFullName(value: string): boolean {
  const parts = String(value ?? "").trim().split(/\s+/).filter((p) => p.length > 0);
  return parts.length >= 2 && parts.every((p) => /\p{L}/u.test(p)) && parts.join(" ").length <= 140;
}

export function validateCheckoutField(
  field: CheckoutField,
  values: CheckoutFormValues,
  ctx: { hasPhysical: boolean; hasShippingOption?: boolean },
): string | null {
  const physical = ctx.hasPhysical;
  switch (field) {
    case "name":
      if (!values.name.trim()) return "Informe seu nome completo.";
      return isValidFullName(values.name) ? null : "Informe nome e sobrenome, como no documento.";
    case "email":
      if (!values.email.trim()) return "Informe o e-mail que vai receber a confirmação.";
      return isValidEmail(values.email) ? null : "Confira o e-mail: falta o @ ou o domínio (ex.: nome@gmail.com).";
    case "document": {
      const digits = onlyDigits(values.document);
      const isCnpjMode = values.documentType === "CNPJ" || digits.length > 11;
      if (isCnpjMode) {
        if (!digits) return "Informe o CNPJ da empresa.";
        if (digits.length !== 14) return `O CNPJ tem 14 números; faltam ${Math.max(1, 14 - digits.length)}.`;
        return isValidCnpj(digits) ? null : "Este CNPJ não é válido. Confira os números.";
      }
      if (!digits) return "Informe o CPF do comprador.";
      if (digits.length !== 11) return `O CPF tem 11 números; faltam ${11 - digits.length}.`;
      return isValidCpf(digits) ? null : "Este CPF não é válido. Confira os números.";
    }
    case "phone": {
      const digits = onlyDigits(values.phone);
      if (!digits) return "Informe um celular ou telefone com DDD.";
      if (digits.length < 10) return "Inclua o DDD e o número completo.";
      return isValidPhoneBr(digits) ? null : "Confira o DDD e o número (celular começa com 9).";
    }
    case "postalCode":
      if (!physical) return null;
      if (!onlyDigits(values.postalCode)) return "Informe o CEP de entrega.";
      return isValidCep(values.postalCode ?? "") ? null : "O CEP tem 8 números.";
    case "street":
      if (!physical) return null;
      return String(values.street ?? "").trim().length >= 3 ? null : "Informe a rua ou avenida.";
    case "number":
      if (!physical) return null;
      return String(values.number ?? "").trim() ? null : "Informe o número ou S/N.";
    case "neighborhood":
      if (!physical) return null;
      return String(values.neighborhood ?? "").trim() ? null : "Informe o bairro.";
    case "city":
      if (!physical) return null;
      return String(values.city ?? "").trim().length >= 2 ? null : "Informe a cidade.";
    case "state":
      if (!physical) return null;
      return BRAZIL_UFS.includes(String(values.state ?? "").trim().toUpperCase()) ? null : "Escolha a UF.";
    case "shipping":
      if (!physical) return null;
      return ctx.hasShippingOption ? null : "Escolha como quer receber.";
    default:
      return null;
  }
}

export function validateCheckoutForm(
  values: CheckoutFormValues,
  ctx: { hasPhysical: boolean; hasShippingOption?: boolean },
): CheckoutErrors {
  const errors: CheckoutErrors = {};
  for (const field of CHECKOUT_FIELD_ORDER) {
    // O servidor recalcula o frete; a escolha de entrega só é exigida quando informada no contexto.
    if (field === "shipping" && ctx.hasShippingOption === undefined) continue;
    const message = validateCheckoutField(field, values, ctx);
    if (message) errors[field] = message;
  }
  return errors;
}

export function firstInvalidField(errors: CheckoutErrors): CheckoutField | null {
  return CHECKOUT_FIELD_ORDER.find((f) => Boolean(errors[f])) ?? null;
}

/** Dados limpos que vão ao pedido (servidor). Só chame depois de validar. */
export function normalizeCheckoutCustomer(values: CheckoutFormValues) {
  let phone = onlyDigits(values.phone);
  if (phone.length === 13 && phone.startsWith("55")) phone = phone.slice(2);
  return {
    name: values.name.trim().replace(/\s+/g, " ").slice(0, 140),
    email: normalizeEmail(values.email),
    document: onlyDigits(values.document),
    phone,
  };
}

export function normalizeCheckoutCustomerExtras(values: CheckoutFormValues): {
  documentType: "CPF" | "CNPJ";
  notes: string | undefined;
} {
  const document = onlyDigits(values.document);
  const documentType: "CPF" | "CNPJ" = values.documentType === "CNPJ" || document.length === 14 ? "CNPJ" : "CPF";
  return {
    documentType,
    notes: String(values.notes ?? "").trim().slice(0, 500) || undefined,
  };
}

export function normalizeShippingAddress(values: CheckoutFormValues) {
  return {
    postalCode: onlyDigits(values.postalCode),
    street: String(values.street ?? "").trim().slice(0, 160),
    number: String(values.number ?? "").trim().slice(0, 20),
    complement: String(values.complement ?? "").trim().slice(0, 80) || undefined,
    neighborhood: String(values.neighborhood ?? "").trim().slice(0, 80),
    city: String(values.city ?? "").trim().slice(0, 80),
    state: String(values.state ?? "").trim().toUpperCase().slice(0, 2),
  };
}

/** Resposta do ViaCEP já validada (consultada pelo servidor em /api/store/cep: a CSP da loja não libera o ViaCEP no navegador). */
export function parseViaCepResponse(data: unknown):
  | { ok: true; street: string; neighborhood: string; city: string; state: string }
  | { ok: false } {
  if (!data || typeof data !== "object") return { ok: false };
  const d = data as Record<string, unknown>;
  if (d.erro === true || d.erro === "true") return { ok: false };
  const state = String(d.uf ?? "").toUpperCase();
  const city = String(d.localidade ?? "").trim();
  if (!BRAZIL_UFS.includes(state) || !city) return { ok: false };
  return {
    ok: true,
    street: String(d.logradouro ?? "").trim(),
    neighborhood: String(d.bairro ?? "").trim(),
    city,
    state,
  };
}

/** Resposta de GET /api/store/cep/[cep] (já no formato do formulário). */
export function parseCepApiResponse(
  data: unknown,
): { street: string; neighborhood: string; city: string; state: string } | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const state = String(d.state ?? "").toUpperCase();
  const city = String(d.city ?? "").trim();
  if (d.ok !== true || !BRAZIL_UFS.includes(state) || !city) return null;
  return { street: String(d.street ?? "").trim(), neighborhood: String(d.neighborhood ?? "").trim(), city, state };
}
