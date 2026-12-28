declare const brand: unique symbol;
type Brand<T, B> = T & { readonly [brand]: B };

export type AccountId = Brand<string, "AccountId">;
export type EntryId = Brand<string, "EntryId">;

export const accountId = (s: string) => s as AccountId;
export const entryId = (s: string) => s as EntryId;
