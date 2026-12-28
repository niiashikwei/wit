package main

import (
	"embed"
	"io/fs"
	"log"
	"net/http"
)

//go:embed static
var staticFiles embed.FS

func main() {
	sub, err := fs.Sub(staticFiles, "static")
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("/assets/", http.StripPrefix("/assets/", http.FileServer(http.FS(sub))))
	mux.Handle("GET /downloads/", http.FileServer(http.Dir("/srv/downloads")))
	mux.HandleFunc("GET /{$}", serveIndex)
	mux.HandleFunc("GET /robots.txt", robots)
	mux.HandleFunc("HEAD /ping", ping)
	mux.HandleFunc("OPTIONS /", cors)
	mux.HandleFunc("GET files.example.com/browse", browse)
	mux.HandleFunc("GET /files/{name}/versions/{version}", fileVersion)
	log.Fatal(http.ListenAndServeTLS(":443", "cert.pem", "key.pem", mux))
}
