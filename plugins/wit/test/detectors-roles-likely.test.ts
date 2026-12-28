// The roles-likely family (CODE-30, plan §5 Detectors): DDD roles read only from folder and name
// conventions, so each is "likely": entities, value objects, repositories, and domain and application
// services, keyed `<role> <Symbol>`, in TypeScript and JavaScript, Python, Java and Kotlin, and C#.
// HTTP-client services, test code and test doubles, generated code, events, errors, commands, DTOs,
// enums and base classes give none. The detector is pure, linear and never throws, and keeps only
// declared type names. Its accuracy is the sealed `roles-likely` corpus's, judged by the one gate
// (`build/accuracy.ts`) at the proxy floors.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { languageOf } from "../src/analyze/code/languages.ts";
import { likelyRolesAt, readLikely, rolesLikely } from "../src/analyze/detectors/roles-likely.ts";

const keys = (file: string, ...l: string[]) => rolesLikely(file, l.join("\n") + "\n").map((r) => r.key);
const CORPUS = join(import.meta.dirname, "corpus", "roles-likely");

/** Every fixture of the sealed corpus, by its path relative to the corpus folder. */
function fixtures(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(CORPUS, rel)).sort()) {
      const path = `${rel}/${name}`;
      if (statSync(join(CORPUS, path)).isDirectory()) walk(path);
      else out.push([path, readFileSync(join(CORPUS, path), "utf8")]);
    }
  };
  walk("fixtures");
  return out;
}

// ---- the roles ------------------------------------------------------------------------------------

// @req CODE-30
test("repositories: a type named *Repository or *Repo, a repository adapter or implementation, and a class in a repositories folder or repository file", () => {
  assert.deepEqual(keys("src/domain/order-repository.ts", "export interface OrderRepository {}", "export type CustomerRepo = { get(): void };"), [
    "repository OrderRepository", "repository CustomerRepo",
  ]);
  assert.deepEqual(keys("src/infra/pg.ts", "export class PgOrderRepository implements OrderRepository {}", "class OrderRepositoryAdapter {}", "class OrderRepositoryImpl {}"), [
    "repository PgOrderRepository", "repository OrderRepositoryAdapter", "repository OrderRepositoryImpl",
  ]);
  assert.deepEqual(keys("app/repositories/orders.py", "class SqlOrders:", "    pass", "class RepositoryError(Exception):", "    pass"), ["repository SqlOrders"]);
  assert.deepEqual(keys("app/adapters/repository.py", "class Orders(AbstractRepository):", "    pass"), ["repository Orders"]);
  assert.deepEqual(keys("src/main/java/com/x/repository/Users.java", "public interface Users extends JpaRepository<User, Long> {}"), ["repository Users"]);
  assert.deepEqual(keys("src/main/kotlin/x/domain/BookRepository.kt", "interface BookRepository {", "    fun byId(id: BookId): Book?", "}"), ["repository BookRepository"]);
  assert.deepEqual(keys("Shop.Domain/IOrderRepository.cs", "public interface IOrderRepository : IRepository<Order> { }", "public interface IRepository<T> where T : class { }"), [
    "repository IOrderRepository", "repository IRepository",
  ]);
  // Only a class or interface in a repositories folder is a repository: a record or struct there is a result or key type.
  assert.deepEqual(keys("X/Repositories/Orders.cs", "public record Page(int N);", "public struct Cursor { }", "public class Orders { }", "public interface IOrders { }"), [
    "repository Orders", "repository IOrders",
  ]);
  assert.deepEqual(keys("src/main/java/x/repository/Page.java", "public record Page(int n) {}"), []);
  // A config, mapper or error in a repositories folder is no repository.
  assert.deepEqual(keys("src/main/java/com/x/repository/RepositoryConfig.java", "@Configuration public class RepositoryConfig {}", "class OrderMapper {}"), []);
});

