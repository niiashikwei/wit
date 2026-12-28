export interface NotificationChannel {
  supports(kind: string): boolean;
  notify(userId: string, message: string): Promise<void>;
  notifyMany(userIds: string[], message: string): Promise<void>;
}

export interface InventoryPort {
  reserve(sku: string, qty: number): Promise<string>;
  release(reservationId: string): Promise<void>;
  available(sku: string): Promise<number>;
}

export interface Exporter<Row> {
  toCsv(rows: Row[]): string;
  toJson(rows: Row[]): string;
  toXlsx(rows: Row[]): Promise<Buffer>;
}

export interface SearchIndex<Doc> {
  index(doc: Doc): Promise<void>;
  search(query: string, limit?: number): Promise<Doc[]>;
  remove(id: string): Promise<void>;
  reindex(): Promise<void>;
}
