// The roles family (CODE-29, plan §5 Detectors): DDD roles read from what a type's own declaration
// states, a DDD marker on it or a DDD base it names, each with a confidence: aggregate roots, entities,
// value objects, repositories, and domain and application services, keyed `<role> <Symbol>`, in
// TypeScript and JavaScript, Python, Java and Kotlin, and C#. Persistence-only types, names alone,
// same-named bases from unrelated libraries, the DDD base types themselves and test code give none. The
// detector is pure, linear and never throws, and keeps only declared type names. Its accuracy is the
// sealed `roles` corpus's, judged by the one gate (`build/accuracy.ts`) at the detector floors.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { roles } from "../src/analyze/detectors/roles.ts";
import { rolesLikely } from "../src/analyze/detectors/roles-likely.ts";
import { inTestCode } from "../src/analyze/code/path-words.ts";

const keys = (file: string, ...l: string[]) => roles(file, l.join("\n") + "\n").map((r) => r.key);
const CORPUS = join(import.meta.dirname, "corpus", "roles");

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

// ---- markers ----------------------------------------------------------------------------------------

// @req CODE-29
test("jMolecules annotations, imported, wildcard-imported or fully qualified, give each role; a project's own @AggregateRoot, @ValueObject or @DomainService does too", () => {
  const j = (...l: string[]) => keys("src/main/java/x/A.java", ...l);
  assert.deepEqual(
    j(
      "import org.jmolecules.ddd.annotation.AggregateRoot;",
      "import org.jmolecules.ddd.annotation.Entity;",
      "import org.jmolecules.ddd.annotation.ValueObject;",
      "import org.jmolecules.ddd.annotation.Repository;",
      "import org.jmolecules.ddd.annotation.Service;",
      "@AggregateRoot public class Order {}",
      "@Entity class LineItem {}",
      "@ValueObject public record Quantity(int n) {}",
      "@Repository public interface Orders {}",
      "@Service public class Pricing {}",
    ),
    ["aggregate-root Order", "entity LineItem", "value-object Quantity", "repository Orders", "domain-service Pricing"],
  );
  assert.deepEqual(j("import org.jmolecules.ddd.annotation.*;", "@AggregateRoot class Warehouse {", "  @Entity static class Bin {}", "}"), ["aggregate-root Warehouse", "entity Bin"]);
  assert.deepEqual(j("@org.jmolecules.ddd.annotation.AggregateRoot", "public class Item {}", "@org.jmolecules.ddd.annotation.ValueObject public record Sku(String c) {}"), [
    "aggregate-root Item", "value-object Sku",
  ]);
  assert.deepEqual(j("import x.ddd.DomainService;", "@DomainService public class Fees {}", "@ValueObject final class Rate {}", "@AggregateRoot class Ledger {}"), [
    "domain-service Fees", "value-object Rate", "aggregate-root Ledger",
  ]);
  // Annotations between modifiers and on the line before, with arguments.
  assert.deepEqual(j("import org.jmolecules.ddd.annotation.AggregateRoot;", '@SuppressWarnings("x")', "@AggregateRoot(\"orders\")", "public final class Order {}"), ["aggregate-root Order"]);
  assert.deepEqual(keys("src/main/kotlin/x/A.kt", "import org.jmolecules.ddd.annotation.AggregateRoot", "@AggregateRoot", "class Order(val id: String)"), ["aggregate-root Order"]);
});

// @req CODE-29
test("Axon's @Aggregate and @AggregateRoot, Spring's @Repository, NestJS CQRS's @CommandHandler and @QueryHandler, protean's and eventsourcing's decorators", () => {
  assert.deepEqual(keys("src/main/java/b/A.java", "import org.axonframework.spring.stereotype.Aggregate;", "@Aggregate public class BankAccount {}"), ["aggregate-root BankAccount"]);
  assert.deepEqual(keys("src/main/java/b/A.java", "import org.axonframework.modelling.command.AggregateRoot;", "@AggregateRoot public class Overdraft {}"), ["aggregate-root Overdraft"]);
  assert.deepEqual(keys("src/main/kotlin/g/A.kt", "import org.axonframework.spring.stereotype.Aggregate", "@Aggregate", "class GiftCard() {", "  @CommandHandler", "  constructor(c: Issue) : this() {}", "}"), ["aggregate-root GiftCard"]);
  assert.deepEqual(keys("src/main/java/p/A.java", "import org.springframework.stereotype.Repository;", "@Repository public class JdbcVisits {}"), ["repository JdbcVisits"]);
  assert.deepEqual(
    keys(
      "src/orders/handlers.ts",
      "import { CommandHandler, QueryHandler } from '@nestjs/cqrs';",
      "@CommandHandler(PlaceOrder)",
      "export class PlaceOrderHandler {}",
      "@QueryHandler(GetOrder) export class GetOrderHandler implements IQueryHandler<GetOrder> {}",
    ),
    ["application-service PlaceOrderHandler", "application-service GetOrderHandler"],
  );
  assert.deepEqual(
    keys(
      "shop/model.py",
      "from protean import Domain",
      "domain = Domain(__file__)",
      "@domain.aggregate",
      "class Product:",
      "    pass",
      "@domain.entity(part_of=Product)",
      "class Variant:",
      "    pass",
      "@domain.value_object",
      "class Price:",
      "    pass",
      "@domain.repository(part_of=Product)",
      "class Products:",
      "    pass",
      "@domain.domain_service(part_of=[Product])",
      "class Pricing:",
      "    pass",
      "@domain.application_service(part_of=Product)",
      "class Catalog:",
      "    pass",
      "@domain.event(part_of=Product)",
      "class Added:",
      "    pass",
    ),
    ["aggregate-root Product", "entity Variant", "value-object Price", "repository Products", "domain-service Pricing", "application-service Catalog"],
  );
  assert.deepEqual(keys("school/trainer.py", "from eventsourcing.domain import aggregate", "@aggregate", "class Trainer:", "    pass", '@aggregate("Opened")', "class Session:", "    pass"), [
    "aggregate-root Trainer", "aggregate-root Session",
  ]);
  // A bare @aggregate that isn't eventsourcing's is no marker.
  assert.deepEqual(keys("school/trainer.py", "from mylib import aggregate", "@aggregate", "class Trainer:", "    pass"), []);
});

