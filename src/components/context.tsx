"use client";
import { createContext, useContext } from "react";

export type AppInfo = {
  user: { id: string; name: string; role: "admin" | "vendedor"; isSupport: boolean };
  region: { currency: string; country: string; timezone: string };
  team: { id: string; name: string }[];
  waConnected: boolean;
};

const Context = createContext<AppInfo | null>(null);
export const AppProvider = Context.Provider;

export function useApp(): AppInfo {
  const value = useContext(Context);
  if (!value) throw new Error("useApp solo funciona dentro del CRM");
  return value;
}
