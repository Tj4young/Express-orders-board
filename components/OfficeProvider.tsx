"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { officeFromPath, readStoredOffice, writeStoredOffice } from "@/lib/officeMemory";
import type { OfficeId } from "@/lib/types";

type OfficeController = {
  office: OfficeId;
  setOffice: (office: OfficeId) => void;
};

const OfficeContext = createContext<OfficeController | null>(null);

export function useOffice() {
  const value = useContext(OfficeContext);
  if (!value) throw new Error("useOffice must be used within OfficeProvider");
  return value;
}

export function OfficeProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [office, setOfficeState] = useState<OfficeId>(() => officeFromPath(pathname) ?? "tempe");

  useEffect(() => {
    const fromPath = officeFromPath(pathname);
    if (fromPath) {
      setOfficeState(fromPath);
      writeStoredOffice(fromPath);
      return;
    }
    setOfficeState(readStoredOffice());
  }, [pathname]);

  const setOffice = useCallback(
    (next: OfficeId) => {
      setOfficeState(next);
      writeStoredOffice(next);
      if ((pathname === "/iec" || pathname.startsWith("/iec/")) && next === "tempe") {
        router.push("/tempe");
        return;
      }
      if (pathname === "/tempe/interviews" || pathname === "/mesa/interviews") {
        router.push(`/${next}/interviews`);
        return;
      }
      if (pathname === "/tempe/zip" || pathname === "/mesa/zip") {
        router.push(`/${next}/zip`);
        return;
      }
      if (pathname === "/tempe" || pathname === "/mesa" || pathname === "/") {
        router.push(`/${next}`);
      }
    },
    [pathname, router],
  );

  const value = useMemo(() => ({ office, setOffice }), [office, setOffice]);
  return <OfficeContext.Provider value={value}>{children}</OfficeContext.Provider>;
}