// @req CODE-29
test("no marker: JPA and ORM entities, Spring's @Service and @Component, Nest's @Injectable, events handlers and sagas, member annotations and unbound @Entity or @Service", () => {
  assert.deepEqual(keys("src/main/java/p/A.java", "import jakarta.persistence.Entity;", "import jakarta.persistence.Embeddable;", "@Entity public class Owner {}", "@Embeddable class Slot {}"), []);
  assert.deepEqual(keys("src/main/java/p/A.java", "@jakarta.persistence.Entity public class Log {}", "@Entity class Unbound {}", "@Service class Svc {}", "@MappedSuperclass class Base {}"), []);
  assert.deepEqual(keys("src/main/java/p/A.java", "import org.springframework.stereotype.Service;", "import org.springframework.stereotype.Component;", "@Service class OrderManagement {}", "@Component class Gen {}"), []);
  assert.deepEqual(keys("src/a.ts", "import { Entity } from 'typeorm';", "@Entity('orders') export class OrderRecord {}", "@Injectable() export class OrdersService {}"), []);
  assert.deepEqual(keys("src/a.ts", "import { EventsHandler } from '@nestjs/cqrs';", "@EventsHandler(Placed) export class PlacedHandler implements IEventHandler<Placed> {}", "@Saga() export class S {}"), []);
  // An annotation on a member, a field or a parameter marks no type.
  assert.deepEqual(
    keys(
      "src/main/java/b/A.java",
      "import org.axonframework.commandhandling.CommandHandler;",
      "import org.jmolecules.ddd.annotation.AggregateRoot;",
      "class TransferHandler {",
      "  @CommandHandler void handle(Open c) {}",
      "  @AggregateRoot private Object root;",
      "  record Slot(@AggregateRoot String s) {}",
      "}",
    ),
    [],
  );
  assert.deepEqual(keys("src/a.ts", "export class A {", "  @CommandHandler(X) handler = 1;", "}", "export class B {}"), []);
  assert.deepEqual(keys("app/a.py", "class A:", "    @domain.aggregate", "    def f(self):", "        pass", "class B:", "    pass"), []);
  // An annotation type's own declaration declares no role.
  assert.deepEqual(keys("src/main/java/x/ddd/AggregateRoot.java", "@Retention(RUNTIME) public @interface AggregateRoot {}"), []);
});

// ---- bases ------------------------------------------------------------------------------------------

// @req CODE-29
test("TypeScript and JavaScript bases: extends and implements, imported, aliased, namespaced or required, with generics", () => {
  assert.deepEqual(
    keys(
      "src/domain/order.ts",
      "import { AggregateRoot, Entity as DomainEntity } from '../shared/ddd';",
      "import * as ddd from '../shared/ddd';",
      "export class Order extends AggregateRoot<OrderProps> {}",
      "export class Line extends DomainEntity<string> {}",
      "export class Money extends ddd.ValueObject<{ amount: number }> {}",
      "export interface OrderRepository extends Repository<Order>, Other {}",
      "export class PgOrders implements OrderRepository {}",
      "export class TaxPolicy implements IDomainService {}",
      "export class Issue implements IApplicationService<In, Out> {}",
      "export class Rent implements IUseCase<Dto, Result<void>> {}",
      "export class Pay extends ApplicationService {}",
    ),
    [
      "aggregate-root Order", "entity Line", "value-object Money", "repository OrderRepository", "repository PgOrders",
      "domain-service TaxPolicy", "application-service Issue", "application-service Rent", "application-service Pay",
    ],
  );
  assert.deepEqual(
    keys(
      "src/domain/payment.js",
      "const { Entity, ValueObject: VO } = require('../core/ddd');",
      "const kernel = require('../kernel');",
      "class Payment extends Entity {}",
      "class Method extends VO {}",
      "class Repo extends kernel.BaseRepository {}",
      "export default class Book extends AggregateRoot {}",
    ),
    ["entity Payment", "value-object Method", "repository Repo", "aggregate-root Book"],
  );
  // ORM repositories are repositories; an ORM @Entity on a DDD base takes the base's role.
  assert.deepEqual(
    keys(
      "src/infra/a.ts",
      "import { EntityRepository } from '@mikro-orm/postgresql';",
      "import { Entity as OrmEntity } from 'typeorm';",
      "import { Entity } from '@shared/ddd';",
      "export class MikroPatrons extends EntityRepository<Patron> implements Patrons {}",
      "@OrmEntity('refunds') export class Refund extends Entity<string> {}",
    ),
    ["repository MikroPatrons", "entity Refund"],
  );
  // A base split over lines, and a class with both extends and implements.
  assert.deepEqual(keys("src/a.ts", "export class A", "  extends Base", "  implements IDomainService {}"), ["domain-service A"]);
});

// @req CODE-29
test("Python bases: imported, dotted, subscripted and keyword arguments", () => {
  assert.deepEqual(
    keys(
      "bank/accounts/domain.py",
      "from bank.shared import ddd",
      "from bank.shared.ddd import AggregateRoot, ValueObject as VO",
      "import bank.kernel as k",
      "@dataclass(frozen=True)",
      "class Number(VO):",
      "    value: str",
      'class Account(AggregateRoot["Number"], metaclass=ABCMeta):',
      "    pass",
      "class Statement(ddd.Entity[int]):",
      "    pass",
      "class Accounts(k.Repository[Account], ABC):",
      "    pass",
      "class Sql(Accounts):",
      "    pass",
      "class Transfer(ddd.DomainService): pass",
      "class Open(ApplicationService):",
      "    pass",
      "class OpenHandler(CommandHandler[Open]):",
      "    pass",
      "class ByVin(QueryHandler):",
      "    pass",
      "class Plain(Base, Generic[T], Protocol):",
      "    pass",
    ),
    [
      "value-object Number", "aggregate-root Account", "entity Statement", "repository Accounts", "domain-service Transfer",
      "application-service Open", "application-service OpenHandler", "application-service ByVin",
    ],
  );
  assert.deepEqual(
    keys(
      "shop/orders.py",
      "from protean.core.aggregate import BaseAggregate",
      "from protean.core.entity import BaseEntity",
      "from protean.core.value_object import BaseValueObject",
      "from protean.core.repository import BaseRepository",
      "from protean.core.domain_service import BaseDomainService",
      "from protean.core.application_service import BaseApplicationService",
      "class Order(BaseAggregate): pass",
      "class Line(BaseEntity): pass",
      "class Address(BaseValueObject): pass",
      "class Orders(BaseRepository): pass",
      "class Ship(BaseDomainService): pass",
      "class Ordering(BaseApplicationService): pass",
    ),
    ["aggregate-root Order", "entity Line", "value-object Address", "repository Orders", "domain-service Ship", "application-service Ordering"],
  );
  // eventsourcing's nested events are no aggregates; protean's BaseEntity elsewhere is no entity base.
  assert.deepEqual(
    keys("school/model.py", "from eventsourcing.domain import Aggregate", "class School(Aggregate):", "    class Created(Aggregate.Created):", "        name: str", "    class Joined(Aggregate.Event):", "        pass"),
    ["aggregate-root School"],
  );
  assert.deepEqual(keys("app/models.py", "from app.base import BaseEntity", "class User(BaseEntity): pass"), []);
});

