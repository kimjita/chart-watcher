"use client";

import { StockCombobox } from "./StockCombobox";

export function StockSearch({ onSelect }: { onSelect: (code: string) => void }) {
  return (
    <StockCombobox label="종목 검색" placeholder="종목명, 코드, 초성 검색" onPick={(stock) => onSelect(stock.code)} />
  );
}