// @req CODE-30
test("value objects: a type named *Id or *VO, a class in a value-objects folder, and a record, struct, data class or value class under domain", () => {
  assert.deepEqual(keys("src/shop/order-id.ts", "export class OrderId {}", "export type AccountId = Brand<string>;", "class PriceVO {}", "class MoneyValueObject {}"), [
    "value-object OrderId", "value-object AccountId", "value-object PriceVO", "value-object MoneyValueObject",
  ]);
  assert.deepEqual(keys("src/shop/order-id.ts", "export class OrderID {}"), ["value-object OrderID"]);
  // Words ending in "id" that are no identifier: Paid, Void, Android, Valid, and a bare Id.
  assert.deepEqual(keys("src/shop/x.ts", "class OrderPaid {}", "class Void {}", "class Android {}", "class Valid {}", "class Id {}", "class GUID {}"), []);
  assert.deepEqual(keys("src/domain/value-objects/amount.ts", "export class Amount {}", "export type Brand<T> = T;", "export interface Shape {}"), ["value-object Amount"]);
  assert.deepEqual(keys("pkg/domain/value_objects.py", "class Email:", "    pass"), ["value-object Email"]);
  assert.deepEqual(keys("Bank.Domain/ValueObjects/Iban.cs", "public sealed record Iban(string Value);"), ["value-object Iban"]);
  assert.deepEqual(
    keys(
      "src/main/kotlin/io/ship/domain/model/Parcel.kt",
      "data class Dimensions(val l: Int)",
      "@JvmInline value class Tracking(val v: String)",
      "class Parcel(val id: ParcelId)",
    ),
    ["value-object Dimensions", "value-object Tracking", "entity Parcel"],
  );
  assert.deepEqual(keys("src/main/java/x/domain/Money.java", "public record Money(BigDecimal amount) {}"), ["value-object Money"]);
  assert.deepEqual(keys("Inv.Core/Domain/Model/Qty.cs", "public readonly record struct Qty(int Units);", "public struct Point { }", "public record class Sku(string Code);"), [
    "value-object Qty", "value-object Point", "value-object Sku",
  ]);
  // Outside a domain folder a record is no value object.
  assert.deepEqual(keys("src/main/java/x/web/dto/Page.java", "public record Page(int n) {}"), []);
});

// @req CODE-30
test("services: a *Service under domain is a domain service, elsewhere an application service, and so is a use case, handler or queries class under application", () => {
  assert.deepEqual(keys("src/domain/services/pricing-service.ts", "export class PricingService {}", "export class DiscountRules {}"), [
    "domain-service PricingService", "domain-service DiscountRules",
  ]);
  assert.deepEqual(keys("billing/src/invoices/domain/tax.service.ts", "export class TaxCalculatorService {}"), ["domain-service TaxCalculatorService"]);
  assert.deepEqual(keys("src/application/place-order.ts", "export class PlaceOrderService {}", "export class PostEntryUseCase {}", "export class PlaceOrderCommand {}"), [
    "application-service PlaceOrderService", "application-service PostEntryUseCase",
  ]);
  assert.deepEqual(keys("Ordering.API/Application/Commands/H.cs", "public class CreateOrderCommandHandler { }", "public class OrderQueries { }", "public class OrderInteractor { }"), [
    "application-service CreateOrderCommandHandler", "application-service OrderQueries", "application-service OrderInteractor",
  ]);
  assert.deepEqual(keys("src/customers/customers.service.ts", "export class CustomersService {}"), ["application-service CustomersService"]);
  assert.deepEqual(keys("src/main/java/x/service/impl/A.java", "public class EmployeeServiceImpl implements EmployeeService {}", "public interface EmployeeService {}"), [
    "application-service EmployeeServiceImpl", "application-service EmployeeService",
  ]);
  assert.deepEqual(keys("src/usecases/x.ts", "export class PostEntryUseCase {}"), ["application-service PostEntryUseCase"]);
  // An *AppService is a *Service, so it takes the service rule: a domain service under domain.
  assert.deepEqual(keys("Shop.Domain/Orders/OrderAppService.cs", "public class OrderAppService { }"), ["domain-service OrderAppService"]);
  // A handler or use case outside application/ is not read as a service.
  assert.deepEqual(keys("src/web/handlers.ts", "export class ClickHandler {}", "export class UseCase {}"), []);
});