// @req CODE-29
test("Java and Kotlin bases: extends and implements, records, jMolecules types, Spring Data, nested and qualified, constructors and line breaks", () => {
  assert.deepEqual(
    keys(
      "src/main/java/x/Customer.java",
      "import org.jmolecules.ddd.types.AggregateRoot;",
      "import org.jmolecules.ddd.types.Identifier;",
      "import org.jmolecules.ddd.types.ValueObject;",
      "public class Customer implements AggregateRoot<Customer, Customer.CustomerId> {",
      "  public record CustomerId(UUID id) implements Identifier {}",
      "}",
      "record Address(String s) implements ValueObject {}",
      "interface Customers extends org.jmolecules.ddd.types.Repository<Customer, CustomerId> {}",
      "interface Owners extends JpaRepository<Owner, Integer> {}",
      "class Ticket extends Kernel.AggregateRoot<TicketId> {}",
      "public class Close implements CommandHandler<Close.Cmd> { public record Cmd(String id) implements Command {} }",
    ),
    ["aggregate-root Customer", "value-object CustomerId", "value-object Address", "repository Customers", "repository Owners", "aggregate-root Ticket", "application-service Close"],
  );
  // Identifier is a value object only from jMolecules.
  assert.deepEqual(keys("src/main/java/x/A.java", "record Id(String v) implements Identifier {}"), []);
  assert.deepEqual(
    keys(
      "src/main/kotlin/l/Patron.kt",
      "import library.ddd.AggregateRoot",
      "@JvmInline",
      "value class PatronId(val value: UUID) : ValueObject",
      "data class HoldId(val value: UUID) : ValueObject",
      "class Hold(override val id: HoldId, val book: BookId) : Entity<HoldId>(id)",
      "class Patron(override val id: PatronId, private val holds: MutableList<Hold> = mutableListOf()) :",
      "    AggregateRoot<PatronId>(id) {",
      "    fun hold() = Unit",
      "}",
      "interface Patrons : Repository<Patron, PatronId>",
      "class Policy : DomainService",
      "@Service class PlaceOnHold(private val p: Patrons) : ApplicationService",
      "class Plain(val x: Int)",
      "    : Base()",
      "class Other",
    ),
    ["value-object PatronId", "value-object HoldId", "entity Hold", "aggregate-root Patron", "repository Patrons", "domain-service Policy", "application-service PlaceOnHold"],
  );
  // A Kotlin header ends at its line: a base on the next line that isn't continued is no base.
  assert.deepEqual(keys("src/main/kotlin/l/A.kt", "class A(val x: Int)", "val y: Entity = e"), []);
});

// @req CODE-29
test("C# bases: base lists over lines, generic and qualified bases, records and structs, primary constructors, and where constraints", () => {
  assert.deepEqual(
    keys(
      "Ordering.Domain/Order.cs",
      "using Ordering.Domain.SeedWork;",
      "public class Order : Entity, IAggregateRoot { }",
      "public class Buyer",
      "    : Entity, IAggregateRoot",
      "{ }",
      "public class OrderItem : Entity { }",
      "public class Address : ValueObject { }",
      "public interface IOrderRepository : IRepository<Order> { }",
      "public class OrderRepository(OrderingContext db) : IOrderRepository { }",
      "public class Create : IRequestHandler<CreateOrder, bool> { }",
      "public readonly record struct ShipmentId(Guid Value) : IValueObject;",
      "public sealed record Weight(decimal Kg) : ValueObject;",
      "public class Depot : Shipping.Domain.Kernel.AggregateRoot<Guid> { }",
      "internal sealed class RouteFinder : IDomainService { }",
      "public class Handler(IRepository<Schedule> repo) : ICommandHandler<Cmd, Result<Guid>> { }",
    ),
    [
      "aggregate-root Order", "aggregate-root Buyer", "entity OrderItem", "value-object Address", "repository IOrderRepository", "repository OrderRepository",
      "application-service Create", "value-object ShipmentId", "value-object Weight", "aggregate-root Depot", "domain-service RouteFinder", "application-service Handler",
    ],
  );
  assert.deepEqual(
    keys(
      "Acme.Domain/Books.cs",
      "using Volo.Abp.Domain.Entities.Auditing;",
      "public class Book : FullAuditedAggregateRoot<Guid> { }",
      "public class Comment : FullAuditedEntity<Guid> { }",
      "public class Manager : DomainService { }",
      "public class BookAppService :",
      "    CrudAppService<",
      "        Book,",
      "        BookDto>,",
      "    IBookAppService",
      "{ }",
      "public class AuthorAppService : BookStoreAppService, IAuthorAppService { }",
      "public interface IAuthorAppService : IApplicationService { }",
      "public class EfRepo<T> : RepositoryBase<T>, IReadRepository<T> where T : class, IAggregateRoot { }",
      "public class Schedule : EntityBase<Guid>, IAggregateRoot { }",
    ),
    [
      "aggregate-root Book", "entity Comment", "domain-service Manager", "application-service BookAppService", "application-service AuthorAppService",
      "application-service IAuthorAppService", "repository EfRepo", "aggregate-root Schedule",
    ],
  );
  // A where constraint names no base, and a nested record takes its own role.
  assert.deepEqual(keys("X/Mapper.cs", "public class EntityMapper<TEntity>", "    where TEntity : Entity, IAggregateRoot", "{ }"), []);
  assert.deepEqual(keys("X/Carrier.cs", "public sealed class Carrier : AggregateRoot<Guid> {", "  public sealed record Code(string Value) : ValueObject;", "}"), ["aggregate-root Carrier", "value-object Code"]);
});

