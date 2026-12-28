/**
 * Library interfaces' members for the I proxy (ARCH-34), by family: well-known interfaces a project
 * implements but never declares, each with the members an implementer defines for it. An interface not
 * here is read from its implementer's members instead (`solid-i.ts`).
 */

/** Rows `Name: member member; Name: …` as a table. */
const table = (rows: string): Record<string, string[]> =>
  Object.fromEntries(rows.split(";").map((r) => r.trim().split(":")).map(([k, v]) => [k!.trim(), v!.trim().split(" ").filter(Boolean)]));

const mapping = "__getitem__ __iter__ __len__ __contains__ keys items values get";
const sequence = "__getitem__ __len__ __contains__ __iter__ __reversed__ index count";
const collection = "Count IsReadOnly Add Clear Contains CopyTo Remove GetEnumerator";

export const LIBRARY: Record<string, Record<string, string[]>> = {
  python: table(
    `Container: __contains__; Hashable: __hash__; Iterable: __iter__; Iterator: __next__ __iter__; Reversible: __reversed__ __iter__; Generator: send throw close __next__ __iter__; Sized: __len__; Callable: __call__; Collection: __contains__ __iter__ __len__; Sequence: ${sequence}; MutableSequence: ${sequence} __setitem__ __delitem__ insert append reverse extend pop remove __iadd__; Set: __contains__ __iter__ __len__; AbstractSet: __contains__ __iter__ __len__; MutableSet: __contains__ __iter__ __len__ add discard clear pop remove; Mapping: ${mapping}; MutableMapping: ${mapping} __setitem__ __delitem__ pop popitem clear update setdefault; Awaitable: __await__; Coroutine: send throw close __await__; AsyncIterable: __aiter__; AsyncIterator: __anext__ __aiter__; AsyncGenerator: asend athrow aclose __anext__ __aiter__; ContextManager: __enter__ __exit__; AbstractContextManager: __enter__ __exit__; AsyncContextManager: __aenter__ __aexit__; AbstractAsyncContextManager: __aenter__ __aexit__; Buffer: __buffer__`,
  ),
  jvm: table(
    "AutoCloseable: close; Closeable: close; Runnable: run; Callable: call; Comparable: compareTo; Comparator: compare; Iterator: hasNext next remove forEachRemaining; MutableIterator: hasNext next remove; ListIterator: hasNext next hasPrevious previous nextIndex previousIndex remove set add; Iterable: iterator forEach spliterator; Entry: getKey getValue setValue; Serializable:; Cloneable:; RandomAccess:; EventListener:",
  ),
  dotnet: table(
    `IDisposable: Dispose; IAsyncDisposable: DisposeAsync; IEnumerator: Current MoveNext Reset Dispose; IEnumerable: GetEnumerator; IAsyncEnumerable: GetAsyncEnumerator; IAsyncEnumerator: Current MoveNextAsync DisposeAsync; IComparer: Compare; IComparable: CompareTo; IEquatable: Equals; IEqualityComparer: Equals GetHashCode; ICloneable: Clone; IValueConverter: Convert ConvertBack; IMultiValueConverter: Convert ConvertBack; IDataErrorInfo: Error this; INotifyDataErrorInfo: HasErrors GetErrors ErrorsChanged; INotifyPropertyChanged: PropertyChanged; INotifyCollectionChanged: CollectionChanged; ICommand: CanExecute Execute CanExecuteChanged; ILogger: BeginScope IsEnabled Log; ILoggerProvider: CreateLogger Dispose; ICollection: ${collection} SyncRoot IsSynchronized; IList: ${collection} this IndexOf Insert RemoveAt; IDictionary: ${collection} this Keys Values ContainsKey TryGetValue; IReadOnlyCollection: Count GetEnumerator; IReadOnlyList: Count this GetEnumerator; IReadOnlyDictionary: Count this Keys Values ContainsKey TryGetValue GetEnumerator; ISet: ${collection} UnionWith IntersectWith ExceptWith SymmetricExceptWith IsSubsetOf IsSupersetOf IsProperSubsetOf IsProperSupersetOf Overlaps SetEquals; IHostedService: StartAsync StopAsync; IMiddleware: InvokeAsync; ISerializable: GetObjectData; ISerializationCallbackReceiver: OnBeforeSerialize OnAfterDeserialize; IFormattable: ToString`,
  ),
  node: table(
    "Disposable: dispose; OnInit: ngOnInit; OnDestroy: ngOnDestroy; OnChanges: ngOnChanges; DoCheck: ngDoCheck; AfterViewInit: ngAfterViewInit; AfterViewChecked: ngAfterViewChecked; AfterContentInit: ngAfterContentInit; AfterContentChecked: ngAfterContentChecked; ControlValueAccessor: writeValue registerOnChange registerOnTouched setDisabledState; Validator: validate registerOnValidatorChange; PipeTransform: transform; OnModuleInit: onModuleInit; OnModuleDestroy: onModuleDestroy; OnApplicationBootstrap: onApplicationBootstrap; OnApplicationShutdown: onApplicationShutdown; BeforeApplicationShutdown: beforeApplicationShutdown",
  ),
};
