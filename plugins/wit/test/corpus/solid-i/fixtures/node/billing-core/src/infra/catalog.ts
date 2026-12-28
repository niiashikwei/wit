import type { CurrencyConverter, DunningPolicy, PlanCatalog } from "../domain/contracts";
import type { Money, Plan, Subscription } from "../domain/model";

export class StaticPlanCatalog implements PlanCatalog {
  constructor(private readonly plans: Plan[]) {}

  all(): Plan[] {
    return this.plans.filter((p) => !p.archived);
  }

  byId(id: string): Plan | undefined {
    return this.plans.find((p) => p.id === id);
  }

  upgradeOptions(id: string): Plan[] {
    const current = this.byId(id);
    return current ? this.all().filter((p) => p.tier > current.tier) : [];
  }

  archive(id: string): void {
    throw new Error("StaticPlanCatalog is compiled in; archive is unsupported");
  }
}

export class EcbCurrencyConverter implements CurrencyConverter {
  private rates = new Map<string, number>();

  async convert(amount: Money, to: string): Promise<Money> {
    if (!this.rates.size) await this.refresh();
    const rate = (this.rates.get(to) ?? 1) / (this.rates.get(amount.currency) ?? 1);
    return { cents: Math.round(amount.cents * rate), currency: to };
  }

  supported(): string[] {
    return [...this.rates.keys()];
  }

  historical(amount: Money, to: string, on: Date): Promise<Money> {
    throw new Error("Method not implemented.");
  }

  private async refresh(): Promise<void> {
    const res = await fetch("https://example.invalid/eurofxref.json");
    this.rates = new Map(Object.entries((await res.json()) as Record<string, number>));
  }
}

export class GraceDunningPolicy implements DunningPolicy {
  constructor(private readonly days = [1, 3, 7]) {}

  nextAttempt(failures: number, lastAttempt: Date): Date | null {
    const wait = this.days[failures];
    if (wait === undefined) return null;
    return new Date(lastAttempt.getTime() + wait * 86_400_000);
  }

  async notifyCustomer(sub: Subscription, failures: number): Promise<void> {
    // no customer notifications in the grace policy
  }

  shouldCancel(failures: number): boolean {
    return failures > this.days.length;
  }
}

export class StrictDunningPolicy implements DunningPolicy {
  nextAttempt(failures: number, lastAttempt: Date): Date | null {
    if (failures >= 2) {
      throw new Error("not supported: retry after the second failure");
    }
    return new Date(lastAttempt.getTime() + 86_400_000);
  }
  async notifyCustomer(sub: Subscription): Promise<void> {
    await fetch(`/notify/${sub.customerId}`, { method: "POST" });
  }
  shouldCancel(failures: number): boolean {
    return failures >= 2;
  }
}