// @req CODE-29
test("imports in every form: relative, aliased and static imports, using directives and declarations, and words that only look like imports", () => {
  // A relative import binds its names, so an unrelated library elsewhere in the file doesn't rule them out.
  assert.deepEqual(keys("app/domain/a.py", "from django.db import models", "from . import Entity", "from ..kernel import ValueObject as VO", "class A(Entity): pass", "class B(VO): pass"), ["entity A", "value-object B"]);
  assert.deepEqual(keys("app/domain/a.py", "from django.db import models", "class A(Entity): pass"), []);
  assert.deepEqual(keys("src/main/kotlin/a/A.kt", "import org.jmolecules.ddd.annotation.AggregateRoot as Root", "@Root class Order").length, 1);
  assert.deepEqual(roles("src/main/kotlin/a/A.kt", "import org.jmolecules.ddd.annotation.AggregateRoot as Root\n@Root class Order\n").map((r) => [r.key, r.confidence, r.signal]), [["aggregate-root Order", "high", "@AggregateRoot"]]);
  assert.deepEqual(
    keys("src/main/java/a/A.java", "import static org.bukkit.Bukkit.getServer;", "import ;", "class B { Object from = x.import; int using = 1, require = 2; }", "public class A extends Entity {}"),
    ["entity A"],
  );
  assert.deepEqual(
    keys(
      "X/A.cs",
      "using static Microsoft.Xrm.Sdk.Helpers;",
      "class B { void F() { using (var s = Open()) { } using var t = Open(); var from = 1; var import = 2; var require = 3; } }",
      "public class A : Entity { }",
    ),
    ["entity A"],
  );
  // A JavaScript `import` that starts no import statement reads nothing and hides no declaration after it,
  // and an unfinished one stops at the next declaration.
  assert.deepEqual(keys("src/a.js", "db.import(rows)", "class A extends Entity {}"), ["entity A"]);
  assert.deepEqual(keys("src/a.js", "const u = import.meta.url", "class B extends Entity {}"), ["entity B"]);
  assert.deepEqual(keys("src/a.ts", "const m = await import(name)", "class C extends Entity {}"), ["entity C"]);
  assert.deepEqual(keys("src/a.ts", "x?.import(y)", "class D extends Entity {}"), ["entity D"]);
  assert.deepEqual(keys("src/a.ts", "import { A, B", "class E extends Entity {}", "interface F extends Repository<E> {}"), ["entity E", "repository F"]);
  // Enums declare nothing in any language.
  assert.deepEqual(keys("src/main/java/a/A.java", "public enum Priority implements ValueObject { LOW }"), []);
  assert.deepEqual(keys("X/A.cs", "public enum Priority : byte { Low }", "public class P : ValueObject { }"), ["value-object P"]);
});

// @req CODE-29
test("several roles: the first of aggregate root, entity, value object, repository, domain service and application service wins", () => {
  assert.deepEqual(keys("X/A.cs", "public class Order : IApplicationService, IDomainService, IRepository<X>, ValueObject, Entity, IAggregateRoot { }"), ["aggregate-root Order"]);
  assert.deepEqual(keys("src/a.ts", "@CommandHandler(X) export class H extends Entity {}"), ["entity H"]);
  assert.deepEqual(keys("src/main/kotlin/a/A.kt", "import org.springframework.stereotype.Repository", "@Repository class R : PatronRepository, DomainService"), ["repository R"]);
});

// ---- what is no role -------------------------------------------------------------------------------

// @req CODE-29
test("the base types themselves, names alone and persistence-only types give nothing", () => {
  assert.deepEqual(
    keys(
      "src/shared/ddd.ts",
      "export abstract class Entity<P> {}",
      "export abstract class AggregateRoot<P> extends Entity<P> {}",
      "export abstract class ValueObject<P> {}",
      "export interface IRepository<T> extends Repository<T> {}",
      "export abstract class DomainService {}",
      "export interface IApplicationService<I, O> extends IUseCase<I, O> {}",
    ),
    [],
  );
  assert.deepEqual(keys("X/Kernel.cs", "public abstract class AggregateRoot<TId> : Entity<TId> where TId : notnull { }", "public interface IRepository<T> where T : IAggregateRoot { }"), []);
  assert.deepEqual(
    keys("src/legacy/names.ts", "export class OrderEntity {}", "export class CartAggregateRoot {}", "export class MoneyValueObject {}", "export class CustomerRepository {}", "export class TaxDomainService {}", "export class OrdersService {}"),
    [],
  );
  assert.deepEqual(keys("src/a.ts", "import { BaseEntity, Entity } from 'typeorm';", "@Entity() export class User extends BaseEntity {}"), []);
  assert.deepEqual(keys("app/models.py", "from django.db import models", "class Customer(models.Model): pass", "class OrderEntity(BaseModel): pass"), []);
  assert.deepEqual(keys("src/main/java/p/A.java", "@MappedSuperclass public class BaseEntity implements Serializable {}", "public class NamedEntity extends BaseEntity {}"), []);
  // Events, commands, notification and event handlers, behaviors, DTOs and enumerations.
  assert.deepEqual(
    keys(
      "X/A.cs",
      "public record Started(Order O) : INotification;",
      "public record Create(string U) : IRequest<bool>;",
      "public class H : INotificationHandler<Started> { }",
      "public class L<TReq, TRes> : IPipelineBehavior<TReq, TRes> where TReq : IRequest<TRes> { }",
      "public class BookDto : AuditedEntityDto<Guid> { }",
      "public class CardType : Enumeration { }",
      "public class Cfg : IEntityTypeConfiguration<Order> { }",
    ),
    [],
  );
  assert.deepEqual(keys("app/handlers.py", "class Opened(EventHandler[AccountOpened]): pass", "class X(IEventHandler): pass"), []);
});

// @req CODE-29
test("same-named bases from unrelated libraries give nothing, in every stack", () => {
  for (const [mod, base] of [
    ["@backstage/catalog-model", "Entity"], ["excalibur", "Entity"], ["nodegit", "Repository"], ["mongoose", "Aggregate"],
  ])
    assert.deepEqual(keys("src/a.ts", `import { ${base} } from '${mod}';`, `export class A extends ${base} {}`), [], mod);
  assert.deepEqual(keys("src/a.ts", "import * as ex from 'excalibur';", "export class A extends ex.Entity {}"), []);
  assert.deepEqual(keys("src/a.js", "const { Repository } = require('nodegit');", "class A extends Repository {}"), []);
  for (const [line, base] of [
    ["from homeassistant.helpers.entity import Entity", "Entity"],
    ["from django.db.models import Aggregate", "Aggregate"],
    ["from pulpcore.plugin.models import Repository", "Repository"],
    ["from github.Repository import Repository", "Repository"],
    ["from django.db import models", "models.Aggregate"],
  ] as const)
    assert.deepEqual(keys("app/a.py", line, `class A(${base}):`, "    pass"), [], line);
  assert.deepEqual(keys("people/models.py", "from pony.orm import Database", "db = Database()", "class Person(db.Entity):", "    pass"), []);
  for (const [imp, base] of [
    ["net.minecraft.world.entity.Entity", "Entity"], ["org.bukkit.entity.Entity", "Entity"], ["com.badlogic.ashley.core.Entity", "Entity"],
    ["org.eclipse.jgit.lib.Repository", "Repository"], ["org.eclipse.jgit.internal.storage.file.FileRepository", "FileRepository"],
  ])
    assert.deepEqual(keys("src/main/java/m/A.java", `import ${imp};`, `public class A extends ${base} {}`), [], imp);
  assert.deepEqual(keys("src/main/java/m/A.java", "import org.bukkit.entity.*;", "public interface A extends Entity {}"), []);
  assert.deepEqual(keys("src/main/java/m/A.java", "public class A extends net.minecraft.world.entity.Entity {}"), []);
  for (const [ns, base] of [
    ["Microsoft.Xrm.Sdk", "Entity"], ["LibGit2Sharp", "Repository"], ["OpenRiaServices.Server", "DomainService"], ["System.ServiceModel.DomainServices.Server", "DomainService"],
  ])
    assert.deepEqual(keys("X/A.cs", `using ${ns};`, `public class A : ${base} { }`), [], ns);
  // The unrelated library rules out only the names it gives: a C# file using LibGit2Sharp may still have an entity.
  assert.deepEqual(keys("X/A.cs", "using LibGit2Sharp;", "public class Commit : Entity { }"), ["entity Commit"]);
  assert.deepEqual(keys("X/A.cs", "using X = Microsoft.Xrm.Sdk.Entity;", "public class A : X { }"), []);
});

