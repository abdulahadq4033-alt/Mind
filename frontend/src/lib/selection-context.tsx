"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type SelectionElementKind =
  | "pcg_node"
  | "pcg_edge"
  | "architecture_item"
  | "database_table"
  | "database_column"
  | "api_endpoint"
  | "security_rule"
  | "infra_service"
  | "doc_section"
  | "ose_node"
  | "design_record"
  | "design_component"
  | "flow_node"
  | "flow_edge";

export type SelectionModule =
  | "graph"
  | "architecture"
  | "database"
  | "apis"
  | "security"
  | "infrastructure"
  | "documentation"
  | "opensource"
  | "design"
  | "flow";

export type SelectedElement = {
  id: string;
  kind: SelectionElementKind;
  module: SelectionModule;
  name: string;
  description?: string;
  metadata?: Record<string, unknown>;
};

type SelectionContextValue = {
  selections: SelectedElement[];
  selectSingle: (element: SelectedElement | null) => void;
  toggleSelection: (element: SelectedElement) => void;
  removeSelection: (id: string) => void;
  clearSelection: () => void;
};

const SelectionContext = createContext<SelectionContextValue | null>(null);

export function SelectionProvider({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const [selections, setSelections] = useState<SelectedElement[]>([]);

  // Reset selections whenever the active project changes to prevent cross-project leakage.
  useEffect(() => {
    setSelections([]);
  }, [projectId]);

  const selectSingle = useCallback((element: SelectedElement | null) => {
    setSelections(element ? [element] : []);
  }, []);

  const toggleSelection = useCallback((element: SelectedElement) => {
    setSelections((prev) => {
      const exists = prev.some((item) => item.id === element.id);
      if (exists) {
        return prev.filter((item) => item.id !== element.id);
      }
      return [...prev.slice(-9), element];
    });
  }, []);

  const removeSelection = useCallback((id: string) => {
    setSelections((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearSelection = useCallback(() => {
    setSelections([]);
  }, []);

  const value = useMemo<SelectionContextValue>(
    () => ({
      selections,
      selectSingle,
      toggleSelection,
      removeSelection,
      clearSelection,
    }),
    [selections, selectSingle, toggleSelection, removeSelection, clearSelection],
  );

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection(): SelectionContextValue {
  const ctx = useContext(SelectionContext);
  if (!ctx) {
    return {
      selections: [],
      selectSingle: () => {},
      toggleSelection: () => {},
      removeSelection: () => {},
      clearSelection: () => {},
    };
  }
  return ctx;
}
