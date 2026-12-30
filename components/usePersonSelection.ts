"use client";

import { useCallback, useMemo, useState } from "react";

export function usePersonSelection(visibleIds: string[]) {
  const [selected, setSelected] = useState<string[]>([]);
  const selectedIds = useMemo(() => new Set(selected), [selected]);

  const toggle = useCallback((id: string, checked: boolean) => {
    setSelected((current) => {
      if (checked) return current.includes(id) ? current : [...current, id];
      return current.filter((item) => item !== id);
    });
  }, []);

  const toggleVisible = useCallback(
    (selectAll: boolean) => {
      setSelected((current) => {
        if (!selectAll) return current.filter((id) => !visibleIds.includes(id));
        return [...new Set([...current, ...visibleIds])];
      });
    },
    [visibleIds],
  );

  const clear = useCallback(() => setSelected([]), []);

  const selectedVisible = useMemo(
    () => selected.filter((id) => visibleIds.includes(id)),
    [selected, visibleIds],
  );

  return { selected, selectedIds, selectedVisible, toggle, toggleVisible, clear };
}