// @req CODE-30
test("entities: a class under domain, in an entities folder, in a *.entity file or named *Entity, but no interface, enum, object, base class, event, error, command or DTO", () => {
  assert.deepEqual(keys("src/domain/model/order.ts", "export class OrderLine {}", "export abstract class Order {}"), ["entity OrderLine", "entity Order"]);
  assert.deepEqual(keys("src/entities/user.ts", "export class User {}"), ["entity User"]);
  assert.deepEqual(keys("src/customers/customer.entity.ts", "@Entity() export class Customer {}"), ["entity Customer"]);
  assert.deepEqual(keys("src/main/java/x/infra/OrderJpaEntity.java", "@Entity public class OrderJpaEntity {}"), ["entity OrderJpaEntity"]);
  assert.deepEqual(keys("Ordering.Domain/AggregatesModel/OrderAggregate/Order.cs", "public class Order : Entity, IAggregateRoot { }"), ["entity Order"]);
  assert.deepEqual(keys("src/aggregates/order.ts", "export class Order {}"), ["entity Order"]);
  assert.deepEqual(keys("src/main/java/x/entity/Employee.java", "@Entity public class Employee {}"), ["entity Employee"]);
  assert.deepEqual(
    keys(
      "src/domain/model/misc.ts",
      "export interface Shape {}",
      "export enum OrderStatus { Draft }",
      "export type Lines = string[];",
      "export abstract class AggregateRoot {}",
      "export abstract class Entity {}",
      "export class ValueObject {}",
      "export class OrderPlaced {}",
      "export class OrderPlacedEvent {}",
      "export class OrderNotFoundError extends Error {}",
      "export class StockException {}",
      "export class OrderFactory {}",
      "export class PlaceOrderCommand {}",
      "export class OrderDto {}",
      "export class OrderBuilder {}",
      "export class UnitOfWork {}",
      "export class Seed {}",
    ),
    ["entity Seed"],
  );
  // The declared bases rule out what only looks like an entity: an exception, an error, an enum or an enumeration.
  assert.deepEqual(keys("pkg/domain/model.py", "class OutOfStock(Exception):", "    pass", "class Specialty(enum.Enum):", "    A = 1", "class Batch:", "    pass"), ["entity Batch"]);
  assert.deepEqual(keys("src/main/kotlin/x/domain/E.kt", "class BookNotFound(id: Long) : RuntimeException(\"x\")", "enum class State { A }", "object Policy", "class Loan(val id: Long) : Base()"), [
    "entity Loan",
  ]);
  assert.deepEqual(keys("Shop.Domain/Buyer/CardType.cs", "public sealed class CardType : Enumeration { }", "public class Buyer : Entity, IAggregateRoot { }"), ["entity Buyer"]);
  // Files and folders of events, commands, errors and DTOs under domain hold none.
  assert.deepEqual(keys("pkg/domain/events.py", "class Allocated:", "    pass"), []);
  assert.deepEqual(keys("pkg/domain/commands.py", "class Allocate:", "    pass"), []);
  assert.deepEqual(keys("Bank.Domain/Events/TransferDone.cs", "public class TransferDone { }"), []);
  for (const dir of ["errors", "exceptions", "dto"]) assert.deepEqual(keys(`src/domain/${dir}/x.ts`, "export class OutOfStock {}"), [], dir);
  // Outside a domain or entities folder a plain class is no entity.
  assert.deepEqual(keys("src/models/order.ts", "export class Order {}"), []);
});

// ---- what is no role ------------------------------------------------------------------------------

