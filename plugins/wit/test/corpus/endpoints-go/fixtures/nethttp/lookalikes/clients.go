package lookalikes

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/gorilla/mux"
)

// Old routes, kept for reference:
//
//	mux.HandleFunc("GET /v0/users", listUsers)
//	http.HandleFunc("/v0/health", health)
/* http.Handle("/v0/static/", files) */

var doc = "http.HandleFunc(\"/in-a-string\", h)"

const banner = `
	mux.HandleFunc("POST /in-a-raw-string", h)
`

func fetch(ctx context.Context, base string) error {
	resp, err := http.Get(base + "/v1/users")
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = http.Post(base+"/v1/events", "application/json", strings.NewReader("{}"))
	_, _ = http.PostForm(base+"/login", url.Values{"user": {"me"}})
	_, _ = http.Head(base + "/healthz")
	req, _ := http.NewRequestWithContext(ctx, "DELETE", base+"/v1/users/42", nil)
	_, err = http.DefaultClient.Do(req)
	io.Copy(io.Discard, resp.Body)
	return err
}

func gorillaRouter() http.Handler {
	r := mux.NewRouter()
	r.HandleFunc("/products", products).Methods("GET")
	r.HandleFunc("/products/{id}", product).Methods(http.MethodGet)
	r.Handle("/files/", http.FileServer(http.Dir(".")))
	return r
}

func chiRouter() http.Handler {
	r := chi.NewRouter()
	r.Get("/articles", listArticles)
	r.Post("/articles", createArticle)
	r.Route("/articles/{id}", func(r chi.Router) {
		r.Get("/", getArticle)
	})
	return r
}

type Router struct{ routes map[string]http.HandlerFunc }

func (rt *Router) HandleFunc(pattern string, h http.HandlerFunc) { rt.routes[pattern] = h }

func custom(rt *Router) {
	rt.HandleFunc("GET /custom", products)
}

func helper(h http.Handler) {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/todos", nil))
	srv := httptest.NewServer(h)
	defer srv.Close()
	fmt.Println(srv.URL + "/todos")
	http.Redirect(rec, httptest.NewRequest("GET", "/", nil), "/login", http.StatusFound)
}
