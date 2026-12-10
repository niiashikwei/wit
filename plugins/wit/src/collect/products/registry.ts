/**
 * Every AI coding product Wit reads, in the order they are read. Adding a product is one more
 * adapter here (port.ts says what an adapter promises).
 */
import { claudeCode } from "./claude.ts";
import type { Product } from "./port.ts";

export const PRODUCTS: Product[] = [claudeCode];