// @req CODE-30
test("HTTP clients are no services: a file that uses an HTTP client library, a service in a client folder, and an *ApiService or *HttpService name", () => {
  const svc = (file: string, ...l: string[]) => keys(file, ...l, "export class PaymentService {}");
  for (const use of [
    'import axios from "axios";', 'const fetch = require("node-fetch");', "await fetch(url);", 'import got from "got";',
    'import { HttpClient } from "@angular/common/http";', 'import { HttpService } from "@nestjs/axios";',
  ])
    assert.deepEqual(svc("src/services/payment.ts", use), [], use);
  // A method named fetch on something else is no HTTP client.
  assert.deepEqual(svc("src/services/payment.ts", "this.repo.fetch(id);"), ["application-service PaymentService"]);
  for (const use of ["import requests", "import httpx", "import aiohttp", "from urllib.request import urlopen"])
    assert.deepEqual(keys("app/services/pay.py", use, "class PaymentService:", "    pass"), [], use);
  for (const use of [
    "import org.springframework.web.client.RestTemplate;", "import org.springframework.web.reactive.function.client.WebClient;",
    "import java.net.http.HttpClient;", "import okhttp3.OkHttpClient;", "import retrofit2.http.GET;", "@FeignClient(name = \"x\")",
  ])
    assert.deepEqual(keys("src/main/java/x/service/PaymentService.java", use, "public class PaymentService {}"), [], use);
  for (const use of ["using Refit;", "using RestSharp;", "private readonly HttpClient _http;", "IHttpClientFactory f;"])
    assert.deepEqual(keys("Shop.Application/Services/PaymentService.cs", "public class PaymentService {", use, "}"), [], use);
  // The HTTP client rules out services only: a repository behind HTTP is still a repository.
  assert.deepEqual(keys("src/infra/http-orders.ts", 'import axios from "axios";', "export class HttpOrderRepository {}"), ["repository HttpOrderRepository"]);
  for (const dir of ["clients", "client", "http", "external", "integrations", "gateways", "proxies"])
    assert.deepEqual(keys(`src/infrastructure/${dir}/x.ts`, "export class RatesService {}"), [], dir);
  assert.deepEqual(keys("src/services/x.ts", "class OrdersApiService {}", "class OrdersHttpService {}", "class OrdersClientService {}", "class OrdersRestService {}", "class OrdersGrpcService {}"), []);
});

// @req CODE-30
test("test code and test doubles give nothing: test folders and files in every stack, and Fake, Mock, Stub, Spy and Dummy names", () => {
  const repo = "export class InMemoryOrderRepository {}";
  for (const file of [
    "src/domain/__tests__/fakes.ts", "src/domain/__mocks__/repo.ts", "src/domain/testing/repo.ts", "test/domain/repo.ts", "src/domain/model/order.test.ts",
    "src/domain/model/order.spec.js", "src/domain/fakes/repo.ts", "src/domain/stubs/repo.ts", "src/domain/mocks/repo.ts", "e2e/domain/repo.ts",
  ])
    assert.deepEqual(keys(file, repo), [], file);
  assert.deepEqual(keys("tests/unit/domain/test_product.py", "class InMemoryRepository:", "    pass"), []);
  assert.deepEqual(keys("app/domain/test_payment.py", "class PaymentRepository:", "    pass"), []);
  assert.deepEqual(keys("app/domain/payment_test.py", "class PaymentRepository:", "    pass"), []);
  assert.deepEqual(keys("app/domain/conftest.py", "class PaymentRepository:", "    pass"), []);
  assert.deepEqual(keys("src/test/java/x/domain/FakeOrderRepository.java", "public class FakeOrderRepository {}"), []);
  assert.deepEqual(keys("src/main/java/x/domain/OrderTest.java", "class OrderTest {}"), []);
  assert.deepEqual(keys("src/main/java/x/domain/OrderIT.java", "class Order {}"), []);
  assert.deepEqual(keys("src/main/kotlin/x/domain/LoanTests.kt", "class LoanTests"), []);
  assert.deepEqual(keys("Shop.UnitTests/Domain/OrderBuilder.cs", "public class Order { }"), []);
  assert.deepEqual(keys("Shop.Domain.Tests/AccountTests.cs", "public class Account { }"), []);
  assert.deepEqual(keys("Shop.Domain/Model/OrderSpec.cs", "public class OrderSpec { }"), []);
  assert.deepEqual(
    keys("src/domain/model/names.ts", "class FakeOrderRepository {}", "class MockOrderService {}", "class StubPricingService {}", "class SpyClock {}", "class DummyOrder {}", "class TestOrder {}", "class Fakeroo {}"),
    ["entity Fakeroo"],
  );
  // Words that only contain a test folder's name are no test folder.
  assert.deepEqual(keys("src/contest/domain/entry.ts", "export class Entry {}"), ["entity Entry"]);
  assert.deepEqual(keys("src/main/java/x/domain/Contest.java", "public class Contest {}"), ["entity Contest"]);
});

