package com.example.strings;

/**
 * Snippets shown on the docs site. Nothing here is a controller:
 * <pre>
 * &#64;RestController
 * class Hello {
 *     &#64;GetMapping("/docs/hello")
 *     String hello() { return "hi"; }
 * }
 * </pre>
 */
public final class Docs {

    public static final String ONE_LINER = "@GetMapping(\"/docs/one-liner\") String get() { return \"x\"; }";

    public static final String CONTROLLER = """
        @RestController
        @RequestMapping("/docs")
        class Sample {
            @PostMapping("/in-text-block")
            void post() {}
        }
        """;

    public static final char AT = '@';

    public static String snippet(String path) {
        return AT + "DeleteMapping(\"" + path + "\")";
    }

    // @RestController
    // class Commented { @GetMapping("/docs/commented") String c() { return ""; } }

    private Docs() {
    }
}