// @req CODE-29
test("test code gives nothing: test folders, test source sets and projects, and test files in every stack", () => {
  const repo = "export class InMemoryOrderRepository implements OrderRepository {}";
  for (const file of ["src/orders/__tests__/repo.ts", "test/fakes/repo.ts", "tests/repo.ts", "src/orders/repo.test.ts", "src/orders/repo.spec.js", "src/testing/repo.ts", "e2e/repo.ts"])
    assert.deepEqual(keys(file, repo), [], file);
  for (const file of ["tests/unit/test_handlers.py", "app/test_model.py", "app/model_test.py", "app/conftest.py"])
    assert.deepEqual(keys(file, "class FakeRepository(AbstractRepository):", "    pass"), [], file);
  for (const file of ["src/test/java/x/OrderTests.java", "src/main/java/x/OrderTest.java", "src/main/java/x/OrderIT.java", "src/test/kotlin/x/Repo.kt"])
    assert.deepEqual(keys(file, "class R : PatronRepository", "class S implements PatronRepository {}"), [], file);
  for (const file of ["tests/Ordering.UnitTests/Builders/Fake.cs", "Shop.Tests/Fake.cs", "Shop.IntegrationTests/Fake.cs", "Shop/OrderTests.cs"])
    assert.deepEqual(keys(file, "public class FakeOrderRepository : IOrderRepository { }"), [], file);
  // Words that only contain a test word are no test folder.
  assert.deepEqual(keys("src/contest/latest/a.ts", repo), ["repository InMemoryOrderRepository"]);
});

// @req CODE-29
test("test code has one rule, shared with the roles-likely detector: its path words and the shared test-file rule", () => {
  const code: Record<string, string> = {
    ts: "export class OrderRepository extends Repository {}",
    js: "class OrderRepository extends Repository {}",
    py: "class OrderRepository(Repository):\n    pass",
    java: "public class OrderRepository extends Repository {}",
    cs: "public class OrderRepository : Repository { }",
  };
  const both = (path: string) => {
    const text = code[path.slice(path.lastIndexOf(".") + 1)]!;
    return [roles(path, text).map((r) => r.key), rolesLikely(path, text).map((r) => r.key)];
  };
  for (const path of [
    "src/orders/__tests__/repo.ts", "test/fakes/repo.ts", "src/testing/repo.ts", "e2e/repo.ts", "cypress/support/repo.ts", "src/mocks/repo.ts", "src/stubs/repo.js",
    "src/orders/repo.spec.js", "app/conftest.py", "app/conftest/repo.py", "tests/unit/test_handlers.py", "app/model_test.py", "src/test/java/x/OrderTests.java",
    "src/main/java/x/OrderIT.java", "src/main/java/x/OrderSpec.java", "Shop.Tests/Fake.cs", "Shop/OrderTests.cs",
  ]) {
    assert.equal(inTestCode(path, { n: 0 }), true, path);
    assert.deepEqual(both(path), [[], []], path);
  }
  for (const path of ["src/contest/latest/a.ts", "src/domain/order.ts", "app/domain/protest.py", "src/main/java/x/Order.java", "Shop.Domain/Order.cs"]) {
    assert.equal(inTestCode(path, { n: 0 }), false, path);
    assert.deepEqual(both(path), [["repository OrderRepository"], ["repository OrderRepository"]], path);
  }
  // A file without an extension is its whole name.
  assert.deepEqual(["tests/Makefile", "src/Makefile", "src/.mocks"].map((p) => inTestCode(p, { n: 0 })), [true, false, true]);
  // The path is read once: its length in steps.
  const work = { n: 0 };
  inTestCode("src/domain/order.ts", work);
  assert.equal(work.n, "src/domain/order.ts".length);
});

// ---- reading declarations ---------------------------------------------------------------------------

// @req CODE-29
test("declarations: comments, strings, class expressions, class literals, generic constraints and parameter types declare nothing", () => {
  assert.deepEqual(
    keys(
      "src/docs/examples.ts",
      "// export class Fake extends AggregateRoot {}",
      "/* class Commented extends Entity<string> {} */",
      'export const s = "class Quoted extends ValueObject {}";',
      "export const t = `class Templated implements Repository<X> {}`;",
      "export const Anon = class extends AggregateRoot {};",
      "export const Named = class Inner extends AggregateRoot {};",
      "register(class Passed extends Entity {}, [class Listed extends Entity {}]);",
      "export const f = (x = class extends Entity {}) => x;",
      "export class Mapper<T extends Entity<string>> { constructor(private r: Repository<T>) {} }",
      "export function snapshot(root: AggregateRoot): object { return root; }",
    ),
    [],
  );
  assert.deepEqual(keys("src/main/java/x/A.java", "// @AggregateRoot public class C {}", 'final class S { String s = "class Q implements AggregateRoot<Q, Id> {}"; Class<?> c = AggregateRoot.class; }'), []);
  assert.deepEqual(keys("src/main/kotlin/x/A.kt", "val k = Order::class", "class Box<T : Entity<T>>(val t: T)", "annotation class AggregateRoot", "enum class State : ValueObject { A }", "object Registry : DomainService"), []);
  assert.deepEqual(keys("X/A.cs", "// public class C : Entity, IAggregateRoot { }", 'const string Q = "class Q : ValueObject { }";', 'const string V = @"public class V : AggregateRoot<Guid> { }";', "public class Box<T> where T : class, new() { }", "var record = 1;"), []);
  assert.deepEqual(keys("app/a.py", "# class Fake(AggregateRoot):", 'X = "class Quoted(ValueObject): pass"', "def f():", '    """', "    class Documented(Entity):", '    """'), []);
  // A type declared twice in a file is one role; a keyword or nothing after class is no name.
  assert.deepEqual(keys("src/a.ts", "class Order extends AggregateRoot {}", "class Order extends AggregateRoot {}"), ["aggregate-root Order"]);
  assert.deepEqual(keys("src/a.ts", "class extends AggregateRoot {}", "class", "interface {", "class implements Entity {}"), []);
});

