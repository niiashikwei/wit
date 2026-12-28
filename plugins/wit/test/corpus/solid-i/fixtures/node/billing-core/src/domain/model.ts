export type Money = { cents: number; currency: string };
export type Plan = { id: string; name: string; price: Money; tier: number; archived?: boolean };
export type Subscription = { id: string; customerId: string; planId: string; renewsAt: Date };
export type Invoice = { id: string; lines: { text: string; amount: Money }[]; total: Money };
