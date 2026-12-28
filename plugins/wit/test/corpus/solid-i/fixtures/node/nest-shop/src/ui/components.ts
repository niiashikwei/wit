import { Component, forwardRef, Injectable, OnDestroy, OnInit, Pipe, PipeTransform } from "@angular/core";
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from "@angular/forms";
import { CanActivate, Router } from "@angular/router";
import { Subscription } from "rxjs";
import { HeroService } from "./hero.service";
import { AuthService } from "./auth.service";

@Component({
  selector: "app-date-picker",
  template: `<input type="date" [value]="value" (change)="onInput($event)" />`,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DatePickerComponent), multi: true }],
})
export class DatePickerComponent implements ControlValueAccessor {
  value = "";
  private onChange: (v: string) => void = () => {};

  writeValue(value: string): void {
    this.value = value ?? "";
  }

  registerOnChange(fn: (v: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {}

  setDisabledState(isDisabled: boolean): void {
    throw new Error("Method not implemented.");
  }

  onInput(event: Event): void {
    this.value = (event.target as HTMLInputElement).value;
    this.onChange(this.value);
  }
}

@Component({ selector: "app-hero-detail", template: `<h2>{{ name }}</h2>` })
export class HeroDetailComponent implements OnInit, OnDestroy {
  name = "";
  private sub?: Subscription;
  constructor(private readonly heroes: HeroService) {}

  ngOnInit(): void {
    this.sub = this.heroes.selected$.subscribe((h) => (this.name = h.name));
  }

  ngOnDestroy(): void {}
}

@Pipe({ name: "currencyFormat" })
export class CurrencyFormatPipe implements PipeTransform {
  transform(cents: number, currency = "USD"): string {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
  }
}

@Injectable({ providedIn: "root" })
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly router: Router) {}
  canActivate(): boolean {
    if (this.auth.isLoggedIn()) return true;
    void this.router.navigate(["/login"]);
    return false;
  }
}