// @req CODE-29
test("each role says its symbol, kind, line, confidence and signal; paths use either slash", () => {
  assert.deepEqual(
    roles(
      "src\\orders\\domain\\order.ts",
      "import { AggregateRoot } from '@nestjs/cqrs';\nimport { Entity } from '../../shared/ddd';\n\nexport class Order extends AggregateRoot {}\nexport class Line extends Entity<string> {}\n",
    ),
    [
      { role: "aggregate-root", symbol: "Order", kind: "class", line: 4, confidence: "high", signal: "AggregateRoot", key: "aggregate-root Order" },
      { role: "entity", symbol: "Line", kind: "class", line: 5, confidence: "medium", signal: "Entity", key: "entity Line" },
    ],
  );
  assert.deepEqual(
    roles("src/main/java/x/A.java", "import org.jmolecules.ddd.annotation.AggregateRoot;\n@AggregateRoot\npublic class Order {}\ninterface Orders extends Repository<Order, Id> {}\n").map((r) => [r.kind, r.confidence, r.signal, r.key]),
    [["class", "high", "@AggregateRoot", "aggregate-root Order"], ["interface", "medium", "Repository", "repository Orders"]],
  );
  // ABP gives ValueObject but no IValueObject, so the record's base is the project's own.
  assert.deepEqual(roles("X/A.cs", "using Volo.Abp.Domain.Entities;\npublic record struct Id(Guid V) : IValueObject;\npublic struct P : ValueObject { }\n").map((r) => [r.kind, r.confidence, r.key]), [
    ["record", "medium", "value-object Id"], ["struct", "high", "value-object P"],
  ]);
  assert.deepEqual(roles("X/A.cs", "using Shop.Kernel;\npublic class A : Entity { }\n").map((r) => r.confidence), ["medium"]);
  assert.deepEqual(roles("app/a.py", "from protean.core.entity import BaseEntity\nclass A(BaseEntity): pass\n").map((r) => [r.kind, r.confidence]), [["class", "high"]]);
  assert.deepEqual(roles("app/a.py", "from .seedwork import Entity\nclass A(Entity): pass\n").map((r) => r.confidence), ["medium"]);
  assert.deepEqual(roles("src/main/kotlin/A.kt", "import org.jmolecules.ddd.types.ValueObject\ndata class Id(val v: String) : ValueObject\n").map((r) => [r.confidence, r.signal]), [["high", "ValueObject"]]);
  assert.deepEqual(roles("app/a.py", "class Local:\n    pass\nclass A(Local, Entity): pass\n").map((r) => r.confidence), ["medium"]);
});

// @req CODE-29
test("each DDD library or framework the row names gives a high confidence, imported by name or opened whole", () => {
  const cases: [string, string, string, string][] = [
    ["jMolecules annotation", "src/main/java/x/A.java", "import org.jmolecules.ddd.annotation.Entity;\n@Entity class A {}", "entity A"],
    ["jMolecules types", "src/main/java/x/A.java", "import org.jmolecules.ddd.types.*;\nclass A implements AggregateRoot<A, Id> {}", "aggregate-root A"],
    ["jMolecules Identifier", "src/main/java/x/A.java", "import org.jmolecules.ddd.types.*;\nrecord AId(String v) implements Identifier {}", "value-object AId"],
    ["Axon", "src/main/java/x/A.java", "import org.axonframework.spring.stereotype.Aggregate;\n@Aggregate class A {}", "aggregate-root A"],
    ["Axon opened", "src/main/kotlin/x/A.kt", "import org.axonframework.modelling.command.*\n@AggregateRoot class A", "aggregate-root A"],
    ["Spring Data", "src/main/java/x/A.java", "import org.springframework.data.repository.CrudRepository;\ninterface As extends CrudRepository<A, Long> {}", "repository As"],
    ["Spring Data opened", "src/main/java/x/A.java", "import org.springframework.data.jpa.repository.*;\ninterface As extends JpaRepository<A, Long> {}", "repository As"],
    ["Spring stereotype", "src/main/java/x/A.java", "import org.springframework.stereotype.Repository;\n@Repository class As {}", "repository As"],
    ["Spring stereotype opened", "src/main/java/x/A.java", "import org.springframework.stereotype.*;\n@Repository class As {}", "repository As"],
    ["NestJS CQRS", "src/a.ts", "import { AggregateRoot } from '@nestjs/cqrs';\nexport class A extends AggregateRoot {}", "aggregate-root A"],
    ["types-ddd", "src/a.ts", "import { Aggregate } from 'types-ddd';\nexport class A extends Aggregate<P> {}", "aggregate-root A"],
    ["@type-ddd", "src/a.ts", "import { ValueObject } from '@type-ddd/core';\nexport class A extends ValueObject<P> {}", "value-object A"],
    ["@node-ts/ddd", "src/a.ts", "import { AggregateRoot } from '@node-ts/ddd';\nexport class A extends AggregateRoot {}", "aggregate-root A"],
    ["MikroORM", "src/a.ts", "import { EntityRepository } from '@mikro-orm/core';\nexport class As extends EntityRepository<A> {}", "repository As"],
    ["TypeORM", "src/a.js", "const { Repository } = require('typeorm');\nclass As extends Repository {}", "repository As"],
    ["protean", "app/a.py", "from protean.core.aggregate import BaseAggregate\nclass A(BaseAggregate): pass", "aggregate-root A"],
    ["protean opened", "app/a.py", "from protean.core.entity import *\nclass A(BaseEntity): pass", "entity A"],
    ["eventsourcing", "app/a.py", "from eventsourcing.domain import Aggregate\nclass A(Aggregate): pass", "aggregate-root A"],
    ["eventsourcing opened", "app/a.py", "from eventsourcing.domain import *\n@aggregate\nclass A:\n    pass", "aggregate-root A"],
    ["ABP", "X/A.cs", "using Volo.Abp.Domain.Entities.Auditing;\npublic class A : FullAuditedAggregateRoot<Guid> { }", "aggregate-root A"],
    ["ABP services", "X/A.cs", "using Volo.Abp.Application.Services;\npublic class As : CrudAppService<A, ADto> { }", "application-service As"],
    ["Ardalis.SharedKernel", "X/A.cs", "using Ardalis.SharedKernel;\npublic class A : EntityBase, IAggregateRoot { }", "aggregate-root A"],
    ["Ardalis.Specification", "X/A.cs", "using Ardalis.Specification.EntityFrameworkCore;\npublic class As<T> : RepositoryBase<T> { }", "repository As"],
    ["CSharpFunctionalExtensions", "X/A.cs", "using CSharpFunctionalExtensions;\npublic class A : Entity<long> { }", "entity A"],
    ["CSharpFunctionalExtensions value", "X/A.cs", "using CSharpFunctionalExtensions;\npublic class A : ValueObject { }", "value-object A"],
    ["MediatR", "X/A.cs", "using MediatR;\npublic class H : IRequestHandler<Q, R> { }", "application-service H"],
    ["MediatR aliased", "X/A.cs", "using Handler = MediatR.IRequestHandler<Q, R>;\npublic class H : Handler { }", "application-service H"],
  ];
  for (const [lib, path, text, key] of cases) assert.deepEqual(roles(path, text + "\n").map((r) => [r.key, r.confidence]), [[key, "high"]], lib);
});

