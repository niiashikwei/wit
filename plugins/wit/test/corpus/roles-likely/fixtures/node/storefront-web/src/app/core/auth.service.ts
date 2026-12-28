import { HttpClient } from "@angular/common/http";
import { Injectable, signal } from "@angular/core";
import { tap } from "rxjs";

@Injectable({ providedIn: "root" })
export class AuthService {
  readonly user = signal<string | null>(null);

  constructor(private http: HttpClient) {}

  login(email: string, password: string) {
    return this.http.post<{ name: string }>("/api/login", { email, password }).pipe(tap((u) => this.user.set(u.name)));
  }
}