// @req CODE-30
test("generated code gives nothing: generated folders, generated file names, an auto-generated header and a generated mark", () => {
  const svc = "export class OrdersService {}";
  for (const file of ["src/generated/api/orders.ts", "src/__generated__/schema.ts", "target/generated-sources/openapi/x/OrdersService.java", "build/generated/source/proto/main/grpc/x/A.java", "X.Grpc/obj/Debug/net8.0/A.cs"])
    assert.deepEqual(keys(file, svc), [], file);
  for (const file of ["Shop.Domain/Order.g.cs", "Shop.Domain/Order.g.i.cs", "Shop.Domain/Order.Designer.cs", "app/proto/orders_pb2.py", "app/proto/orders_pb2_grpc.py", "src/domain/order_pb.ts", "src/domain/order.pb.ts", "src/domain/order.generated.ts"])
    assert.deepEqual(keys(file, "class OrderService {}"), [], file);
  for (const head of ["// <auto-generated />", "/* AUTO-GENERATED: do not edit */", "// @generated", "# Code generated by protoc. DO NOT EDIT.", "// This file is auto generated", "# generated by datamodel-codegen:"])
    assert.deepEqual(keys("src/domain/services/order.ts", head, "class OrderService {}"), [], head);
  // A header far down the file, past the first 1,000 characters, is no header.
  assert.deepEqual(keys("src/domain/services/order.ts", "// x".repeat(300), "// @generated", "class OrderService {}"), ["domain-service OrderService"]);
  for (const mark of ["@Generated(\"x\")", "@javax.annotation.Generated(value = \"x\")", "@io.grpc.stub.annotations.GrpcGenerated", "import javax.annotation.processing.Generated;"])
    assert.deepEqual(keys("src/main/java/x/domain/OrderService.java", mark, "public class OrderService {}"), [], mark);
  for (const mark of ["[GeneratedCode(\"x\", \"1\")]", "[global::System.CodeDom.Compiler.GeneratedCode(\"x\", \"1\")]", "[CompilerGenerated]"])
    assert.deepEqual(keys("Shop.Domain/OrderService.cs", mark, "public class OrderService { }"), [], mark);
  // A comment that only mentions generated code, after the header, is no mark.
  assert.deepEqual(keys("src/domain/services/order.ts", "class OrderService {", "  // the ids are generated by the database", "}"), ["domain-service OrderService"]);
});

// ---- reading declarations -------------------------------------------------------------------------