// @req CODE-29
test("an unbound base is the project's own, medium, unless a library the file opens whole gives that very name", () => {
  const conf = (path: string, ...l: string[]) => roles(path, l.join("\n") + "\n").map((r) => [r.key, r.confidence]);
  // MediatR gives no Entity, so a project's own seedwork base stays medium beside it.
  assert.deepEqual(conf("X/A.cs", "using MediatR;", "using Shop.Kernel;", "class A : Entity { }"), [["entity A", "medium"]]);
  assert.deepEqual(conf("X/Order.cs", "using MediatR;", "using Shop.SeedWork;", "public class Order : Entity, IAggregateRoot { }"), [["aggregate-root Order", "medium"]]);
  // An ES import opens no names: a global base beside a DDD library's import is the project's own.
  assert.deepEqual(conf("src/a.ts", "import { Repository } from 'typeorm';", "export class A extends AggregateRoot {}"), [["aggregate-root A", "medium"]]);
  assert.deepEqual(conf("src/a.ts", "import { CommandHandler } from '@nestjs/cqrs';", "export class A extends Entity {}"), [["entity A", "medium"]]);
  // A Python import by name opens nothing else; protean's BaseEntity is no plain Entity.
  assert.deepEqual(conf("app/a.py", "from protean.core.entity import BaseEntity", "class A(Entity): pass"), [["entity A", "medium"]]);
  assert.deepEqual(conf("app/a.py", "from protean.core.entity import *", "class A(ValueObject): pass"), [["value-object A", "medium"]]);
  // jMolecules opened whole gives its own names, not a project's base beside them.
  assert.deepEqual(conf("src/main/java/x/A.java", "import org.jmolecules.ddd.types.*;", "class A implements DomainService {}"), [["domain-service A", "medium"]]);
  assert.deepEqual(conf("src/main/java/x/A.java", "import org.springframework.stereotype.*;", "interface As extends OrderRepository {}"), [["repository As", "medium"]]);
  // ABP gives its own bases, not a project's base built on them.
  assert.deepEqual(conf("X/A.cs", "using Volo.Abp.Application.Services;", "public class AuthorAppService : BookStoreAppService { }"), [["application-service AuthorAppService", "medium"]]);
  // Of several libraries opened whole, the one that gives the name gives high.
  assert.deepEqual(conf("X/A.cs", "using MediatR;", "using CSharpFunctionalExtensions;", "class A : ValueObject { }"), [["value-object A", "high"]]);
});

// @req CODE-29
test("other languages and files give nothing", () => {
  for (const file of ["internal/domain/order.go", "src/domain/order.rs", "docs/domain/order.md", "src/domain/order.c", "src/domain/Makefile", "src/domain/order.ts.bak"])
    assert.deepEqual(keys(file, "class Order extends AggregateRoot {}", "type Order struct { AggregateRoot }"), [], file);
});

// ---- hostile inputs ---------------------------------------------------------------------------------

// @req CODE-29
test("poisoned and Unicode inputs: prototype names and non-Latin names are text, and nothing throws", () => {
  assert.deepEqual(
    keys(
      "src/__proto__/constructor.ts",
      "import { __proto__, constructor as hasOwnProperty } from 'constructor';",
      "class __proto__ extends AggregateRoot {}",
      "class constructor extends Entity {}",
      "class toString implements Repository<X> {}",
      "class 注文 extends AggregateRoot {}",
      "class Größe extends ValueObject {}",
      "class A extends __proto__ {}",
      "class B extends hasOwnProperty {}",
    ),
    ["aggregate-root __proto__", "entity constructor", "repository toString", "aggregate-root 注文", "value-object Größe"],
  );
  assert.deepEqual(keys("app/a.py", "from constructor import __proto__", "class toString(__proto__.Entity): pass"), ["entity toString"]);
  assert.deepEqual(keys("X/A.cs", "using __proto__ = constructor.Entity;", "public class hasOwnProperty : __proto__ { }"), ["entity hasOwnProperty"]);
  assert.equal(({} as Record<string, unknown>).entity, undefined);
  // A name holding a bidi or other format character is no name, and a name over 128 characters is none.
  assert.deepEqual(keys("src/a.ts", "class A\u202eB extends Entity {}", "class C\u200bD extends Entity {}"), []);
  assert.deepEqual(keys("src/a.ts", `class ${"A".repeat(129)} extends Entity {}`, `class ${"B".repeat(128)} extends Entity {}`), [`entity ${"B".repeat(128)}`]);
  // Not a string, an empty file and an empty path give nothing.
  assert.deepEqual(roles("src/a.ts", undefined as unknown as string), []);
  assert.deepEqual(roles("src/a.ts", ""), []);
  assert.deepEqual(roles("", "class A extends Entity {}"), []);
  assert.deepEqual(roles(undefined as unknown as string, "class A extends Entity {}"), []);
  // Unclosed headers, imports and markers at the end of the input.
  for (const [file, text] of [
    ["src/a.ts", "import { A"], ["src/a.ts", "import * as"], ["src/a.ts", "const { A } = require("], ["src/a.ts", "@CommandHandler("], ["src/a.ts", "class A extends B<"],
    ["app/a.py", "from x import (A,"], ["app/a.py", "class A(B["], ["app/a.py", "@domain."], ["src/main/java/a/A.java", "import org."], ["src/main/java/a/A.java", "@AggregateRoot"],
    ["X/A.cs", "using X ="], ["X/A.cs", "public class A : B<"], ["src/main/kotlin/a/A.kt", "class A(val x: Int) :"],
  ] as const)
    assert.deepEqual(roles(file, text), [], text);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = fixtures();
  let seed = 29;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@(){}[]<>,;:=\"'`.#/*\u00e9\ud83d\u202eclass interface record struct extends implements import from using AggregateRoot Entity";
  for (let n = 0; n < 300; n++) {
    const [path, text] = corpus[Math.floor(rnd() * corpus.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)]) {
      for (const r of roles(path, t)) assert.ok(/^(aggregate-root|entity|value-object|repository|domain-service|application-service) \S+$/u.test(r.key), r.key);
    }
  }
});

