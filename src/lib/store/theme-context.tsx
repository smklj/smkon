"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

export type StoreTheme = "light" | "dark";

type StoreThemeContextValue = {
  theme: StoreTheme;
  toggleTheme: () => void;
};

const STORAGE_KEY = "smkon_store_theme_v1";

const StoreThemeContext = createContext<StoreThemeContextValue>({
  theme: "light",
  toggleTheme: () => {},
});

export function StoreThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<StoreTheme>("light");

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved === "dark" || saved === "light") {
          setTheme(saved);
        }
      } catch {
        // Ignora erro de storage
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: StoreTheme = prev === "light" ? "dark" : "light";
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignora erro de storage
      }
      return next;
    });
  };

  return (
    <StoreThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </StoreThemeContext.Provider>
  );
}

export function useStoreTheme() {
  return useContext(StoreThemeContext);
}