// @req CODE-30
test("declarations: comments and strings declare nothing, nor Foo.class, Foo::class, a class expression, a generic class constraint or a nested Python class", () => {
  assert.deepEqual(
    keys(
      "src/domain/model/order.ts",
      "// class CommentedOrderRepository {}",
      "/* class BlockRepository {} */",
      'const s = "class StringRepository {}";',
      "const t = `class TemplateRepository {}`;",
      "const Anon = class {};",
      "export default class Order {}",
    ),
    ["entity Order"],
  );
  assert.deepEqual(keys("src/main/java/x/domain/A.java", "Class<?> c = Order.class;", "@interface Marker {}", "public class Order {}"), ["entity Order"]);
  assert.deepEqual(keys("src/main/kotlin/x/domain/A.kt", "val k = Order::class", "companion object Factory", "annotation class Marker", "class Order"), ["entity Order"]);
  assert.deepEqual(keys("Shop.Domain/A.cs", "public class Box<T> where T : class, new() { }", "var record = 1;", "record Holder;"), ["entity Box", "value-object Holder"]);
  assert.deepEqual(keys("pkg/domain/model.py", "class Order:", "    class Meta:", "        pass", '    """class DocRepository:"""', "# class CommentRepository:", "class Line: pass"), [
    "entity Order", "entity Line",
  ]);
  // A type declared twice in a file is one role; and the same name may take a role in another file.
  assert.deepEqual(keys("src/domain/order.ts", "class Order {}", "class Order {}"), ["entity Order"]);
  // A keyword after class, or nothing, is no name.
  assert.deepEqual(keys("src/domain/x.ts", "class extends Base {}", "class", "interface {", "type = 1", "let type OrderId = 1", "type OrderId"), []);
});

// @req CODE-30
test("each role says its symbol, kind, line and that it is likely; paths use either slash", () => {
  assert.deepEqual(rolesLikely("src\\domain\\model\\order.ts", "\n\nexport class Order {}\nexport interface OrderRepository {}\n"), [
    { role: "entity", symbol: "Order", kind: "class", line: 3, confidence: "likely", key: "entity Order" },
    { role: "repository", symbol: "OrderRepository", kind: "interface", line: 4, confidence: "likely", key: "repository OrderRepository" },
  ]);
  assert.deepEqual(rolesLikely("x/domain/Ids.kt", "data class OrderId(val v: String)\nobject Registry\n").map((r) => [r.kind, r.key]), [["class", "value-object OrderId"]]);
  assert.deepEqual(rolesLikely("x/domain/Ids.cs", "public record struct OrderId(Guid V);\npublic struct Point { }\n").map((r) => [r.kind, r.key]), [
    ["record", "value-object OrderId"], ["struct", "value-object Point"],
  ]);
  assert.deepEqual(rolesLikely("x/domain/ids.ts", "export type OrderId = string;\n").map((r) => r.kind), ["type"]);
});

// @req CODE-30
test("other languages and files give nothing", () => {
  for (const file of ["internal/domain/order.go", "src/domain/order.rs", "docs/domain/order.md", "src/domain/order.c", "src/domain/Makefile", "src/domain/model/order.ts.bak"])
    assert.deepEqual(keys(file, "class OrderRepository {}", "type OrderRepository struct {}"), [], file);
});

// ---- the content read and the path rule (History's split) ------------------------------------------

/** The path History's scan pass reads each language's blobs at (detectors.ts's AT). */
const AT: Record<string, string> = { typescript: "x.ts", javascript: "x.js", python: "x.py", java: "X.java", kotlin: "x.kt", csharp: "x.cs" };

// @req CODE-30 ARCH-39
test("History's split: the read is the same wherever a file sits, and the path rule over the read at the scan pass's fixed path is rolesLikely at the real path, on every corpus fixture", () => {
  let roles = 0;
  for (const [path, text] of fixtures()) {
    const at = AT[languageOf(path) ?? ""];
    if (!at) continue;
    const read = readLikely(at, text);
    assert.deepEqual(readLikely(path, text), read, `${path}: the read doesn't depend on the path`);
    const real = rolesLikely(path, text);
    assert.deepEqual(likelyRolesAt(path, read), real, path);
    roles += real.length;
  }
  assert.ok(roles >= 150, `${roles} roles: the corpus's labelled roles are compared, not only empty answers`);
});

