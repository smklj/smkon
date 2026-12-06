"use client";

import React, { createContext, useContext } from "react";
import { NO_PAYMENT_TERMS, type PaymentTerms } from "@/lib/commerce/pricing";

const PaymentTermsContext = createContext<PaymentTerms>(NO_PAYMENT_TERMS);

/** Condições de pagamento da loja (vindas de store_settings) para os componentes de cliente. */
export function PaymentTermsProvider({ terms, children }: { terms: PaymentTerms; children: React.ReactNode }) {
  return <PaymentTermsContext.Provider value={terms}>{children}</PaymentTermsContext.Provider>;
}

export function usePaymentTerms(): PaymentTerms {
  return useContext(PaymentTermsContext);
}
