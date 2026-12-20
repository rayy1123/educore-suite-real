"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  TableSkeleton,
  EmptyState,
  ErrorBanner,
} from "@/components/ui/states";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  numeric?: boolean;
  hideable?: boolean;
  className?: string;
  render: (row: T) => React.ReactNode;
}

export interface DataTableFacetFilter {
  key: string;
  label: string;
  options: { label: string; value: string }[];
  value: string;
  onChange: (value: string) => void;
}

export interface DataTableRowAction<T> {
  label: string;
  onClick: (row: T) => void;
  destructive?: boolean;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data: T[];
  rowKey: (row: T) => string;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  facetFilters?: DataTableFacetFilter[];
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  onSortChange?: (key: string) => void;
  page?: number;
  limit?: number;
  total?: number;
  onPageChange?: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  primaryAction?: {
    label: string;
    onClick: () => void;
    icon?: React.ReactNode;
  };
  secondaryAction?: React.ReactNode;
  rowActions?: DataTableRowAction<T>[];
  actions?: (row: T) => React.ReactNode;
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  isLoading = false,
  error = null,
  onRetry,
  emptyTitle = "Belum ada data",
  emptyDescription = "Data akan tampil di sini setelah ditambahkan.",
  searchPlaceholder = "Cari data...",
  searchValue = "",
  onSearchChange,
  facetFilters = [],
  sortBy,
  sortOrder,
  onSortChange,
  page = 1,
  limit = 10,
  total,
  onPageChange,
  onLimitChange,
  primaryAction,
  secondaryAction,
  rowActions,
  actions,
}: DataTableProps<T>) {
  const [localSearch, setLocalSearch] = useState(searchValue);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [openActionRowId, setOpenActionRowId] = useState<string | null>(null);
  const colMenuRef = useRef<HTMLDivElement>(null);

  // Sync external searchValue
  useEffect(() => {
    setLocalSearch(searchValue);
  }, [searchValue]);

  // Debounce search callback by 300ms
  useEffect(() => {
    if (!onSearchChange) return;
    const timer = setTimeout(() => {
      if (localSearch !== searchValue) {
        onSearchChange(localSearch);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [localSearch, searchValue, onSearchChange]);

  // Close column menu on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        colMenuRef.current &&
        !colMenuRef.current.contains(e.target as Node)
      ) {
        setColMenuOpen(false);
      }
    }
    if (colMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [colMenuOpen]);

  const visibleColumns = columns.filter(
    (col) => !hiddenColumns.includes(col.key),
  );

  const toggleColumn = (key: string) => {
    setHiddenColumns((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const totalItems = total ?? data.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / limit));

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {onSearchChange && (
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
              <input
                type="search"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
          )}

          {facetFilters.map((filter) => (
            <select
              key={filter.key}
              aria-label={filter.label}
              value={filter.value}
              onChange={(e) => filter.onChange(e.target.value)}
              className="h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="">{filter.label}: Semua</option>
              {filter.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {/* Column Visibility Toggle */}
          <div ref={colMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setColMenuOpen((v) => !v)}
              className="btn-secondary min-h-9 rounded-xl px-3 text-xs"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Kolom
            </button>
            {colMenuOpen && (
              <div className="glass-elevated absolute right-0 z-30 mt-1.5 w-48 rounded-2xl p-2 shadow-xl">
                <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase text-[var(--text-secondary)]">
                  Tampilkan Kolom
                </p>
                {columns
                  .filter((c) => c.hideable !== false)
                  .map((col) => {
                    const checked = !hiddenColumns.includes(col.key);
                    return (
                      <label
                        key={col.key}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleColumn(col.key)}
                          className="accent-[var(--accent)]"
                        />
                        {col.header}
                      </label>
                    );
                  })}
              </div>
            )}
          </div>

          {secondaryAction}

          {primaryAction && (
            <button
              type="button"
              onClick={primaryAction.onClick}
              className="btn-primary min-h-9 rounded-xl px-4 text-xs sm:text-sm"
            >
              {primaryAction.icon ?? <Plus className="h-4 w-4" />}
              {primaryAction.label}
            </button>
          )}
        </div>
      </div>

      {/* Body States */}
      {error ? (
        <ErrorBanner message={error} onRetry={onRetry} />
      ) : isLoading ? (
        <TableSkeleton rows={5} columns={visibleColumns.length || 5} />
      ) : data.length === 0 ? (
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          actionLabel={primaryAction?.label}
          onAction={primaryAction?.onClick}
        />
      ) : (
        <div className="space-y-3 md:space-y-0 md:overflow-hidden md:rounded-2xl md:border md:border-[var(--border-default)] md:bg-[var(--glass-bg)] md:shadow-[var(--glass-shadow)]">
          {/* Mobile Card View */}
          <div className="space-y-3 md:hidden">
            {data.map((row) => {
              const id = rowKey(row);
              const [firstCol, ...restCols] = visibleColumns;
              const hasRowActions = Boolean(rowActions && rowActions.length > 0);
              const customActions = actions?.(row);

              return (
                <div
                  key={id}
                  className="glass-panel rounded-2xl p-3.5"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
                    <div className="min-w-0 flex-1">
                      {firstCol ? (
                        <>
                          <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                            {firstCol.header}
                          </p>
                          <div className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                            {firstCol.render(row)}
                          </div>
                        </>
                      ) : null}
                    </div>
                    {(customActions || hasRowActions) && (
                      <div className="relative flex shrink-0 items-center gap-1">
                        {customActions ? (
                          <div className="inline-flex min-h-11 items-center">
                            {customActions}
                          </div>
                        ) : null}
                        {hasRowActions && rowActions && (
                          <>
                            <button
                              type="button"
                              aria-label="Menu aksi baris"
                              onClick={() =>
                                setOpenActionRowId((cur) =>
                                  cur === id ? null : id,
                                )
                              }
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                            {openActionRowId === id && (
                              <div className="absolute right-0 top-full z-20 mt-1 w-44 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-1 text-left shadow-xl">
                                {rowActions.map((act) => (
                                  <button
                                    key={act.label}
                                    type="button"
                                    onClick={() => {
                                      setOpenActionRowId(null);
                                      act.onClick(row);
                                    }}
                                    className={cn(
                                      "flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-xs font-medium",
                                      act.destructive
                                        ? "text-[#EF4444] hover:bg-red-500/10"
                                        : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                                    )}
                                  >
                                    {act.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {restCols.length > 0 && (
                    <dl className="mt-2.5 space-y-2">
                      {restCols.map((col) => (
                        <div
                          key={col.key}
                          className="flex items-start justify-between gap-3 text-xs"
                        >
                          <dt className="shrink-0 font-medium text-[var(--text-secondary)]">
                            {col.header}
                          </dt>
                          <dd
                            className={cn(
                              "min-w-0 text-right text-[var(--text-primary)]",
                              col.numeric && "font-mono tabular-nums",
                            )}
                          >
                            {col.render(row)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Table View */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/70 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <tr>
                  {visibleColumns.map((col) => (
                    <th
                      key={col.key}
                      className={cn(
                        "px-4 py-3 whitespace-nowrap",
                        col.numeric && "text-right",
                        col.className,
                      )}
                    >
                      {col.sortable && onSortChange ? (
                        <button
                          type="button"
                          onClick={() => onSortChange(col.key)}
                          className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                        >
                          {col.header}
                          {sortBy === col.key ? (
                            sortOrder === "asc" ? (
                              <ArrowUp className="h-3.5 w-3.5 text-[var(--accent)]" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 text-[var(--accent)]" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  ))}
                  {rowActions && rowActions.length > 0 && (
                    <th className="w-12 px-4 py-3 text-right">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {data.map((row) => {
                  const id = rowKey(row);
                  return (
                    <tr
                      key={id}
                      className="transition-colors hover:bg-[var(--bg-subtle)]/60"
                    >
                      {visibleColumns.map((col) => (
                        <td
                          key={col.key}
                          className={cn(
                            "px-4 py-3 text-[var(--text-primary)]",
                            col.numeric && "text-right font-mono tabular-nums",
                            col.className,
                          )}
                        >
                          {col.render(row)}
                        </td>
                      ))}
                      {rowActions && rowActions.length > 0 && (
                        <td className="relative px-4 py-3 text-right">
                          <button
                            type="button"
                            aria-label="Menu aksi baris"
                            onClick={() =>
                              setOpenActionRowId((cur) =>
                                cur === id ? null : id,
                              )
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                          {openActionRowId === id && (
                            <div className="glass-elevated absolute right-4 z-20 mt-1 w-40 rounded-xl p-1 text-left shadow-xl">
                              {rowActions.map((act) => (
                                <button
                                  key={act.label}
                                  type="button"
                                  onClick={() => {
                                    setOpenActionRowId(null);
                                    act.onClick(row);
                                  }}
                                  className={cn(
                                    "flex w-full items-center rounded-lg px-2.5 py-1.5 text-xs font-medium",
                                    act.destructive
                                      ? "text-[#EF4444] hover:bg-red-500/10"
                                      : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                                  )}
                                >
                                  {act.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)] sm:flex-row md:rounded-none md:border-x-0 md:border-b-0 md:border-t">
            <div className="flex items-center gap-2">
              <span>Baris per halaman:</span>
              <select
                aria-label="Baris per halaman"
                value={limit}
                onChange={(e) => onLimitChange?.(Number(e.target.value))}
                className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs text-[var(--text-primary)]"
              >
                {[10, 20, 50].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
              <span className="font-mono tabular-nums">
                Total: {totalItems}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-mono tabular-nums">
                Halaman {page} dari {totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Halaman sebelumnya"
                  disabled={page <= 1}
                  onClick={() => onPageChange?.(page - 1)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Halaman berikutnya"
                  disabled={page >= totalPages}
                  onClick={() => onPageChange?.(page + 1)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