// @req CODE-30 ARCH-39
test("the content read keeps each declared type that could play a role (its name, kind, line and whether it is value-like) and whether the file uses an HTTP client; generated code, other languages and non-strings read as nothing", () => {
  assert.deepEqual(readLikely("x.ts", "import axios from 'axios';\nexport class OrderService {}\nexport class OrderError {}\nclass A extends DomainEvent {}\nexport class MockThing {}\n"), {
    http: true,
    decls: [{ name: "OrderService", kind: "class", line: 2, valueLike: false }],
  });
  assert.deepEqual(readLikely("x.kt", "data class OrderId(val v: String)\n").decls, [{ name: "OrderId", kind: "class", line: 1, valueLike: true }]);
  const none = { http: false, decls: [] };
  assert.deepEqual(readLikely("x.ts", "// auto-generated\nexport class Order {}\n"), none, "an auto-generated header");
  assert.deepEqual(readLikely("X.java", "@Generated\npublic class Order {}\n"), none, "a generated mark");
  assert.deepEqual(readLikely("x.go", "type OrderRepository struct {}\n"), none);
  assert.deepEqual(readLikely("x.ts", undefined as unknown as string), none);
  assert.deepEqual(readLikely(undefined as unknown as string, "class OrderRepository {}"), none);
  assert.deepEqual(readLikely("x.ts", "import axios from 'axios';\nexport class OrderError {}\n"), none, "an HTTP client with no type that could play a role is stored as nothing");
  // The rule gives none outside the class languages and in test or generated paths, whatever the read.
  const read = readLikely("x.ts", "export class OrderRepository {}\n");
  assert.deepEqual(likelyRolesAt("src/repositories/a.ts", read).map((r) => r.key), ["repository OrderRepository"]);
  for (const path of ["docs/a.md", "src/__tests__/a.ts", "src/generated/a.ts", "", undefined as unknown as string]) assert.deepEqual(likelyRolesAt(path, read), [], String(path));
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-30
test("poisoned and Unicode inputs: prototype names and non-Latin names are text, and nothing throws", () => {
  assert.deepEqual(
    keys("__proto__/domain/constructor.ts", "class __proto__ {}", "class constructor {}", "class hasOwnProperty {}", "class toStringRepository {}", "class GrößeId {}", "class 注文 {}", "class Ünit {}"),
    ["entity __proto__", "entity constructor", "entity hasOwnProperty", "repository toStringRepository", "value-object GrößeId", "entity 注文", "entity Ünit"],
  );
  assert.equal(({} as Record<string, unknown>).entity, undefined);
  // A name holding a bidi or other format character is no name.
  assert.deepEqual(keys("src/domain/x.ts", "class A\u202eRepository {}", "class B\u200bService {}"), []);
  // A name over 128 characters is no name.
  assert.deepEqual(keys("src/domain/x.ts", `class ${"A".repeat(129)}Repository {}`, `class ${"B".repeat(118)}Repository {}`), [`repository ${"B".repeat(118)}Repository`]);
  // Not a string, an empty file and an empty path give nothing.
  assert.deepEqual(rolesLikely("src/domain/x.ts", undefined as unknown as string), []);
  assert.deepEqual(rolesLikely("src/domain/x.ts", ""), []);
  assert.deepEqual(rolesLikely("", "class OrderRepository {}"), []);
  assert.deepEqual(rolesLikely(undefined as unknown as string, "class OrderRepository {}"), []);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = fixtures();
  let seed = 30;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@(){}[],;:=<>\"'`.#/*\u00e9\ud83d\u202eclass interface record struct";
  for (let n = 0; n < 300; n++) {
    const [path, text] = corpus[Math.floor(rnd() * corpus.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)]) {
      for (const r of rolesLikely(path, t)) assert.ok(/^(entity|value-object|repository|domain-service|application-service) \S+$/u.test(r.key), r.key);
    }
  }
});

// @req CODE-30
test("only names are kept: a planted secret in a string, a default, a comment or a URL is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const out = [
    rolesLikely(
      "src/domain/services/payment-service.ts",
      [
        "// token: ghp_planted",
        'const KEY = "sk_live_51Hx";',
        "export class PaymentService {",
        '  constructor(private readonly secret = "hunter2", private url = "postgres://admin:hunter2@db/x") {}',
        "}",
        "export class AKIAIOSFODNN7EXAMPLE_Id {}".replace("AKIAIOSFODNN7EXAMPLE_", "Account"),
      ].join("\n"),
    ),
    rolesLikely("app/domain/repository.py", 'class OrderRepository:\n    password = "hunter2"  # xoxb-planted\n'),
    rolesLikely("Bank.Domain/Services/TransferService.cs", 'public class TransferService { private const string Key = "AKIAIOSFODNN7EXAMPLE"; }'),
  ].flat();
  assert.deepEqual(out.map((r) => r.key), ["domain-service PaymentService", "value-object AccountId", "repository OrderRepository", "domain-service TransferService"]);
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// ---- linear work ----------------------------------------------------------------------------------

// @req CODE-30
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const units: [string, (k: number) => string][] = [
    ["src/domain/model/a.ts", (k) => Array.from({ length: 40 * k }, (_, i) => `export class Order${i} extends Base implements A, B {\n  x = 1;\n}\n`).join("")],
    ["src/domain/model/a.ts", (k) => "export class Order extends " + "A, ".repeat(400 * k) + "B {}\n"],
    ["src/domain/model/a.ts", (k) => "class ".repeat(300 * k)],
    ["src/domain/model/a.ts", (k) => "class A(".repeat(300 * k)],
    ["src/main/java/x/domain/A.java", (k) => "class A[".repeat(300 * k)],
    ["X.Domain/A.cs", (k) => "record R(".repeat(300 * k)],
    ["src/domain/model/a.ts", (k) => "export class Order<" + "T extends X<".repeat(100 * k) + ">".repeat(100 * k) + "> {}\n"],
    ["src/services/a.ts", (k) => Array.from({ length: 40 * k }, (_, i) => `export class S${i}Service {}\n`).join("") + "await fetch(u);\n"],
    ["pkg/domain/model.py", (k) => Array.from({ length: 40 * k }, (_, i) => `class Order${i}(Base, Mixin):\n    x = 1\n`).join("")],
    ["pkg/domain/model.py", (k) => "class Order(" + "A, ".repeat(400 * k) + "B):\n    pass\n"],
    ["src/main/java/x/domain/A.java", (k) => Array.from({ length: 40 * k }, (_, i) => `@Generated2 public class Order${i} extends Base implements A {}\n`).join("")],
    ["src/main/kotlin/x/domain/A.kt", (k) => Array.from({ length: 40 * k }, (_, i) => `data class Order${i}Id(val v: String) : Base()\n`).join("")],
    ["X.Domain/A.cs", (k) => Array.from({ length: 40 * k }, (_, i) => `public readonly record struct Order${i}Id(Guid V) : IComparable<Order${i}Id>;\n`).join("")],
    ["X.Domain/A.cs", (k) => "public class A : " + "I, ".repeat(400 * k) + "J { }\n"],
    [`${"very/long/path/".repeat(40)}domain/a.ts`, (k) => "export class Order {}\n".repeat(40 * k)],
  ];
  for (const [file, make] of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      rolesLikely(file, text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${file}: ${w1} -> ${w2} for ${make(1).slice(0, 60)}`);
    assert.ok(w2 <= 6 * make(40).length, `${file}: ${w2} steps for ${make(40).length} characters`);
  }
});

// @req CODE-30
test("on the corpus the detector's work stays within 1.3 times the code scan's for the same file", () => {
  for (const [path, text] of fixtures()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    rolesLikely(path, text, mine);
    scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${path}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-30
test("the sealed roles-likely corpus passes the proxy gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [path, text] of fixtures()) found[path] = rolesLikely(path, text).map((r) => r.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, "proxy");
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp} over ${score.negatives} negatives; recall ${gate.recall.value?.toFixed(3)}, precision ${gate.precision.value?.toFixed(3)}; by stack ${JSON.stringify(score.byFramework)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`roles-likely gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
