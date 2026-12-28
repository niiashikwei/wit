package main

import (
	"log/slog"
	"net/http"
	"os"

	"example.com/notes"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	mux := http.NewServeMux()
	h := &notes.Handler{}
	h.Register(mux)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ok")) })
	mux.HandleFunc("GET /version", version)

	api := http.NewServeMux()
	api.Handle("/v1/", http.StripPrefix("/v1", mux))

	logger.Info("listening", "addr", ":8080")
	http.ListenAndServe(":8080", withLogging(logger, api))
}
