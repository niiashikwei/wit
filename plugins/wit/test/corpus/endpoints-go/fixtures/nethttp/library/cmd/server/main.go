package main

import (
	"expvar"
	"log"
	"net/http"
	_ "net/http/pprof"
	"os"
	"time"

	"example.com/library/api"
	"example.com/library/store"
)

func main() {
	db, err := store.Open(os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	http.Handle("/debug/vars", expvar.Handler())
	http.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})

	root := http.NewServeMux()
	root.Handle("/", api.New(db))
	root.Handle("/debug/", http.DefaultServeMux)

	srv := &http.Server{Addr: ":8080", Handler: root, ReadTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
