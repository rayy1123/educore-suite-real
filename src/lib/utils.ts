import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Format a timestamp as YYYY-MM-DD in Asia/Jakarta (WIB, UTC+7). */
export function toJakartaIsoDate(date: Date = new Date()): string {
  return new Date(date.getTime() + JAKARTA_OFFSET_MS).toISOString().slice(0, 10);
}