// @req CODE-29
test("only names are kept: a planted secret in a string, a default, a comment, an import or a decorator argument is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const out = [
    roles(
      "src/payments/domain/payment.ts",
      [
        "// token: ghp_planted",
        "import { AggregateRoot } from '@nestjs/cqrs?key=sk_live_51Hx';",
        'const KEY = "sk_live_51Hx";',
        '@CommandHandler("hunter2")',
        "export class Payment extends AggregateRoot {",
        '  constructor(private readonly secret = "hunter2", private url = "postgres://admin:hunter2@db/x") { super(); }',
        "}",
      ].join("\n"),
    ),
    roles("app/domain/repository.py", 'from x import AbstractRepository\nclass Orders(AbstractRepository):\n    password = "hunter2"  # xoxb-planted\n'),
    roles("src/main/java/x/A.java", '@org.jmolecules.ddd.annotation.Service(value = "AKIAIOSFODNN7EXAMPLE")\npublic class Fees {}\n'),
    roles("X/A.cs", 'using Volo.Abp.Domain.Services;\npublic class T : DomainService { private const string Key = "AKIAIOSFODNN7EXAMPLE"; }'),
  ].flat();
  assert.deepEqual(out.map((r) => r.key), ["aggregate-root Payment", "repository Orders", "domain-service Fees", "domain-service T"]);
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
  // A base or marker kept as a signal is a name: over 128 characters it is none, as a declared name is.
  const long = "X".repeat(130);
  assert.deepEqual(keys("src/a.ts", `class A extends ${long}Repository {}`, `import { ${long}Entity as E } from './e';`, "class B extends E {}"), []);
  assert.deepEqual(keys("app/a.py", "from protean import Domain", `@${long}.aggregate`, "class P:", "    pass", "class C(Entity): pass"), ["entity C"]);
});

// ---- linear work ------------------------------------------------------------------------------------

// @req CODE-29
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const units: [string, (k: number) => string][] = [
    ["src/domain/a.ts", (k) => Array.from({ length: 40 * k }, (_, i) => `import { A${i} } from './a${i}';\nexport class Order${i} extends AggregateRoot<P> implements A, B {\n  x = 1;\n}\n`).join("")],
    ["src/domain/a.ts", (k) => "export class Order extends " + "A, ".repeat(400 * k) + "B {}\n"],
    ["src/domain/a.ts", (k) => "export class Order implements " + "A<".repeat(200 * k) + ">".repeat(200 * k) + " {}\n"],
    ["src/domain/a.ts", (k) => "class ".repeat(300 * k)],
    ["src/domain/a.ts", (k) => "class A extends B(".repeat(300 * k)],
    ["src/domain/a.ts", (k) => "@CommandHandler(".repeat(300 * k)],
    ["src/domain/a.ts", (k) => "@A.".repeat(300 * k)],
    ["src/domain/a.ts", (k) => "import { " + "A, ".repeat(400 * k) + "B } from 'x';\n"],
    ["src/domain/a.ts", (k) => "import { A".repeat(300 * k)],
    ["src/domain/a.ts", (k) => "const { A } = require(".repeat(300 * k)],
    ["pkg/domain/model.py", (k) => Array.from({ length: 40 * k }, (_, i) => `from m${i} import A${i}\n@domain.aggregate\nclass Order${i}(Base, Mixin[T]):\n    x = 1\n`).join("")],
    ["pkg/domain/model.py", (k) => "class Order(" + "A, ".repeat(400 * k) + "B):\n    pass\n"],
    ["pkg/domain/model.py", (k) => "class A(B[".repeat(300 * k)],
    ["pkg/domain/model.py", (k) => "from x import (" + "A, ".repeat(400 * k) + "B)\n"],
    ["src/main/java/x/A.java", (k) => Array.from({ length: 40 * k }, (_, i) => `import a.b.C${i};\n@AggregateRoot public class Order${i} extends Base implements A {}\n`).join("")],
    ["src/main/java/x/A.java", (k) => "class A implements " + "a.".repeat(400 * k) + "B {}\n"],
    ["src/main/java/x/A.java", (k) => "import " + "a.".repeat(400 * k) + "B;\n"],
    ["src/main/kotlin/x/A.kt", (k) => Array.from({ length: 40 * k }, (_, i) => `data class Order${i}Id(val v: String) : ValueObject\n`).join("")],
    ["src/main/kotlin/x/A.kt", (k) => "class A(".repeat(300 * k)],
    ["X.Domain/A.cs", (k) => Array.from({ length: 40 * k }, (_, i) => `using A${i};\npublic readonly record struct Order${i}Id(Guid V) : IValueObject, IComparable<Order${i}Id>;\n`).join("")],
    ["X.Domain/A.cs", (k) => "public class A : " + "I, ".repeat(400 * k) + "J { }\n"],
    ["X.Domain/A.cs", (k) => "record R(".repeat(300 * k)],
    [`${"very/long/path/".repeat(40)}domain/a.ts`, (k) => "export class Order extends Entity {}\n".repeat(40 * k)],
    // A long import source and many bases qualified through its binding.
    ["src/domain/a.ts", (k) => `import { k } from '${"x".repeat(2000 * k)}';\n` + Array.from({ length: 200 * k }, (_, i) => `class A${i} extends k.Entity {}\n`).join("")],
    ["src/main/java/x/A.java", (k) => `import ${"x".repeat(2000 * k)}.K;\n` + Array.from({ length: 200 * k }, (_, i) => `class A${i} extends K.Entity {}\n`).join("")],
  ];
  for (const [file, make] of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      roles(file, text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${file}: ${w1} -> ${w2} for ${make(1).slice(0, 60)}`);
    assert.ok(w2 <= 6 * make(40).length, `${file}: ${w2} steps for ${make(40).length} characters`);
  }
});

// @req CODE-29
test("on the corpus the detector's work stays within 1.3 times the code scan's for the same file", () => {
  for (const [path, text] of fixtures()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    roles(path, text, mine);
    scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${path}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ------------------------------------------------------------------------------

// @req CODE-29
test("the sealed roles corpus passes the detector gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [path, text] of fixtures()) found[path] = roles(path, text).map((r) => r.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp} over ${score.negatives} negatives; recall ${gate.recall.value?.toFixed(3)} (lower ${gate.recall.lower?.toFixed(3)}), precision ${gate.precision.value?.toFixed(3)} (lower ${gate.precision.lower?.toFixed(3)}); by stack ${JSON.stringify(score.byFramework)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`roles gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
