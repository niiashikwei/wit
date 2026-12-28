import { Injectable } from "@angular/core";
import { BehaviorSubject, map } from "rxjs";

@Injectable({ providedIn: "root" })
export class CartStateService {
  private readonly items$ = new BehaviorSubject<{ id: string; qty: number }[]>([]);
  readonly count$ = this.items$.pipe(map((xs) => xs.reduce((n, x) => n + x.qty, 0)));

  set(items: { id: string; qty: number }[]) {
    this.items$.next(items);
  }
}
