import { twMerge } from "tailwind-merge";

export const cn = (...values: (string | false | undefined | null)[]) =>
  twMerge(values.filter(Boolean).join(" "));
