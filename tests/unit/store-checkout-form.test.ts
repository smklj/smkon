import { test } from "node:test";
import assert from "node:assert/strict";
import {
  firstInvalidField,
  isValidCep,
  isValidCpf,
  isValidEmail,
  isValidFullName,
  isValidPhoneBr,
  normalizeCheckoutCustomer,
  normalizeShippingAddress,
  parseCepApiResponse,
  parseViaCepResponse,
  suggestEmailDomain,
  validateCheckoutField,
  validateCheckoutForm,
  type CheckoutFormValues,
} from "../../src/lib/commerce/checkout-form.ts";

const valid: CheckoutFormValues = {
  name: "Maria Clara Oliveira",
  email: "maria@gmail.com",
  document: "529.982.247-25",
  phone: "(11) 91234-5678",
  postalCode: "01310-100",
  street: "Avenida Paulista",
  number: "1000",
  complement: "",
  neighborhood: "Bela Vista",
  city: "São Paulo",
  state: "sp",
};

test("CPF: dígitos verificadores, repetidos e tamanho", () => {
  assert.equal(isValidCpf("529.982.247-25"), true);
  assert.equal(isValidCpf("52998224725"), true);
  assert.equal(isValidCpf("529.982.247-24"), false);
  assert.equal(isValidCpf("111.111.111-11"), false);
  assert.equal(isValidCpf("000.000.000-00"), false);
  assert.equal(isValidCpf("5299822472"), false);
  // CPF cujo resto do 1º dígito é 10 → dígito 0.
  assert.equal(isValidCpf("123.456.789-09"), true);
});

test("e-mail: formato prático e sugestão de domínio", () => {
  assert.equal(isValidEmail("nome@gmail.com"), true);
  assert.equal(isValidEmail(" Nome@Empresa.com.br "), true);
  assert.equal(isValidEmail("nome@gmail"), false);
  assert.equal(isValidEmail("nome gmail.com"), false);
  assert.equal(isValidEmail("nome@@gmail.com"), false);
  assert.equal(isValidEmail("nome@gmail..com"), false);
  assert.equal(suggestEmailDomain("ana@gmail.con"), "ana@gmail.com");
  assert.equal(suggestEmailDomain("ana@hotmal.com"), "ana@hotmail.com");
  assert.equal(suggestEmailDomain("ana@gmail.com"), null);
  assert.equal(suggestEmailDomain("sem-arroba"), null);
});

test("telefone: DDD real, celular com 9, fixo com 10 dígitos, +55 aceito", () => {
  assert.equal(isValidPhoneBr("(11) 91234-5678"), true);
  assert.equal(isValidPhoneBr("(21) 3456-7890"), true);
  assert.equal(isValidPhoneBr("+55 11 91234-5678"), true);
  assert.equal(isValidPhoneBr("(11) 81234-5678"), false, "celular sem 9");
  assert.equal(isValidPhoneBr("(20) 91234-5678"), false, "DDD 20 não existe");
  assert.equal(isValidPhoneBr("(11) 1234-5678"), false, "fixo começando com 1");
  assert.equal(isValidPhoneBr("91234-5678"), false, "sem DDD");
});

test("CEP e nome completo", () => {
  assert.equal(isValidCep("01310-100"), true);
  assert.equal(isValidCep("00000-000"), false);
  assert.equal(isValidCep("0131010"), false);
  assert.equal(isValidFullName("Maria Oliveira"), true);
  assert.equal(isValidFullName("Maria"), false);
  assert.equal(isValidFullName("  João   da Silva "), true);
  assert.equal(isValidFullName("12 34"), false);
});

test("formulário válido não tem erro; digital dispensa endereço", () => {
  assert.deepEqual(validateCheckoutForm(valid, { hasPhysical: true, hasShippingOption: true }), {});
  const digital = { ...valid, postalCode: "", street: "", number: "", neighborhood: "", city: "", state: "" };
  assert.deepEqual(validateCheckoutForm(digital, { hasPhysical: false, hasShippingOption: false }), {});
});

test("erros por campo, na ordem da tela, com mensagens que dizem o que fazer", () => {
  const errors = validateCheckoutForm(
    { ...valid, name: "Maria", document: "529.982.247", state: "XX", number: "" },
    { hasPhysical: true, hasShippingOption: false },
  );
  assert.equal(firstInvalidField(errors), "name");
  assert.match(errors.name ?? "", /sobrenome/);
  assert.match(errors.document ?? "", /faltam 2/);
  assert.match(errors.number ?? "", /S\/N/);
  assert.equal(errors.state, "Escolha a UF.");
  assert.equal(errors.shipping, "Escolha como quer receber.");
  assert.equal(errors.email, undefined);
});

test("servidor sem informação de frete não exige a escolha de entrega", () => {
  const errors = validateCheckoutForm(valid, { hasPhysical: true });
  assert.equal(errors.shipping, undefined);
  assert.equal(validateCheckoutField("shipping", valid, { hasPhysical: false }), null);
});

test("normalização: o que vai ao pedido", () => {
  assert.deepEqual(normalizeCheckoutCustomer({ ...valid, name: "  Maria   Clara ", email: " MARIA@Gmail.com ", phone: "+55 (11) 91234-5678" }), {
    name: "Maria Clara",
    email: "maria@gmail.com",
    document: "52998224725",
    phone: "11912345678",
  });
  const addr = normalizeShippingAddress(valid);
  assert.equal(addr.postalCode, "01310100");
  assert.equal(addr.state, "SP");
  assert.equal(addr.complement, undefined);
});

test("ViaCEP: só aceita resposta com cidade e UF válidas", () => {
  assert.deepEqual(parseViaCepResponse({ logradouro: "Avenida Paulista", bairro: "Bela Vista", localidade: "São Paulo", uf: "SP" }), {
    ok: true,
    street: "Avenida Paulista",
    neighborhood: "Bela Vista",
    city: "São Paulo",
    state: "SP",
  });
  assert.deepEqual(parseViaCepResponse({ erro: true }), { ok: false });
  assert.deepEqual(parseViaCepResponse({ erro: "true" }), { ok: false });
  assert.deepEqual(parseViaCepResponse({ localidade: "X", uf: "ZZ" }), { ok: false });
  assert.deepEqual(parseViaCepResponse(null), { ok: false });
});

test("resposta da nossa API de CEP: formato do formulário", () => {
  assert.deepEqual(parseCepApiResponse({ ok: true, street: "Rua A", neighborhood: "Centro", city: "Recife", state: "pe" }), {
    street: "Rua A",
    neighborhood: "Centro",
    city: "Recife",
    state: "PE",
  });
  assert.equal(parseCepApiResponse({ ok: false, code: "not_found" }), null);
  assert.equal(parseCepApiResponse({ ok: true, city: "", state: "SP" }), null);
  assert.equal(parseCepApiResponse("x"), null);
});
